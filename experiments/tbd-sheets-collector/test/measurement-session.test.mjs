import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { AppsScriptClient } from '../src/apps-script-client.mjs';
import { DeviceConfigReader } from '../src/device-config-reader.mjs';
import { MeasurementSessionManager } from '../src/measurement-session.mjs';
import { evaluateStabilityWindow } from '../src/stability-engine.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(__dirname, '../fixtures/sample-measurement-purge.json');
const purgeFixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));

test('Isolasi mutlak saat idle: event non-measurement diabaikan (0 panggilan ke Apps Script)', async () => {
  const appsScript = new AppsScriptClient({ dryRun: true });
  const manager = new MeasurementSessionManager({ appsScript });
  const hw = 'fcb46756d408';

  const ignoredEvents = [
    { name: 'device.connection', data: { status: 'online', reason: 'mqtt_connected' } },
    { name: 'device.booted', data: { reset_reason: 'power_on' } },
    { name: 'wifi.connected', data: { slot: 'primary' } },
    { name: 'fsm.changed', data: { from: 'booting', to: 'idle' } },
    { name: 'sensor.stream.sample', data: { stream_id: '10000000-0000-4000-8000-000000000007', sample_index: 1, oxygen_raw_percent: 20.9 } },
    { name: 'alarm.raised', data: { alarm_id: '30000000-0000-4000-8000-000000000001', code: 'PRESSURE_WARNING' } },
  ];

  for (const ev of ignoredEvents) {
    manager.handleMqttMessage(`nitropurity/${hw}/event`, JSON.stringify(ev));
  }
  await manager.flushAll();

  assert.equal(appsScript.dryRunLog.length, 0);
});

test('Siklus measurement penuh: deduplikasi retry, urutan idx 1..28, rekonstruksi sampel penutup ke-29, dan finalize_sheet', async () => {
  const appsScript = new AppsScriptClient({ dryRun: true });
  const configReader = new DeviceConfigReader({ sqlitePath: '' });
  const manager = new MeasurementSessionManager({
    appsScript,
    configReader,
    microBatchIntervalMs: 60000,
    microBatchMaxSize: 10,
  });

  const hw = purgeFixture.hardware_id;
  const id = purgeFixture.measurement_id;

  // Tangkap config aktif via MQTT response config.read
  manager.handleMqttMessage(`nitropurity/${hw}/response`, JSON.stringify({
    message_id: '10000000-0000-4000-8000-000000000001',
    name: 'config.read',
    status: 'completed',
    data: {
      config_revision: 12,
      stability: purgeFixture.config,
      calibration: { factor: purgeFixture.config.calibration_factor },
      measurement: { other_gases_percent: purgeFixture.config.other_gases_percent },
    },
  }));

  manager.handleMqttMessage(`nitropurity/${hw}/command`, JSON.stringify({
    message_id: id,
    name: 'measurement.start',
    data: { trigger: 'dashboard', timeout_ms: 120000, emit_samples: true, sample_interval_ms: 1000 },
  }));

  manager.handleMqttMessage(`nitropurity/${hw}/response`, JSON.stringify({
    message_id: id,
    name: 'measurement.start',
    status: 'accepted',
    uptime_ms: 900000,
    data: { measurement_id: id, fsm: 'measurement_precheck', timeout_ms: 120000, started_uptime_ms: 900000 },
  }));

  const emitted = purgeFixture.emitted_event_count_before_close;
  for (let i = 0; i < emitted; i++) {
    const sampleMsg = JSON.stringify({
      message_id: `20000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      name: 'measurement.sample',
      uptime_ms: 901000 + i * 1000,
      data: {
        measurement_id: id,
        sample_index: i + 1,
        oxygen_raw_percent: purgeFixture.raw_sequence[i],
        oxygen_calibrated_percent: purgeFixture.raw_sequence[i] * 1.04,
        pressure_mbar: 972.4,
      },
    });
    manager.handleMqttMessage(`nitropurity/${hw}/event`, sampleMsg);
    if (i === 5) {
      // Simulasikan MQTT duplicate delivery pada sample_index=6 -> harus dideduplikasi
      manager.handleMqttMessage(`nitropurity/${hw}/event`, sampleMsg);
    }
  }

  manager.handleMqttMessage(`nitropurity/${hw}/response`, JSON.stringify({
    message_id: id,
    name: 'measurement.start',
    status: 'completed',
    uptime_ms: 900000 + purgeFixture.completed_summary.sample_count * 1000 + 10,
    data: {
      measurement_id: id,
      ...purgeFixture.completed_summary,
    },
    error: null,
  }));

  await manager.flushAll();
  for (const s of manager.sessions.values()) await s.chain;

  assert.equal(manager.completedSessions.length, 1);
  assert.equal(manager.completedSessions[0].sampleCount, 46);
  assert.equal(manager.completedSessions[0].closingSampleReconstructed, true);

  const initCall = appsScript.dryRunLog.find((x) => x.action === 'init_sheet');
  assert.ok(initCall);
  assert.equal(initCall.payload.config.calibration_factor, 1.04);

  const appendCalls = appsScript.dryRunLog.filter((x) => x.action === 'append_samples');
  const allAppended = appendCalls.flatMap((c) => c.payload.samples);
  assert.equal(allAppended.length, emitted);
  assert.deepEqual(allAppended.map((s) => s.idx), Array.from({ length: emitted }, (_, i) => i + 1));

  const finalizeCall = appsScript.dryRunLog.find((x) => x.action === 'finalize_sheet');
  assert.ok(finalizeCall);
  assert.equal(finalizeCall.payload.closing_sample.idx, 46);
  assert.ok(Math.abs(finalizeCall.payload.closing_sample.o2_raw - purgeFixture.raw_sequence[emitted]) < 1e-4);
  assert.equal(finalizeCall.payload.esp32_result.status, 'completed');
});

test('Sesi measurement berakhir failed (timeout/pressure trip) tetap melakukan flush dan finalize_sheet', async () => {
  const appsScript = new AppsScriptClient({ dryRun: true });
  const manager = new MeasurementSessionManager({
    appsScript,
    microBatchIntervalMs: 60000,
    microBatchMaxSize: 10,
  });
  const hw = 'fcb46756d408';
  const id = '10000000-0000-4000-8000-000000000088';

  manager.handleMqttMessage(`nitropurity/${hw}/response`, JSON.stringify({
    message_id: id,
    name: 'measurement.start',
    status: 'accepted',
    uptime_ms: 100000,
    data: { measurement_id: id, timeout_ms: 30000, started_uptime_ms: 100000 },
  }));

  for (let i = 0; i < 4; i++) {
    manager.handleMqttMessage(`nitropurity/${hw}/event`, JSON.stringify({
      name: 'measurement.sample',
      uptime_ms: 101000 + i * 1000,
      data: { measurement_id: id, sample_index: i + 1, oxygen_raw_percent: 18.5 - i, pressure_mbar: 980 },
    }));
  }

  manager.handleMqttMessage(`nitropurity/${hw}/response`, JSON.stringify({
    message_id: id,
    name: 'measurement.start',
    status: 'failed',
    uptime_ms: 130000,
    data: { measurement_id: id, sample_count: 4 },
    error: { code: 'MEASUREMENT_STABILITY_TIMEOUT', message: 'Timeout tercapai sebelum stabil.' },
  }));

  await manager.flushAll();
  for (const s of manager.sessions.values()) await s.chain;

  assert.equal(manager.completedSessions.length, 1);
  assert.equal(manager.completedSessions[0].status, 'failed');
  assert.equal(manager.completedSessions[0].closingSampleReconstructed, false);

  const finalize = appsScript.dryRunLog.find((x) => x.action === 'finalize_sheet');
  assert.equal(finalize.payload.esp32_result.error_code, 'MEASUREMENT_STABILITY_TIMEOUT');
});

test('AppsScriptClient mengulang request jika terjadi error sementara dan berhasil pada percobaan berikutnya', async () => {
  let calls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    calls++;
    if (calls === 1) {
      throw new Error('ECONNRESET simulasi');
    }
    return new Response(JSON.stringify({ ok: true, action: 'init_sheet', sheet_name: 'Uji_Retry_01' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  try {
    const client = new AppsScriptClient({
      url: 'https://script.google.com/macros/s/fake-id/exec',
      maxRetries: 3,
      timeoutMs: 3000,
      retryBaseDelayMs: 20,
      logger: { warn: () => {}, log: () => {}, error: () => {} },
    });
    const res = await client.postAction('init_sheet', { measurement_id: 'abc' });
    assert.equal(res.ok, true);
    assert.equal(res.sheet_name, 'Uji_Retry_01');
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Regresi throttle 1000ms (489d312fa224): lompatan sample_index 14/9 & jitter cadence tetap menghasilkan LOCK 100% sesuai ESP32', async () => {
  const scenarios = [
    { label: 'skip_14_jitter_75ms', skippedIdx: 14, lastDtMs: 18000, completedDtMs: 18934, mid: '61e2c116-0837-4bfa-9c1e-b553a25b8790' },
    { label: 'skip_9_jitter_152ms', skippedIdx: 9, lastDtMs: 17996, completedDtMs: 18847, mid: '534e3fb0-cf6a-401f-8002-e8114b459444' },
  ];

  for (const sc of scenarios) {
    const appsScript = new AppsScriptClient({ dryRun: true });
    const configReader = new DeviceConfigReader({ sqlitePath: '' });
    const manager = new MeasurementSessionManager({ appsScript, configReader, microBatchIntervalMs: 60000, microBatchMaxSize: 25 });
    const hw = '489d312fa224';

    manager.handleMqttMessage(`nitropurity/${hw}/response`, JSON.stringify({
      message_id: '10000000-0000-4000-8000-000000000099',
      name: 'config.read',
      status: 'completed',
      data: {
        config_revision: 2,
        stability: { window_samples: 10, min_stable_duration_ms: 10000, max_range_percent: 0.05, max_stddev_percent: 0.02, max_abs_slope_percent_per_s: 0.005 },
        calibration: { factor: 1.088877 },
        measurement: { other_gases_percent: 0 },
      },
    }));

    manager.handleMqttMessage(`nitropurity/${hw}/response`, JSON.stringify({
      message_id: sc.mid,
      name: 'measurement.start',
      status: 'accepted',
      uptime_ms: 1000070,
      data: { measurement_id: sc.mid, timeout_ms: 120000, started_uptime_ms: 1000000 },
    }));

    const baseUptime = 1001000;
    for (let idx = 1; idx <= 20; idx++) {
      if (idx === sc.skippedIdx) continue;
      const dt = idx === 20 ? sc.lastDtMs : (idx - 1) * 1000 - (idx > sc.skippedIdx ? 1000 : 0);
      manager.handleMqttMessage(`nitropurity/${hw}/event`, JSON.stringify({
        message_id: `20000000-0000-4000-8000-${String(idx).padStart(12, '0')}`,
        name: 'measurement.sample',
        uptime_ms: baseUptime + Math.max(0, dt),
        data: { measurement_id: sc.mid, sample_index: idx, oxygen_raw_percent: 19, pressure_mbar: 960 },
      }));
    }

    manager.handleMqttMessage(`nitropurity/${hw}/response`, JSON.stringify({
      message_id: sc.mid,
      name: 'measurement.start',
      status: 'completed',
      uptime_ms: baseUptime + sc.completedDtMs,
      data: {
        measurement_id: sc.mid,
        sample_count: 21,
        oxygen_raw_percent: 19,
        calibration_factor: 1.088877,
        other_gases_percent: 0,
        nitrogen_percent_calculated: 79.31134,
        oxygen_calibrated_percent: 20.68866,
      },
      error: null,
    }));

    await manager.flushAll();
    for (const s of manager.sessions.values()) await s.chain;

    assert.equal(manager.completedSessions.length, 1, sc.label);
    assert.equal(manager.completedSessions[0].sampleCount, 21, sc.label);
    assert.equal(manager.completedSessions[0].interpolatedCount, 1, sc.label);
    assert.equal(manager.completedSessions[0].closingSampleReconstructed, true, sc.label);

    const appended = appsScript.dryRunLog.filter((x) => x.action === 'append_samples').flatMap((x) => x.payload.samples);
    const finalize = appsScript.dryRunLog.find((x) => x.action === 'finalize_sheet');
    const allRows = [...appended, finalize.payload.closing_sample];
    assert.equal(allRows.length, 21, sc.label);
    assert.deepEqual(allRows.map((r) => r.idx), Array.from({ length: 21 }, (_, i) => i + 1), sc.label);

    const evalRes = evaluateStabilityWindow(allRows, {
      window_samples: 10,
      min_stable_duration_ms: 10000,
      max_range_percent: 0.05,
      max_stddev_percent: 0.02,
      max_abs_slope_percent_per_s: 0.005,
      calibration_factor: 1.088877,
      other_gases_percent: 0,
    });
    assert.equal(evalRes.locked, true, `${sc.label} harus LOCK di Sheets`);
    assert.ok(Math.abs(evalRes.lockInfo.n2Lock - 79.31134) < 0.001, sc.label);
  }
});

test('Durability: jika batch append_samples gagal, finalize_sheet mengirim recovery_samples penuh agar 0 data hilang', async () => {
  const calls = [];
  const resilientClient = {
    async postAction(action, body) {
      calls.push({ action, body });
      if (action === 'init_sheet') {
        return { ok: true, action, sheet_name: 'Uji_Durability_01' };
      }
      if (action === 'append_samples') {
        throw new Error('Simulasi gangguan jaringan batch sementara');
      }
      return { ok: true, action, sheet_name: 'Uji_Durability_01', total_samples: 21 };
    },
  };
  const manager = new MeasurementSessionManager({
    appsScript: resilientClient,
    microBatchIntervalMs: 60000,
    microBatchMaxSize: 50,
    logger: { warn: () => {}, log: () => {}, error: () => {} },
  });

  const hw = '489d312fa224';
  const mid = '55555555-0000-4000-8000-000000000001';
  manager.handleMqttMessage(`nitropurity/${hw}/response`, JSON.stringify({
    message_id: mid,
    name: 'measurement.start',
    status: 'accepted',
    uptime_ms: 50000,
    data: { measurement_id: mid, timeout_ms: 60000, started_uptime_ms: 50000 },
  }));
  for (let idx = 1; idx <= 20; idx++) {
    manager.handleMqttMessage(`nitropurity/${hw}/event`, JSON.stringify({
      message_id: `66666666-0000-4000-8000-${String(idx).padStart(12, '0')}`,
      name: 'measurement.sample',
      uptime_ms: 51000 + (idx - 1) * 1000,
      data: { measurement_id: mid, sample_index: idx, oxygen_raw_percent: 19.0, pressure_mbar: 960 },
    }));
  }
  manager.handleMqttMessage(`nitropurity/${hw}/response`, JSON.stringify({
    message_id: mid,
    name: 'measurement.start',
    status: 'completed',
    uptime_ms: 71020,
    data: { measurement_id: mid, sample_count: 21, oxygen_raw_percent: 19.0, nitrogen_percent_calculated: 81.0 },
    error: null,
  }));

  await manager.flushAll();
  for (const s of manager.sessions.values()) await s.chain;

  const finalizeCall = calls.find((c) => c.action === 'finalize_sheet');
  assert.ok(finalizeCall);
  assert.ok(Array.isArray(finalizeCall.body.recovery_samples));
  assert.equal(finalizeCall.body.recovery_samples.length, 21);
});

test('AppsScriptClient: retry pada LOCK_BUSY, stop langsung pada error non-retryable, dan ekstrak pesan HTML', async () => {
  const origFetch = globalThis.fetch;
  try {
    // 1. LOCK_BUSY harus diulang lalu sukses
    let lockCalls = 0;
    globalThis.fetch = async () => {
      lockCalls++;
      if (lockCalls === 1) {
        return new Response(JSON.stringify({ ok: false, error: 'LOCK_BUSY', retryable: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, sheet_name: 'Uji_After_Lock' }), { status: 200 });
    };
    const c1 = new AppsScriptClient({
      url: 'https://script.google.com/macros/s/fake/exec',
      maxRetries: 3,
      retryBaseDelayMs: 10,
      logger: { warn: () => {}, log: () => {}, error: () => {} },
    });
    const r1 = await c1.postAction('init_sheet', {});
    assert.equal(r1.sheet_name, 'Uji_After_Lock');
    assert.equal(lockCalls, 2);

    // 2. UNAUTHORIZED_SECRET (retryable: false) tidak boleh diulang
    let authCalls = 0;
    globalThis.fetch = async () => {
      authCalls++;
      return new Response(JSON.stringify({ ok: false, error: 'UNAUTHORIZED_SECRET', retryable: false }), { status: 200 });
    };
    const c2 = new AppsScriptClient({
      url: 'https://script.google.com/macros/s/fake/exec',
      maxRetries: 4,
      retryBaseDelayMs: 10,
      logger: { warn: () => {}, log: () => {}, error: () => {} },
    });
    await assert.rejects(() => c2.postAction('init_sheet', {}), /UNAUTHORIZED_SECRET/);
    assert.equal(authCalls, 1);

    // 3. HTML error harus menampilkan judul/potongan detail
    globalThis.fetch = async () => new Response('<html><head><title>Script Timeout</title></head><body>Busy</body></html>', { status: 200 });
    const c3 = new AppsScriptClient({
      url: 'https://script.google.com/macros/s/fake/exec',
      maxRetries: 1,
      retryBaseDelayMs: 10,
      logger: { warn: () => {}, log: () => {}, error: () => {} },
    });
    await assert.rejects(() => c3.postAction('init_sheet', {}), /Script Timeout/);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('MeasurementSessionManager menangkap temperature_celsius dan request_context untuk B7/D7', async () => {
  const appsScript = new AppsScriptClient({ dryRun: true });
  const manager = new MeasurementSessionManager({ appsScript, microBatchIntervalMs: 60000, microBatchMaxSize: 50 });
  const hw = '489d312fa224';
  const mid = '77777777-0000-4000-8000-000000000001';

  manager.handleMqttMessage(`nitropurity/${hw}/command`, JSON.stringify({
    message_id: mid,
    name: 'measurement.start',
    data: { trigger: 'dashboard', timeout_ms: 120000, emit_samples: true, request_context: 'POS_N2-2_COLD_F08_R01' },
  }));
  manager.handleMqttMessage(`nitropurity/${hw}/response`, JSON.stringify({
    message_id: mid,
    name: 'measurement.start',
    status: 'accepted',
    uptime_ms: 10000,
    data: { measurement_id: mid, timeout_ms: 120000 },
  }));
  manager.handleMqttMessage(`nitropurity/${hw}/event`, JSON.stringify({
    name: 'measurement.sample',
    uptime_ms: 11000,
    data: { measurement_id: mid, sample_index: 1, oxygen_raw_percent: 1.92, pressure_mbar: 970.5, temperature_celsius: 29.4 },
  }));
  manager.handleMqttMessage(`nitropurity/${hw}/response`, JSON.stringify({
    message_id: mid,
    name: 'measurement.start',
    status: 'completed',
    uptime_ms: 12000,
    data: { measurement_id: mid, sample_count: 1, oxygen_raw_percent: 1.92, nitrogen_percent_calculated: 98.08, pressure_mbar: 971.5, temperature_celsius: 29.6 },
  }));

  await manager.flushAll();
  for (const s of manager.sessions.values()) await s.chain;

  const initCall = appsScript.dryRunLog.find((x) => x.action === 'init_sheet');
  const finCall = appsScript.dryRunLog.find((x) => x.action === 'finalize_sheet');
  assert.equal(initCall.payload.scenario_tag, 'POS_N2-2_COLD_F08_R01');
  assert.equal(finCall.payload.scenario_tag, 'POS_N2-2_COLD_F08_R01');
  assert.match(finCall.payload.environment_note, /T_sensor=29\.5C/);
  assert.match(finCall.payload.environment_note, /P_avg=971\.0 mbar/);
});

test('Global queue serial: sesi 2 tidak menabrak finalize_sheet sesi 1 (anti-LOCK_BUSY beruntun)', async () => {
  const trace = [];
  let inFlight = 0;
  let maxConcurrency = 0;
  const serializedClient = {
    async postAction(action, body) {
      const sid = String(body.measurement_id || '').slice(-4);
      trace.push(`${sid}:${action}:start`);
      inFlight++;
      if (inFlight > maxConcurrency) maxConcurrency = inFlight;
      if (sid === '0001' && action === 'finalize_sheet') {
        await delay(50);
      } else {
        await delay(5);
      }
      inFlight--;
      trace.push(`${sid}:${action}:end`);
      return { ok: true, action, sheet_name: `Uji_${sid}`, total_samples: 1, charts_generated: 4 };
    },
  };

  const manager = new MeasurementSessionManager({
    appsScript: serializedClient,
    microBatchIntervalMs: 60000,
    microBatchMaxSize: 50,
    logger: { warn: () => {}, log: () => {}, error: () => {} },
  });
  const hw = '489d312fa224';
  const s1 = '11111111-0000-4000-8000-000000000001';
  const s2 = '22222222-0000-4000-8000-000000000002';

  manager.handleMqttMessage(`nitropurity/${hw}/response`, JSON.stringify({
    message_id: s1, name: 'measurement.start', status: 'accepted', uptime_ms: 1000,
    data: { measurement_id: s1, timeout_ms: 60000 },
  }));
  manager.handleMqttMessage(`nitropurity/${hw}/event`, JSON.stringify({
    name: 'measurement.sample', uptime_ms: 2000,
    data: { measurement_id: s1, sample_index: 1, oxygen_raw_percent: 2.0 },
  }));
  manager.handleMqttMessage(`nitropurity/${hw}/response`, JSON.stringify({
    message_id: s1, name: 'measurement.start', status: 'completed', uptime_ms: 3000,
    data: { measurement_id: s1, sample_count: 1, oxygen_raw_percent: 2.0, nitrogen_percent_calculated: 98.0 },
  }));

  // Sesi 2 langsung dimulai ketika Sesi 1 masih memproses finalize_sheet lambat (50ms)
  manager.handleMqttMessage(`nitropurity/${hw}/response`, JSON.stringify({
    message_id: s2, name: 'measurement.start', status: 'accepted', uptime_ms: 4000,
    data: { measurement_id: s2, timeout_ms: 60000 },
  }));
  manager.handleMqttMessage(`nitropurity/${hw}/event`, JSON.stringify({
    name: 'measurement.sample', uptime_ms: 5000,
    data: { measurement_id: s2, sample_index: 1, oxygen_raw_percent: 13.0 },
  }));
  manager.handleMqttMessage(`nitropurity/${hw}/response`, JSON.stringify({
    message_id: s2, name: 'measurement.start', status: 'completed', uptime_ms: 6000,
    data: { measurement_id: s2, sample_count: 1, oxygen_raw_percent: 13.0, nitrogen_percent_calculated: 87.0 },
  }));

  await manager.flushAll();
  assert.equal(maxConcurrency, 1);
  assert.equal(manager.completedSessions.length, 2);
  const idxS1End = trace.indexOf('0001:finalize_sheet:end');
  const idxS2Init = trace.indexOf('0002:init_sheet:start');
  assert.ok(idxS1End >= 0 && idxS2Init > idxS1End, `S2:init_sheet harus menunggu S1:finalize_sheet selesai. trace=${trace.join(' -> ')}`);
});

test('Skip append_samples redundan setelah error batch + kirim recovery_samples penuh via finalize_sheet', async () => {
  const actions = [];
  const client = {
    async postAction(action, body) {
      actions.push({ action, body });
      if (action === 'init_sheet') return { ok: true, action, sheet_name: 'Uji_Skip_01' };
      if (action === 'append_samples') throw new Error('Simulasi LOCK_BUSY batch 1');
      return { ok: true, action, sheet_name: 'Uji_Skip_01', total_samples: 4, charts_generated: 4 };
    },
  };
  const manager = new MeasurementSessionManager({
    appsScript: client,
    microBatchIntervalMs: 60000,
    microBatchMaxSize: 2,
    logger: { warn: () => {}, log: () => {}, error: () => {} },
  });
  const hw = '489d312fa224';
  const mid = '33333333-0000-4000-8000-000000000003';

  manager.handleMqttMessage(`nitropurity/${hw}/response`, JSON.stringify({
    message_id: mid, name: 'measurement.start', status: 'accepted', uptime_ms: 10000,
    data: { measurement_id: mid, timeout_ms: 60000 },
  }));
  for (let i = 1; i <= 3; i++) {
    manager.handleMqttMessage(`nitropurity/${hw}/event`, JSON.stringify({
      name: 'measurement.sample', uptime_ms: 10000 + i * 1000,
      data: { measurement_id: mid, sample_index: i, oxygen_raw_percent: 2.0 },
    }));
  }
  manager.handleMqttMessage(`nitropurity/${hw}/response`, JSON.stringify({
    message_id: mid, name: 'measurement.start', status: 'completed', uptime_ms: 14000,
    data: { measurement_id: mid, sample_count: 4, oxygen_raw_percent: 2.0, nitrogen_percent_calculated: 98.0 },
  }));

  await manager.flushAll();
  const appendCalls = actions.filter((a) => a.action === 'append_samples');
  assert.equal(appendCalls.length, 1, 'Batch akhir tidak boleh mengulang append_samples bila batch sebelumnya sudah error');
  const finCall = actions.find((a) => a.action === 'finalize_sheet');
  assert.ok(finCall);
  assert.equal(finCall.body.recovery_samples.length, 4);
  assert.equal(manager.completedSessions.length, 1);
});

test('Persistent spool & retryFailedQueue memulihkan sesi gagal finalize_sheet tanpa memory leak', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tbd-spool-'));
  try {
    let failFinalize = true;
    const sentPayloads = [];
    const flakyClient = {
      maxRetries: 2,
      async postAction(action, body) {
        if (action === 'init_sheet') return { ok: true, action, sheet_name: 'Uji_Spool_01' };
        if (action === 'finalize_sheet' && failFinalize) {
          throw new Error('Simulasi Google timeout sementara');
        }
        sentPayloads.push({ action, body });
        return { ok: true, action, sheet_name: body.sheet_name || 'Uji_Spool_01', total_samples: 3, charts_generated: 4 };
      },
    };
    const manager = new MeasurementSessionManager({
      appsScript: flakyClient,
      failedQueueDir: tmpDir,
      microBatchIntervalMs: 60000,
      microBatchMaxSize: 50,
      logger: { warn: () => {}, log: () => {}, error: () => {} },
    });

    const hw = '489d312fa224';
    const mid = '44444444-0000-4000-8000-000000000004';
    manager.handleMqttMessage(`nitropurity/${hw}/response`, JSON.stringify({
      message_id: mid, name: 'measurement.start', status: 'accepted', uptime_ms: 20000,
      data: { measurement_id: mid, timeout_ms: 60000 },
    }));
    for (let i = 1; i <= 2; i++) {
      manager.handleMqttMessage(`nitropurity/${hw}/event`, JSON.stringify({
        name: 'measurement.sample', uptime_ms: 20000 + i * 1000,
        data: { measurement_id: mid, sample_index: i, oxygen_raw_percent: 2.0 },
      }));
    }
    manager.handleMqttMessage(`nitropurity/${hw}/response`, JSON.stringify({
      message_id: mid, name: 'measurement.start', status: 'completed', uptime_ms: 23000,
      data: { measurement_id: mid, sample_count: 3, oxygen_raw_percent: 2.0, nitrogen_percent_calculated: 98.0 },
    }));

    await manager.flushAll();
    assert.equal(manager.sessions.size, 0, 'Sesi harus dihapus dari memory setelah dipersist ke spool');
    assert.equal(manager.completedSessions.length, 0);
    const spoolFiles = fs.readdirSync(tmpDir).filter((f) => f.endsWith('.json'));
    assert.equal(spoolFiles.length, 1);

    // Server pulih -> retryFailedQueue mengirim ulang payload dengan recovery_samples lengkap dan menghapus file spool
    failFinalize = false;
    const retryRes = await manager.retryFailedQueue();
    assert.deepEqual(retryRes, { retried: 1, succeeded: 1, remaining: 0 });
    const finSent = sentPayloads.find((p) => p.action === 'finalize_sheet');
    assert.ok(finSent);
    assert.equal(finSent.body.recovery_samples.length, 3);
    assert.equal(fs.readdirSync(tmpDir).filter((f) => f.endsWith('.json')).length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
