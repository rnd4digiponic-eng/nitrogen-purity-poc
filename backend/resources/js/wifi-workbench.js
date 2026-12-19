import {commandPhase, setFeedback, previousAttempt} from './workbench-feedback.js';
import {setupDialogDismiss} from './dialog-dismiss.js';
import {setupNumericStepper} from './numeric-stepper.js';
import {setupHoverHelp} from './hover-help.js';
import {formatDashboardTime} from './dashboard-time.js';
import {statusLabel} from './dashboard-utils.js';

export function wifiPayload(profile, revision) {
    if (!Number.isInteger(revision)) throw new Error('Baca profil Wi-Fi terlebih dahulu.');
    return {data: {expected_revision: revision, slot: profile.slot, enabled: profile.enabled,
        ...(profile.enabled ? {ssid: profile.ssid, password: profile.password} : {}),
        verify_timeout_ms: Number(profile.verify_seconds) * 1000, reason: profile.reason}, ttl_seconds: 120};
}

export function wifiChanges(previous, value) {
    const changes = [];
    if (previous.enabled !== value.enabled) changes.push(['Status profil', `${previous.enabled ? 'Diaktifkan' : 'Nonaktif'} → ${value.enabled ? 'Diaktifkan' : 'Nonaktif'}`]);
    if (value.enabled && previous.ssid !== value.ssid) changes.push(['Nama jaringan', `${previous.ssid} → ${value.ssid}`]);
    if (value.enabled && value.password) changes.push(['Password', 'Password akan diperbarui']);
    return changes;
}
export function wifiValidation(value) {
    const errors = {};
    if (value.enabled) {
        const ssidLength = Array.from(value.ssid).length, passwordLength = Array.from(value.password).length;
        if (ssidLength < 1 || ssidLength > 32) errors.ssid = 'Nama jaringan harus berisi 1–32 karakter.';
        if (passwordLength < 8 || passwordLength > 64) errors.password = 'Password harus berisi 8–64 karakter.';
    }
    const seconds = Number(value.verify_seconds);
    if (!Number.isInteger(seconds) || seconds < 10 || seconds > 120) errors.verify_seconds = 'Gunakan bilangan bulat 10–120 detik.';
    return errors;
}
export function wifiCommandFeedback(command) {
    if (command?.status === 'completed') return {kind:'success',text:'Perubahan profil berhasil disimpan.'};
    const progress = {queued:'Permintaan masuk antrean. Menunggu perangkat.',published:'Permintaan dikirim. Menunggu penerimaan perangkat.',accepted:'Permintaan diterima. Menunggu hasil verifikasi perangkat…'};
    if (progress[command?.status]) return {kind:'progress',text:progress[command.status]};
    const guidance = {
        WIFI_VERIFY_TIMEOUT:'Verifikasi koneksi melewati batas waktu. Periksa nama jaringan, password, dan ketersediaan jaringan sebelum mencoba kembali.',
        WIFI_INVALID_CREDENTIALS:'Kredensial Wi-Fi ditolak. Periksa nama jaringan dan password sebelum mencoba kembali.',
        WIFI_REVISION_CONFLICT:'Profil Wi-Fi sudah berubah. Baca profil terbaru sebelum mencoba kembali.',
        DEVICE_BUSY:'Perangkat sedang menjalankan operasi lain. Tunggu hingga perangkat siap sebelum mencoba kembali.',
    }[command?.error_code];
    if (!command || command.status==='terminal_timeout') return {kind:'warning',text:'Hasil perubahan belum terkonfirmasi. Periksa riwayat aktivitas dan baca profil sebelum mencoba kembali.'};
    if (command.status==='expired') return {kind:'error',text:'Masa penerimaan permintaan habis sebelum perangkat menerimanya. Periksa koneksi perangkat sebelum mencoba kembali.'};
    if (command.status==='publish_failed') return {kind:'error',text:'Permintaan gagal dikirim. Periksa koneksi layanan sebelum mencoba kembali.'};
    return {kind:'error',text:guidance ?? `Perubahan profil belum berhasil: ${statusLabel(command.status)}. Periksa Detail teknis dan kondisi perangkat sebelum mencoba kembali.`};
}
const names = {primary:'Primary', backup:'Backup', factory:'Factory'};
function node(tag, text, className) {
    const item = document.createElement(tag);
    if (text !== undefined) item.textContent = text;
    if (className) item.className = className;
    return item;
}
function dialog(title) {
    const box = node('dialog', undefined, 'technical-dialog configuration-dialog wifi-dialog');
    const heading = node('h2', title);
    heading.id = `wifi-dialog-${document.querySelectorAll('.wifi-dialog').length}`;
    box.setAttribute('aria-labelledby', heading.id); box.append(heading);
    document.body.append(box); setupDialogDismiss(box); return box;
}
export function setupWifiWorkbench({request, errorMessage, availability}) {
    const target = document.querySelector('#wifi-profiles');
    if (!target) return async () => {};
    const form = document.querySelector('#wifi-editor'), root = target.closest('.wifi-workbench');
    const message = root.querySelector('[data-wifi-feedback]');
    const base = `/api/v1/devices/${window.NP_DEVICE_ID}`;
    let profiles = [], revision = null, baseRevision = null, editing = null, dirty = false, sending = false;
    let editProfile, refreshFailed = false, phase = 'sending';
    let metadata = {}, reason = '', afterDiscard;
    const expanded = new Map(), secrets = new Map(), results = new Map();
    const review = dialog('Tinjau perubahan Wi-Fi');
    const reviewBody = node('div'), reviewError = node('p', '', 'form-feedback'); reviewError.setAttribute('role','status');
    const reasonLabel = node('label','Alasan perubahan'), reasonInput = node('input');
    reasonInput.required = true; reasonInput.maxLength = 79; reasonInput.autocomplete = 'off'; reasonInput.name = 'reason';
    const reasonError = node('small','','config-field-error'); reasonError.id='wifi-reason-error'; reasonError.setAttribute('aria-live','polite');
    reasonInput.setAttribute('aria-describedby',reasonError.id);
    reasonLabel.append(reasonInput,reasonError); reasonInput.addEventListener('input',()=>{reason=reasonInput.value; reasonError.textContent=''; reasonInput.removeAttribute('aria-invalid');});
    const actions = node('div', undefined, 'config-form-actions');
    const back = node('button', 'Lanjut mengedit', 'secondary'), send = node('button', 'Verifikasi & simpan');
    back.type = send.type = 'button'; actions.append(back, send);
    review.append(reviewBody, reasonLabel, reviewError, actions); back.addEventListener('click', () => review.close());
    const discard = dialog('Buang perubahan?');
    discard.append(node('p','Perubahan pada profil ini belum disimpan. Buang perubahan dan gunakan nilai terakhir yang dibaca?'));
    const keep = node('button','Lanjut mengedit','secondary'), drop = node('button','Buang perubahan','danger');
    keep.type = drop.type = 'button'; const discardActions = node('div',undefined,'config-form-actions'); discardActions.append(keep,drop); discard.append(discardActions);
    keep.addEventListener('click',()=>discard.close());
    drop.addEventListener('click',()=>{const next=afterDiscard; discard.close(); clearEdit(); next?.();});
    function confirmDiscard(next, reload = false) {
        afterDiscard=next; discard.querySelector('h2').textContent=reload?'Muat nilai terakhir dibaca?':'Buang perubahan?';
        drop.textContent=reload?'Muat nilai terakhir dibaca':'Buang perubahan';
        discard.showModal(); keep.focus();
    }
    const guard = event => {event.preventDefault(); event.returnValue='';};
    function setDirty(value) {
        dirty=value;
        const draft=target.querySelector('[data-wifi-dirty]');
        if(draft) {draft.hidden=!value && !sending; draft.textContent=sending?commandPhase(phase,true):'Belum disimpan';}
        window.removeEventListener('beforeunload',guard);
        if(value || sending) window.addEventListener('beforeunload',guard);
        updateButton();
    }
    function updateButton() {
        if(!form) return;
        const button=form.querySelector('[type=submit]');
        const busy=sending || Boolean(form.dataset.pending) || Boolean(form.dataset.busy);
        button.disabled=busy || form.dataset.needsReading==='true';
        // aria-disabled keeps explanatory pointer/keyboard activation available;
        // submit always guards the unchanged state before opening any dialog.
        button.setAttribute('aria-disabled',String(button.disabled || !dirty));
        button.textContent=busy?commandPhase(phase,true):'Tinjau perubahan';
    }
    function local(text='') {form.querySelector('[data-wifi-local]').textContent=text;}
    function resultFor(slot) {
        if (results.has(slot)) return results.get(slot);
        const row=node('div',undefined,'config-feedback-row'); row.hidden=true;
        const box=node('p','','form-feedback'); box.dataset.wifiCommand=''; box.setAttribute('role','status'); box.tabIndex=-1;
        const technical=node('button','Detail teknis','technical-toggle'); technical.type='button'; technical.dataset.wifiTechnical=''; technical.hidden=true; technical.setAttribute('aria-haspopup','dialog');
        row.append(box,technical); const entry={row,box,technical,text:null}; results.set(slot,entry); return entry;
    }
    function commandFeedback(value,slot=editing) {
        if(!slot)return; const entry=resultFor(slot); entry.row.hidden=!value.text && !entry.text;
        setFeedback(entry.box,value.kind==='error'?previousAttempt(value.text):value.text,value.kind);
    }
    function validate(focus=false) {
        const errors=wifiValidation(current());
        for(const name of ['ssid','password','verify_seconds']) {
            form.querySelector(`[data-wifi-error="${name}"]`).textContent=errors[name]??'';
            form.elements[name].setAttribute('aria-invalid',String(Boolean(errors[name])));
        }
        if(focus && Object.keys(errors).length) form.elements[Object.keys(errors)[0]].focus();
        return !Object.keys(errors).length;
    }
    function current() {
        return {slot:editing,enabled:form.elements.enabled.checked,ssid:form.elements.ssid.value,password:form.elements.password.value,
            verify_seconds:form.elements.verify_seconds.value};
    }
    function eye(button, visible, label) {
        button.replaceChildren(root.querySelector(visible ? '[data-wifi-eye-icon]' : '[data-wifi-eye-off-icon]').content.cloneNode(true));
        button.setAttribute('aria-pressed',String(visible)); button.setAttribute('aria-label',label);
    }
    function hideSecrets() {
        for(const entry of secrets.values()) entry.hide();
    }
    function clearEdit() {
        editing=null; editProfile=null; reason=''; setDirty(false);
        if(form) {form.reset(); form.elements.password.type='password'; form.hidden=true; root.append(form);}
        render();
    }
    function choose(slot) {
        if(sending || editing===slot) return;
        if(dirty) {confirmDiscard(()=>choose(slot)); return;}
        editing=slot; baseRevision=revision; reason=''; message.textContent=''; expanded.set(slot,true);
        const profile=profiles.find(p=>p.slot===slot); editProfile={...profile};
        form.reset(); form.elements.slot.value=slot; form.elements.enabled.checked=profile.enabled;
        form.elements.ssid.value=profile.ssid ?? ''; form.elements.password.type='password';
        eye(form.querySelector('[data-wifi-eye]'),false,'Tampilkan password yang diketik');
        form.dataset.needsReading='false'; form.hidden=false;
        local();
        for(const box of form.querySelectorAll('[data-wifi-error]')) box.textContent='';
        for(const input of form.querySelectorAll('[aria-invalid]')) input.removeAttribute('aria-invalid');
        toggle(); setDirty(false); render(); availability();
        form.scrollIntoView({block:'nearest',behavior:'auto'});
        (profile.enabled ? form.elements.ssid : form.elements.enabled).focus({preventScroll:true});
    }
    function toggle() {
        for(const key of ['ssid','password']) {form.elements[key].disabled=sending || !form.elements.enabled.checked; form.elements[key].required=form.elements.enabled.checked;}
        form.elements.enabled.disabled=sending; form.elements.verify_seconds.disabled=sending;
        form.querySelector('[data-wifi-eye]').disabled=!form.elements.enabled.checked || (sending && form.elements.password.type==='password');
    }
    function passwordRow(slot) {
        const row=node('div'), value=node('dd',undefined,'wifi-password-value'), text=node('span','••••••••');
        const button=node('button',undefined,'secondary wifi-eye');
        button.type='button'; button.dataset.wifiReveal=slot;
        eye(button,false,`Tampilkan password ${names[slot]}`); value.append(text,button);
        row.append(node('dt','Password'),value);
        const secretError=node('small','','config-field-error'); secretError.setAttribute('role','status');
        const content=node('div',undefined,'wifi-secret-content'); text.replaceWith(content); content.append(text,secretError);
        let controller, visible=false;
        const hide=()=>{controller?.abort(); controller=null; visible=false; text.textContent='••••••••'; button.disabled=false; eye(button,false,`Tampilkan password ${names[slot]}`);};
        secrets.set(slot,{hide});
        button.addEventListener('click',async()=>{
            if(visible) {hide(); return;}
            const pending=new AbortController(); controller=pending; button.disabled=true; secretError.textContent='';
            try {
                const response=await window.axios.get(`${base}/wifi`,{params:{include_passwords:1,slot},signal:pending.signal});
                if(pending.signal.aborted || !button.isConnected) return;
                const profile=response.data.data.find(p=>p.slot===slot);
                if(!profile || typeof profile.password!=='string') throw new Error('Missing profile');
                text.textContent=profile.password || 'Tidak diisi'; visible=true;
                eye(button,true,`Sembunyikan password ${names[slot]}`);
            } catch(error) {if(!pending.signal.aborted) secretError.textContent='Password belum dapat ditampilkan. '+errorMessage(error);}
            finally {if(controller===pending) button.disabled=false;}
        });
        return row;
    }
    function meta() {
        root.querySelector('[data-wifi-revision]').textContent=`Revisi ${revision ?? '—'}`;
        root.querySelector('[data-wifi-read-time]').textContent=metadata.last_read_at
            ? `Terakhir dibaca · ${formatDashboardTime(metadata.last_read_at,'Asia/Jakarta')}`
            : 'Belum ada waktu pembacaan tersimpan. Gunakan Baca profil Wi-Fi.';
        for(const card of target.querySelectorAll('[data-wifi-slot]')) card.querySelector('[data-wifi-active]').hidden=metadata.active_slot!==card.dataset.wifiSlot;
        if(editing) {
            form.querySelector('[data-revision]').textContent=baseRevision===revision?`Revisi dasar ${baseRevision}`:`Revisi berubah (${baseRevision} → ${revision}). Draf dipertahankan. Muat nilai terakhir dibaca sebelum meninjau ulang.`;
            form.querySelector('[data-wifi-reload]').hidden=baseRevision===revision;
        }
    }
    function render() {
        hideSecrets(); secrets.clear();
        if(form) root.append(form);
        target.replaceChildren();
        for(const slot of Object.keys(names)) {
            const profile=profiles.find(p=>p.slot===slot);
            const card=node('details',undefined,'config-group configuration-group wifi-profile'); card.dataset.wifiSlot=slot; card.open=expanded.get(slot)??(slot===(metadata.active_slot && metadata.active_slot!=='none'?metadata.active_slot:'primary'));
            card.addEventListener('toggle',()=>{if(!card.isConnected || !profiles.length)return; expanded.set(slot,card.open); if(!card.open) secrets.get(slot)?.hide();});
            const summary=node('summary'), active=node('span','Sedang digunakan','badge config-button-help');
            active.dataset.wifiActive='';
            const help=node('span','Profil yang digunakan saat respons Wi-Fi terakhir diterima.'); help.setAttribute('role','tooltip'); active.append(help);
            summary.append(node('span',names[slot]),active);
            if(slot==='factory') summary.append(node('span','Hanya baca','wifi-readonly'));
            if(editing===slot) {const draft=node('span',sending?commandPhase(phase,true):'Belum disimpan','config-draft'); draft.dataset.wifiDirty=''; draft.hidden=!dirty && !sending; summary.append(draft);}
            card.append(summary);
            const body=node('div',undefined,'configuration-body');
            if(editing===slot) body.append(form);
            else {
                const list=node('dl',undefined,'configuration-values');
                for(const [label,value] of [['Nama jaringan',profile?.ssid || 'Belum tersedia'],['Status profil',profile ? (profile.enabled?'Diaktifkan':'Nonaktif'):'Belum tersedia']]) {
                    const row=node('div'); row.append(node('dt',label),node('dd',value)); list.append(row);
                }
                if(profile) list.append(passwordRow(slot));
                body.append(list);
                if(profile && slot!=='factory' && form) {
                    const edit=node('button','Ubah','secondary config-edit-button'); edit.type='button'; edit.dataset.wifiEdit=slot; edit.disabled=sending;
                    edit.addEventListener('click',()=>choose(slot)); body.append(edit);
                }
            }
            const saved=resultFor(slot); body.append(saved.row); card._lastResult=saved.text;
            card.append(body); target.append(card);
        }
        meta();
    }
    async function refresh() {
        try {
            const response=await window.axios.get(`${base}/wifi`);
            const incoming=response.data.data, changed=JSON.stringify(incoming)!==JSON.stringify(profiles);
            profiles=incoming; metadata=response.data.meta??{};
            revision=metadata.wifi_revision??(profiles.length?Math.max(...profiles.map(p=>p.revision)):null);
            // Incoming readings must not replace an operator's unsaved form or focus.
            if(changed && !editing) render(); else meta();
            setFeedback(message,''); availability();
        } catch(error) {setFeedback(message,'Profil tersimpan belum dapat dimuat. '+errorMessage(error),'error');}
    }
    if(form) {
        form.addEventListener('wifi-command-result',event=>{
            if(!editing)return; const saved=resultFor(editing); saved.text=event.detail; saved.row.hidden=false; saved.technical.hidden=false;
            target.querySelector(`[data-wifi-slot="${editing}"]`)._lastResult=event.detail;
        });
        form.addEventListener('wifi-command-status',event=>{phase=event.detail?.status;setDirty(dirty);commandFeedback(wifiCommandFeedback(event.detail));});
        form.addEventListener('wifi-refresh-failed',()=>{refreshFailed=true;});
        form.addEventListener('wifi-availability',()=>{
            updateButton();
            if(!review.open)return;
            reviewError.textContent=form.dataset.sendBlocked || (baseRevision!==revision?'Revisi profil berubah. Kembali ke formulir dan muat nilai terakhir dibaca.':'');
            send.disabled=Boolean(reviewError.textContent);
        });
        setupNumericStepper(form.elements.verify_seconds,1,'batas verifikasi Wi-Fi');
        form.addEventListener('input',()=>{
            toggle(); local();
            setDirty(wifiChanges(editProfile,current()).length>0);
            if(form.querySelector('[aria-invalid="true"]')) validate();
        });
        form.querySelector('[data-wifi-eye]').addEventListener('click',event=>{
            if(sending && form.elements.password.type==='password')return;
            const visible=form.elements.password.type==='password'; form.elements.password.type=visible?'text':'password';
            eye(event.currentTarget,visible,visible?'Sembunyikan password yang diketik':'Tampilkan password yang diketik'); toggle();
        });
        form.querySelector('[data-wifi-reload]').addEventListener('click',()=>{
            if(sending)return; const slot=editing;
            if(dirty)confirmDiscard(()=>choose(slot),true); else {clearEdit();choose(slot);}
        });
        form.querySelector('[data-wifi-cancel]').addEventListener('click',()=>{if(!sending) {if(dirty)confirmDiscard(null);else clearEdit();}});
        form.addEventListener('submit',event=>{
            event.preventDefault(); if(sending || form.dataset.pending || !editing)return;
            if(baseRevision!==revision){local('Revisi berubah. Muat nilai terakhir dibaca lalu tinjau kembali perubahan.');return;}
            const value=current(), changes=wifiChanges(editProfile,value);
            if(!changes.length){local('Belum ada perubahan profil.');return;}
            if(!validate(true)) return;
            review.querySelector('h2').textContent=`Tinjau perubahan · ${names[editing]}`;
            const list=node('dl',undefined,'config-review-values');
            for(const [label,value] of changes) {const row=node('div');row.append(node('dt',label),node('dd',value));list.append(row);}
            reviewBody.replaceChildren(list,node('p',`${changes.length} parameter berubah · Revisi dasar ${baseRevision}`,'hint'),
                node('p',`Batas verifikasi: ${value.verify_seconds} detik. Koneksi dapat terputus sementara selama verifikasi.`,'hint'));
            reasonInput.value=reason; reasonError.textContent=''; reasonInput.removeAttribute('aria-invalid'); availability(); reviewError.textContent=form.dataset.sendBlocked || ''; send.disabled=Boolean(form.dataset.sendBlocked);
            review.showModal(); reasonInput.focus();
        });
        send.addEventListener('click',async()=>{
            if(sending)return;
            reasonInput.value=reasonInput.value.trim();
            if(!reasonInput.value || Array.from(reasonInput.value).length>79) {reasonError.textContent='Isi alasan perubahan, maksimal 79 karakter.'; reasonInput.setAttribute('aria-invalid','true');reasonInput.focus();return;}
            availability();
            const submit=form.querySelector('[type=submit]');
            if(submit.disabled || form.dataset.sendBlocked || baseRevision!==revision){reviewError.textContent=form.dataset.sendBlocked || submit.title || 'Profil berubah. Baca profil terbaru sebelum mengirim.';return;}
            const value={...current(),reason:reasonInput.value}; sending=true;phase='sending';refreshFailed=false;form.dataset.busy='true';setDirty(dirty);local();
            target.querySelectorAll('[data-wifi-edit]').forEach(button=>button.disabled=true); submit.dataset.busy='true';submit.disabled=true;
            toggle();form.querySelector('[data-wifi-reload]').disabled=true;form.querySelector('[data-wifi-cancel]').disabled=true;
            review.close();commandFeedback({kind:'progress',text:'Mengirim perubahan profil…'});
            try {
                const response=await request(`${base}/wifi/${value.slot}`,'patch',wifiPayload(value,baseRevision),true,form,true);
                const command=response.data?.data;
                if(command?.status==='completed') {
                    commandFeedback({kind:refreshFailed?'warning':'success',text:`Profil ${names[value.slot]} berhasil disimpan.${refreshFailed?' Tampilan terbaru belum berhasil dimuat.':''}`},value.slot);
                    sending=false;clearEdit();await refresh(); resultFor(value.slot).box.focus({preventScroll:true});
                } else commandFeedback(wifiCommandFeedback(command));
            } catch(error) {commandFeedback({kind:error.response?'error':'warning',text:error.response ? errorMessage(error) : 'Hasil perubahan belum terkonfirmasi. Periksa riwayat aktivitas dan baca profil sebelum mencoba kembali.'});}
            finally {
                sending=false;delete form.dataset.busy;delete submit.dataset.busy;
                target.querySelectorAll('[data-wifi-edit]').forEach(button=>button.disabled=false);
                form.querySelector('[data-wifi-reload]').disabled=false;form.querySelector('[data-wifi-cancel]').disabled=false;
                toggle();setDirty(dirty);availability();
            }
        });
    }
    window.addEventListener('pagehide',hideSecrets);
    setupHoverHelp(root); render(); return refresh;
}
