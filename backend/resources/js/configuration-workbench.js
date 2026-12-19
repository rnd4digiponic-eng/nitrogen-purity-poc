import {commandKind, commandPhase, reasonValidation, setFieldError, numericFieldMessage} from './workbench-feedback.js';
import {setupConfigurationRestore} from './configuration-restore.js';
import {setupDialogDismiss} from './dialog-dismiss.js';
import {setupHoverHelp} from './hover-help.js';
import {statusLabel, terminalStatuses} from './dashboard-utils.js';
import {setupNumericStepper} from './numeric-stepper.js';

export const configValue = (values, path) => path.split('.').reduce((item, key) => item?.[key], values);
export function configChanges(original, entered) {
    return Object.entries(entered).filter(([path, value]) => configValue(original, path) !== value).map(([path, value]) => ({path, value}));
}
export function configDisplay(value, field) {
    if (value === undefined || value === null) return '—';
    if (typeof value === 'boolean') return value ? 'Aktif' : 'Nonaktif';
    if (typeof value === 'number') return `${field.decimals !== undefined ? (value / field.scale).toFixed(field.decimals) : value / field.scale}${field.unit ? ` ${field.unit}` : ''}`;
    return ({auto:'Otomatis', manual:'Manual', factory:'Pabrik'})[value] ?? String(value);
}
export function configInputValue(value, field, rule) {
    if (rule[0] === 'boolean') return Boolean(value);
    if (String(value).trim() === '') throw new Error('Isi nilai terlebih dahulu.');
    const scaled = Number(value) * field.scale;
    // Decimal seconds are exact to one millisecond; absorb binary floating point noise only.
    const result = rule[0] === 'integer' && Math.abs(scaled - Math.round(scaled)) < 1e-7 ? Math.round(scaled) : scaled;
    const message = rule[0] === 'integer' ? numericFieldMessage(value, rule[1] / field.scale, rule[2] / field.scale, field.scale)
        : !Number.isFinite(result) ? 'Masukkan angka yang valid.' : result < rule[1] ? `Nilai minimum ${rule[1] / field.scale}.` : result > rule[2] ? `Nilai maksimum ${rule[2] / field.scale}.` : '';
    if (message) throw new Error(message);
    return result;
}
export function configRelations(values, entered) {
    const value = path => entered[path] ?? configValue(values, path);
    if (Object.keys(entered).some(path => path.startsWith('pressure.'))) {
        const clear = value('pressure.clear_mbar'), warning = value('pressure.warning_mbar'), trip = value('pressure.trip_mbar');
        if ([clear, warning, trip].every(Number.isFinite) && !(clear < warning && warning < trip)) return 'Batas pemulihan harus lebih kecil dari peringatan, dan peringatan lebih kecil dari trip.';
    }
    if (Object.keys(entered).some(path => path.startsWith('calibration.'))) {
        const min = value('calibration.ambient_min_percent'), max = value('calibration.ambient_max_percent');
        if (Number.isFinite(min) && Number.isFinite(max) && min >= max) return 'Batas bawah O₂ mentah ambien harus lebih kecil dari batas atas.';
    }
    return '';
}
export function configCommandFeedback(command) {
    if (command?.status === 'completed') return command.name === 'config.read' ? 'Konfigurasi berhasil dibaca.' : 'Perubahan konfigurasi berhasil diterapkan.';
    const status = `${command?.name === 'config.read' ? 'Pembacaan konfigurasi' : 'Penyimpanan konfigurasi'} · ${statusLabel(command?.status)}`;
    if (!terminalStatuses.has(command?.status)) return status;
    const guidance = {
        CONFIG_REVISION_CONFLICT:'Konfigurasi sudah berubah. Baca konfigurasi terbaru, lalu tinjau kembali draf Anda.',
        DEVICE_BUSY:'Perangkat sedang menjalankan operasi lain. Tunggu hingga selesai sebelum mencoba kembali.',
        CONFIG_VALUE_OUT_OF_RANGE:'Parameter ditolak perangkat. Periksa nilai, batas, dan hubungan antar pengaturan.',
        CONFIG_CORRUPT:'Penyimpanan konfigurasi perangkat bermasalah. Periksa perangkat sebelum mencoba kembali.',
        INVALID_STATE:'Kondisi perangkat belum mengizinkan perubahan ini. Perbarui kondisi perangkat.',
    }[command.error_code];
    return `${status}. ${guidance ?? (['terminal_timeout','expired','publish_failed'].includes(command.status)
        ? 'Periksa riwayat dan baca konfigurasi sebelum mengirim ulang.'
        : 'Periksa penyebab pada Detail teknis, lalu tinjau kembali pengaturan.')}`;
}

export function configRefreshFeedback(command) {
    return `${configCommandFeedback(command)} Tampilan terbaru belum berhasil dimuat.`;
}

export function configRequestError(error, fallback) {
    const code = error.response?.data?.error?.code ?? error.response?.data?.message;
    if (['CONFIG_REVISION_CONFLICT','CONFIG_VALUE_OUT_OF_RANGE','DEVICE_BUSY','CONFIG_CORRUPT'].includes(code)) {
        return configCommandFeedback({name:'config.update',status:'rejected',error_code:code});
    }
    return fallback(error);
}

function node(tag, text, className) {
    const item = document.createElement(tag);
    if (text !== undefined) item.textContent = text;
    if (className) item.className = className;
    return item;
}

export function setupConfigurationWorkbench({request, feedback, errorMessage, availability}) {
    const root = document.querySelector('#config-editor');
    if (!root) return {config() {}, projection() { return false; }};
    let configuration = window.NP_CONFIG, reviewing;
    for (const button of root.querySelectorAll('[data-config-expand]')) {
        const help = button.parentElement;
        let timer, held = false, origin;
        const stop = () => { clearTimeout(timer); timer = undefined; };
        button.addEventListener('pointerdown', event => {
            if (event.pointerType !== 'touch' || !event.isPrimary) return;
            stop(); held = false; origin = {x:event.clientX, y:event.clientY};
            timer = setTimeout(() => { held = true; help.classList.add('help-held'); }, 500);
        });
        button.addEventListener('pointermove', event => {
            if (origin && Math.hypot(event.clientX-origin.x, event.clientY-origin.y) > 10) stop();
        });
        for (const name of ['pointerup','pointercancel','pointerleave']) button.addEventListener(name, stop);
        button.addEventListener('contextmenu', event => event.preventDefault());
        button.addEventListener('click', event => {
            if (!held) return;
            event.preventDefault(); event.stopImmediatePropagation(); held = false;
        }, true);
        document.addEventListener('pointerdown', event => {
            if (!help.contains(event.target)) help.classList.remove('help-held');
        });
        button.addEventListener('keydown', event => {
            if (event.key === 'Escape') help.classList.remove('help-held');
        });
        window.addEventListener('blur', stop);
    }
    for (const button of root.querySelectorAll('[data-config-expand]')) button.addEventListener('click', () => {
        root.querySelectorAll('[data-config-group]').forEach(group => { group.open = button.dataset.configExpand === 'true'; });
    });
    const fields = window.NP_CONFIG_FIELDS, rules = window.NP_CONFIG_RULES, entries = [];
    const dialog = node('dialog', undefined, 'technical-dialog configuration-dialog');
    dialog.setAttribute('aria-labelledby', 'config-review-title');
    dialog.innerHTML = '<header><h2 id="config-review-title">Tinjau perubahan</h2></header><form novalidate><div data-review-body></div><label data-reason-label>Alasan perubahan<input name="reason" required maxlength="79" autocomplete="off"></label><p class="form-feedback" role="status" data-review-feedback></p><div class="config-form-actions"><button type="button" class="secondary" data-back>Lanjut mengedit</button><button type="submit">Simpan perubahan</button></div></form>';
    document.body.append(dialog); setupDialogDismiss(dialog);
    const reviewForm = dialog.querySelector('form'), reviewBody = dialog.querySelector('[data-review-body]');
    const reviewStatus = dialog.querySelector('[data-review-feedback]'), reason = reviewForm.elements.reason;
    const reasonCheck = reasonValidation(reason, 'config-reason-error');
    const save = reviewForm.querySelector('[type=submit]');
    dialog.querySelector('[data-back]').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
        if (dialog.open || !reviewing) return;
        const {entry, mode} = reviewing;
        if (mode === 'save') entry.reason = reason.value;
        (entry.editing ? entry.review : entry.edit).focus({preventScroll:true});
        reviewing = null;
    });
    const warnBeforeLeaving = event => { event.preventDefault(); event.returnValue = ''; };
    let guarding = false;
    function guardDrafts() {
        const dirty = entries.some(entry => entry.dirty);
        if (dirty === guarding) return;
        guarding = dirty;
        window[dirty ? 'addEventListener' : 'removeEventListener']('beforeunload', warnBeforeLeaving);
    }
    function reviewAvailability() {
        if (!dialog.open || reviewing?.mode !== 'save') return;
        const blocked = reviewing.entry.form.dataset.sendBlocked;
        const conflict = reviewing.revision !== configuration?.revision;
        save.disabled = Boolean(blocked || conflict);
        reviewStatus.textContent = conflict ? 'Revisi berubah. Kembali ke formulir dan muat nilai terakhir dibaca.'
            : blocked ? `${blocked} Draf tetap dapat ditinjau; pengiriman belum tersedia.` : '';
    }

    function updateEntry(entry) {
        const busy = Boolean(entry.form.dataset.pending || entry.form.dataset.busy);
        entry.review.disabled = busy || entry.form.dataset.needsReading === 'true';
        entry.review.setAttribute('aria-disabled', String(entry.review.disabled || !entry.dirty));
        entry.review.textContent = busy ? commandPhase(entry.phase) : 'Tinjau perubahan';
        if (busy) entry.review.dataset.busy = 'true'; else delete entry.review.dataset.busy;
        const badge = entry.group.querySelector('[data-config-draft]');
        badge.hidden = !entry.dirty && !busy; badge.textContent = busy ? commandPhase(entry.phase) : 'Belum disimpan';
    }
    function validateEntry(entry, focus = false) {
        let first;
        for (const input of entry.form.querySelectorAll('[data-config-field]')) {
            if (input.disabled) continue;
            let message = '';
            try { configInputValue(input.type === 'checkbox' ? input.checked : input.value, fields[input.name], rules[input.name]); }
            catch (error) { message = error.message; first ??= input; }
            setFieldError(input, input.closest('.config-field').querySelector('[data-field-error]'), message);
        }
        if (focus && first) first.focus();
        return !first;
    }
    function markDraft(entry) {
        const dirty = [...entry.form.querySelectorAll('[data-config-field]')].some(input => {
            if (input.disabled) return false;
            try { return configInputValue(input.type === 'checkbox' ? input.checked : input.value, fields[input.name], rules[input.name]) !== configValue(entry.baseline?.values, input.name); }
            catch { return true; }
        });
        entry.dirty = dirty;
        entry.group.querySelector('[data-config-draft]').hidden = !dirty;
        if (dirty) entry.form.dataset.dirty = 'true'; else delete entry.form.dataset.dirty;
        guardDrafts(); updateEntry(entry);
    }
    function fill(entry, discard = false) {
        if (((entry.editing && entry.dirty) || entry.form.dataset.pending || entry.form.dataset.busy) && !discard) {
            entry.revision.textContent = entry.baseline?.revision !== configuration?.revision
                ? `Revisi berubah (${entry.baseline?.revision ?? '—'} → ${configuration?.revision ?? '—'}). Draf dipertahankan. Muat nilai terakhir dibaca sebelum meninjau ulang.`
                : `Revisi dasar ${entry.baseline?.revision ?? '—'}`;
            entry.reload.hidden = entry.baseline?.revision === configuration?.revision;
            return;
        }
        entry.baseline = configuration;
        entry.form.dataset.needsReading = configuration ? 'false' : 'true';
        let available = false;
        entry.form.querySelectorAll('[data-config-field]').forEach(input => {
            const value = configValue(configuration?.values, input.name);
            input.disabled = value === undefined || value === null;
            available ||= !input.disabled;
            input.setCustomValidity(''); input.removeAttribute('aria-invalid');
            if (input.type === 'checkbox') input.checked = value === true;
            else input.value = input.disabled ? '' : value / fields[input.name].scale;
            input.closest('.config-field').querySelector('[data-field-error]').textContent = '';
        });
        entry.edit.disabled = !available;
        entry.edit.title = available ? '' : 'Baca konfigurasi terlebih dahulu.';
        entry.revision.textContent = configuration ? `Revisi dasar ${configuration.revision}` : 'Baca konfigurasi terlebih dahulu.';
        entry.reload.hidden = true;
        markDraft(entry);
    }
    function setEditing(entry, editing) {
        entry.editing = editing;
        entry.group.querySelector('[data-config-read]').hidden = editing;
        entry.host.hidden = !editing;
        if (!editing) { entry.reason = ''; fill(entry, true); }
    }
    function enteredValues(entry) {
        return Object.fromEntries([...entry.form.querySelectorAll('[data-config-field]')].filter(input => !input.disabled).map(input => [input.name,
            configInputValue(input.type === 'checkbox' ? input.checked : input.value, fields[input.name], rules[input.name])]));
    }
    function showReview(entry, mode = 'save') {
        // close events are queued; a fast reopen must retain the previous reason too.
        if (reviewing?.mode === 'save') reviewing.entry.reason = reason.value;
        reviewing = {entry, mode}; reviewBody.replaceChildren(); reviewStatus.textContent = ''; reasonCheck.clear();
        save.disabled = false; reason.disabled = mode !== 'save'; dialog.querySelector('[data-reason-label]').hidden = mode !== 'save';
        dialog.querySelector('#config-review-title').textContent = mode === 'save' ? `Tinjau perubahan · ${entry.title}` : mode === 'reload' ? 'Muat nilai terakhir dibaca?' : 'Buang perubahan?';
        save.textContent = mode === 'save' ? 'Simpan perubahan' : mode === 'reload' ? 'Muat nilai terakhir dibaca' : 'Buang perubahan';
        if (mode === 'save') {
            const changes = configChanges(entry.baseline.values, enteredValues(entry));
            reviewing.changes = changes; reviewing.revision = entry.baseline.revision;
            const list = node('dl', undefined, 'config-review-values');
            for (const change of changes) {
                const row = node('div');
                row.append(node('dt', fields[change.path].label), node('dd', `${configDisplay(configValue(entry.baseline.values, change.path), fields[change.path])} → ${configDisplay(change.value, fields[change.path])}`));
                list.append(row);
            }
            reviewBody.append(list, node('p', `${changes.length} parameter berubah · Revisi dasar ${entry.baseline.revision}`, 'hint'));
            reason.value = entry.reason ?? '';
        } else reviewBody.append(node('p', 'Perubahan pada kategori ini belum disimpan. Buang perubahan dan gunakan nilai terakhir yang dibaca?'));
        save.classList.toggle('danger', mode !== 'save');
        dialog.showModal();
        reviewAvailability();
        if (mode === 'save') reason.focus(); else dialog.querySelector('[data-back]').focus();
    }
    for (const group of root.querySelectorAll('[data-config-group]')) {
        if (root.dataset.canEdit !== 'true' || (group.dataset.configGroup === 'pressure' && root.dataset.safety !== 'true')) continue;
        const name = group.dataset.configGroup, host = group.querySelector('[data-config-edit]');
        const form = node('form', undefined, 'friendly-editor configuration-form');
        form.noValidate = true; form.dataset.configForm = ''; form.dataset.deviceAction = ''; form.dataset.exclusive = 'true';
        const grid = node('div', undefined, 'field-grid');
        for (const [path, field] of Object.entries(fields)) {
            if (!path.startsWith(`${name}.`) || !rules[path]) continue;
            const rule = rules[path], container = node('div', undefined, 'config-field');
            const input = node('input'); input.name = path; input.id = `edit-${path.replaceAll('.', '-')}`; input.dataset.configField = '';
            input.type = rule[0] === 'boolean' ? 'checkbox' : 'number';
            const label = node('label', rule[0] === 'boolean' ? 'Aktifkan buzzer' : `${field.label}${field.unit && field.unit !== 'sampel' ? ` (${field.unit})` : ''}`);
            label.htmlFor = input.id;
            if (rule[0] === 'boolean') { label.className = 'inline'; label.prepend(input); container.append(label); }
            else {
                input.required = true; input.min = rule[1] / field.scale; input.max = rule[2] / field.scale;
                if (field.help) {
                    const help = node('details', undefined, 'help-tip help-tip-text config-label-help'); help.dataset.hoverHelp = '';
                    const summary = node('summary', label.textContent); summary.id = `${input.id}-label`;
                    const content = node('span', field.help, 'help-tip-content'); content.id = `${input.id}-help`; content.setAttribute('role','tooltip');
                    summary.setAttribute('aria-describedby', content.id); input.setAttribute('aria-labelledby', summary.id);
                    help.append(summary, content); container.append(help);
                } else container.append(label);
                const bounds = node('small', `${input.min}–${input.max} ${field.unit}`.trim(), 'config-bounds'); bounds.id = `${input.id}-bounds`;
                input.setAttribute('aria-describedby', `${bounds.id} ${input.id}-error`);
                container.append(input, bounds);
                setupNumericStepper(input, field.increment, field.label);
            }
            const fieldError = node('small', '', 'config-field-error'); fieldError.dataset.fieldError = ''; fieldError.id = `${input.id}-error`; fieldError.setAttribute('aria-live','polite'); container.append(fieldError);
            const validateField = () => {
                if (input.disabled) return;
                try { configInputValue(input.type === 'checkbox' ? input.checked : input.value, field, rule); setFieldError(input, fieldError); }
                catch (error) { setFieldError(input, fieldError, error.message); }
            };
            input.addEventListener('input', () => { input.setCustomValidity(''); if (input.getAttribute('aria-invalid') === 'true') validateField(); });
            input.addEventListener('invalid', () => {
                group.open = true;
                try { configInputValue(input.value, field, rule); }
                catch (error) { setFieldError(input, fieldError, error.message); }
            });
            input.addEventListener('blur', validateField);
            grid.append(container);
        }
        const revision = node('p', '', 'hint config-revision');
        const actions = node('div', undefined, 'config-form-actions');
        const review = node('button', 'Tinjau perubahan'); review.type = 'submit';
        const cancel = node('button', 'Batal', 'secondary'); cancel.type = 'button';
        const reload = node('button', 'Muat nilai terakhir dibaca', 'secondary'); reload.type = 'button'; reload.hidden = true;
        const local = node('span', '', 'hint workbench-local'); local.id = `config-local-${name}`; local.setAttribute('role','status'); review.setAttribute('aria-describedby',local.id);
        actions.append(review, cancel, reload, local); form.append(grid, revision, actions); host.append(form);
        const edit = node('button', 'Ubah', 'secondary config-edit-button'); edit.type = 'button'; group.querySelector('[data-config-read]').append(edit);
        const entry = {group, host, form, review, reload, revision, edit, local, title:group.querySelector('summary>span').textContent, editing:false}; entries.push(entry);
        form.addEventListener('config-availability', () => { updateEntry(entry); reviewAvailability(); });
        edit.addEventListener('click', () => { local.textContent = ''; fill(entry, true); setEditing(entry, true); form.querySelector('input:not([disabled])')?.focus({preventScroll:true}); });
        cancel.addEventListener('click', () => { if (form.dataset.pending || form.dataset.busy) return; if (entry.dirty) showReview(entry,'discard'); else { setEditing(entry,false); edit.focus(); } });
        reload.addEventListener('click', () => {
            if (form.dataset.pending || form.dataset.busy) return;
            if (entry.dirty) showReview(entry,'reload'); else fill(entry,true);
        });
        form.addEventListener('input', () => { local.textContent = ''; markDraft(entry); });
        form.addEventListener('submit', event => {
            event.preventDefault(); availability(); if (review.disabled) return;
            if (!entry.baseline || entry.baseline.revision !== configuration?.revision) { local.textContent = 'Revisi berubah. Muat nilai terakhir dibaca lalu tinjau kembali perubahan.'; return; }
            if (!entry.dirty) { local.textContent = 'Belum ada nilai yang berubah.'; return; }
            if (!validateEntry(entry,true)) return;
            try {
                const entered = enteredValues(entry), relation = configRelations(entry.baseline.values, entered);
                if (relation) { local.textContent = relation; return; }
                if (!configChanges(entry.baseline.values, entered).length) { local.textContent = 'Belum ada nilai yang berubah.'; return; }
                showReview(entry);
            } catch (error) { local.textContent = error.message; }
        });
        form.addEventListener('config-command-status', event => {
            entry.phase = event.detail?.status; updateEntry(entry);
            if (event.detail?.status === 'completed') { delete form.dataset.pending; setEditing(entry,false); edit.focus({preventScroll:true}); }
            if (terminalStatuses.has(event.detail?.status)) {
                form.querySelectorAll('input').forEach(input => { input.disabled = configValue(entry.baseline?.values, input.name) == null; });
                cancel.disabled = false; reload.disabled = false;
            }
        });
        form.addEventListener('config-command-unlocked', () => {
            form.querySelectorAll('input').forEach(input => { input.disabled = configValue(entry.baseline?.values, input.name) == null; });
            cancel.disabled = false; reload.disabled = false; updateEntry(entry);
        });
        fill(entry);
    }
    reviewForm.addEventListener('submit', async event => {
        event.preventDefault(); if (!reviewing || save.disabled) return;
        const {entry, mode, changes, revision} = reviewing;
        if (mode !== 'save') {
            if (mode === 'reload') { fill(entry,true); entry.reason = ''; availability(); } else setEditing(entry,false);
            dialog.close(); return;
        }
        availability();
        if (entry.form.dataset.sendBlocked || entry.review.disabled) { reviewAvailability(); return; }
        if (revision !== configuration?.revision) { reviewStatus.textContent = 'Revisi berubah. Kembali ke formulir dan muat nilai terakhir dibaca.'; return; }
        if (!reasonCheck.validate()) return;
        entry.reason = reason.value.trim();
        dialog.close(); entry.review.disabled = true; entry.review.dataset.busy = 'true'; entry.form.dataset.busy = 'true';
        entry.phase = 'sending'; entry.local.textContent = ''; updateEntry(entry);
        feedback(entry.form, 'Mengirim perubahan…', false, 'progress');
        entry.form.querySelectorAll('input,button').forEach(input => input.disabled = true);
        try {
            const response = await request(`/api/v1/devices/${window.NP_DEVICE_ID}/config`, 'patch', {data:{expected_revision:revision, changes, reason:entry.reason}, ttl_seconds:60}, true, entry.form);
            const command = response.data?.data;
            feedback(entry.form, command?.status ? configCommandFeedback(command) : 'Permintaan dikirim. Menunggu hasil perangkat.', commandKind(command) === 'error', commandKind(command));
            entry.form.dispatchEvent(new CustomEvent('config-command-status', {detail:command}));
        } catch (error) { feedback(entry.form, error.response ? configRequestError(error, errorMessage) : 'Hasil perubahan belum terkonfirmasi. Periksa riwayat aktivitas dan baca konfigurasi sebelum mencoba kembali.', Boolean(error.response), error.response ? 'error' : 'warning'); }
        finally {
            delete entry.form.dataset.busy; delete entry.review.dataset.busy;
            if (!entry.form.dataset.pending) entry.form.querySelectorAll('input,button').forEach(input => { input.disabled = input.matches('[data-config-field]') && configValue(entry.baseline?.values,input.name) == null; });
            updateEntry(entry); availability();
        }
    });
    reason.addEventListener('input', () => reason.setCustomValidity(''));
    const restore = setupConfigurationRestore({root, current:() => configuration,
        drafts:() => entries.some(entry => entry.dirty || entry.form.dataset.pending || entry.form.dataset.busy),
        request, availability, feedback, errorMessage, display:configDisplay});
    setupHoverHelp(root);
    return {
        config(value) {
            configuration = value; entries.forEach(entry => fill(entry)); availability();
            reviewAvailability(); restore.refresh();
        },
        projection(html) {
            // Preserve drafts, pending feedback, disclosure state and focused controls during refresh.
            const template = document.createElement('template'); template.innerHTML = html;
            const meta = template.content.querySelector('[data-config-meta]');
            const currentMeta = document.querySelector('[data-config-meta]');
            if (meta && currentMeta && currentMeta.innerHTML !== meta.innerHTML && !currentMeta.contains(document.activeElement)) currentMeta.innerHTML = meta.innerHTML;
            for (const group of root.querySelectorAll('[data-config-group]')) {
                const values = template.content.querySelector(`[data-config-group="${group.dataset.configGroup}"] [data-config-values]`);
                const current = group.querySelector('[data-config-values]');
                // An open tooltip must survive polling, including mouse/touch (without focus).
                if (values && current.innerHTML !== values.innerHTML && !current.contains(document.activeElement) && !current.querySelector('[data-hover-help][open]')) current.innerHTML = values.innerHTML;
            }
            setupHoverHelp(root); return true;
        },
    };
}
