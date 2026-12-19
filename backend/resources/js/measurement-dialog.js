import {setupDialogDismiss} from './dialog-dismiss.js';
import {setupHoverHelp} from './hover-help.js';
import {localizeDashboardTimes} from './dashboard-time.js';

export async function copyMeasurementId(text) {
    try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; } } catch {}
    // HTTP LAN deployments may not expose the Clipboard API.
    const field = document.createElement('textarea');
    const focus = document.activeElement;
    field.value = text; field.className = 'clipboard-copy-field';
    (document.querySelector('dialog[open]') ?? document.body).append(field);
    field.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch {}
    field.remove(); focus?.focus({preventScroll:true});
    return copied;
}

export function setupMeasurementDialog() {
    if (!document.querySelector('#measurement-history, .measurement-details-content')) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'technical-dialog measurement-dialog';
    dialog.setAttribute('aria-labelledby', 'measurement-dialog-title');
    dialog.innerHTML = '<header><h2 id="measurement-dialog-title">Rincian pengukuran</h2><button type="button" class="secondary" data-close-measurement>Tutup</button></header><p class="hint" data-dialog-feedback role="status"></p><div data-measurement-dialog-body></div>';
    document.body.append(dialog); setupDialogDismiss(dialog);
    const body = dialog.querySelector('[data-measurement-dialog-body]');
    const status = dialog.querySelector('[data-dialog-feedback]');
    let controller, triggerId;
    const close = () => dialog.close();
    dialog.querySelector('[data-close-measurement]').addEventListener('click', close);
    dialog.addEventListener('close', () => {
        // A queued close event must not erase a dialog that was reopened meanwhile.
        if (dialog.open) return;
        controller?.abort(); body.replaceChildren();
        [...document.querySelectorAll('[data-measurement-detail]')].find(el => el.dataset.measurementDetail === triggerId)?.focus({preventScroll:true});
    });
    dialog.addEventListener('keydown', event => {
        if (event.key === 'Escape' && dialog.querySelector('.help-tip[open]')) {
            event.preventDefault();
            dialog.querySelectorAll('.help-tip[open]').forEach(tip => { tip.open = false; });
        }
    });
    document.addEventListener('click', async event => {
        const copy = event.target.closest('[data-copy-measurement]');
        if (copy) {
            if (copy.disabled) return;
            copy.disabled = true;
            const message = copy.parentElement.querySelector('[data-copy-feedback]');
            const copied = await copyMeasurementId(copy.dataset.copyMeasurement);
            message.textContent = copied ? 'ID disalin.' : 'Penyalinan tidak tersedia. Pilih teks ID untuk menyalinnya.';
            copy.disabled = false; copy.focus({preventScroll:true});
            return;
        }
        const trigger = event.target.closest('[data-measurement-detail]');
        if (!trigger) return;
        event.preventDefault(); controller?.abort();
        const request = new AbortController(); controller = request;
        triggerId = trigger.dataset.measurementDetail;
        body.replaceChildren(); status.textContent = 'Memuat rincian pengukuran…';
        dialog.showModal();
        dialog.querySelector('[data-close-measurement]').focus();
        try {
            const response = await fetch(trigger.href, {signal:request.signal, headers:{Accept:'application/json'}, credentials:'same-origin', cache:'no-store'});
            if (!response.ok) throw new Error('unavailable');
            const data = await response.json();
            if (request.signal.aborted || !dialog.open) return;
            if (data.id !== triggerId || typeof data.html !== 'string') throw new Error('invalid');
            body.innerHTML = data.html;
            setupHoverHelp(body); localizeDashboardTimes(body);
            status.textContent = 'Rincian untuk pengukuran yang dipilih. Tutup dan buka kembali untuk memperbarui data.';
        } catch (error) {
            if (error.name !== 'AbortError' && controller === request) status.textContent = 'Rincian belum dapat dimuat. Tutup lalu buka kembali untuk mencoba lagi.';
        }
    });
}
