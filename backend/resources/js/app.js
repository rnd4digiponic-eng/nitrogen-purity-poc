import {setupFirmwareWorkbench} from './firmware-workbench.js';
import {setupDeviceTools} from './device-tools.js';
import {setupCalibrationWorkbench} from './calibration-workbench.js';
import {commandKind, setFeedback, previousAttempt, setupNumericValidation} from './workbench-feedback.js';
import {setupDialogDismiss} from './dialog-dismiss.js';
import {highlightNewSensorReading} from './sensor-highlight.js';
import axios from 'axios';
import {setupHoverHelp} from './hover-help.js';
import {setupMeasurementPresentation} from './measurement-presentation.js';
import {setupMeasurementDialog} from './measurement-dialog.js';
import {setupActivityHistory, projectionParams} from './activity-history.js';
import {setupStreamPresentation} from './stream-presentation.js';
import {localizeDashboardTimes} from './dashboard-time.js';
import {createRequestId} from './request-id.js';
import {setupSidebarSearch} from './sidebar-search.js';
import {createProjectionPump} from './projection-pump.js';
import {createProjectionCheck} from './projection-check.js';
import {scheduleRule} from './schedule-utils.js';
import {setupDeviceEditors} from './device-editors.js';
import {configCommandFeedback, configRefreshFeedback} from './configuration-workbench.js';
import {setupNumericStepper} from './numeric-stepper.js';
import {terminalStatuses, statusLabel, redact, actionDisabledReason, errorMessage} from './dashboard-utils.js';

window.axios = axios;
setupSidebarSearch();
localizeDashboardTimes();
window.addEventListener('focus', () => localizeDashboardTimes());
document.addEventListener('click', event => {
    for (const tip of document.querySelectorAll('.help-tip[open]')) if (!tip.contains(event.target)) tip.open = false;
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape') for (const tip of document.querySelectorAll('.help-tip[open]')) tip.open = false;
});
document.addEventListener('toggle', event => {
    const tip = event.target;
    if (!tip.matches?.('.help-tip[open]')) return;
    const content = tip.querySelector('.help-tip-content');
    content.removeAttribute('style');
    if (innerWidth <= 600) return;
    const anchor = tip.querySelector('summary').getBoundingClientRect();
    const width = content.getBoundingClientRect().width;
    content.style.left = `${Math.max(12, Math.min(anchor.left, innerWidth - width - 12))}px`;
    content.style.right = 'auto';
    const height = content.getBoundingClientRect().height;
    content.style.top = `${anchor.bottom + height + 18 > innerHeight ? Math.max(12, anchor.top - height - 8) : anchor.bottom + 8}px`;
}, true);
setupHoverHelp();
setupMeasurementDialog();
const closeHelp = () => document.querySelectorAll('.help-tip[open]').forEach(tip => { tip.open = false; });
window.addEventListener('resize', closeHelp);
window.addEventListener('scroll', closeHelp, {passive:true});
axios.defaults.timeout = 15000;
axios.defaults.headers.common['X-Requested-With'] = 'XMLHttpRequest';
const csrf = document.querySelector('meta[name="csrf-token"]')?.content;
if (csrf) axios.defaults.headers.common['X-CSRF-TOKEN'] = csrf;
let toastTimer;
const toast = (message, error = false) => {
    const target = document.querySelector('#toast');
    if (!target) return;
    target.textContent = message;
    target.className = error ? 'show error' : 'show';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => target.className = '', 6000);
};
const result = document.querySelector('#action-result');
let actionStatus, technicalDialog, lastActionResult, lastStreamResult, lastMeasurementResult;
const streamCardFor = origin => origin?.closest('[data-stream-card]');
const measurementCardFor = origin => origin?.closest('[data-measurement-card]') || (origin?.matches('[data-measurement-action]') ? document.querySelector('[data-measurement-card]') : null);
const calibrationCardFor = origin => origin?.closest('[data-calibration-card]');
const wifiCardFor = origin => origin?.closest('[data-wifi-slot]');
const configCardFor = origin => origin?.closest('[data-config-group]') || origin?.closest('[data-config-restore]');
function commandToast(origin, message, error = false) {
    // These controls have persistent local feedback, including request failures.
    if (origin?.matches('[data-device-tool]') || calibrationCardFor(origin) || measurementCardFor(origin) || streamCardFor(origin) || configCardFor(origin) || origin?.matches('[data-wifi-form]') || origin?.closest('.monitoring-console')) return;
    toast(message, error);
}
if (result) {
    const row = document.createElement('div');
    row.className = 'action-feedback';
    row.hidden = true;
    actionStatus = document.createElement('div');
    actionStatus.className = 'action-status';
    actionStatus.setAttribute('role', 'status');
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'technical-toggle';
    toggle.textContent = 'Detail teknis';
    toggle.setAttribute('aria-haspopup', 'dialog');
    const dialog = document.createElement('dialog');
    dialog.className = 'technical-dialog';
    dialog.setAttribute('aria-labelledby', 'technical-title');
    const header = document.createElement('header');
    const title = document.createElement('h2');
    title.id = 'technical-title';
    title.textContent = 'Detail respons';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'secondary';
    close.textContent = 'Tutup';
    const note = document.createElement('p');
    note.className = 'hint';
    note.textContent = 'Informasi penelusuran untuk teknisi. Timestamp API dalam UTC; informasi sensitif disembunyikan.';
    header.append(title, close);
    row.append(actionStatus, toggle);
    result.before(row);
    dialog.append(header, note, result);
    document.body.append(dialog); setupDialogDismiss(dialog);
    technicalDialog = dialog;
    toggle.addEventListener('click', () => { result.textContent = lastActionResult ?? ''; dialog.showModal(); });
    document.querySelector('[data-stream-technical]')?.addEventListener('click', () => { result.textContent = lastStreamResult ?? ''; dialog.showModal(); });
    document.querySelector('[data-measurement-technical]')?.addEventListener('click', () => { result.textContent = lastMeasurementResult ?? ''; dialog.showModal(); });
    close.addEventListener('click', () => dialog.close());
    document.addEventListener('click', event => {
        const button = event.target.closest('[data-config-technical],[data-wifi-technical],[data-calibration-technical]');
        if (!button) return;
        result.textContent = (calibrationCardFor(button) ?? configCardFor(button) ?? wifiCardFor(button))?._lastResult ?? '';
        dialog.showModal();
    });
}
function print(value, origin) {
    if(origin?.matches('[data-device-tool]')) { if(value?.data?.status)origin.dispatchEvent(new CustomEvent('device-tool-status',{detail:{command:value.data,serverTime:value.meta?.server_time}})); return; }
    const text = JSON.stringify(redact(value), null, 2);
    if (calibrationCardFor(origin)) {
        const card=calibrationCardFor(origin);card._lastResult=text;card.querySelector('[data-calibration-technical]').hidden=false;card.querySelector('.control-footer').hidden=false;return;
    }
    if (origin?.matches('[data-wifi-form]')) {
        origin.dispatchEvent(new CustomEvent('wifi-command-result', {detail:text}));
        return;
    }
    if (configCardFor(origin)) {
        const card = configCardFor(origin);
        card._lastResult = text;
        card.querySelector('[data-config-technical]').hidden = false;
        card.querySelector('.config-feedback-row').hidden = false;
        return;
    }
    if (measurementCardFor(origin)) {
        lastMeasurementResult = text;
        measurementCardFor(origin).querySelector('[data-measurement-technical]').hidden = false;
        return;
    }
    if (streamCardFor(origin)) {
        lastStreamResult = text;
        streamCardFor(origin).querySelector('[data-stream-technical]').hidden = false;
        return;
    }
    lastActionResult = text;
    if (result && !technicalDialog?.open) result.textContent = text;
    const data = value?.data;
    if (actionStatus) {
        actionStatus.parentElement.hidden = false;
        actionStatus.dataset.status = value?.error || (terminalStatuses.has(data?.status) && data.status !== 'completed') ? 'error' : '';
        const actionName = {'device.snapshot.read': 'Perbarui kondisi', 'sensor.read': 'Baca sensor', 'config.read': 'Baca konfigurasi', 'wifi.config.read': 'Baca profil Wi-Fi', 'wifi.config.update': 'Perubahan profil Wi-Fi'}[data?.name];
        actionStatus.textContent = value?.error ? (value.error.message || 'Permintaan gagal. Buka Detail teknis.') : `${actionName ? 'Aksi terakhir · ' + actionName + ' · ' : ''}${statusLabel(data?.status)}${data?.error_code ? ' · '+data.error_code : ''}`;
        if (!value?.error && data?.name === 'config.read') actionStatus.textContent = configCommandFeedback(data);
    }
}
const idempotencyKey = () => createRequestId();
const activePolls = new Set();
async function pollCommand(statusUrl, origin) {
    if (activePolls.has(statusUrl)) return;
    activePolls.add(statusUrl);
    const started = Date.now();
    try {
        while (Date.now() - started < 600000) {
            await new Promise(resolve => setTimeout(resolve, 1000));
            const response = await axios.get(statusUrl);
            print(response.data, origin);
            const command = response.data.data;
            if (calibrationCardFor(origin)) origin.dispatchEvent(new CustomEvent('calibration-command-status',{detail:command}));
            else if (configCardFor(origin)) {
                feedback(origin, configCommandFeedback(command), commandKind(command) === 'error', commandKind(command));
                origin.dispatchEvent(new CustomEvent('config-command-status', {detail:command}));
            }
            else if (measurementCardFor(origin)) feedback(origin, `${command.name === 'measurement.cancel' ? 'Pembatalan' : terminalStatuses.has(command.status) ? 'Pengukuran terakhir' : 'Pengukuran'} · ${command.error_code === 'MEASUREMENT_CANCELLED' ? 'Dibatalkan' : statusLabel(command.status)}`, terminalStatuses.has(command.status) && command.status !== 'completed' && command.error_code !== 'MEASUREMENT_CANCELLED');
            else if (streamCardFor(origin)) feedback(origin, `${command.name === 'sensor.stream.stop' ? 'Penghentian' : terminalStatuses.has(command.status) ? 'Pemantauan terakhir' : 'Pemantauan'} · ${statusLabel(command.status)}${command.error_message ? ' · '+command.error_message : ''}`, terminalStatuses.has(command.status) && command.status !== 'completed');
            else if (origin?.matches('[data-wifi-form]')) origin.dispatchEvent(new CustomEvent('wifi-command-status', {detail:command}));
            else if (origin?.matches('form')) feedback(origin, `${statusLabel(command.status)}${command.error_code ? ' · '+command.error_code : ''}${command.error_message ? ' · '+command.error_message : ''}`, commandKind(command) === 'error', commandKind(command));
            if (terminalStatuses.has(response.data?.data?.status)) {
                commandToast(origin, statusLabel(command.status), command.status !== 'completed');
                if (origin?.dataset.readingHelp || measurementCardFor(origin)) delete origin.dataset.pending;
                try { await refreshProjection(); }
                catch (error) {
                    if (calibrationCardFor(origin)) origin.dispatchEvent(new CustomEvent('calibration-refresh-failed'));
                    else if (!origin?.matches('[data-device-tool]') && !command.name?.startsWith('config.') && !command.name?.startsWith('wifi.')) throw error;
                    if (command.name?.startsWith('wifi.')) {
                        if (origin?.matches('[data-wifi-form]')) origin.dispatchEvent(new CustomEvent('wifi-refresh-failed'));
                        else if (origin?.matches('form')) feedback(origin, 'Respons perangkat diterima. Tampilan terbaru belum berhasil dimuat.', true);
                    } else
                    if (configCardFor(origin)) feedback(origin, configRefreshFeedback(command), command.status !== 'completed', command.status === 'completed' ? 'warning' : 'error');
                    else if (!origin?.matches('[data-device-tool]') && !calibrationCardFor(origin) && actionStatus) actionStatus.textContent = configRefreshFeedback(command);
                }
                if (command.name?.startsWith('wifi.')) await deviceEditors?.wifi();
                return command;
            }
        }
        const pollingStopped = 'Pengecekan respons dihentikan setelah 10 menit. Periksa status terbaru sebelum mengirim ulang.';
        if (measurementCardFor(origin) || streamCardFor(origin) || configCardFor(origin)) feedback(origin, pollingStopped, true);
        else if (origin?.closest('.monitoring-console')) print({error:{message:pollingStopped}}, origin);
        else commandToast(origin, pollingStopped, true);
    } finally { activePolls.delete(statusUrl); if (origin) { delete origin.dataset.pending; if (configCardFor(origin)) origin.dispatchEvent(new CustomEvent('config-command-unlocked')); } updateActionAvailability(); }
}
function showToken(response) {
    if (!response?.meta?.token_shown_once || !response.data?.token) return;
    const panel = document.querySelector('#pos-token-panel');
    if (panel) {
        panel.hidden = false;
        document.querySelector('#pos-token-value').textContent = response.data.token;
        panel.scrollIntoView({block: 'center'});
    }
}
document.querySelector('#dismiss-pos-token')?.addEventListener('click', () => {
    document.querySelector('#pos-token-value').textContent = '';
    document.querySelector('#pos-token-panel').hidden = true;
});
async function request(endpoint, method, payload, command = true, origin, waitForTerminal = false) {
    if (streamCardFor(origin) || measurementCardFor(origin) || configCardFor(origin)) feedback(origin, 'Mengirim permintaan…');
    else if (!origin?.matches('[data-device-tool]') && !calibrationCardFor(origin) && !origin?.matches('[data-wifi-form]') && actionStatus) { actionStatus.parentElement.hidden = false; actionStatus.dataset.status = ''; actionStatus.textContent = 'Mengirim permintaan…'; }
    let response;
    try {
        response = await axios({url: endpoint, method, data: payload, headers: command ? {'Idempotency-Key': idempotencyKey()} : {}});
    } catch (error) {
        print({error: {message: errorMessage(error)}}, origin);
        if (streamCardFor(origin) || measurementCardFor(origin)) feedback(origin, errorMessage(error), true);
        throw error;
    }
    print(response.data, origin);
    if(calibrationCardFor(origin))origin.dispatchEvent(new CustomEvent('calibration-command-status',{detail:response.data.data}));
    if (origin?.matches('[data-wifi-form]')) origin.dispatchEvent(new CustomEvent('wifi-command-status', {detail:response.data.data}));
    if (streamCardFor(origin)) feedback(origin, `${response.data?.data?.name === 'sensor.stream.stop' ? 'Penghentian' : 'Pemantauan'} · ${statusLabel(response.data?.data?.status)}`);
    if (measurementCardFor(origin)) feedback(origin, `${response.data?.data?.name === 'measurement.cancel' ? 'Pembatalan' : 'Pengukuran'} · ${statusLabel(response.data?.data?.status)}`);
    showToken(response.data);
    commandToast(origin, response.data?.meta?.status_url ? 'Permintaan masuk antrean. Menunggu hasil perangkat.' : 'Perubahan berhasil disimpan.');
    if (response.data?.meta?.status_url) {
        if (origin) origin.dataset.pending = response.data.data.message_id;
        if (waitForTerminal) {
            const terminal = await pollCommand(response.data.meta.status_url, origin);
            return {...response, data:{...response.data, data:terminal}};
        }
        pollCommand(response.data.meta.status_url, origin).catch(error => {
            const message = 'Pengecekan respons terputus. Periksa riwayat sebelum mengirim ulang.';
            commandToast(origin, errorMessage(error), true);
            if (origin?.closest('.monitoring-console')) print({error:{message}}, origin);
            else if (origin?.matches('form') || streamCardFor(origin) || measurementCardFor(origin)) feedback(origin, message, true);
        });
        refreshProjection().catch(() => {});
    }
    return response;
}
function feedback(form, text, error = false, kind = error ? 'error' : 'info') {
    const configCard = configCardFor(form);
    if (configCard) {
        configCard.querySelector('.config-feedback-row').hidden = false;
        const box = configCard.querySelector('.form-feedback');
        setFeedback(box, error ? previousAttempt(text) : text, kind);
        return box;
    }
    const measurementCard = measurementCardFor(form);
    if (measurementCard) {
        const box = measurementCard.querySelector('[data-measurement-feedback]');
        box.hidden = false;
        box.textContent = text; box.dataset.error = String(error);
        return box;
    }
    const streamCard = streamCardFor(form);
    if (streamCard) {
        const box = streamCard.querySelector('[data-stream-feedback]');
        if (form?.dataset.method === 'delete' && !text.startsWith('Penghentian')) text = `Penghentian · ${text}`;
        box.hidden = false;
        box.textContent = text; box.dataset.error = String(error);
        return box;
    }
    let box = form.querySelector('.form-feedback');
    if (!box) {
        box = document.createElement('div');
        box.setAttribute('role', 'status');
        form.append(box);
    }
    box.classList.add('form-feedback');
    setFeedback(box, text, kind);
    return box;
}
function savedFeedback(form, response) {
    if (measurementCardFor(form)) { feedback(form, `Pengukuran · ${statusLabel(response.data?.data?.status)}`); return; }
    if (streamCardFor(form)) { feedback(form, `Pemantauan · ${statusLabel(response.data?.data?.status)}`); return; }
    const box = feedback(form, response.data?.meta?.status_url ? 'Permintaan masuk antrean. Status akhir mengikuti respons perangkat.' : 'Berhasil disimpan.', false, response.data?.meta?.status_url ? 'progress' : 'success');
    if (!response.data?.meta?.status_url && !response.data?.meta?.token_shown_once) {
        const link = document.createElement('a');
        link.href = window.location.href;
        link.textContent = ' Perbarui daftar';
        box.append(link);
    }
    form.querySelectorAll('input[type=password]').forEach(input => input.value = '');
}
const navToggle = document.querySelector('.nav-toggle');
const sidebar = document.querySelector('#sidebar');
const mobile = matchMedia('(max-width: 800px)');
function openLinkedPanel() {
    const id = location.hash.slice(1);
    if (!id) return;
    const target = document.getElementById(id);
    const disclosure = target?.matches('details') ? target : target?.querySelector('.creation-panel');
    if (disclosure) disclosure.open = true;
}
window.addEventListener('hashchange', openLinkedPanel);
openLinkedPanel();
function closeNav() {
    document.body.classList.remove('nav-open');
    navToggle?.setAttribute('aria-expanded', 'false');
}
navToggle?.addEventListener('click', () => {
    const open = document.body.classList.toggle('nav-open');
    navToggle.setAttribute('aria-expanded', String(open));
    if (open) sidebar?.querySelector('a')?.focus({preventScroll: true});
});
document.querySelector('.nav-overlay')?.addEventListener('click', () => { closeNav(); navToggle?.focus(); });
sidebar?.addEventListener('click', event => { if (event.target.closest('a')) closeNav(); });
mobile.addEventListener('change', closeNav);
document.addEventListener('keydown', event => {
    if (!document.body.classList.contains('nav-open')) return;
    if (event.key === 'Escape') { closeNav(); navToggle?.focus(); }
    if (event.key === 'Tab') {
        const links = [...sidebar.querySelectorAll('a[href],input,button:not([disabled])')].filter(item => item.getClientRects().length);
        if (event.shiftKey && document.activeElement === links[0]) { event.preventDefault(); links.at(-1)?.focus(); }
        else if (!event.shiftKey && document.activeElement === links.at(-1)) { event.preventDefault(); links[0]?.focus(); }
    }
});
let deviceContext = window.NP_DEVICE_CONTEXT;
function updateActionAvailability() {
    if (!deviceContext) return;
    document.querySelectorAll('[data-device-action]').forEach(control => {
        let reason = control.dataset.pending ? 'Menunggu respons perangkat untuk permintaan ini.' : control.dataset.needsReading === 'true' ? 'Baca konfigurasi terbaru terlebih dahulu.' : actionDisabledReason(deviceContext, control.dataset.exclusive === 'true', control.dataset.kind === 'measurement');
        if (!reason && control.dataset.faultReset && (!['idle','error'].includes(deviceContext.fsm) || deviceContext.operation || !deviceContext.faults?.length)) reason = 'Reset tersedia untuk gangguan aktif saat tidak ada operasi berjalan.';
        if (control.matches('[data-ota-deploy]')) { control.dataset.sendBlocked=reason || ''; control.dispatchEvent(new CustomEvent('ota-availability')); return; }
        if (control.matches('[data-config-form]')) {
            if (!control.matches('[data-config-restore]') && document.querySelector('#config-editor')?.dataset.restoreBusy) reason = 'Pemulihan default sedang berlangsung.';
            control.dataset.sendBlocked = reason || (control.dataset.busy ? 'Menunggu pengiriman selesai.' : '');
            reason = control.dataset.pending || control.dataset.busy ? 'Menunggu respons perangkat untuk permintaan ini.'
                : control.dataset.needsReading === 'true' ? 'Belum ada konfigurasi tersimpan.' : '';
            control.dispatchEvent(new CustomEvent('config-availability'));
            if (!control.matches('[data-config-restore]')) return;
        }
        if (control.matches('[data-calibration-form]')) {
            control.dataset.sendBlocked=reason || '';control.dispatchEvent(new CustomEvent('calibration-availability'));return;
        }
        if (control.matches('[data-wifi-form]')) {
            control.dataset.sendBlocked = reason || '';
            control.dispatchEvent(new CustomEvent('wifi-availability'));
            return; // The workbench also gates unchanged drafts, without blocking their explanatory click.
        }
        const button = control.matches('button') ? control : control.querySelector('button[type=submit],button:not([type])');
        if (button && !button.dataset.busy) button.disabled = Boolean(reason);
        if (button) button.title = reason;
        if (button?.dataset.readingHelp && !button.dataset.busy) {
            button.textContent = control.dataset.pending ? button.dataset.loadingLabel : (button.dataset.readingHelp === 'config' ? 'Baca konfigurasi' : 'Baca sensor');
        }
    });
    const notice = document.querySelector('#device-availability');
    if (notice) { notice.textContent = actionDisabledReason(deviceContext) || ''; notice.hidden = !actionDisabledReason(deviceContext); }
}
const renderOta = setupFirmwareWorkbench({refreshProjection,getContext:()=>deviceContext});
const renderTools = setupDeviceTools({request,getContext:()=>deviceContext,errorMessage});
const renderCalibration = setupCalibrationWorkbench({request,availability:updateActionAvailability,errorMessage});
const renderStream = setupStreamPresentation();
document.querySelectorAll('[data-kind=measurement] input[data-increment]').forEach(input => {
    setupNumericStepper(input, Number(input.dataset.increment), input.name === 'timeout_seconds' ? 'batas waktu' : 'interval sampel');
    input.addEventListener('input', () => {
        const milliseconds = Number(input.value) * 1000;
        input.setCustomValidity(Math.abs(milliseconds - Math.round(milliseconds)) > 1e-7 ? 'Gunakan ketelitian maksimal 0,001 detik.' : '');
    });
});
const renderMeasurement = setupMeasurementPresentation();
document.querySelectorAll('[data-kind=stream] input[name=max_samples]').forEach(input => {
    setupNumericStepper(input, 1, 'maksimal sampel');
});
const numericValidation = new WeakMap();
document.querySelectorAll('form[data-kind=measurement],form[data-kind=stream]').forEach(form => {
    numericValidation.set(form, setupNumericValidation(form, form.dataset.kind === 'stream' ? 1 : 1000));
});
const deferHistory = setupActivityHistory(() => { setupHoverHelp(); localizeDashboardTimes(); updateActionAvailability(); });
let refreshing;
const projectionCheck = createProjectionCheck({read: async () => {
    const response = await axios.get('/api/v1/realtime/stream', {
        params: {once:1, device_id:window.NP_DEVICE_ID, after:window.NP_REALTIME_CURSOR ?? 0},
        responseType:'text', timeout:10000,
    });
    return response.data;
}});
const panelHtml = new Map();
let lastConfiguration;
async function refreshProjection() {
    if (!window.NP_DEVICE_ID) return;
    if (refreshing) return refreshing;
    refreshing = (async () => {
        // HTML fragments contain stored projections only, never device commands.
        const {data} = await axios.get(`/devices/${window.NP_DEVICE_ID}`, {params: projectionParams(location.search), timeout:15000});
        deviceContext = data.context;
        for (const [name, html] of Object.entries(data.panels)) {
            if (name === 'history' && deferHistory(html)) continue;
            if (name === 'configuration' && deviceEditors?.configurationProjection(html)) continue;
            const panel = document.querySelector(`[data-panel="${name}"]`);
            if (panel && panelHtml.get(name) !== html) {
                // A projection refresh must not interrupt an action or steal keyboard focus.
                if (panel.querySelector('[data-busy=true],[data-pending]')) continue;
                panelHtml.set(name, html);
                const opened = new Map([...panel.querySelectorAll('details')].map((item, index) => [item.dataset.detailKey || `position-${index}`, item.open]));
                const focus = panel.contains(document.activeElement) ? document.activeElement : null;
                const endpoint = focus?.dataset.endpoint;
                const summaryIndex = focus?.matches('summary') ? [...panel.querySelectorAll('summary')].indexOf(focus) : -1;
                const previousReading = panel.querySelector('[data-sensor-reading]')?.dataset.sensorReading;
                const otaFilter = name === 'deployments' ? panel.querySelector('.ota-filter') : null;
                const otaDraft = otaFilter ? new FormData(otaFilter) : null;
                const otaFocus = otaFilter?.contains(focus) ? focus.name : null;
                panel.innerHTML = html;
                // Keep an unapplied filter selection while live OTA progress updates.
                if (otaDraft) for (const [key, value] of otaDraft) {
                    const input = panel.querySelector('.ota-filter')?.elements.namedItem(key);
                    if (input) input.value = value;
                }
                if (otaFocus) panel.querySelector('.ota-filter')?.elements.namedItem(otaFocus)?.focus({preventScroll:true});
                if (!document.hidden) highlightNewSensorReading(panel, previousReading);
                panel.querySelectorAll('details').forEach((item, index) => item.open = opened.get(item.dataset.detailKey || `position-${index}`) ?? false);
                if (endpoint) [...panel.querySelectorAll('[data-endpoint]')].find(item => item.dataset.endpoint === endpoint)?.focus({preventScroll:true});
                else if (summaryIndex >= 0) panel.querySelectorAll('summary')[summaryIndex]?.focus({preventScroll:true});
            }
        }
        const badge = document.querySelector('#online-status');
        if (badge) { badge.textContent = deviceContext.online ?? 'unknown'; badge.className = `badge ${deviceContext.online === 'online' ? 'badge-ok' : 'badge-bad'}`; }
        if (JSON.stringify(data.config) !== lastConfiguration) {
            lastConfiguration = JSON.stringify(data.config);
            deviceEditors?.config(data.config);
        }
        const faults = document.querySelector('select[name=fault_codes]');
        if (faults) {
            const selected = [...faults.selectedOptions].map(option => option.value);
            const codes = data.context.faults ?? [];
            if (JSON.stringify([...faults.options].map(option => option.value)) !== JSON.stringify(codes))
                faults.replaceChildren(...codes.map(code => new Option(code, code, false, selected.includes(code))));
        }
        renderTools(data.safety,data.toolCommands,data.serverTime);
        renderCalibration(data.calibration);
        renderOta();
        setupHoverHelp();
        localizeDashboardTimes();
        updateActionAvailability();
        renderStream();
        renderMeasurement();
        if (data.cursor !== undefined) window.NP_REALTIME_CURSOR = data.cursor;
        projectionCheck.committed();
    })();
    try { await refreshing; }
    finally { refreshing = null; }
}
let deviceEditors;
if (window.NP_DEVICE_ID) {
    deviceEditors = setupDeviceEditors({request, feedback, savedFeedback, errorMessage, availability: updateActionAvailability});
    deviceEditors.config(window.NP_CONFIG);
    deviceEditors.wifi();
}
updateActionAvailability();
document.addEventListener('click', async event => {
    const button = event.target.closest('.api-command');
    if (!button || button.disabled) return;
    if (button.dataset.confirm && !window.confirm(button.dataset.confirm)) return;
    const originalLabel = button.textContent;
    button.textContent = button.dataset.loadingLabel || 'Mengirim…';
    button.disabled = true; button.dataset.busy = 'true';
    try {
        const response = await request(button.dataset.endpoint, button.dataset.method, JSON.parse(button.dataset.payload), true, button);
        if (!response.data?.meta?.status_url && !response.data?.meta?.token_shown_once) commandToast(button, 'Perubahan tersimpan. Muat ulang untuk memperbarui daftar.');
    } catch (error) { print({error: {message: errorMessage(error)}}, button); commandToast(button, errorMessage(error), true); if (measurementCardFor(button) || streamCardFor(button)) feedback(button, errorMessage(error), true); }
    finally { button.textContent = originalLabel; delete button.dataset.busy; button.disabled = false; updateActionAvailability(); }
});
function formPayload(form) {
    const value = name => form.elements[name]?.value;
    const checked = name => Boolean(form.elements[name]?.checked);
    switch (form.dataset.kind) {
        case 'device': {
            const option = form.elements.outlet_id.selectedOptions[0];
            return {name: value('name'), hardware_id: value('hardware_id'), ...(option.value ? {outlet_id: option.value, owner_id: option.dataset.owner} : {})};
        }
        case 'role': return {name: value('name'), scope_type: value('scope_type'), description: value('description'), permission_keys: Array.from(form.querySelectorAll('[name="permission_keys[]"]:checked')).map(input => input.value)};
        case 'owner': return {code: value('code'), name: value('name'), status: 'active'};
        case 'outlet': return {code: value('code'), name: value('name'), address: value('address') || null, timezone: value('timezone'), status: 'active'};
        case 'measurement': {
            const emit = checked('emit_samples');
            const data = {trigger: 'dashboard', timeout_ms: Math.round(Number(value('timeout_seconds')) * 1000), emit_samples: emit};
            if (emit) data.sample_interval_ms = Math.round(Number(value('sample_interval_seconds')) * 1000);
            return {data, ttl_seconds: 60};
        }
        case 'stream': return {data: {interval_ms: Number(value('interval_ms')), duration_ms: Number(value('duration_ms')), max_samples: Number(value('max_samples'))}, ttl_seconds: 60};
        case 'calibration-auto': return {data: {target_oxygen_percent: 20.95, timeout_ms: Number(value('timeout_ms')), acknowledge_ambient_assumption: checked('ack'), reason: value('reason')}, ttl_seconds: 60};
        case 'calibration-manual': return {data: {factor: Number(value('factor')), reason: value('reason')}, ttl_seconds: 60};
        case 'fault-reset': return {data: {fault_codes: [...form.elements.fault_codes.selectedOptions].map(option => option.value), reason: value('reason')}, ttl_seconds: 30};
        case 'firmware': return {firmware_id: value('firmware_id'), allow_downgrade: checked('allow_downgrade'), reboot_delay_ms: 3000};
        case 'user': {
            const ownerId = value('owner_id'); const deviceId = value('device_id');
            return {name: value('name'), email: value('email'), password: value('password'), status: 'active', must_change_password: true, owner_ids: [ownerId], device_ids: deviceId ? [deviceId] : [], roles: [{role_id: Number(value('role_id')), owner_id: ownerId}]};
        }
        case 'pos-client': {
            const outletIds = Array.from(form.elements.outlet_ids.selectedOptions).map(option => option.value);
            const expiry = value('expires_at');
            return {name: value('name'), outlet_ids: outletIds, expires_at: expiry ? new Date(expiry).toISOString() : null};
        }
        case 'schedule': {
            const option = form.elements.device_id.selectedOptions[0];
            return {owner_id: option.dataset.owner, outlet_id: option.dataset.outlet || null, device_id: option.value, cron_rule: scheduleRule({frequency: value('frequency'), time: value('schedule_time'), weekday: value('weekday')}), timezone: value('timezone'), measurement_options: {timeout_ms: Number(value('timeout_seconds')) * 1000, emit_samples: checked('emit_samples'), ...(checked('emit_samples') ? {sample_interval_ms: 1000} : {})}, enabled: true};
        }
        default: throw new Error(`Jenis form tidak dikenal: ${form.dataset.kind}`);
    }
}


document.querySelectorAll('.api-form').forEach(form => form.addEventListener('submit', async event => {
    event.preventDefault();
    if (numericValidation.has(form) && !numericValidation.get(form)()) return;
    let confirmation = form.dataset.confirm;
    if (form.dataset.kind === 'firmware') {
        const selected = form.elements.firmware_id.selectedOptions[0];
        confirmation = `${confirmation}\n\nTarget: ${selected.textContent.trim()}\nSHA-256: ${selected.dataset.sha}\nDowngrade diizinkan: ${form.elements.allow_downgrade.checked ? 'YA' : 'Tidak'}\n\nLanjutkan deploy OTA?`;
    }
    if (confirmation && !window.confirm(confirmation)) return;
    const button = form.querySelector('button[type=submit],button:not([type])');
    if (button?.disabled) return;
    if (button) { button.disabled = true; button.dataset.busy = 'true'; }
    try {
        feedback(form, 'Menyimpan permintaan…');
        const response = await request(form.dataset.endpoint, form.dataset.method, formPayload(form), !['owner','outlet','schedule','user','pos-client','role','device'].includes(form.dataset.kind), form);
        savedFeedback(form, response);
    } catch (error) { feedback(form, errorMessage(error), true); commandToast(form, 'Permintaan belum berhasil. Periksa pesan pada form.', true); }
    finally { if (button) { delete button.dataset.busy; button.disabled = false; } updateActionAvailability(); }
}));
document.querySelectorAll('.api-json-form').forEach(form => form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    if (button.disabled) return;
    if (form.dataset.confirm && !window.confirm(form.dataset.confirm)) return;
    button.disabled = true; button.dataset.busy = 'true';
    try { savedFeedback(form, await request(form.dataset.endpoint, form.dataset.method, JSON.parse(form.elements.json.value))); }
    catch (error) { feedback(form, error instanceof SyntaxError ? 'Format JSON belum valid. Periksa kembali data.' : errorMessage(error), true); }
    finally { delete button.dataset.busy; button.disabled = false; updateActionAvailability(); }
}));
const ownerSelect = document.querySelector('form[data-kind=user] select[name=owner_id]');
function filterUserDevices() {
    if (!ownerSelect) return;
    const select = ownerSelect.form.elements.device_id;
    for (const option of select.options) if (option.value) { option.disabled = option.dataset.owner !== ownerSelect.value; option.hidden = option.disabled; }
    if (select.selectedOptions[0]?.disabled) select.value = '';
}
ownerSelect?.addEventListener('change', filterUserDevices);
filterUserDevices();
if (window.NP_DEVICE_ID) {
    const label = document.querySelector('#live-connection');
    const pump = createProjectionPump({
        refresh: async () => {
            if (await projectionCheck.needed(activePolls.size > 0)) await refreshProjection();
        },
        state: ok => {
            if (!label) return;
            label.textContent = ok ? 'Dashboard tersinkron' : 'Koneksi dashboard terputus · mencoba kembali…';
            label.classList.toggle('error', !ok);
        },
    });
    function resume() {
        projectionCheck.invalidate();
        pump.start();
    }
    function pause() { pump.stop(); }
    document.addEventListener('visibilitychange', () => document.hidden ? pause() : resume());
    window.addEventListener('pagehide', pause);
    window.addEventListener('pageshow', () => { if (!document.hidden) resume(); });
    if (!document.hidden) resume();
}
const frequency = document.querySelector('[name=frequency]');
function updateScheduleFields() {
    if (!frequency) return;
    const weekly = frequency.form.querySelector('[data-weekly]');
    weekly.hidden = frequency.value !== 'weekly';
    weekly.querySelector('select').disabled = weekly.hidden;
}
frequency?.addEventListener('change', updateScheduleFields);
updateScheduleFields();

const scheduleDevice = document.querySelector('form[data-kind=schedule] [name=device_id]');
scheduleDevice?.addEventListener('change', () => {
    const zone = scheduleDevice.selectedOptions[0]?.dataset.timezone;
    if (zone) scheduleDevice.form.elements.timezone.value = zone;
});
