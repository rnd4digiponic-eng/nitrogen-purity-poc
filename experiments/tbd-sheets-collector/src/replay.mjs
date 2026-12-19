import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppsScriptClient } from './apps-script-client.mjs';
import { DeviceConfigReader } from './device-config-reader.mjs';
import { loadCollectorConfig, redactConfigSummary } from './env-loader.mjs';
import { MeasurementSessionManager } from './measurement-session.mjs';
import {
  DEFAULT_TBD_PRESETS,
  evaluateStabilityWindow,
  runMatrixEvaluation,
  scanNoiseFloor,
} from './stability-engine.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectDir = path.resolve(__dirname, '..');

function buildMqttSequence(fixture) {
  const hw = fixture.hardware_id;
  const ns = 'nitropurity';
  const id = fixture.measurement_id;
  const bootId = fixture.boot_id;
  const cfg = fixture.config;
  const baseMs = Number(fixture.base_uptime_ms);
  const startIso = '2026-12-05T03:00:00.000Z';

  const events = [];
  // 1. config.read completed (mensimulasikan sinkronisasi config aktif)
  events.push({
    topic: `${ns}/${hw}/response`,
    payload: {
      message_id: '10000000-0000-4000-8000-000000000009',
      name: 'config.read',
      status: 'completed',
      occurred_at: startIso,
      time_valid: true,
      uptime_ms: baseMs - 2000,
      boot_id: bootId,
      data: {
        config_revision: 8,
        stability: {
          window_samples: cfg.window_samples,
          min_stable_duration_ms: cfg.min_stable_duration_ms,
          max_range_percent: cfg.max_range_percent,
          max_stddev_percent: cfg.max_stddev_percent,
          max_abs_slope_percent_per_s: cfg.max_abs_slope_percent_per_s,
        },
        calibration: { factor: cfg.calibration_factor },
        measurement: { other_gases_percent: cfg.other_gases_percent },
      },
      error: null,
    },
  });

  // 2. command measurement.start (saat tombol "Mulai pengukuran" ditekan di Dashboard)
  events.push({
    topic: `${ns}/${hw}/command`,
    payload: {
      message_id: id,
      name: 'measurement.start',
      issued_at: startIso,
      expires_at: '2026-12-05T03:01:00.000Z',
      data: {
        trigger: 'dashboard',
        timeout_ms: cfg.timeout_s * 1000,
        emit_samples: true,
        sample_interval_ms: 1000,
      },
    },
  });

  // 3. response accepted
  events.push({
    topic: `${ns}/${hw}/response`,
    payload: {
      message_id: id,
      name: 'measurement.start',
      status: 'accepted',
      occurred_at: startIso,
      time_valid: true,
      uptime_ms: baseMs,
      boot_id: bootId,
      data: {
        measurement_id: id,
        fsm: 'measurement_precheck',
        timeout_ms: cfg.timeout_s * 1000,
        started_uptime_ms: baseMs,
        solenoid_open: false,
        sample_count: 0,
      },
      error: null,
    },
  });

  // 4. event measurement.sample (1..45; sample ke-46 terjadi tepat saat lock & close)
  const emittedCount = Number(fixture.emitted_event_count_before_close ?? 45);
  for (let i = 0; i < emittedCount; i++) {
    const o2Raw = fixture.raw_sequence[i];
    const o2Cal = Number((o2Raw * cfg.calibration_factor).toFixed(6));
    events.push({
      topic: `${ns}/${hw}/event`,
      payload: {
        message_id: `20000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
        name: 'measurement.sample',
        occurred_at: new Date(Date.parse(startIso) + (i + 1) * 1000).toISOString(),
        time_valid: true,
        uptime_ms: baseMs + (i + 1) * 1000,
        boot_id: bootId,
        sequence: i + 10,
        connection_seq: 1,
        data: {
          measurement_id: id,
          sample_index: i + 1,
          oxygen_raw_percent: o2Raw,
          oxygen_calibrated_percent: o2Cal,
          pp_o2_mbar: Number((o2Cal * 9.7).toFixed(2)),
          pressure_mbar: 972.4,
          temperature_celsius: 30.2,
          stable_now: false,
        },
      },
    });
  }

  // 5. response completed (di uptime saat sampel ke-29)
  const comp = fixture.completed_summary;
  events.push({
    topic: `${ns}/${hw}/response`,
    payload: {
      message_id: id,
      name: 'measurement.start',
      status: 'completed',
      occurred_at: new Date(Date.parse(startIso) + comp.sample_count * 1000).toISOString(),
      time_valid: true,
      uptime_ms: baseMs + comp.sample_count * 1000 + 15,
      boot_id: bootId,
      data: {
        measurement_id: id,
        started_at: startIso,
        completed_at: new Date(Date.parse(startIso) + comp.sample_count * 1000).toISOString(),
        duration_ms: comp.sample_count * 1000,
        oxygen_raw_percent: comp.oxygen_raw_percent,
        calibration_factor: comp.calibration_factor,
        oxygen_calibrated_percent: comp.oxygen_calibrated_percent,
        other_gases_percent: comp.other_gases_percent,
        nitrogen_percent_calculated: comp.nitrogen_percent_calculated,
        pp_o2_mbar: comp.pp_o2_mbar,
        pressure_mbar: comp.pressure_mbar,
        temperature_celsius: comp.temperature_celsius,
        sample_count: comp.sample_count,
        window_range_percent: comp.window_range_percent,
        window_stddev_percent: comp.window_stddev_percent,
        window_slope_percent_per_s: comp.window_slope_percent_per_s,
        quality: 'stable',
        solenoid_open: false,
      },
      error: null,
    },
  });

  return events;
}

async function runReplay() {
  const sendLive = process.argv.includes('--send-live');
  const dryRun = !sendLive;
  const fixturePath = path.resolve(projectDir, 'fixtures/sample-measurement-purge.json');
  const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  const cfg = loadCollectorConfig({ baseDir: projectDir });

  console.log('===============================================================');
  console.log(`Nitrogen Purity V1 — Replay Uji (${dryRun ? 'DRY-RUN LOKAL' : 'SEND LIVE KE GOOGLE SHEETS'})`);
  console.log('Konfigurasi ter-redaksi:', JSON.stringify(redactConfigSummary(cfg)));
  console.log('===============================================================');

  const appsScript = new AppsScriptClient({
    url: cfg.appsScriptUrl,
    secret: cfg.appsScriptSecret,
    timeoutMs: cfg.httpTimeoutMs,
    maxRetries: cfg.httpMaxRetries,
    dryRun,
  });

  const configReader = new DeviceConfigReader({ sqlitePath: '' });
  const manager = new MeasurementSessionManager({
    appsScript,
    configReader,
    microBatchIntervalMs: 60000,
    microBatchMaxSize: 10,
  });

  const messages = buildMqttSequence(fixture);
  for (const msg of messages) {
    manager.handleMqttMessage(msg.topic, JSON.stringify(msg.payload));
  }
  await manager.flushAll();
  // Pastikan seluruh antrean async session selesai
  for (const session of manager.sessions.values()) {
    await session.chain;
  }

  // Evaluasi Matriks_TBD & Noise Floor menggunakan rekaman penuh 60 sampel
  const samplesFull = fixture.raw_sequence.map((r, i) => ({
    idx: i + 1,
    t_s: i,
    o2_raw: r,
  }));
  const simResult = evaluateStabilityWindow(samplesFull, fixture.config);
  const recordings = [
    { name: 'Run_01_Purge_k1.04', ...fixture.config, samples: samplesFull },
  ];
  const matrix = runMatrixEvaluation(recordings, DEFAULT_TBD_PRESETS);
  const noiseFloor = scanNoiseFloor(recordings, 25);

  console.log('\n--- RINGKASAN LIFECYCLE COLLECTOR ---');
  console.log('Sesi selesai:', JSON.stringify(manager.completedSessions, null, 2));
  if (dryRun) {
    console.log(`Total HTTP POST tersimulasi ke Apps Script: ${appsScript.dryRunLog.length} panggilan`);
    appsScript.dryRunLog.forEach((entry, i) => {
      const extra = entry.action === 'append_samples'
        ? `(${entry.payload.samples.length} baris, idx ${entry.payload.samples[0].idx}..${entry.payload.samples[entry.payload.samples.length - 1].idx})`
        : entry.action === 'finalize_sheet'
          ? `(closing_sample=${Boolean(entry.payload.closing_sample)}, esp32_status=${entry.payload.esp32_result?.status})`
          : `(N=${entry.payload.config.window_samples}, k=${entry.payload.config.calibration_factor})`;
      console.log(`  ${i + 1}. action=${entry.action} ${extra}`);
    });
  }

  console.log('\n--- HASIL SIMULASI MATRIKS_TBD (P0–P6) ---');
  console.table(
    matrix.map((m) => ({
      Kode: m.code,
      N: m.window_samples,
      MinStab_ms: m.min_stable_duration_ms,
      MaxR: m.max_range_percent,
      MaxSD: m.max_stddev_percent,
      MaxSlope: m.max_abs_slope_percent_per_s,
      'Lock%': m.lock_success_pct.toFixed(0) + '%',
      'Waktu(s)': m.avg_lock_s !== null ? m.avg_lock_s.toFixed(1) : '-',
      GasN2: m.est_gas_n2,
      '|N2 Lock − Tunak|%': m.avg_bias_n2 !== null ? m.avg_bias_n2.toFixed(4) : '-',
      Reset: m.avg_reset_timer,
      Penghambat: m.dominant_blocker,
      Keputusan: m.verdict,
    }))
  );

  console.log('\n--- NOISE FLOOR TUNAK (25 SAMPEL AKHIR) ---');
  console.table({
    'win_range (%)': noiseFloor.win_range,
    'win_stddev (%)': noiseFloor.win_stddev,
    'win_abs_slope (%/s)': noiseFloor.win_abs_slope,
  });

  if (dryRun) {
    const outDir = path.resolve(projectDir, 'output');
    fs.mkdirSync(outDir, { recursive: true });
    const reportPath = path.join(outDir, 'dry-run-report.json');
    fs.writeFileSync(
      reportPath,
      JSON.stringify(
        {
          generated_at: new Date().toISOString(),
          completed_sessions: manager.completedSessions,
          lock_simulation: {
            locked: simResult.locked,
            lockInfo: simResult.lockInfo,
            resetCount: simResult.resetCount,
            n2Ref: simResult.n2Ref,
            deltaN2: simResult.deltaN2,
          },
          matrix,
          noise_floor: noiseFloor,
          apps_script_calls: appsScript.dryRunLog,
        },
        null,
        2
      ) + '\n',
      'utf8'
    );
    console.log(`\nLaporan dry-run tersimpan (gitignored): ${reportPath}`);
  }
}

runReplay().catch((err) => {
  console.error(`[replay error] ${err.message}`);
  process.exit(1);
});

