import fs from 'node:fs';
import path from 'node:path';

export function parseEnvContent(text) {
  const result = {};
  const lines = String(text || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      const hashIdx = value.indexOf(' #');
      if (hashIdx >= 0) value = value.slice(0, hashIdx).trim();
    }
    result[key] = value;
  }
  return result;
}

export function loadEnvFile(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return {};
    return parseEnvContent(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return {};
  }
}

export function redactUrl(rawUrl) {
  if (!rawUrl) return '(kosong)';
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.protocol}//${parsed.host}/...`;
  } catch {
    return '(URL ter-redaksi)';
  }
}

export function loadCollectorConfig(options = {}) {
  const baseDir = options.baseDir ?? process.cwd();
  const processEnv = options.processEnv ?? process.env;
  const localEnvPath = path.resolve(baseDir, options.envPath ?? '.env');
  const localEnv = loadEnvFile(localEnvPath);

  const get = (key, fallback = '') => {
    if (processEnv[key] !== undefined && processEnv[key] !== '') return processEnv[key];
    if (localEnv[key] !== undefined && localEnv[key] !== '') return localEnv[key];
    return fallback;
  };

  const inheritBackend = get('INHERIT_BACKEND_MQTT_ENV', 'true').toLowerCase() !== 'false';
  const backendEnvPath = path.resolve(baseDir, get('BACKEND_ENV_PATH', '../../backend/.env'));
  const backendEnv = inheritBackend ? loadEnvFile(backendEnvPath) : {};

  const getMqtt = (key, fallback = '') => {
    const direct = get(key, '');
    if (direct !== '') return direct;
    if (backendEnv[key] !== undefined && backendEnv[key] !== '') return backendEnv[key];
    return fallback;
  };

  const hardwareIdRaw = get('DEVICE_HARDWARE_ID', '') || (inheritBackend ? backendEnv.LOCAL_DEVICE_HARDWARE_ID || '' : '');
  const hardwareId = hardwareIdRaw.trim().toLowerCase();
  if (hardwareId && !/^[0-9a-f]{12}$/.test(hardwareId)) {
    throw new Error(`DEVICE_HARDWARE_ID tidak valid (${hardwareId}): harus 12 karakter hex lowercase.`);
  }

  const sqliteRaw = get('BACKEND_SQLITE_PATH', '../../backend/database/nitropurity.sqlite.local');
  const caFileRaw = getMqtt('MQTT_CA_FILE', '');

  return {
    appsScriptUrl: get('APPS_SCRIPT_WEBAPP_URL', ''),
    appsScriptSecret: get('APPS_SCRIPT_SECRET', ''),
    mqttHost: getMqtt('MQTT_HOST', '127.0.0.1'),
    mqttPort: Number(getMqtt('MQTT_PORT', '1883')) || 1883,
    mqttUsername: getMqtt('MQTT_USERNAME', ''),
    mqttPassword: getMqtt('MQTT_PASSWORD', ''),
    mqttTls: getMqtt('MQTT_TLS', 'false').toLowerCase() === 'true',
    mqttCaFile: caFileRaw ? path.resolve(path.dirname(backendEnvPath), caFileRaw) : '',
    mqttNamespace: getMqtt('MQTT_NAMESPACE', 'nitropurity'),
    mqttClientId: get('MQTT_CLIENT_ID', `nitropurity-exp-sheets-${process.pid}`),
    hardwareId,
    backendSqlitePath: path.resolve(baseDir, sqliteRaw),
    microBatchIntervalMs: Math.max(500, Number(get('MICRO_BATCH_INTERVAL_MS', '5000')) || 5000),
    microBatchMaxSize: Math.max(1, Number(get('MICRO_BATCH_MAX_SIZE', '15')) || 15),
    httpTimeoutMs: Math.max(2000, Number(get('HTTP_TIMEOUT_MS', '60000')) || 60000),
    httpMaxRetries: Math.max(1, Number(get('HTTP_MAX_RETRIES', '4')) || 4),
    localEnvExists: fs.existsSync(localEnvPath),
    backendEnvInherited: inheritBackend && Object.keys(backendEnv).length > 0,
  };
}

export function redactConfigSummary(cfg) {
  return {
    mqtt_host: cfg.mqttHost,
    mqtt_port: cfg.mqttPort,
    mqtt_tls: cfg.mqttTls,
    mqtt_auth: cfg.mqttUsername ? 'configured' : 'anonymous',
    mqtt_namespace: cfg.mqttNamespace,
    hardware_filter: cfg.hardwareId || '+ (semua device)',
    apps_script_url: redactUrl(cfg.appsScriptUrl),
    apps_script_secret: cfg.appsScriptSecret ? 'configured' : 'disabled',
    sqlite_available: fs.existsSync(cfg.backendSqlitePath),
    micro_batch_interval_ms: cfg.microBatchIntervalMs,
    micro_batch_max_size: cfg.microBatchMaxSize,
  };
}
