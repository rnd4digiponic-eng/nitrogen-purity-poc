import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateStabilityWindow,
  reconstructClosingSampleRaw,
  unsignedDiffMs,
  V24_DEFAULTS,
} from './stability-engine.mjs';

export class MeasurementSessionManager {
  constructor(options = {}) {
    this.appsScript = options.appsScript;
    this.configReader = options.configReader;
    this.microBatchIntervalMs = Number(options.microBatchIntervalMs ?? 5000);
    this.microBatchMaxSize = Number(options.microBatchMaxSize ?? 15);
    this.logger = options.logger ?? console;
    this.failedQueueDir = options.failedQueueDir ?? null;

    this.pendingCommands = new Map();
    this.sessions = new Map();
    this.completedSessions = [];
    this.globalChain = Promise.resolve();
    this.retryingFailedQueue = false;
  }

  handleMqttMessage(topic, rawText) {
    const parts = String(topic).split('/');
    if (parts.length < 3) return;
    const kind = parts[parts.length - 1];
    const hardwareId = parts[parts.length - 2];
    if (!/^[0-9a-f]{12}$/.test(hardwareId)) return;

    let payload;
    try {
      payload = JSON.parse(rawText);
    } catch {
      return;
    }

    if (!payload || typeof payload !== 'object') return;

    if (kind === 'command') {
      this.configReader?.observeCommand(hardwareId, payload);
      if (payload.name === 'measurement.start') {
        this.onMeasurementCommand(hardwareId, payload);
      }
      return;
    }

    if (kind === 'response') {
      this.configReader?.observeResponse(hardwareId, payload);
      if (payload.name === 'measurement.start') {
        this.onMeasurementResponse(hardwareId, payload);
      }
      return;
    }

    if (kind === 'event') {
      // HANYA memproses event measurement.sample saat proses pengukuran berjalan.
      // Event lain (device.connection, device.booted, sensor.stream.sample, alarm.*, fsm.changed, dll.)
      // diabaikan sepenuhnya sesuai aturan isolasi.
      if (payload.name === 'measurement.sample') {
        this.onMeasurementSample(hardwareId, payload);
      }
    }
  }

  onMeasurementCommand(hardwareId, payload) {
    const msgId = payload.message_id;
    if (!msgId) return;
    const data = payload.data || {};
    const rawCtx = typeof data.request_context === 'string' ? data.request_context.trim() : '';
    this.pendingCommands.set(msgId, {
      hardwareId,
      timeout_s: data.timeout_ms ? Math.round(Number(data.timeout_ms) / 1000) : V24_DEFAULTS.timeout_s,
      emit_samples: Boolean(data.emit_samples),
      sample_interval_ms: data.sample_interval_ms ?? 1000,
      request_context: rawCtx,
    });
    if (data.emit_samples === false) {
      this.logger.warn(
        `[collector] Command measurement.start (${msgId.slice(-4)}) memakai emit_samples=false. ` +
        `Aktifkan "Tampilkan sampel selama pengukuran" di Dashboard agar sampel masuk ke Spreadsheet.`
      );
    }
  }

  ensureSession(hardwareId, measurementId, acceptedPayload = null) {
    if (this.sessions.has(measurementId)) {
      return this.sessions.get(measurementId);
    }

    const cmdMeta = this.pendingCommands.get(measurementId);
    const timeoutS = acceptedPayload?.data?.timeout_ms
      ? Math.round(Number(acceptedPayload.data.timeout_ms) / 1000)
      : (cmdMeta?.timeout_s ?? V24_DEFAULTS.timeout_s);

    const resolvedCfg = this.configReader
      ? this.configReader.resolve(hardwareId, timeoutS)
      : { ...V24_DEFAULTS, timeout_s: timeoutS, config_source: 'V2.4 default' };

    const requestContext = cmdMeta?.request_context || '';
    const scenarioTag = /^(POS|CAL|NEG)[_-]/i.test(requestContext) ? requestContext : '';

    const session = {
      hardwareId,
      measurementId,
      startedAt: acceptedPayload?.occurred_at || new Date().toISOString(),
      config: resolvedCfg,
      sheetName: null,
      requestContext,
      scenarioTag,
      temperatures: [],
      pressures: [],
      firstSampleUptimeMs: null,
      lastSampleUptimeMs: null,
      acceptedStartedUptimeMs: acceptedPayload?.data?.started_uptime_ms !== undefined
        ? (Number(acceptedPayload.data.started_uptime_ms) >>> 0)
        : null,
      lastEmittedSampleIndex: 0,
      seenSampleIndices: new Set(),
      nextIdx: 1,
      interpolatedCount: 0,
      hadBatchError: false,
      samples: [],
      pendingBatch: [],
      batchTimer: null,
      finalized: false,
      chain: Promise.resolve(),
    };

    this.sessions.set(measurementId, session);
    this.logger.log(
      `[collector] Sesi baru ${measurementId.slice(-8)} (${hardwareId}) -> init_sheet (N=${resolvedCfg.window_samples}, k=${resolvedCfg.calibration_factor}, sumber=${resolvedCfg.config_source})`
    );

    this.enqueueTask(session, async () => {
      const initBody = {
        hardware_id: hardwareId,
        measurement_id: measurementId,
        started_at: session.startedAt,
        config: resolvedCfg,
      };
      if (session.scenarioTag) initBody.scenario_tag = session.scenarioTag;
      if (session.requestContext && !session.scenarioTag) {
        initBody.environment_note = `ctx=${session.requestContext}`;
      }
      const res = await this.appsScript.postAction('init_sheet', initBody);
      session.sheetName = res.sheet_name;
      this.logger.log(`[collector] Tab baru dibuat: ${session.sheetName}`);
    });

    return session;
  }

  onMeasurementResponse(hardwareId, payload) {
    const measurementId = payload.data?.measurement_id || payload.message_id;
    if (!measurementId) return;

    if (payload.status === 'accepted') {
      this.ensureSession(hardwareId, measurementId, payload);
      return;
    }

    if (payload.status === 'rejected') {
      this.pendingCommands.delete(measurementId);
      return;
    }

    if (payload.status === 'completed' || payload.status === 'failed') {
      const session = this.sessions.get(measurementId);
      if (!session || session.finalized) return;
      session.finalized = true;
      this.pendingCommands.delete(measurementId);
      this.clearBatchTimer(session);

      const data = payload.data || {};
      let closingSample = null;
      const noteParts = [];
      if (session.interpolatedCount > 0) {
        noteParts.push(`${session.interpolatedCount} sampel terlewat throttle 1000ms diinterpolasi agar urutan idx sejajar ESP32.`);
      }

      const espSampleCount = Number(data.sample_count);
      if (
        payload.status === 'completed' &&
        session.samples.length > 0 &&
        Number.isFinite(espSampleCount) &&
        espSampleCount > session.samples.length &&
        espSampleCount - session.samples.length <= 5
      ) {
        const lastObserved = session.samples[session.samples.length - 1];
        let computedEndTs = lastObserved.t_s + (espSampleCount - session.samples.length);
        if (session.firstSampleUptimeMs !== null && payload.uptime_ms !== undefined) {
          const dt = unsignedDiffMs(payload.uptime_ms, session.firstSampleUptimeMs) / 1000.0;
          if (dt > lastObserved.t_s && dt < lastObserved.t_s + 30) {
            computedEndTs = Number(dt.toFixed(3));
          }
        }

        // Bila masih ada selisih >1 sampel menjelang penutup, lengkapi titik perantara terlebih dahulu
        const intermediateGap = espSampleCount - session.samples.length - 1;
        if (intermediateGap > 0) {
          const stepS = (computedEndTs - lastObserved.t_s) / (intermediateGap + 1);
          for (let g = 1; g <= intermediateGap; g++) {
            const filler = {
              idx: session.nextIdx++,
              t_s: Number((lastObserved.t_s + stepS * g).toFixed(3)),
              o2_raw: lastObserved.o2_raw,
              pressure_mbar: lastObserved.pressure_mbar,
            };
            session.samples.push(filler);
            session.pendingBatch.push(filler);
            session.interpolatedCount++;
          }
        }

        const prevTs = session.samples[session.samples.length - 1].t_s;
        let closingTs = Math.max(Number((prevTs + 0.05).toFixed(3)), computedEndTs);
        const recentRaws = session.samples.map((s) => s.o2_raw);
        const reconstructedRaw = reconstructClosingSampleRaw(
          session.config.window_samples,
          data.oxygen_raw_percent,
          recentRaws
        );
        const idx = session.nextIdx++;
        closingSample = {
          idx,
          t_s: closingTs,
          o2_raw: reconstructedRaw,
          pressure_mbar: data.pressure_mbar ?? lastObserved.pressure_mbar ?? null,
        };

        // Selaraskan jitter cadence <=1500ms bila ESP32 sudah LOCK (completed) dan kriteria R/SD/SL terpenuhi
        const evalCfg = {
          ...session.config,
          calibration_factor: data.calibration_factor ?? session.config.calibration_factor,
          other_gases_percent: data.other_gases_percent ?? session.config.other_gases_percent,
        };
        const sim = evaluateStabilityWindow([...session.samples, closingSample], evalCfg);
        let jitterNote = '';
        if (!sim.locked && sim.rows.length > 0) {
          const lastSim = sim.rows[sim.rows.length - 1];
          const minStableMs = Number(evalCfg.min_stable_duration_ms) || 10000;
          const missingMs = Math.ceil(minStableMs - lastSim.stable_ms);
          if (lastSim.win_pass && missingMs > 0 && missingMs <= 1500) {
            closingSample.t_s = Number((closingSample.t_s + (missingMs + 5) / 1000.0).toFixed(3));
            jitterNote = ` (t_s diselaraskan +${missingMs + 5} ms akibat jitter cadence 1000ms)`;
          }
        }

        session.samples.push(closingSample);
        noteParts.unshift(
          `Sampel ke-${idx} (penutup saat solenoid close) direkonstruksi dari window mean completed (o2_raw=${reconstructedRaw.toFixed(4)}%)${jitterNote}.`
        );
      } else if (payload.status === 'failed') {
        noteParts.unshift(`Pengukuran berakhir failed (${payload.error?.code || 'UNKNOWN'}).`);
      }

      const closingNote = noteParts.length > 0
        ? noteParts.join(' ')
        : 'Seluruh sampel sudah tercatat melalui event measurement.sample.';

      const batchToFlush = session.pendingBatch.splice(0, session.pendingBatch.length);
      this.enqueueTask(session, async () => {
        if (batchToFlush.length > 0 && !session.hadBatchError) {
          try {
            const appRes = await this.appsScript.postAction('append_samples', {
              sheet_name: session.sheetName,
              measurement_id: session.measurementId,
              hardware_id: session.hardwareId,
              started_at: session.startedAt,
              config: session.config,
              samples: batchToFlush,
            });
            if (appRes?.sheet_name && !session.sheetName) {
              session.sheetName = appRes.sheet_name;
            }
          } catch (batchErr) {
            session.hadBatchError = true;
            this.logger.warn(
              `[collector] Batch akhir gagal sementara (${batchErr.message}); sampel dipulihkan lewat finalize_sheet.`
            );
          }
        }

        const esp32Result = {
          status: payload.status,
          calibration_factor: data.calibration_factor ?? session.config.calibration_factor,
          other_gases_percent: data.other_gases_percent ?? session.config.other_gases_percent,
          nitrogen_percent_calculated: data.nitrogen_percent_calculated ?? null,
          oxygen_calibrated_percent: data.oxygen_calibrated_percent ?? null,
          oxygen_raw_percent: data.oxygen_raw_percent ?? null,
          sample_count: data.sample_count ?? session.samples.length,
          window_range_percent: data.window_range_percent ?? null,
          window_stddev_percent: data.window_stddev_percent ?? null,
          window_slope_percent_per_s: data.window_slope_percent_per_s ?? null,
          error_code: payload.error?.code ?? null,
          reason: data.reason ?? payload.error?.message ?? null,
        };

        if (data.temperature_celsius !== undefined && data.temperature_celsius !== null) {
          const tempVal = Number(data.temperature_celsius);
          if (Number.isFinite(tempVal)) session.temperatures.push(tempVal);
        }
        if (data.pressure_mbar !== undefined && data.pressure_mbar !== null) {
          const pressVal = Number(data.pressure_mbar);
          if (Number.isFinite(pressVal)) session.pressures.push(pressVal);
        }

        const envParts = [];
        if (session.temperatures.length > 0) {
          const avgT = session.temperatures.reduce((a, b) => a + b, 0) / session.temperatures.length;
          envParts.push(`T_sensor=${avgT.toFixed(1)}C`);
        }
        if (session.pressures.length > 0) {
          const avgP = session.pressures.reduce((a, b) => a + b, 0) / session.pressures.length;
          const maxP = Math.max(...session.pressures);
          envParts.push(`P_avg=${avgP.toFixed(1)} mbar (max ${maxP.toFixed(1)})`);
        }
        if (session.requestContext && !session.scenarioTag) {
          envParts.push(`ctx=${session.requestContext}`);
        }

        const finalizePayload = {
          sheet_name: session.sheetName,
          measurement_id: session.measurementId,
          hardware_id: session.hardwareId,
          started_at: session.startedAt,
          config: session.config,
          closing_sample: closingSample,
          closing_note: closingNote,
          esp32_result: esp32Result,
        };
        if (session.scenarioTag) finalizePayload.scenario_tag = session.scenarioTag;
        if (envParts.length > 0) finalizePayload.environment_note = envParts.join(' | ');
        if (session.hadBatchError || !session.sheetName) {
          finalizePayload.recovery_samples = session.samples;
        }

        try {
          const finRetries = Math.max(Number(this.appsScript.maxRetries ?? 4), 6);
          const finRes = await this.appsScript.postAction('finalize_sheet', finalizePayload, { maxRetries: finRetries });
          if (finRes?.sheet_name && !session.sheetName) {
            session.sheetName = finRes.sheet_name;
          }

          this.logger.log(
            `[collector] Selesai (${payload.status}) -> ${session.sheetName}: ${session.samples.length} sampel & 4 kurva di-refresh.`
          );
          this.completedSessions.push({
            measurementId: session.measurementId,
            sheetName: session.sheetName,
            status: payload.status,
            sampleCount: session.samples.length,
            interpolatedCount: session.interpolatedCount,
            closingSampleReconstructed: Boolean(closingSample),
          });
        } catch (finErr) {
          finalizePayload.recovery_samples = session.samples;
          const savedPath = this.persistFailedFinalize(session, finalizePayload, finErr);
          const tailMsg = savedPath
            ? `Data utuh disimpan ke antrean lokal (${path.basename(savedPath)}) untuk dikirim ulang otomatis.`
            : 'Aktifkan failedQueueDir agar sesi gagal tersimpan untuk retry otomatis.';
          this.logger.error(
            `[collector] Gagal finalize_sheet (${session.measurementId.slice(-8)}): ${finErr.message}. ${tailMsg}`
          );
        } finally {
          this.sessions.delete(session.measurementId);
        }
      });
    }
  }

  onMeasurementSample(hardwareId, payload) {
    const data = payload.data || {};
    const measurementId = data.measurement_id;
    if (!measurementId) return;

    const session = this.ensureSession(hardwareId, measurementId, null);
    if (session.finalized) return;

    const rawSampleIdx = Number(data.sample_index);
    if (Number.isFinite(rawSampleIdx) && session.seenSampleIndices.has(rawSampleIdx)) {
      return; // Deduplikasi retry MQTT
    }
    if (Number.isFinite(rawSampleIdx)) {
      session.seenSampleIndices.add(rawSampleIdx);
      if (rawSampleIdx > session.lastEmittedSampleIndex) {
        session.lastEmittedSampleIndex = rawSampleIdx;
      }
    }

    const uptimeMs = payload.uptime_ms !== undefined ? Number(payload.uptime_ms) >>> 0 : null;
    if (session.firstSampleUptimeMs === null && uptimeMs !== null) {
      session.firstSampleUptimeMs = uptimeMs;
    }

    let tS = 0;
    if (uptimeMs !== null && session.firstSampleUptimeMs !== null) {
      tS = Number((unsignedDiffMs(uptimeMs, session.firstSampleUptimeMs) / 1000.0).toFixed(3));
    } else if (session.samples.length > 0) {
      tS = session.samples[session.samples.length - 1].t_s + 1.0;
    }

    const incomingO2 = Number(data.oxygen_raw_percent);
    const incomingPressure = data.pressure_mbar !== undefined && data.pressure_mbar !== null
      ? Number(data.pressure_mbar)
      : null;
    if (incomingPressure !== null && Number.isFinite(incomingPressure)) {
      session.pressures.push(incomingPressure);
    }
    if (data.temperature_celsius !== undefined && data.temperature_celsius !== null) {
      const incomingTemp = Number(data.temperature_celsius);
      if (Number.isFinite(incomingTemp)) {
        session.temperatures.push(incomingTemp);
      }
    }

    // Jika ada 1..10 sampel terlewat akibat throttle cadence 1000ms (mis. sample_index lompat 8 -> 10),
    // interpolasi linear agar nomor baris idx tetap sejajar 1:1 dengan sample_index di ESP32.
    if (Number.isFinite(rawSampleIdx) && rawSampleIdx > session.nextIdx) {
      const gap = rawSampleIdx - session.nextIdx;
      if (gap >= 1 && gap <= 10) {
        if (session.samples.length > 0) {
          const prev = session.samples[session.samples.length - 1];
          const dtSpan = Math.max(0.05 * (gap + 1), tS - prev.t_s);
          for (let g = 1; g <= gap; g++) {
            const frac = g / (gap + 1);
            const interpRow = {
              idx: session.nextIdx++,
              t_s: Number((prev.t_s + dtSpan * frac).toFixed(3)),
              o2_raw: Number((prev.o2_raw + (incomingO2 - prev.o2_raw) * frac).toFixed(4)),
              pressure_mbar: prev.pressure_mbar !== null && incomingPressure !== null
                ? Number((prev.pressure_mbar + (incomingPressure - prev.pressure_mbar) * frac).toFixed(2))
                : (incomingPressure ?? prev.pressure_mbar),
            };
            session.samples.push(interpRow);
            session.pendingBatch.push(interpRow);
            session.interpolatedCount++;
          }
          if (tS <= session.samples[session.samples.length - 1].t_s) {
            tS = Number((session.samples[session.samples.length - 1].t_s + 0.05).toFixed(3));
          }
        } else {
          for (let g = 0; g < gap; g++) {
            const backRow = {
              idx: session.nextIdx++,
              t_s: g,
              o2_raw: incomingO2,
              pressure_mbar: incomingPressure,
            };
            session.samples.push(backRow);
            session.pendingBatch.push(backRow);
            session.interpolatedCount++;
          }
          tS = gap;
        }
      }
    }

    if (session.samples.length > 0 && tS <= session.samples[session.samples.length - 1].t_s) {
      tS = Number((session.samples[session.samples.length - 1].t_s + 0.001).toFixed(3));
    }

    const row = {
      idx: session.nextIdx++,
      t_s: tS,
      o2_raw: incomingO2,
      pressure_mbar: incomingPressure,
    };

    session.samples.push(row);
    session.pendingBatch.push(row);

    if (session.pendingBatch.length >= this.microBatchMaxSize) {
      this.flushPendingBatch(session);
    } else if (!session.batchTimer) {
      session.batchTimer = setTimeout(() => {
        session.batchTimer = null;
        this.flushPendingBatch(session);
      }, this.microBatchIntervalMs);
    }
  }

  clearBatchTimer(session) {
    if (session.batchTimer) {
      clearTimeout(session.batchTimer);
      session.batchTimer = null;
    }
  }

  flushPendingBatch(session) {
    this.clearBatchTimer(session);
    if (!session.pendingBatch.length) return;
    const batch = session.pendingBatch.splice(0, session.pendingBatch.length);
    this.enqueueTask(session, async () => {
      if (session.finalized && session.hadBatchError) {
        return;
      }
      try {
        const res = await this.appsScript.postAction('append_samples', {
          sheet_name: session.sheetName,
          measurement_id: session.measurementId,
          hardware_id: session.hardwareId,
          started_at: session.startedAt,
          config: session.config,
          samples: batch,
        });
        if (res?.sheet_name && !session.sheetName) {
          session.sheetName = res.sheet_name;
        }
        this.logger.log(
          `[collector] +${batch.length} sampel -> ${session.sheetName} (idx ${batch[0].idx}..${batch[batch.length - 1].idx})`
        );
      } catch (err) {
        session.hadBatchError = true;
        throw err;
      }
    });
  }

  enqueueTask(session, fn) {
    const next = this.globalChain
      .then(fn)
      .catch((err) => {
        const tag = session?.measurementId ? session.measurementId.slice(-8) : 'queue';
        this.logger.error(`[collector] Error sinkronisasi Google Sheets (${tag}): ${err.message}`);
      });
    this.globalChain = next;
    if (session) {
      session.chain = next;
    }
    return next;
  }

  persistFailedFinalize(session, payload, err) {
    if (!this.failedQueueDir) return null;
    try {
      fs.mkdirSync(this.failedQueueDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const shortId = String(session?.measurementId || payload?.measurement_id || '0000')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(-8) || 'session';
      const fileName = `${stamp}_${shortId}.json`;
      const filePath = path.join(this.failedQueueDir, fileName);
      const record = {
        failed_at: new Date().toISOString(),
        error: err?.message || String(err),
        measurement_id: session?.measurementId || payload?.measurement_id || null,
        hardware_id: session?.hardwareId || payload?.hardware_id || null,
        payload,
      };
      fs.writeFileSync(filePath, JSON.stringify(record, null, 2) + '\n', 'utf8');
      return filePath;
    } catch (fsErr) {
      this.logger.error(`[collector] Gagal menyimpan spool lokal: ${fsErr.message}`);
      return null;
    }
  }

  async retryFailedQueue() {
    if (!this.failedQueueDir || this.retryingFailedQueue || !fs.existsSync(this.failedQueueDir)) {
      return { retried: 0, succeeded: 0, remaining: 0 };
    }
    this.retryingFailedQueue = true;
    let retried = 0;
    let succeeded = 0;
    try {
      const files = fs.readdirSync(this.failedQueueDir).filter((f) => f.endsWith('.json')).sort();
      let abortedNonRetryable = false;
      for (const fileName of files) {
        if (abortedNonRetryable) break;
        const filePath = path.join(this.failedQueueDir, fileName);
        let record;
        try {
          record = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        } catch (parseErr) {
          this.logger.warn(`[collector] File spool rusak (${fileName}): ${parseErr.message}`);
          continue;
        }
        if (!record?.payload) continue;
        retried++;

        let taskRetryable = true;
        await this.enqueueTask(null, async () => {
          try {
            const res = await this.appsScript.postAction('finalize_sheet', record.payload, { maxRetries: 3 });
            succeeded++;
            try {
              fs.unlinkSync(filePath);
            } catch {
              // Abaikan bila file sudah terhapus
            }
            this.logger.log(
              `[collector] Pemulihan antrean lokal berhasil -> ${res?.sheet_name || record.payload.sheet_name || fileName}`
            );
          } catch (retryErr) {
            taskRetryable = retryErr?.retryable !== false;
            this.logger.warn(`[collector] Pemulihan antrean lokal (${fileName}) tertunda: ${retryErr.message}`);
          }
        });

        if (!taskRetryable) {
          abortedNonRetryable = true;
        }
      }
    } finally {
      this.retryingFailedQueue = false;
    }
    const remaining = fs.existsSync(this.failedQueueDir)
      ? fs.readdirSync(this.failedQueueDir).filter((f) => f.endsWith('.json')).length
      : 0;
    return { retried, succeeded, remaining };
  }

  async flushAll() {
    for (const session of this.sessions.values()) {
      this.flushPendingBatch(session);
    }
    await this.globalChain;
  }
}

