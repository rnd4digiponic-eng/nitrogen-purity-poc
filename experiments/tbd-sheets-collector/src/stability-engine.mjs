/**
 * Nitrogen Purity V1 — Stability Window Math Engine (64-bit IEEE-754 double)
 *
 * Parity 1:1 terhadap docs/role-project-v2.4.md (Bab 11.4, 16.3, 18.2, 18.3, 19.1)
 * dan firmware/src/control/stability_window.cpp + measurement_engine.cpp.
 */

export const V24_DEFAULTS = Object.freeze({
  window_samples: 10,
  min_stable_duration_ms: 10000,
  max_range_percent: 0.05,
  max_stddev_percent: 0.02,
  max_abs_slope_percent_per_s: 0.005,
  calibration_factor: 1.0,
  other_gases_percent: 0.0,
  timeout_s: 120,
});

export const DEFAULT_TBD_PRESETS = Object.freeze([
  {
    code: 'P0',
    label: 'Ekstrem Minimum Skema',
    window_samples: 10,
    min_stable_duration_ms: 10000,
    max_range_percent: 0.001,
    max_stddev_percent: 0.001,
    max_abs_slope_percent_per_s: 0.0001,
    goal: 'Batas bawah absolut V2.4 (mengungkap timeout akibat kuantisasi 0.01% LuminOx).',
  },
  {
    code: 'P1',
    label: 'Batas Kuantisasi 1-Digit',
    window_samples: 10,
    min_stable_duration_ms: 10000,
    max_range_percent: 0.012,
    max_stddev_percent: 0.005,
    max_abs_slope_percent_per_s: 0.0010,
    goal: 'Batas fisika terkecil yang masih realistis untuk resolusi 0.01% LuminOx.',
  },
  {
    code: 'P2',
    label: 'Ketat / Presisi Tinggi',
    window_samples: 12,
    min_stable_duration_ms: 12000,
    max_range_percent: 0.025,
    max_stddev_percent: 0.010,
    max_abs_slope_percent_per_s: 0.0025,
    goal: 'Kandidat akurasi tinggi: evaluasi tambahan waktu & konsumsi N2.',
  },
  {
    code: 'P3',
    label: 'Baseline Default V2.4',
    window_samples: 10,
    min_stable_duration_ms: 10000,
    max_range_percent: 0.050,
    max_stddev_percent: 0.020,
    max_abs_slope_percent_per_s: 0.0050,
    goal: 'Baseline awal dokumen V2.4 sebelum tuning dataset rig.',
  },
  {
    code: 'P4',
    label: 'Window Panjang + Slope Ketat',
    window_samples: 15,
    min_stable_duration_ms: 10000,
    max_range_percent: 0.050,
    max_stddev_percent: 0.020,
    max_abs_slope_percent_per_s: 0.0030,
    goal: 'Menguji efek peredaman noise N=15 terhadap kestabilan |slope|.',
  },
  {
    code: 'P5',
    label: 'Cepat / Moderat',
    window_samples: 8,
    min_stable_duration_ms: 8000,
    max_range_percent: 0.060,
    max_stddev_percent: 0.025,
    max_abs_slope_percent_per_s: 0.0070,
    goal: 'Menguji batas efisiensi waktu & gas tanpa false-pass.',
  },
  {
    code: 'P6',
    label: 'Terlalu Longgar (Kontrol Negatif)',
    window_samples: 5,
    min_stable_duration_ms: 5000,
    max_range_percent: 0.150,
    max_stddev_percent: 0.060,
    max_abs_slope_percent_per_s: 0.0200,
    goal: 'Kontrol negatif untuk membuktikan terjadinya premature lock / false-pass.',
  },
]);

/**
 * Pengurangan unsigned 32-bit tahan wrap-around millis() (~49.7 hari),
 * identik dengan `static_cast<uint32_t>(nowMs - startMs)` di C++.
 */
export function unsignedDiffMs(nowMs, startMs) {
  return ((Number(nowMs) >>> 0) - (Number(startMs) >>> 0)) >>> 0;
}

export function clampWindowSamples(n) {
  const num = Math.floor(Number(n) || 10);
  if (num < 5) return 5;
  if (num > 60) return 60;
  return num;
}

export function populationStddev(values) {
  if (!values || values.length === 0) return null;
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i];
  const mean = sum / values.length;
  let variance = 0;
  for (let i = 0; i < values.length; i++) {
    const d = values[i] - mean;
    variance += d * d;
  }
  return Math.sqrt(variance / values.length);
}

export function percentile(sortedAsc, p) {
  if (!sortedAsc || sortedAsc.length === 0) return null;
  if (sortedAsc.length === 1) return sortedAsc[0];
  const rank = p * (sortedAsc.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  if (lo === hi) return sortedAsc[lo];
  return sortedAsc[lo] + (rank - lo) * (sortedAsc[hi] - sortedAsc[lo]);
}

export function selectSteadyTailWindows(validList, maxCount = 25) {
  const arr = Array.isArray(validList) ? validList : [];
  if (!arr.length) return [];
  const limit = Number(maxCount || 25);
  const startCap = Math.max(0, arr.length - limit);
  const minKeep = Math.min(5, arr.length);
  let calmStart = arr.length;
  for (let i = arr.length - 1; i >= startCap; i--) {
    const r = arr[i];
    const rng = Number(r.winRange !== undefined ? r.winRange : r.win_range);
    const slp = Number(r.winAbsSlope !== undefined ? r.winAbsSlope : r.win_abs_slope);
    const isCalm = !Number.isNaN(rng) && !Number.isNaN(slp) && rng <= 0.08 && slp <= 0.008;
    if (isCalm) {
      calmStart = i;
    } else if (arr.length - 1 - i >= minKeep) {
      break;
    }
  }
  const effectiveStart = Math.max(startCap, Math.min(calmStart, arr.length - minKeep));
  return arr.slice(effectiveStart);
}

/**
 * Evaluasi stability window untuk satu rekaman.
 *
 * Catatan penting:
 * - Mode 'measurement' (default) memakai `oxygen_calibrated_percent = o2_raw * calibration_factor`.
 * - Mode 'auto_calibration' memakai `oxygen_raw_percent` sesuai Bab 19.1 (`20.95 / mean_raw`).
 */
export function evaluateStabilityWindow(samples, config = {}) {
  const cfg = { ...V24_DEFAULTS, ...config };
  const mode = cfg.mode === 'auto_calibration' ? 'auto_calibration' : 'measurement';
  const N = clampWindowSamples(cfg.window_samples);
  const minStableMs = Number(cfg.min_stable_duration_ms);
  const maxRange = Number(cfg.max_range_percent);
  const maxStddev = Number(cfg.max_stddev_percent);
  const maxAbsSlope = Number(cfg.max_abs_slope_percent_per_s);
  const factor = Number(cfg.calibration_factor);
  const otherGases = Number(cfg.other_gases_percent);
  const timeoutS = Number(cfg.timeout_s);

  const ring = [];
  let criteriaActive = false;
  let criteriaStartedS = 0;
  let resetCount = 0;
  let lockedRow = null;
  let lastBlocker = '-';
  const validWindows = [];
  const rows = [];

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const idx = Number(s.idx ?? i + 1);
    const tS = s.uptime_ms !== undefined && samples[0].uptime_ms !== undefined
      ? unsignedDiffMs(s.uptime_ms, samples[0].uptime_ms) / 1000.0
      : Number(s.t_s);
    const o2Raw = Number(s.o2_raw ?? s.oxygen_raw_percent);
    const o2Cal = o2Raw * factor;
    const targetInput = mode === 'auto_calibration' ? o2Raw : o2Cal;

    ring.push({ tS, o2Raw, o2Cal, value: targetInput });
    if (ring.length > N) ring.shift();

    const full = ring.length === N;
    let winMean = null;
    let winRange = null;
    let winStddev = null;
    let winAbsSlope = null;
    let winSlope = null;
    let criteria = false;
    let stableMs = 0;
    let n2Window = null;

    if (full) {
      const originS = ring[0].tS;
      let minVal = Infinity;
      let maxVal = -Infinity;
      let sumY = 0;
      let sumX = 0;

      for (let j = 0; j < N; j++) {
        const y = ring[j].value;
        const x = ring[j].tS - originS;
        if (y < minVal) minVal = y;
        if (y > maxVal) maxVal = y;
        sumY += y;
        sumX += x;
      }

      const meanY = sumY / N;
      const meanX = sumX / N;
      let variance = 0;
      let num = 0;
      let den = 0;

      for (let j = 0; j < N; j++) {
        const dy = ring[j].value - meanY;
        const dx = (ring[j].tS - originS) - meanX;
        variance += dy * dy;
        num += dx * dy;
        den += dx * dx;
      }

      winMean = meanY;
      winRange = maxVal - minVal;
      winStddev = Math.sqrt(variance / N); // Pembagi N (populasi)
      winSlope = den > 0 ? num / den : 0.0;
      winAbsSlope = Math.abs(winSlope);

      const passRange = winRange <= maxRange;
      const passStd = winStddev <= maxStddev;
      const passSlope = winAbsSlope <= maxAbsSlope;
      criteria = passRange && passStd && passSlope;

      if (!criteria) {
        if (criteriaActive && !lockedRow) resetCount++;
        criteriaActive = false;
        criteriaStartedS = 0;
        stableMs = 0;
        const failed = [];
        if (!passRange) failed.push('Range');
        if (!passStd) failed.push('Stddev');
        if (!passSlope) failed.push('Slope');
        lastBlocker = failed.join('+');
      } else if (!criteriaActive) {
        criteriaActive = true;
        criteriaStartedS = tS;
        stableMs = 0;
      } else {
        stableMs = Math.round((tS - criteriaStartedS) * 1000);
      }

      n2Window = 100 - winMean - otherGases;
      validWindows.push({ tS, n2: n2Window, winRange, winStddev, winAbsSlope });

      if (!lockedRow && criteria && stableMs >= minStableMs && tS <= timeoutS) {
        lockedRow = {
          idx,
          tS,
          n2Lock: n2Window,
          meanValue: winMean,
          stableMs,
          resetCountBeforeLock: resetCount,
          lastBlockerBeforeLock: lastBlocker,
          autoCalibrationFactor: mode === 'auto_calibration' && winMean > 0 ? 20.95 / winMean : null,
        };
      }
    } else if (criteriaActive) {
      criteriaActive = false;
      criteriaStartedS = 0;
    }

    rows.push({
      idx,
      t_s: tS,
      o2_raw: o2Raw,
      o2_cal: o2Cal,
      win_mean: winMean,
      win_range: winRange,
      win_stddev: winStddev,
      win_slope: winSlope,
      win_abs_slope: winAbsSlope,
      win_pass: criteria,
      stable_ms: stableMs,
      n2_window: n2Window,
    });
  }

  const calmTail = selectSteadyTailWindows(validWindows, 25);
  let n2Ref = null;
  if (calmTail.length > 0) {
    let sum = 0;
    for (let k = 0; k < calmTail.length; k++) {
      sum += calmTail[k].n2;
    }
    n2Ref = sum / calmTail.length;
  }

  return {
    mode,
    locked: Boolean(lockedRow),
    lockInfo: lockedRow,
    resetCount: lockedRow ? lockedRow.resetCountBeforeLock : resetCount,
    lastBlocker: lockedRow ? lockedRow.lastBlockerBeforeLock : lastBlocker,
    n2Ref,
    deltaN2: lockedRow && n2Ref !== null ? Math.abs(lockedRow.n2Lock - n2Ref) : null,
    validWindowCount: validWindows.length,
    rows,
  };
}

export function runMatrixEvaluation(recordings, presets = DEFAULT_TBD_PRESETS) {
  return presets.map((preset) => {
    let lockedCount = 0;
    const lockTimes = [];
    const n2Locks = [];
    const biases = [];
    const resets = [];
    const blockerTally = {};

    for (const rec of recordings) {
      const res = evaluateStabilityWindow(rec.samples, {
        ...preset,
        calibration_factor: rec.calibration_factor ?? 1.0,
        other_gases_percent: rec.other_gases_percent ?? 0.0,
        timeout_s: rec.timeout_s ?? 120,
      });
      resets.push(res.resetCount);
      if (res.lastBlocker && res.lastBlocker !== '-') {
        blockerTally[res.lastBlocker] = (blockerTally[res.lastBlocker] || 0) + 1;
      }
      if (res.locked && res.lockInfo) {
        lockedCount++;
        lockTimes.push(res.lockInfo.tS);
        n2Locks.push(res.lockInfo.n2Lock);
        if (res.deltaN2 !== null) biases.push(res.deltaN2);
      }
    }

    const total = recordings.length || 1;
    const successPct = (lockedCount / total) * 100;
    const avgLockS = lockTimes.length ? lockTimes.reduce((a, b) => a + b, 0) / lockTimes.length : null;
    const maxLockS = lockTimes.length ? Math.max(...lockTimes) : null;
    const avgBias = biases.length ? biases.reduce((a, b) => a + b, 0) / biases.length : null;
    const maxBias = biases.length ? Math.max(...biases) : null;
    const repeatSd = populationStddev(n2Locks);
    const avgReset = resets.reduce((a, b) => a + b, 0) / resets.length;

    let dominantBlocker = '-';
    let bestCount = -1;
    for (const [k, v] of Object.entries(blockerTally)) {
      if (v > bestCount) {
        bestCount = v;
        dominantBlocker = k;
      }
    }

    const gasRangeL = avgLockS !== null
      ? `${((avgLockS * 0.5) / 60).toFixed(2)}-${((avgLockS * 1.0) / 60).toFixed(2)} L`
      : '-';

    const isNegativeControl = preset.code === 'P6' || (preset.max_range_percent >= 0.12 && preset.min_stable_duration_ms <= 6000);
    let verdict = 'Gagal Lock / Timeout';
    if (successPct === 100 && maxBias !== null && maxBias > 0.03) {
      verdict = 'Lock Prematur (Bias > 0.03%)';
    } else if (successPct === 100 && isNegativeControl) {
      verdict = 'Tidak Disarankan (Terlalu Longgar)';
    } else if (successPct === 100 && maxBias !== null && maxBias <= 0.03) {
      verdict = avgLockS <= 45 ? 'LAYAK & CEPAT (Direkomendasikan)' : 'Layak & Akurat (Lebih Lambat)';
    } else if (successPct > 0) {
      verdict = `Parsial (${successPct.toFixed(0)}% Lulus)`;
    }

    return {
      code: preset.code,
      label: preset.label,
      window_samples: preset.window_samples,
      min_stable_duration_ms: preset.min_stable_duration_ms,
      max_range_percent: preset.max_range_percent,
      max_stddev_percent: preset.max_stddev_percent,
      max_abs_slope_percent_per_s: preset.max_abs_slope_percent_per_s,
      lock_success_pct: successPct,
      avg_lock_s: avgLockS,
      max_lock_s: maxLockS,
      est_gas_n2: gasRangeL,
      avg_bias_n2: avgBias,
      max_bias_n2: maxBias,
      repeatability_sd: repeatSd,
      avg_reset_timer: avgReset,
      dominant_blocker: dominantBlocker,
      verdict,
    };
  });
}

export function scanNoiseFloor(recordings, tailCount = 25) {
  const ranges = [];
  const stddevs = [];
  const slopes = [];

  for (const rec of recordings) {
    const res = evaluateStabilityWindow(rec.samples, {
      window_samples: V24_DEFAULTS.window_samples,
      calibration_factor: rec.calibration_factor ?? 1.0,
      other_gases_percent: rec.other_gases_percent ?? 0.0,
      timeout_s: rec.timeout_s ?? 120,
    });
    const valid = res.rows.filter((r) => r.win_range !== null);
    const tail = selectSteadyTailWindows(valid, tailCount);
    for (const row of tail) {
      ranges.push(row.win_range);
      stddevs.push(row.win_stddev);
      slopes.push(row.win_abs_slope);
    }
  }

  const summarize = (arr) => {
    if (arr.length === 0) return null;
    const sorted = [...arr].sort((a, b) => a - b);
    const p50 = percentile(sorted, 0.5);
    const p95 = percentile(sorted, 0.95);
    return {
      count: sorted.length,
      min: sorted[0],
      median: p50,
      p95,
      max: sorted[sorted.length - 1],
      suggested_low_2x: p95 * 2,
      suggested_high_3x: p95 * 3,
    };
  };

  return {
    win_range: summarize(ranges),
    win_stddev: summarize(stddevs),
    win_abs_slope: summarize(slopes),
  };
}

/**
 * Rekonstruksi aljabar sampel penutup ketika firmware menutup solenoid pada sampel terakhir
 * sebelum `emitScheduledSample()` sempat mengirim event `measurement.sample` terakhir.
 */
export function reconstructClosingSampleRaw(windowSamples, completedMeanRaw, recentRawSamples) {
  const N = clampWindowSamples(windowSamples);
  const meanRaw = Number(completedMeanRaw);
  if (!Number.isFinite(meanRaw) || !Array.isArray(recentRawSamples) || recentRawSamples.length < N - 1) {
    return meanRaw;
  }
  const prior = recentRawSamples.slice(-(N - 1));
  const sumPrior = prior.reduce((acc, v) => acc + Number(v), 0);
  const candidate = N * meanRaw - sumPrior;
  if (!Number.isFinite(candidate) || candidate < 0 || candidate > 30) {
    return meanRaw;
  }
  return Number(candidate.toFixed(6));
}

