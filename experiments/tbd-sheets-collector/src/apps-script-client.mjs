import { setTimeout as delay } from 'node:timers/promises';

function summarizeHtmlResponse(htmlText) {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(htmlText);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';
  const bodySnippet = htmlText
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
  const hint = title || bodySnippet || 'HTML tanpa detail';
  return `Apps Script mengembalikan HTML (${hint}). Cek status deployment/izin "Anyone" atau error runtime pada Apps Script.`;
}

export class AppsScriptClient {
  constructor(options = {}) {
    this.url = options.url ?? '';
    this.secret = options.secret ?? '';
    this.timeoutMs = Number(options.timeoutMs ?? 60000);
    this.maxRetries = Math.max(1, Number(options.maxRetries ?? 4));
    this.retryBaseDelayMs = Number(options.retryBaseDelayMs ?? 2000);
    this.dryRun = Boolean(options.dryRun);
    this.logger = options.logger ?? console;
    this.dryRunLog = [];
    this.dryRunSeq = 1;
  }

  async checkHealth() {
    if (this.dryRun) {
      return { ok: true, dry_run: true, status: 200, elapsedMs: 0, service: 'dry-run', error: null };
    }
    if (!this.url || this.url.includes('GANTI_DENGAN_DEPLOYMENT_ID_ANDA')) {
      return {
        ok: false,
        status: null,
        elapsedMs: 0,
        service: null,
        error: 'APPS_SCRIPT_WEBAPP_URL belum diisi dengan URL deployment Google Apps Script yang valid.',
      };
    }

    const t0 = Date.now();
    try {
      const response = await fetch(this.url, {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(15000),
      });
      const elapsedMs = Date.now() - t0;
      const text = await response.text();
      const trimmed = text.trim();
      if (trimmed.startsWith('<')) {
        return {
          ok: false,
          status: response.status,
          elapsedMs,
          service: null,
          error: summarizeHtmlResponse(trimmed),
        };
      }
      const json = JSON.parse(trimmed);
      return {
        ok: Boolean(response.ok && json && json.ok !== false),
        status: response.status,
        elapsedMs,
        service: json?.service || 'apps-script',
        error: json?.ok === false ? (json.error || `HTTP ${response.status}`) : null,
      };
    } catch (err) {
      const msg = err && (err.name === 'TimeoutError' || err.name === 'AbortError')
        ? 'Apps Script health-check timeout setelah 15000ms'
        : (err?.message || String(err));
      return {
        ok: false,
        status: null,
        elapsedMs: Date.now() - t0,
        service: null,
        error: msg,
      };
    }
  }

  async postAction(action, body = {}, options = {}) {
    const payload = { action, ...body };
    if (this.secret) {
      payload.secret = this.secret;
    }

    if (this.dryRun) {
      return this.handleDryRun(action, payload);
    }

    if (!this.url || this.url.includes('GANTI_DENGAN_DEPLOYMENT_ID_ANDA')) {
      throw new Error('APPS_SCRIPT_WEBAPP_URL belum diisi dengan URL deployment Google Apps Script yang valid.');
    }

    const maxRetries = Math.max(1, Number(options.maxRetries ?? this.maxRetries));
    let lastErr = null;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const response = await fetch(this.url, {
          method: 'POST',
          redirect: 'follow',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(this.timeoutMs),
        });

        const text = await response.text();
        const trimmed = text.trim();
        if (trimmed.startsWith('<')) {
          const htmlErr = new Error(summarizeHtmlResponse(trimmed));
          htmlErr.retryable = true;
          throw htmlErr;
        }

        const json = JSON.parse(trimmed);
        if (!response.ok || json.ok === false) {
          const apiErr = new Error(json.error || `HTTP ${response.status}`);
          apiErr.code = json.error || `HTTP_${response.status}`;
          apiErr.retryable = json.retryable !== false;
          throw apiErr;
        }
        return json;
      } catch (err) {
        let normalizedErr = err;
        if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
          normalizedErr = new Error(`Apps Script timeout setelah ${this.timeoutMs}ms`);
          normalizedErr.code = 'TIMEOUT';
          normalizedErr.retryable = true;
        }
        lastErr = normalizedErr;
        if (normalizedErr && normalizedErr.retryable === false) {
          throw normalizedErr;
        }
        if (attempt < maxRetries) {
          let backoffMs = Math.min(20000, this.retryBaseDelayMs * Math.pow(2, attempt - 1));
          if (normalizedErr && normalizedErr.code === 'LOCK_BUSY' && this.retryBaseDelayMs >= 500) {
            backoffMs = Math.min(20000, Math.max(3000 * attempt, backoffMs));
          }
          this.logger.warn(`[apps-script] ${action} gagal percobaan ${attempt}/${maxRetries}: ${normalizedErr.message}. Ulang dalam ${backoffMs}ms...`);
          await delay(backoffMs);
        }
      }
    }

    throw lastErr;
  }

  handleDryRun(action, payload) {
    this.dryRunLog.push({
      action,
      timestamp: new Date().toISOString(),
      payload,
    });

    if (action === 'init_sheet') {
      const shortId = String(payload.measurement_id || '0000').replace(/-/g, '').slice(-4);
      const sheetName = `Uji_DryRun_${shortId}_${String(this.dryRunSeq++).padStart(2, '0')}`;
      return { ok: true, dry_run: true, action, sheet_name: sheetName, measurement_id: payload.measurement_id };
    }
    if (action === 'append_samples') {
      const list = payload.samples || [];
      return {
        ok: true,
        dry_run: true,
        action,
        sheet_name: payload.sheet_name,
        written: list.length,
        last_idx: list.length ? list[list.length - 1].idx : 0,
      };
    }
    if (action === 'finalize_sheet') {
      return {
        ok: true,
        dry_run: true,
        action,
        sheet_name: payload.sheet_name,
        charts_generated: 4,
      };
    }
    return { ok: true, dry_run: true, action };
  }
}

