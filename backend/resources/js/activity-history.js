import {setupDialogDismiss} from './dialog-dismiss.js';
import {copyMeasurementId} from './measurement-dialog.js';
import {localizeDashboardTimes} from './dashboard-time.js';

export function projectionParams(search) {
    const params = Object.fromEntries(new URLSearchParams(search));
    delete params.activity_detail; delete params.activity_kind; delete params.measurement_detail;
    return {...params, panels:1, section:params.section || 'live'};
}

export function historyVersion(html) {
    return html.match(/data-history-snapshot="([a-f0-9]{64})"/)?.[1] ?? null;
}

export function setupActivityHistory(onApply = () => {}) {
    const panel = document.querySelector('[data-panel="history"]');
    const apply = document.querySelector('[data-history-apply]');
    const feedback = document.querySelector('[data-history-feedback]');
    let pending;
    const timezone = document.querySelector('[data-history-timezone]');
    // Preserve an explicitly selected date range's timezone on pagination and refresh.
    if (timezone && !new URLSearchParams(location.search).has('history_timezone')) {
        timezone.value = Intl.DateTimeFormat().resolvedOptions().timeZone;
        document.querySelector('[data-history-zone-label]').textContent = timezone.value;
    }
    apply?.addEventListener('click', () => {
        if (!pending) return;
        if (panel.querySelector('[data-busy=true],[data-pending]') || document.querySelector('dialog[open]')) {
            feedback.textContent = 'Tunggu aksi selesai atau tutup rincian sebelum memperbarui daftar.'; return;
        }
        const position = window.scrollY;
        panel.innerHTML = pending; pending = null; apply.hidden = true;
        feedback.textContent = 'Daftar diperbarui.';
        onApply();
        document.querySelector('.history-jumps a')?.focus({preventScroll:true});
        window.scrollTo({top:position, behavior:'instant'});
    });
    setupActivityDialog();
    return html => {
        if (!apply) return false;
        const version = historyVersion(html);
        if (version && version !== panel.querySelector('[data-history-snapshot]')?.dataset.historySnapshot) {
            pending = html;
            if (apply.hidden) feedback.textContent = 'Pembaruan riwayat tersedia.';
            apply.hidden = false;
        } else { if (pending) feedback.textContent = ''; pending = null; apply.hidden = true; }
        return true;
    };
}

function setupActivityDialog() {
    if (!document.querySelector('[data-activity-detail], .history-toolbar')) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'technical-dialog measurement-dialog activity-dialog';
    dialog.setAttribute('aria-labelledby', 'activity-dialog-title');
    dialog.innerHTML = '<header><h2 id="activity-dialog-title">Rincian aktivitas</h2><button type="button" class="secondary" data-activity-close>Tutup</button></header><p class="hint" data-activity-feedback role="status"></p><div data-activity-body></div>';
    document.body.append(dialog); setupDialogDismiss(dialog);
    const body = dialog.querySelector('[data-activity-body]');
    const feedback = dialog.querySelector('[data-activity-feedback]');
    let controller, origin, currentId, currentKind, active = false;
    const finishClose = () => {
        if (dialog.open || !active) return;
        active = false;
        controller?.abort(); body.replaceChildren(); origin?.focus({preventScroll:true});
    };
    dialog.querySelector('[data-activity-close]').addEventListener('click', () => { dialog.close(); finishClose(); });
    dialog.addEventListener('close', finishClose);
    document.addEventListener('click', async event => {
        const copy = event.target.closest('[data-copy-activity]');
        if (copy && dialog.contains(copy)) {
            if (copy.disabled) return;
            copy.disabled = true;
            const copied = await copyMeasurementId(copy.dataset.copyActivity);
            if (!dialog.open || !copy.isConnected) return;
            copy.parentElement.querySelector('[data-copy-feedback]').textContent = copied ? 'ID disalin.' : 'Penyalinan tidak tersedia. Pilih teks ID untuk menyalinnya.';
            copy.disabled = false; copy.focus({preventScroll:true}); return;
        }
        const trigger = event.target.closest('[data-activity-detail]');
        if (!trigger) return;
        event.preventDefault(); controller?.abort();
        const request = new AbortController(); controller = request;
        currentId = trigger.dataset.activityDetail; currentKind = trigger.dataset.activityKind;
        if (!dialog.open) { origin = trigger; active = true; dialog.showModal(); }
        dialog.querySelector('h2').textContent = currentKind === 'alarm' ? 'Rincian alarm' : 'Rincian perintah';
        body.replaceChildren(); feedback.textContent = 'Memuat rincian…';
        dialog.querySelector('[data-activity-close]').focus();
        try {
            const response = await fetch(trigger.href, {signal:request.signal, headers:{Accept:'application/json'}, credentials:'same-origin', cache:'no-store'});
            if (!response.ok) throw new Error('unavailable');
            const data = await response.json();
            if (request.signal.aborted || !dialog.open || controller !== request) return;
            if (data.id !== currentId || data.kind !== currentKind || typeof data.html !== 'string') throw new Error('invalid');
            body.innerHTML = data.html; localizeDashboardTimes(body); feedback.textContent = '';
        } catch (error) {
            if (error.name !== 'AbortError' && controller === request && dialog.open) feedback.textContent = 'Rincian belum dapat dimuat. Tutup lalu buka kembali untuk mencoba lagi.';
        }
    });
}
