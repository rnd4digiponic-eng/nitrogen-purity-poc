import {terminalStatuses, statusLabel} from './dashboard-utils.js';
import {setupDialogDismiss} from './dialog-dismiss.js';
import {formatDashboardTime} from './dashboard-time.js';
import {acceptToolUpdate, commandTime, createServerClock, pingFeedback} from './ping-feedback.js';

const names={ping:'device.ping',restart:'device.restart',reset:'fault.reset'};
const labels={ping:'Validasi online',restart:'Mulai ulang perangkat',reset:'Reset gangguan'};
const pending=c=>c && !terminalStatuses.has(c.status);
export function toolBlocked(mode, context, fault, busy=false) {
    if(busy)return 'Menunggu hasil permintaan sebelumnya.';
    if(context?.status!=='active')return 'Perangkat tidak aktif.';
    if(mode==='ping')return context.fsm==='restarting'?'Perangkat sedang memulai ulang.':'';
    if(context.online!=='online')return 'Perangkat belum online.';
    if(!['idle','error'].includes(context.fsm)||context.operation)return 'Tunggu operasi perangkat selesai.';
    if(mode==='reset' && (!fault?.latched || fault.eligible!==true))return 'Perbarui kondisi; syarat reset belum terkonfirmasi atau belum terpenuhi.';
    return '';
}
export function toolPayload(mode, reason='', code=null, ack=false) {
    if(mode==='ping')return {data:{},ttl_seconds:15};
    reason=reason.trim();
    if(!reason || Array.from(reason).length>79)throw new Error('Isi alasan, maksimal 79 karakter.');
    if(mode==='reset' && (!ack || !code))throw new Error('Konfirmasikan pemeriksaan sebelum reset.');
    return {data:mode==='restart'?{delay_ms:1500,reason}:{fault_codes:[code],reason},ttl_seconds:60};
}
export function toolFeedback(mode,c) {
    if(mode==='ping')return pingFeedback(c);
    if(!c || c.status==='terminal_timeout')return {kind:'warning',text:'Hasil belum terkonfirmasi. Periksa Riwayat aktivitas sebelum mencoba kembali.'};
    if(c.status==='completed')return {kind:'success',text:({ping:'Perangkat merespons.',restart:'Perangkat berhasil dimulai ulang.',reset:'Permintaan reset selesai.'})[mode]};
    if(pending(c))return {kind:'progress',text:mode==='restart' && c.status==='accepted'?'Memulai ulang… Menunggu hasil setelah boot.':statusLabel(c.status)};
    return {kind:'error',text:c.error_code==='PRESSURE_NOT_SAFE_TO_RESET'?'Reset ditolak. Kondisi tekanan belum memenuhi syarat.':`${mode==='ping'?'Validasi online':mode==='restart'?'Mulai ulang':'Reset gangguan'} · ${statusLabel(c.status)}.`};
}
const node=(tag,text,cls)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;};
export function setupDeviceTools({request,getContext,errorMessage}) {
    const origins=new Map([...document.querySelectorAll('[data-device-tool]')].map(el=>[el.dataset.deviceTool,el]));
    if(!origins.size)return ()=>{};
    let safety=window.NP_SAFETY, commands={...window.NP_TOOL_COMMANDS}, sending=false, selected, trigger, result=null;
    const clock=createServerClock(window.NP_SERVER_TIME);
    let pingTimer, pingInitialOffline=getContext()?.online==='offline', pingInterrupted=false;
    const dialog=node('dialog',undefined,'technical-dialog configuration-dialog device-tool-dialog');
    dialog.innerHTML='<h2 id="device-tool-title"></h2><p data-tool-note class="hint"></p><form novalidate><label data-tool-label>Alasan<input name="reason" required maxlength="79" autocomplete="off"></label><small id="device-tool-reason-error" class="config-field-error" role="status"></small><label class="inline" data-tool-ack><input type="checkbox" name="ack">Kondisi fisik telah diperiksa dan aman untuk reset</label><p data-tool-block role="status" class="hint"></p><div class="config-form-actions"><button type="button" class="secondary" data-tool-back>Kembali</button><button type="submit"></button></div></form>';
    dialog.setAttribute('aria-labelledby','device-tool-title');document.body.append(dialog);setupDialogDismiss(dialog);
    const technical=node('dialog',undefined,'technical-dialog device-tool-technical');
    technical.innerHTML='<h2 id="device-tool-technical-title">Detail teknis</h2><pre class="api-result"></pre><button type="button" class="secondary">Tutup</button>';
    technical.setAttribute('aria-labelledby','device-tool-technical-title');document.body.append(technical);setupDialogDismiss(technical);
    technical.querySelector('button').addEventListener('click',()=>technical.close());
    technical.addEventListener('close',()=>document.querySelector('[data-tool-technical]')?.focus({preventScroll:true}));
    const form=dialog.querySelector('form'), reason=form.elements.reason, ack=form.elements.ack, submit=form.querySelector('[type=submit]');
    reason.setAttribute('aria-describedby','device-tool-reason-error');
    const fault=code=>safety?.faults?.find(f=>f.code===code);
    const busy=mode=>sending || pending(commands[names[mode]]) || (mode!=='ping' && (pending(commands[names.restart]) || pending(commands[names.reset])));
    function availability() {
        document.querySelectorAll('[data-tool-action]').forEach(button=>{
            const mode=button.dataset.toolAction;
            button.title=toolBlocked(mode,getContext(),fault(button.dataset.faultCode),busy(mode));button.disabled=!!button.title;
            const working=mode==='ping'
                ? !!pending(commands[names.ping]) || (sending && result?.mode==='ping' && !result.command)
                : result?.mode===mode && result.value.kind==='progress';
            button.dataset.busy=String(working);button.setAttribute('aria-busy',String(working));
        });
        if(selected){const blocked=toolBlocked(selected.mode,getContext(),fault(selected.code),busy(selected.mode));
            dialog.querySelector('[data-tool-block]').textContent=blocked;submit.disabled=!!blocked;
            if(blocked)ack.checked=false;
        }
    }
    function renderResult() {
        if(!result)return;
        const {mode,command:c,value}=result;
        const box=document.querySelector(`[data-tool-result="${mode==='reset'?'reset':'controls'}"]`);
        if(!box)return;
        box.hidden=false;box.dataset.kind=value.kind;
        const signature=JSON.stringify([c,value]);
        if(box._signature===signature)return;
        box._signature=signature;
        box.replaceChildren();const message=node('p',`${labels[mode]} · ${value.text}`,'tool-feedback');message.setAttribute('role','status');box.append(message);
        if(c){const button=node('button','Detail teknis','technical-toggle');button.type='button';button.dataset.toolTechnical='';button.setAttribute('aria-haspopup','dialog');box.append(button);}
    }
    function show(mode,c,override) {
        clearTimeout(pingTimer);
        result={mode,command:c,value:override??(mode==='ping'
            ? pingFeedback(c,{now:clock.now(),initialOffline:pingInitialOffline,interrupted:pingInterrupted})
            : toolFeedback(mode,c))};renderResult();
        const remaining=commandTime(c?.expires_at)-clock.now();
        if(mode==='ping' && pending(c) && c.status!=='accepted' && remaining>0 && !pingInterrupted){
            pingTimer=setTimeout(()=>{show(mode,result.command);availability();},Math.min(remaining+1,2147483647));
        }
    }
    async function execute(mode,payload) {
        if(mode==='ping'){pingInitialOffline=getContext()?.online==='offline';pingInterrupted=false;}
        const origin=origins.get(mode);sending=true;show(mode,null,{kind:'progress',text:'Mengirim permintaan…'});availability();
        try {
            const response=await request(`/api/v1/devices/${window.NP_DEVICE_ID}/${mode==='reset'?'faults/reset':mode}`,'post',payload,true,origin,true);
            const command=response.data?.data;
            if(command && acceptToolUpdate(commands[names[mode]],command))commands[names[mode]]=command;
            if(mode==='ping' && !command)pingInterrupted=true;
            show(mode,commands[names[mode]]);
        } catch(error) {
            if(mode==='ping' && result?.command){pingInterrupted=true;show(mode,result.command);}
            else show(mode,result?.command,{kind:'warning',text:`${errorMessage(error)} Periksa Riwayat aktivitas sebelum mencoba kembali.`});
        } finally {sending=false;availability();}
    }
    for(const [mode,origin] of origins)origin.addEventListener('device-tool-status',event=>{
        const c=event.detail?.command??event.detail;
        clock.sync(event.detail?.serverTime);
        if(c && acceptToolUpdate(commands[names[mode]],c)){
            commands[names[mode]]=c;if(mode==='ping')pingInterrupted=false;
            if(result?.mode===mode)show(mode,c);availability();
        }
    });
    document.addEventListener('click',event=>{
        if(event.target.closest('[data-tool-technical]') && result?.command){
            const {mode,command:c}=result;
            technical.querySelector('h2').textContent=`Detail teknis · ${labels[mode]}`;
            const display=date=>{if(!date)return null;const instant=/Z$|[+-]\d\d:\d\d$/.test(date)?date:date.replace(' ','T')+'Z';return formatDashboardTime(instant,Intl.DateTimeFormat().resolvedOptions().timeZone);};
            technical.querySelector('pre').textContent=JSON.stringify({message_id:c.message_id,status:c.status,error_code:c.error_code??null,diminta:display(c.issued_at),hasil:display(c.terminal_at)},null,2);
            technical.showModal();return;
        }
        const button=event.target.closest('[data-tool-action]');if(!button || button.disabled)return;
        const mode=button.dataset.toolAction, code=button.dataset.faultCode;
        if(toolBlocked(mode,getContext(),fault(code),busy(mode)))return;
        if(mode==='ping'){execute(mode,toolPayload(mode));return;}
        selected={mode,code};trigger=button;reason.value='';ack.checked=false;
        reason.removeAttribute('aria-invalid');dialog.querySelector('#device-tool-reason-error').textContent='';
        dialog.querySelector('h2').textContent=mode==='restart'?'Mulai ulang perangkat':'Tinjau reset gangguan';
        dialog.querySelector('[data-tool-note]').textContent=mode==='restart'?'Koneksi terputus sementara selama perangkat memulai ulang.':fault(code)?.label??'';
        dialog.querySelector('[data-tool-ack]').hidden=mode!=='reset';
        submit.textContent=mode==='restart'?'Mulai ulang perangkat':'Reset gangguan';submit.className='danger';
        availability();dialog.showModal();reason.focus();
    });
    dialog.querySelector('[data-tool-back]').addEventListener('click',()=>dialog.close());
    dialog.addEventListener('close',()=>{if(trigger?.isConnected)trigger.focus({preventScroll:true});else document.querySelector('[data-tool-action=reset]')?.focus({preventScroll:true});});
    reason.addEventListener('input',()=>{reason.removeAttribute('aria-invalid');dialog.querySelector('#device-tool-reason-error').textContent='';});
    form.addEventListener('submit',event=>{
        event.preventDefault();if(!selected)return;
        if(toolBlocked(selected.mode,getContext(),fault(selected.code),busy(selected.mode))){availability();return;}
        let payload;try{payload=toolPayload(selected.mode,reason.value,selected.code,ack.checked);}catch(error){
            dialog.querySelector('#device-tool-reason-error').textContent=error.message;
            if(!reason.value.trim()||Array.from(reason.value.trim()).length>79){reason.setAttribute('aria-invalid','true');reason.focus();}else ack.focus();return;
        }
        const mode=selected.mode;dialog.close();execute(mode,payload);
    });
    const render=(nextSafety,nextCommands,serverTime)=>{
        clock.sync(serverTime);
        if(nextSafety!==undefined)safety=nextSafety;
        for(const [mode] of origins){const c=nextCommands?.[names[mode]];
            if(c && (!sending || commands[names[mode]]?.message_id===c.message_id)){
                const current=commands[names[mode]];
                // A delayed projection must not regress a terminal response received by polling.
                if(!acceptToolUpdate(current,c))continue;
                commands[names[mode]]=c;
                if(result?.mode===mode && result.command?.message_id===c.message_id){
                    if(mode==='ping')pingInterrupted=false;
                    show(mode,c);
                }
            }}
        renderResult();
        availability();
    };
    // Only an unfinished request is restored. Historical outcomes stay in activity history.
    const restored=[...origins.keys()].filter(mode=>pending(commands[names[mode]]))
        .sort((a,b)=>(commands[names[b]].issued_at??'').localeCompare(commands[names[a]].issued_at??''))[0];
    if(restored)show(restored,commands[names[restored]]);
    window.addEventListener('pagehide',()=>clearTimeout(pingTimer));
    window.addEventListener('pageshow',()=>{if(result?.mode==='ping'){show('ping',result.command);availability();}});
    render(safety,commands);return render;
}
