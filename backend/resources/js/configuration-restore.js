import {reasonValidation} from './workbench-feedback.js';
import {setupDialogDismiss} from './dialog-dismiss.js';

const valueAt = (values, path) => path.split('.').reduce((value, key) => value?.[key], values);

export function restorePlan(configuration, defaults) {
    const groups = new Map();
    for (const [path, value] of Object.entries(defaults.values)) {
        if (valueAt(configuration?.values, path) === value) continue;
        const group = path.split('.')[0];
        if (!groups.has(group)) groups.set(group, []);
        groups.get(group).push({path, value});
    }
    return [...groups].map(([group, changes]) => ({group, changes}));
}

// Each category is atomic; the entire restore is deliberately not presented as atomic.
export async function runRestore({plan, revision, current, send, blocked, progress}) {
    for (const batch of plan) {
        const reason = blocked();
        if (reason) throw new Error(reason);
        if (current()?.revision !== revision) throw new Error('Revisi berubah. Baca konfigurasi dan tinjau ulang sebelum melanjutkan.');
        progress(batch.group, 'Mengirim…');
        let command;
        try { command = await send(batch.changes, revision); }
        catch (error) { progress(batch.group, 'Belum terkonfirmasi. Periksa riwayat.'); throw error; }
        if (command?.status !== 'completed') {
            progress(batch.group, command?.status ? 'Tidak berhasil diterapkan' : 'Belum terkonfirmasi');
            throw new Error('Pemulihan dihentikan. Periksa Detail teknis dan baca konfigurasi sebelum mencoba kembali.');
        }
        progress(batch.group, 'Diterapkan');
        const confirmed = current();
        if (confirmed?.revision !== revision + 1 || batch.changes.some(change => valueAt(confirmed.values, change.path) !== change.value)) {
            throw new Error('Tahap ini selesai, tetapi konfigurasi terbaru belum dapat diverifikasi. Baca konfigurasi sebelum melanjutkan.');
        }
        revision = confirmed.revision;
    }
    return revision;
}

export function setupConfigurationRestore({root, current, drafts, request, availability, feedback, errorMessage, display}) {
    const trigger = root.querySelector('[data-restore-defaults]');
    if (!trigger) return {refresh() {}};
    const defaults = window.NP_CONFIG_DEFAULTS;
    const origin = root.querySelector('[data-config-restore]');
    const progressList = origin.querySelector('[data-restore-progress]');
    const groups = [...root.querySelectorAll('[data-config-group]')];
    const title = name => groups.find(group => group.dataset.configGroup === name)?.querySelector('summary>span').textContent ?? name;
    const dialog = document.createElement('dialog');
    dialog.className = 'technical-dialog configuration-dialog';
    dialog.setAttribute('aria-labelledby', 'restore-title');
    dialog.innerHTML = '<header><h2 id="restore-title">Pulihkan ke default</h2><button type="button" class="secondary" data-close>Tutup</button></header><p data-profile></p><p>Faktor dan metode kalibrasi serta pengaturan Wi-Fi dipertahankan. Nilai TBD menggunakan default sementara pada acuan ini.</p><div data-restore-review></div><p class="hint">Perubahan dikirim per kategori. Jika satu tahap gagal, tahap berikutnya dihentikan; kategori yang sudah berhasil tetap diterapkan.</p><form novalidate><label>Alasan pemulihan<input name="reason" required maxlength="79" autocomplete="off"></label><p role="status" data-restore-warning></p><div class="config-form-actions"><button type="button" class="secondary" data-back>Kembali</button><button type="submit" class="danger">Terapkan default</button></div></form>';
    document.body.append(dialog); setupDialogDismiss(dialog);
    dialog.querySelector('[data-profile]').textContent = `Acuan: Role Project ${defaults.version}`;
    const form = dialog.querySelector('form'), save = form.querySelector('[type=submit]');
    const reasonCheck = reasonValidation(form.elements.reason, 'restore-reason-error', 'alasan pemulihan');
    const warning = dialog.querySelector('[data-restore-warning]'), review = dialog.querySelector('[data-restore-review]');
    let snapshot, plan = [], running = false, applied = 0;
    for (const button of dialog.querySelectorAll('[data-back],[data-close]')) button.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => { if (!dialog.open && !running) trigger.focus({preventScroll:true}); });
    const block = () => {
        if (drafts()) return 'Selesaikan atau batalkan draf perubahan terlebih dahulu. Draf Anda tetap dipertahankan.';
        if (!Number.isInteger(current()?.revision)) return 'Belum ada revisi konfigurasi tersimpan. Baca konfigurasi terlebih dahulu.';
        return origin.dataset.sendBlocked || '';
    };
    function refresh() {
        if (!dialog.open) return;
        const message = snapshot?.revision !== current()?.revision ? 'Revisi berubah. Tutup dan buka kembali tinjauan pemulihan.' : block();
        warning.textContent = message || (!plan.length ? 'Semua parameter sudah sesuai default.' : '');
        save.disabled = running || Boolean(message) || !plan.length;
    }
    origin.addEventListener('config-availability', refresh);
    trigger.addEventListener('click', () => {
        if (running) return;
        reasonCheck.clear(); snapshot = current(); plan = restorePlan(snapshot, defaults); review.replaceChildren();
        for (const batch of plan) {
            const heading = document.createElement('h3'); heading.textContent = title(batch.group);
            const list = document.createElement('dl'); list.className = 'config-review-values';
            for (const change of batch.changes) {
                const field = window.NP_CONFIG_FIELDS[change.path], row = document.createElement('div');
                const label = document.createElement('dt'), value = document.createElement('dd');
                label.textContent = field.label + (defaults.provisional.includes(change.path) ? ' · TBD' : '');
                value.textContent = `${display(valueAt(snapshot?.values, change.path), field)} → ${display(change.value, field)}`;
                row.append(label, value); list.append(row);
            }
            review.append(heading, list);
        }
        dialog.showModal(); availability(); refresh(); dialog.querySelector('[data-close]').focus();
    });
    form.elements.reason.addEventListener('input', () => form.elements.reason.setCustomValidity(''));
    form.addEventListener('submit', async event => {
        event.preventDefault(); availability(); refresh(); if (save.disabled) return;
        const reason = form.elements.reason.value.trim();
        if (!reasonCheck.validate()) return;
        running = true; applied = 0; trigger.disabled = true; root.dataset.restoreBusy = 'true';
        groups.forEach(group => { group.inert = true; });
        dialog.close(); progressList.replaceChildren(); progressList.hidden = false;
        const rows = new Map(plan.map(batch => {
            const row = document.createElement('li'); row.textContent = `${title(batch.group)} · Belum dikirim`; progressList.append(row);
            return [batch.group, row];
        }));
        const guard = event => { event.preventDefault(); event.returnValue = ''; };
        window.addEventListener('beforeunload', guard);
        try {
            await runRestore({plan, revision:snapshot.revision, current,
                blocked:() => { availability(); return block(); },
                send:async (changes, revision) => {
                    const response = await request(`/api/v1/devices/${window.NP_DEVICE_ID}/config`, 'patch', {data:{expected_revision:revision, changes, reason}, ttl_seconds:60}, true, origin, true);
                    return response.data?.data;
                },
                progress:(group, state) => { rows.get(group).textContent = `${title(group)} · ${state}`; if (state === 'Diterapkan') applied++; },
            });
            feedback(origin, `Pemulihan default ${defaults.version} selesai. ${applied} kategori diterapkan.`, false, 'success');
            form.elements.reason.value = '';
        } catch (error) {
            feedback(origin, `${applied} dari ${plan.length} kategori diterapkan. ${error.response ? errorMessage(error) : error.message}`, true);
        } finally {
            running = false; delete root.dataset.restoreBusy; groups.forEach(group => { group.inert = false; });
            trigger.disabled = false; window.removeEventListener('beforeunload', guard); availability();
            origin.querySelector('.form-feedback').focus({preventScroll:true});
        }
    });
    return {refresh};
}
