import {numericFieldMessage, setFeedback, setFieldError, previousAttempt} from './workbench-feedback.js';
import {setupNumericStepper} from './numeric-stepper.js';
import {setupDialogDismiss} from './dialog-dismiss.js';
import {statusLabel} from './dashboard-utils.js';
import {setupCalibrationContext} from './calibration-context.js';

export function calibrationValidation(mode, value, reason, ack) {
    const errors = {};
    const numeric = mode === 'auto' ? numericFieldMessage(value, 10, 600, 1000) : numericFieldMessage(value, .5, 1.5, 1000000);
    if (numeric) errors.value = numeric;
    if (reason !== undefined) {
        const limit = mode === 'auto' ? 79 : 119;
        if (!reason.trim() || Array.from(reason.trim()).length > limit) errors.reason = `Isi alasan kalibrasi, maksimal ${limit} karakter.`;
        if (mode === 'auto' && !ack) errors.ack = 'Konfirmasikan kondisi udara ambien sebelum memulai.';
    }
    return errors;
}
export function calibrationPayload(mode, value, reason, ack) {
    if (Object.keys(calibrationValidation(mode,value,reason,ack)).length) throw new Error('Parameter kalibrasi belum valid.');
    return {data:mode === 'auto' ? {timeout_ms:Math.round(Number(value)*1000),target_oxygen_percent:20.95,acknowledge_ambient_assumption:ack,reason:reason.trim()}
        : {factor:Number(value),reason:reason.trim()},ttl_seconds:60};
}
export function calibrationFeedback(command) {
    if (!command || command.status === 'terminal_timeout') return {kind:'warning',text:'Hasil kalibrasi belum terkonfirmasi. Periksa riwayat aktivitas dan baca kondisi terbaru sebelum mencoba kembali.'};
    if (command.status === 'completed') return {kind:'success',text:command.name === 'calibration.auto.start' ? 'Kalibrasi otomatis berhasil disimpan.' : 'Faktor kalibrasi manual berhasil diterapkan.'};
    const progress = {queued:'Dalam antrean. Menunggu perangkat.',published:'Permintaan dikirim. Menunggu penerimaan perangkat.',accepted:command.name === 'calibration.auto.start' ? 'Mengkalibrasi… Menunggu pembacaan O₂ mentah stabil.' : 'Menerapkan faktor… Menunggu hasil perangkat.'};
    if (progress[command.status]) return {kind:'progress',text:progress[command.status]};
    const guidance = {
        CALIBRATION_IDLE_TIME_NOT_MET:'Waktu minimum sejak pengukuran selesai belum terpenuhi. Periksa aturan kalibrasi otomatis dan waktu pengukuran terakhir.',
        CALIBRATION_AMBIENT_OUT_OF_RANGE:'O₂ mentah di luar rentang ambien. Periksa kondisi ruang sensor dan pembacaan terbaru.',
        CALIBRATION_NOT_STABLE:'Pembacaan belum stabil hingga batas waktu. Periksa sensor dan kondisi udara ambien sebelum mencoba kembali.',
        CALIBRATION_FACTOR_OUT_OF_RANGE:'Faktor di luar rentang 0.5–1.5. Periksa nilai dan kondisi sensor.',
        CALIBRATION_NVS_WRITE_FAILED:'Penyimpanan faktor gagal; faktor lama tetap aktif. Periksa perangkat sebelum mencoba kembali.',
        DEVICE_BUSY:'Perangkat sedang menjalankan operasi lain. Tunggu hingga operasi selesai.',
        INVALID_STATE:'Kondisi perangkat belum mengizinkan kalibrasi. Perbarui kondisi perangkat.',
    }[command.error_code];
    return {kind:'error',text:guidance ?? `Kalibrasi belum berhasil: ${statusLabel(command.status)}. Periksa Detail teknis dan kondisi perangkat sebelum mencoba kembali.`};
}
const node = (tag, text, className) => {const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n;};
const factor = v => Number.isFinite(Number(v)) && v !== null && v !== undefined ? Number(v).toFixed(6) : 'Belum tersedia';

export function setupCalibrationWorkbench({request, availability, errorMessage}) {
    const renderContext=setupCalibrationContext(window.NP_CALIBRATION);
    const forms=[...document.querySelectorAll('[data-calibration-form]')];
    if(!forms.length)return renderContext;
    let context=window.NP_CALIBRATION, busy=false, selected, draft, failedRefresh=false;
    const results=new Map(), reasons=new Map();
    const dialog=node('dialog',undefined,'technical-dialog configuration-dialog calibration-dialog');
    const title=node('h2','Tinjau kalibrasi'); title.id='calibration-dialog-title';dialog.setAttribute('aria-labelledby',title.id);
    const body=node('dl',undefined,'config-review-values'), dialogForm=node('form');dialogForm.noValidate=true;
    const reasonLabel=node('label','Alasan kalibrasi'), reason=node('input');reason.name='reason';reason.required=true;reason.autocomplete='off';
    const reasonError=node('small','','config-field-error');reasonError.id='calibration-reason-error';reasonError.setAttribute('aria-live','polite');reason.setAttribute('aria-describedby',reasonError.id);reasonLabel.append(reason,reasonError);
    const ackLabel=node('label',undefined,'inline'), ack=node('input');ack.type='checkbox';ack.name='ack';ackLabel.append(ack,document.createTextNode('Saya telah memeriksa bahwa ruang sensor sudah kembali ke udara ambien secara alami.'));
    const ackError=node('small','','config-field-error');ackError.id='calibration-ack-error';ackError.setAttribute('aria-live','polite');ack.setAttribute('aria-describedby',ackError.id);
    const note=node('p','','hint'), blocked=node('p','','form-feedback');blocked.setAttribute('role','status');
    const actions=node('div',undefined,'config-form-actions'), back=node('button','Kembali','secondary'), send=node('button');back.type='button';send.type='submit';actions.append(back,send);
    dialogForm.append(reasonLabel,ackLabel,ackError,blocked,actions);dialog.append(title,body,note,dialogForm);document.body.append(dialog);setupDialogDismiss(dialog);
    back.addEventListener('click',()=>dialog.close());
    dialog.addEventListener('close',()=>{if(selected)reasons.set(selected,reason.value);selected?.querySelector('[type=submit]').focus({preventScroll:true});});
    reason.addEventListener('input',()=>{if(selected && reason.getAttribute('aria-invalid')==='true')setFieldError(reason,reasonError,calibrationValidation(selected.dataset.calibrationForm,draft,reason.value,ack.checked).reason??'');});
    ack.addEventListener('change',()=>{if(selected && ack.getAttribute('aria-invalid')==='true')setFieldError(ack,ackError,calibrationValidation(selected.dataset.calibrationForm,draft,reason.value,ack.checked).ack??'');});
    function local(form, value) {
        const card=form.closest('[data-calibration-card]');card.querySelector('.control-footer').hidden=false;
        setFeedback(card.querySelector('[data-calibration-feedback]'),value.kind==='error'?previousAttempt(value.text):value.text,value.kind);
    }
    function state() {
        for(const form of forms) {
            form.querySelector('fieldset').disabled=busy;
            // The stepper observes the input itself, not only its parent fieldset.
            form.elements.value.disabled=busy;
            const submit=form.querySelector('[type=submit]');submit.disabled=busy;
        }
        if(selected && dialog.open) {blocked.textContent=selected.dataset.sendBlocked || '';send.disabled=busy || Boolean(selected.dataset.sendBlocked);}
    }
    function report(form, command) {
        const value=calibrationFeedback(command), result=context?.last_result;
        if(command?.status==='completed' && result?.message_id===command.message_id) {
            value.text+=` Faktor ${factor(result.previous_factor)} → ${factor(result.new_factor)}.`;
            if(result.stable_raw_oxygen_percent!==undefined)value.text+=` O₂ mentah stabil: ${result.stable_raw_oxygen_percent} %.`;
        }
        if(command?.status==='completed' && failedRefresh){value.kind='warning';value.text+=' Tampilan terbaru belum berhasil dimuat.';}
        local(form,value);results.set(form,command);
    }
    function reviewRows() {
        const rows=selected.dataset.calibrationForm==='auto' ? [ ['Batas waktu',`${draft} detik`],['Referensi O₂','20.95 %'],['Waktu idle minimum',`${context?.settings?.min_idle_hours ?? 'Belum tersedia'} jam`],['Rentang O₂ mentah ambien',`${context?.settings?.ambient_min_percent ?? '—'}–${context?.settings?.ambient_max_percent ?? '—'} %`] ] : [['Faktor kalibrasi',factor(context?.factor)],['Faktor kalibrasi baru',factor(draft)]];
        body.replaceChildren(...rows.map(([label,value])=>{const row=node('div');row.append(node('dt',label),node('dd',value));return row;}));
    }
    for(const form of forms) {
        const mode=form.dataset.calibrationForm,input=form.elements.value,error=form.querySelector('[data-calibration-error]');
        const submit=form.querySelector('[type=submit]'), original=submit.textContent;
        setupNumericStepper(input,Number(input.dataset.increment),mode==='auto'?'batas waktu kalibrasi':'faktor kalibrasi');
        input.addEventListener('input',()=>{form.dataset.dirty='true';if(input.getAttribute('aria-invalid')==='true')setFieldError(input,error,calibrationValidation(mode,input.value).value??'');});
        input.addEventListener('blur',()=>{if(!input.disabled)setFieldError(input,error,calibrationValidation(mode,input.value).value??'');});
        form.addEventListener('calibration-availability',state);
        form.addEventListener('calibration-command-status',event=>{
            report(form,event.detail);
            if(busy)submit.textContent=({queued:'Dalam antrean…',published:'Menunggu perangkat…',accepted:mode==='auto'?'Mengkalibrasi…':'Menerapkan faktor…'})[event.detail?.status] || original;
        });
        form.addEventListener('calibration-refresh-failed',()=>{failedRefresh=true;});
        form.addEventListener('submit',event=>{
            event.preventDefault();if(busy)return;
            const errors=calibrationValidation(mode,input.value);setFieldError(input,error,errors.value??'');if(errors.value){input.focus();return;}
            selected=form;draft=input.value;reviewRows();reason.value=reasons.get(form)??'';reason.maxLength=mode==='auto'?79:119;
            ack.checked=false;ackLabel.hidden=mode!=='auto';setFieldError(reason,reasonError);setFieldError(ack,ackError);
            title.textContent=mode==='auto'?'Tinjau kalibrasi otomatis':'Tinjau perubahan faktor';send.textContent=mode==='auto'?'Mulai kalibrasi otomatis':'Terapkan faktor';
            note.textContent='';
            availability();dialog.showModal();state();reason.focus();
        });
        form._restoreLabel=()=>{submit.textContent=original;delete submit.dataset.busy;};
    }
    dialogForm.addEventListener('submit',async event=>{
        event.preventDefault();if(busy || !selected)return;
        const form=selected,mode=form.dataset.calibrationForm;
        const errors=calibrationValidation(mode,draft,reason.value,ack.checked);
        setFieldError(reason,reasonError,errors.reason??'');setFieldError(ack,ackError,errors.ack??'');
        if(errors.reason){reason.focus();return;}if(errors.ack){ack.focus();return;}
        availability();if(form.dataset.sendBlocked){state();return;}
        const payload=calibrationPayload(mode,draft,reason.value,ack.checked);busy=true;failedRefresh=false;form.dataset.busy='true';
        const submit=form.querySelector('[type=submit]');submit.dataset.busy='true';submit.textContent='Mengirim…';dialog.close();state();local(form,{kind:'progress',text:'Mengirim permintaan kalibrasi…'});
        try {
            const response=await request(`/api/v1/devices/${window.NP_DEVICE_ID}/calibrations/${mode}`,'post',payload,true,form,true);
            report(form,response.data?.data);
            if(response.data?.data?.status==='completed'){reasons.delete(form);if(mode==='manual')form.elements.value.value='';delete form.dataset.dirty;}
        } catch(error) {
            local(form,error.response?{kind:'error',text:errorMessage(error)}:calibrationFeedback(null));
        } finally {busy=false;delete form.dataset.busy;form._restoreLabel();state();availability();}
    });
    return data=>{
        if(!data)return;
        const baselineChanged=JSON.stringify([context?.factor,context?.revision,context?.settings])!==JSON.stringify([data.factor,data.revision,data.settings]);
        context=data;
        renderContext(data);
        for(const form of forms) {
            if(form.dataset.calibrationForm==='auto' && !form.dataset.dirty && !busy && !dialog.open)form.elements.value.value=data.timeout_seconds??'';
            const command=results.get(form);if(command?.status==='completed')report(form,command);
        }
        // A changing baseline requires a fresh review and a fresh ambient acknowledgement.
        if(dialog.open && baselineChanged){reviewRows();ack.checked=false;note.textContent='Kondisi tersimpan diperbarui. Periksa kembali ringkasan sebelum melanjutkan.';}
    };
}
