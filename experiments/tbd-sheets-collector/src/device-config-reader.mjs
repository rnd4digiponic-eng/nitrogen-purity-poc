import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { V24_DEFAULTS } from './stability-engine.mjs';

function pickNumber(candidate, fallback) {
  const num = Number(candidate);
  return Number.isFinite(num) ? num : fallback;
}

export class DeviceConfigReader {
  constructor(options = {}) {
    this.sqlitePath = options.sqlitePath ?? '';
    this.liveConfigs = new Map();
    this.logger = options.logger ?? console;
  }

  /**
   * Perbarui cache konfigurasi secara pasif dari lalu lintas MQTT response
   * (config.read, config.update, calibration.auto.start, calibration.manual.apply, device.snapshot.read).
   */
  observeResponse(hardwareId, payload) {
    if (!hardwareId || !payload || typeof payload !== 'object') return;
    if (payload.status !== 'completed') return;
    const data = payload.data || {};
    const prev = this.liveConfigs.get(hardwareId) || {};
    const next = { ...prev };

    if (payload.name === 'config.read') {
      if (data.stability && typeof data.stability === 'object') {
        if (data.stability.window_samples !== undefined) next.window_samples = Number(data.stability.window_samples);
        if (data.stability.min_stable_duration_ms !== undefined) next.min_stable_duration_ms = Number(data.stability.min_stable_duration_ms);
        if (data.stability.max_range_percent !== undefined) next.max_range_percent = Number(data.stability.max_range_percent);
        if (data.stability.max_stddev_percent !== undefined) next.max_stddev_percent = Number(data.stability.max_stddev_percent);
        if (data.stability.max_abs_slope_percent_per_s !== undefined) next.max_abs_slope_percent_per_s = Number(data.stability.max_abs_slope_percent_per_s);
      }
      if (data.calibration?.factor !== undefined) {
        next.calibration_factor = Number(data.calibration.factor);
      }
      if (data.measurement?.other_gases_percent !== undefined) {
        next.other_gases_percent = Number(data.measurement.other_gases_percent);
      }
      next.config_source = `mqtt:config.read(rev=${data.config_revision ?? '?'})`;
      this.liveConfigs.set(hardwareId, next);
      return;
    }

    if (payload.name === 'device.snapshot.read' && data.calibration?.factor !== undefined) {
      next.calibration_factor = Number(data.calibration.factor);
      if (!next.config_source) next.config_source = 'mqtt:device.snapshot.read';
      this.liveConfigs.set(hardwareId, next);
      return;
    }

    if ((payload.name === 'calibration.auto.start' || payload.name === 'calibration.manual.apply') && data.new_factor !== undefined) {
      next.calibration_factor = Number(data.new_factor);
      next.config_source = `mqtt:${payload.name}`;
      this.liveConfigs.set(hardwareId, next);
    }
  }

  observeCommand(hardwareId, payload) {
    if (!hardwareId || !payload || payload.name !== 'config.update') return;
    const changes = payload.data?.changes;
    if (!Array.isArray(changes)) return;
    const prev = this.liveConfigs.get(hardwareId) || {};
    const next = { ...prev };
    const mapping = {
      'stability.window_samples': 'window_samples',
      'stability.min_stable_duration_ms': 'min_stable_duration_ms',
      'stability.max_range_percent': 'max_range_percent',
      'stability.max_stddev_percent': 'max_stddev_percent',
      'stability.max_abs_slope_percent_per_s': 'max_abs_slope_percent_per_s',
      'measurement.other_gases_percent': 'other_gases_percent',
      'calibration.factor': 'calibration_factor',
    };
    for (const item of changes) {
      const target = mapping[item?.path];
      if (target && item?.value !== undefined) {
        next[target] = Number(item.value);
      }
    }
    next.config_source = 'mqtt:config.update';
    this.liveConfigs.set(hardwareId, next);
  }

  readFromSqlite(hardwareId) {
    if (!this.sqlitePath || !fs.existsSync(this.sqlitePath)) return null;
    let db = null;
    try {
      db = new DatabaseSync(this.sqlitePath, { readOnly: true });
      const dev = db.prepare('SELECT id FROM devices WHERE hardware_id = ? LIMIT 1').get(hardwareId);
      if (!dev) return null;

      const out = {};
      let sourceParts = [];

      const cfgRow = db.prepare('SELECT revision, config FROM device_configs WHERE device_id = ? LIMIT 1').get(dev.id);
      if (cfgRow?.config) {
        const parsed = JSON.parse(cfgRow.config);
        const stab = parsed.stability || {};
        const meas = parsed.measurement || {};
        const cal = parsed.calibration || {};
        if (stab.window_samples !== undefined) out.window_samples = Number(stab.window_samples);
        if (stab.min_stable_duration_ms !== undefined) out.min_stable_duration_ms = Number(stab.min_stable_duration_ms);
        if (stab.max_range_percent !== undefined) out.max_range_percent = Number(stab.max_range_percent);
        if (stab.max_stddev_percent !== undefined) out.max_stddev_percent = Number(stab.max_stddev_percent);
        if (stab.max_abs_slope_percent_per_s !== undefined) out.max_abs_slope_percent_per_s = Number(stab.max_abs_slope_percent_per_s);
        if (meas.other_gases_percent !== undefined) out.other_gases_percent = Number(meas.other_gases_percent);
        if (cal.factor !== undefined) out.calibration_factor = Number(cal.factor);
        sourceParts.push(`sqlite:device_configs(rev=${cfgRow.revision})`);
      }

      const calRow = db.prepare(
        'SELECT new_factor FROM calibrations WHERE device_id = ? ORDER BY COALESCE(occurred_at, received_at) DESC LIMIT 1'
      ).get(dev.id);
      if (calRow?.new_factor !== undefined && out.calibration_factor === undefined) {
        out.calibration_factor = Number(calRow.new_factor);
        sourceParts.push('sqlite:calibrations');
      }

      const measRow = db.prepare(
        "SELECT calibration_factor, other_gases_percent FROM measurements WHERE device_id = ? AND status = 'completed' ORDER BY completed_at DESC LIMIT 1"
      ).get(dev.id);
      if (measRow) {
        if (out.calibration_factor === undefined && measRow.calibration_factor !== null) {
          out.calibration_factor = Number(measRow.calibration_factor);
          sourceParts.push('sqlite:last_measurement');
        }
        if (out.other_gases_percent === undefined && measRow.other_gases_percent !== null) {
          out.other_gases_percent = Number(measRow.other_gases_percent);
        }
      }

      if (sourceParts.length === 0) return null;
      out.config_source = sourceParts.join(' + ');
      return out;
    } catch (err) {
      this.logger.warn(`[config-reader] Gagal membaca SQLite secara read-only: ${err.message}`);
      return null;
    } finally {
      try {
        db?.close();
      } catch {
        // abaikan error penutupan handle read-only
      }
    }
  }

  resolve(hardwareId, timeoutS = V24_DEFAULTS.timeout_s) {
    const dbCfg = this.readFromSqlite(hardwareId) || {};
    const liveCfg = this.liveConfigs.get(hardwareId) || {};
    const merged = { ...V24_DEFAULTS, ...dbCfg, ...liveCfg };

    let source = liveCfg.config_source || dbCfg.config_source || 'V2.4 default';
    if (liveCfg.config_source && dbCfg.config_source && !liveCfg.config_source.startsWith('mqtt:config.read')) {
      source = `${dbCfg.config_source} + ${liveCfg.config_source}`;
    }

    return {
      window_samples: pickNumber(merged.window_samples, V24_DEFAULTS.window_samples),
      min_stable_duration_ms: pickNumber(merged.min_stable_duration_ms, V24_DEFAULTS.min_stable_duration_ms),
      max_range_percent: pickNumber(merged.max_range_percent, V24_DEFAULTS.max_range_percent),
      max_stddev_percent: pickNumber(merged.max_stddev_percent, V24_DEFAULTS.max_stddev_percent),
      max_abs_slope_percent_per_s: pickNumber(merged.max_abs_slope_percent_per_s, V24_DEFAULTS.max_abs_slope_percent_per_s),
      calibration_factor: pickNumber(merged.calibration_factor, V24_DEFAULTS.calibration_factor),
      other_gases_percent: pickNumber(merged.other_gases_percent, V24_DEFAULTS.other_gases_percent),
      timeout_s: pickNumber(timeoutS, V24_DEFAULTS.timeout_s),
      config_source: source,
    };
  }
}

