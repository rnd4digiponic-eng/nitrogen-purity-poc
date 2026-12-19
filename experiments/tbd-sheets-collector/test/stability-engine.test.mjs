import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_TBD_PRESETS,
  evaluateStabilityWindow,
  reconstructClosingSampleRaw,
  runMatrixEvaluation,
  scanNoiseFloor,
  unsignedDiffMs,
} from '../src/stability-engine.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(__dirname, '../fixtures/sample-measurement-purge.json');
const purgeFixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));

test('Parity test_stability_window.cpp: stabil setelah durasi min terpenuhi', () => {
  const samples = [];
  for (let i = 0; i < 8; i++) {
    samples.push({
      idx: i + 1,
      t_s: i,
      o2_raw: 1.0 + (i % 2) * 0.001,
    });
  }
  const res = evaluateStabilityWindow(samples, {
    window_samples: 5,
    min_stable_duration_ms: 2000,
    max_range_percent: 0.05,
    max_stddev_percent: 0.02,
    max_abs_slope_percent_per_s: 0.01,
    calibration_factor: 1.0,
  });

  assert.equal(res.locked, true);
  // Window penuh pertama di idx=5 (t=4, stable_ms=0); idx=6 (t=5, 1000ms); idx=7 (t=6, 2000ms -> LOCK)
  assert.equal(res.lockInfo.idx, 7);
  assert.equal(res.lockInfo.stableMs, 2000);
});

test('Parity test_stability_window.cpp: unstable range gagal stabil', () => {
  const samples = [1.0, 1.1, 1.0, 1.1, 1.0].map((v, i) => ({ idx: i + 1, t_s: i, o2_raw: v }));
  const res = evaluateStabilityWindow(samples, {
    window_samples: 5,
    min_stable_duration_ms: 0,
    max_range_percent: 0.05,
    calibration_factor: 1.0,
  });

  assert.equal(res.locked, false);
  assert.ok(res.rows[4].win_range > 0.05);
  assert.equal(res.rows[4].win_pass, false);
});

test('Parity test_measurement_mean.cpp: mean window N terakhir, other_gases, dan unsigned wrap-around', () => {
  const samples = [];
  const startUptime = 0xfffffff0;
  for (let i = 0; i < 6; i++) {
    samples.push({
      idx: i + 1,
      uptime_ms: (startUptime + i * 1000) >>> 0,
      o2_raw: i,
    });
  }
  assert.equal(unsignedDiffMs((startUptime + 5000) >>> 0, startUptime), 5000);

  const res = evaluateStabilityWindow(samples, {
    window_samples: 5,
    calibration_factor: 1.1,
    other_gases_percent: 0.25,
    max_range_percent: 5.0,
    max_stddev_percent: 2.0,
    max_abs_slope_percent_per_s: 2.0,
    min_stable_duration_ms: 0,
  });

  const last = res.rows[5];
  assert.ok(Math.abs(last.t_s - 5.0) < 1e-9);
  assert.ok(Math.abs(last.win_mean - 3.3) < 1e-6);
  assert.ok(Math.abs(last.n2_window - 96.45) < 1e-6);
});

test('Memakai STDEVP pembagi N (bukan STDEV.S pembagi N-1) dan menskalakan metrik dengan factor k', () => {
  const raws = [0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.28];
  const samples = raws.map((v, i) => ({ idx: i + 1, t_s: i, o2_raw: v }));

  const resK1 = evaluateStabilityWindow(samples, { window_samples: 10, calibration_factor: 1.0 });
  // Untuk 9 nilai sama + 1 berbeda sebesar 0.01: populasi stddev = sqrt(9/100 * 0.01^2) = 0.003
  assert.ok(Math.abs(resK1.rows[9].win_stddev - 0.003) < 1e-12);

  const k = 1.067788;
  const resScaled = evaluateStabilityWindow(samples, { window_samples: 10, calibration_factor: k });
  assert.ok(Math.abs(resScaled.rows[9].win_range - resK1.rows[9].win_range * k) < 1e-12);
  assert.ok(Math.abs(resScaled.rows[9].win_stddev - resK1.rows[9].win_stddev * k) < 1e-12);
  assert.ok(Math.abs(resScaled.rows[9].win_abs_slope - resK1.rows[9].win_abs_slope * k) < 1e-12);
});

test('Auto-calibration menggunakan o2_raw (mengabaikan factor lama), slope positif & negatif ditahan oleh abs(slope)', () => {
  const risingLeak = [];
  for (let i = 0; i < 12; i++) {
    risingLeak.push({ idx: i + 1, t_s: i, o2_raw: 0.30 + i * 0.008 });
  }
  const resLeak = evaluateStabilityWindow(risingLeak, {
    window_samples: 10,
    calibration_factor: 1.04,
    max_range_percent: 0.2,
    max_stddev_percent: 0.1,
    max_abs_slope_percent_per_s: 0.005,
    min_stable_duration_ms: 0,
  });
  assert.equal(resLeak.locked, false);
  assert.ok(resLeak.rows[9].win_slope > 0.005);
  assert.equal(resLeak.rows[9].win_pass, false);

  const ambientRaw = Array.from({ length: 12 }, (_, i) => ({ idx: i + 1, t_s: i, o2_raw: 20.14 }));
  const resCal = evaluateStabilityWindow(ambientRaw, {
    mode: 'auto_calibration',
    window_samples: 10,
    calibration_factor: 1.5, // harus diabaikan dalam mode auto_calibration
    min_stable_duration_ms: 1000,
  });
  assert.equal(resCal.locked, true);
  assert.ok(Math.abs(resCal.lockInfo.meanValue - 20.14) < 1e-9);
  assert.ok(Math.abs(resCal.lockInfo.autoCalibrationFactor - 20.95 / 20.14) < 1e-9);
});

test('Timer min_stable_duration_ms mulai 0 pada transisi pertama, reset penuh ke 0 saat 1 FALSE, dan unclamped N2', () => {
  const lockCount = purgeFixture.completed_summary.sample_count;
  const samples = purgeFixture.raw_sequence.slice(0, lockCount).map((r, i) => ({
    idx: i + 1,
    t_s: i,
    o2_raw: r,
  }));
  const res = evaluateStabilityWindow(samples, purgeFixture.config);

  assert.equal(res.rows[33].win_pass, true);
  assert.equal(res.rows[33].stable_ms, 0); // idx 34: transisi FALSE -> TRUE pertama = 0 ms
  assert.equal(res.rows[34].win_pass, false);
  assert.equal(res.rows[34].stable_ms, 0); // idx 35: 1 sampel gagal (Range=0.0520) langsung reset 0 ms
  assert.equal(res.rows[35].win_pass, true);
  assert.equal(res.rows[35].stable_ms, 0); // idx 36: mulai ulang dari 0 ms
  assert.equal(res.resetCount, 1);
  assert.equal(res.locked, true);
  assert.equal(res.lockInfo.idx, 46);
  assert.equal(res.lockInfo.tS, 45);
  assert.ok(Math.abs(res.lockInfo.n2Lock - purgeFixture.completed_summary.nitrogen_percent_calculated) < 1e-5);

  // Uji timeout + unclamped N2 (jika o2_raw negatif hipotetis / di atas 100%, tidak di-clamp)
  const over100 = Array.from({ length: 12 }, (_, i) => ({ idx: i + 1, t_s: i, o2_raw: -0.05 }));
  const unclampedRes = evaluateStabilityWindow(over100, {
    window_samples: 10,
    min_stable_duration_ms: 1000,
    timeout_s: 15,
  });
  assert.equal(unclampedRes.locked, true);
  assert.ok(unclampedRes.lockInfo.n2Lock > 100);

  const timedOut = evaluateStabilityWindow(over100, {
    window_samples: 10,
    min_stable_duration_ms: 5000,
    timeout_s: 10,
  });
  assert.equal(timedOut.locked, false);
});

test('Matriks_TBD preset P0-P6, Noise Floor P95, dan rekonstruksi sampel penutup bekerja tepat', () => {
  const samplesFull = purgeFixture.raw_sequence.map((r, i) => ({ idx: i + 1, t_s: i, o2_raw: r }));
  const recordings = [{ name: 'Run_Fixture', ...purgeFixture.config, samples: samplesFull }];

  const matrix = runMatrixEvaluation(recordings, DEFAULT_TBD_PRESETS);
  assert.equal(matrix.length, 7);
  const p0 = matrix.find((m) => m.code === 'P0');
  const p1 = matrix.find((m) => m.code === 'P1');
  const p3 = matrix.find((m) => m.code === 'P3');
  const p6 = matrix.find((m) => m.code === 'P6');
  assert.equal(p0.lock_success_pct, 0); // P0 terlalu ketat (kuantisasi 0.01%) -> gagal lock
  assert.equal(p1.lock_success_pct, 0); // P1 batas 1-digit gagal menahan noise pada k=1.04
  assert.equal(p3.lock_success_pct, 100);
  assert.doesNotMatch(p3.verdict, /Pareto/i);
  assert.equal(p6.lock_success_pct, 100);
  assert.match(p6.verdict, /Lock Prematur/);
  assert.ok(p6.avg_lock_s < p3.avg_lock_s);
  assert.ok(p6.avg_bias_n2 > 0.03); // P6 memicu premature lock / bias tinggi

  const nf = scanNoiseFloor(recordings, 25);
  assert.ok(nf.win_range.p95 > 0);
  assert.ok(nf.win_stddev.p95 > 0);
  assert.ok(nf.win_abs_slope.p95 > 0);

  // Rekonstruksi sampel penutup ke-46 dari rata-rata raw completed (0.287) + sampel sebelumnya
  const emitted = purgeFixture.emitted_event_count_before_close;
  const prior = purgeFixture.raw_sequence.slice(0, emitted);
  const reconstructed = reconstructClosingSampleRaw(10, purgeFixture.completed_summary.oxygen_raw_percent, prior);
  assert.ok(Math.abs(reconstructed - purgeFixture.raw_sequence[emitted]) < 1e-5);
});

