import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import util from 'node:util';
import { AppsScriptClient } from './apps-script-client.mjs';
import { DeviceConfigReader } from './device-config-reader.mjs';
import { loadCollectorConfig, redactConfigSummary } from './env-loader.mjs';
import { MeasurementSessionManager } from './measurement-session.mjs';
import { MinimalMqttClient } from './mqtt-client.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectDir = path.resolve(__dirname, '..');

function formatWibClock(date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const map = {};
    for (const p of parts) {
      map[p.type] = p.value;
    }
    return {
      dateTime: `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}:${map.second} WIB`,
      time: `${map.hour}:${map.minute}:${map.second} WIB`,
    };
  } catch {
    const iso = date.toISOString().replace('T', ' ').slice(0, 19);
    return { dateTime: iso, time: iso.slice(11) };
  }
}

function createCollectorLogger(logFilePath) {
  const MAX_LOG_BYTES = 2 * 1024 * 1024;
  try {
    fs.mkdirSync(path.dirname(logFilePath), { recursive: true });
    if (fs.existsSync(logFilePath) && fs.statSync(logFilePath).size > MAX_LOG_BYTES) {
      const backupPath = `${logFilePath}.1`;
      try {
        if (fs.existsSync(backupPath)) fs.unlinkSync(backupPath);
        fs.renameSync(logFilePath, backupPath);
      } catch {
        // Abaikan bila rotasi terkunci
      }
    }
  } catch {
    // Tetap lanjut memakai console meski disk gagal dibuat
  }

  const write = (level, method, args) => {
    const msg = util.format(...args);
    const clk = formatWibClock(new Date());
    console[method](`[${clk.time}] ${msg}`);
    try {
      fs.appendFileSync(logFilePath, `[${clk.dateTime}] [${level}] ${msg}\n`, 'utf8');
    } catch {
      // Abaikan kegagalan tulis file agar collector tidak berhenti
    }
  };

  return {
    log: (...args) => write('INFO', 'log', args),
    warn: (...args) => write('WARN', 'warn', args),
    error: (...args) => write('ERROR', 'error', args),
  };
}

async function main() {
  const outputDir = path.join(projectDir, 'output');
  const logFilePath = path.join(outputDir, 'collector.log');
  const failedQueueDir = path.join(outputDir, 'failed-sessions');
  const logger = createCollectorLogger(logFilePath);

  const cfg = loadCollectorConfig({ baseDir: projectDir });
  const summary = redactConfigSummary(cfg);

  logger.log('===============================================================');
  logger.log('Nitrogen Purity V1 — Collector Eksperimen TBD -> Google Sheets');
  logger.log('Mode isolasi penuh: 0% ubah firmware/backend, aktif hanya saat measurement.');
  logger.log('Konfigurasi ter-redaksi:', JSON.stringify(summary));
  logger.log(`File log aktif: ${logFilePath}`);
  logger.log('===============================================================');

  if (!cfg.appsScriptUrl || cfg.appsScriptUrl.includes('GANTI_DENGAN_DEPLOYMENT_ID_ANDA')) {
    logger.warn('[peringatan] APPS_SCRIPT_WEBAPP_URL belum diset di .env. Buat file .env dari .env.example lalu isi URL Web App Anda.');
  }

  const configReader = new DeviceConfigReader({
    sqlitePath: cfg.backendSqlitePath,
  });

  const appsScript = new AppsScriptClient({
    url: cfg.appsScriptUrl,
    secret: cfg.appsScriptSecret,
    timeoutMs: cfg.httpTimeoutMs,
    maxRetries: cfg.httpMaxRetries,
    logger,
  });

  const manager = new MeasurementSessionManager({
    appsScript,
    configReader,
    microBatchIntervalMs: cfg.microBatchIntervalMs,
    microBatchMaxSize: cfg.microBatchMaxSize,
    failedQueueDir,
    logger,
  });

  appsScript.checkHealth().then((health) => {
    if (health.ok) {
      logger.log(`[apps-script] Web App siap (HTTP ${health.status}, ${health.elapsedMs}ms, service=${health.service}).`);
    } else {
      logger.warn(`[apps-script] Health-check gagal: ${health.error}`);
    }
  });

  const hwTopicPart = cfg.hardwareId || '+';
  const topics = [
    `${cfg.mqttNamespace}/${hwTopicPart}/command`,
    `${cfg.mqttNamespace}/${hwTopicPart}/response`,
    `${cfg.mqttNamespace}/${hwTopicPart}/event`,
  ];

  const mqtt = new MinimalMqttClient({
    host: cfg.mqttHost,
    port: cfg.mqttPort,
    username: cfg.mqttUsername,
    password: cfg.mqttPassword,
    tls: cfg.mqttTls,
    caFile: cfg.mqttCaFile,
    clientId: cfg.mqttClientId,
  });

  mqtt.on('connected', () => {
    logger.log(`[mqtt] Terhubung ke broker ${cfg.mqttHost}:${cfg.mqttPort}. Subscribe pasif: ${topics.join(', ')}`);
    mqtt.subscribe(topics, 1);
    manager.retryFailedQueue().catch((err) => {
      logger.warn(`[collector] Gagal memeriksa antrean lokal: ${err.message}`);
    });
  });

  mqtt.on('disconnected', () => {
    logger.warn('[mqtt] Koneksi terputus, mencoba hubung ulang otomatis...');
  });

  mqtt.on('error', (err) => {
    logger.error(`[mqtt] Error transport: ${err.message}`);
  });

  mqtt.on('message', (topic, payloadText) => {
    manager.handleMqttMessage(topic, payloadText);
  });

  mqtt.connect();

  const startupRetryTimer = setTimeout(() => {
    manager.retryFailedQueue().catch((err) => {
      logger.warn(`[collector] Gagal retry startup antrean lokal: ${err.message}`);
    });
  }, 5000);
  startupRetryTimer.unref?.();

  const retryInterval = setInterval(() => {
    manager.retryFailedQueue().catch((err) => {
      logger.warn(`[collector] Gagal retry berkala antrean lokal: ${err.message}`);
    });
  }, 60000);
  retryInterval.unref?.();

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearTimeout(startupRetryTimer);
    clearInterval(retryInterval);
    logger.log(`[collector] Menerima ${signal}, mem-flush sisa buffer...`);
    mqtt.end();
    await manager.flushAll();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error(`[fatal] ${err.message}`);
  process.exit(1);
});

