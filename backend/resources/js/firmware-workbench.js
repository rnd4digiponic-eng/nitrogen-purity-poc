import axios from 'axios';
import {createRequestId} from './request-id.js';
import {setupDialogDismiss} from './dialog-dismiss.js';
import {setupHoverHelp} from './hover-help.js';
import {formatDashboardTime, localizeDashboardTimes} from './dashboard-time.js';
import '../css/firmware-workbench.css';

import {escapeFirmwareText,firmwareError} from './firmware-feedback.js';
const e=escapeFirmwareText;
const date = value => {
    if (!value) return 'Belum tercatat';
    const instant = /Z$|[+-]\d\d:\d\d$/.test(value) ? value : value.replace(' ','T')+'Z';
    return formatDashboardTime(instant, Intl.DateTimeFormat().resolvedOptions().timeZone) || 'Belum tercatat';
};
const row = (label, value) => `<dt>${e(label)}</dt><dd>${e(value)}</dd>`;
const busy = (button, value) => { if (button) { button.disabled=value; button.dataset.busy=String(value); } };
const feedback = (form, text, bad = false) => { const target=form.querySelector('[data-ota-feedback]'); if(target){ target.textContent=text;target.classList.toggle('error',bad); } };

export function setupFirmwareWorkbench({refreshProjection, getContext}) {
    const dialog=document.querySelector('[data-ota-dialog]');
    if (!dialog) return () => {};
    const body=dialog.querySelector('[data-ota-dialog-body]');
    const form=document.querySelector('[data-ota-deploy]');
    let origin, currentFile, review, attempt, activeDeployment, loadingId=0, actionBusy=false;
    const open=(title, html)=>{ if(!dialog.open)origin=document.activeElement;dialog.querySelector('h2').textContent=title;body.innerHTML=html;if(!dialog.open)dialog.showModal(); };
    const close=()=>{if(actionBusy)return;dialog.close();if(origin?.isConnected)origin.focus();};
    setupDialogDismiss(dialog);
    dialog.addEventListener('cancel',event=>{if(actionBusy)event.preventDefault();});
    for(const name of ['pointerdown','pointerup'])dialog.addEventListener(name,event=>{if(actionBusy)event.stopImmediatePropagation();},true);
    dialog.addEventListener('close',()=>{loadingId++;if(origin?.isConnected)origin.focus();});
    const fail=error=>{ const box=body.querySelector('[data-ota-feedback]'); if(box){box.textContent=firmwareError(error);box.classList.add('error');} };
    async function refreshLibrary(message) {
        const target=document.querySelector('[data-ota-library]');if(!target)return;
        const response=await axios.get(location.href,{timeout:15000});
        const parsed=new DOMParser().parseFromString(response.data,'text/html').querySelector('[data-ota-library]');
        if(!parsed)throw new Error('Daftar tidak tersedia.');
        for(const id of ['ota-library','ota-history']){const current=target.querySelector('#'+id),next=parsed.querySelector('#'+id);if(current&&next)current.replaceWith(next);}
        target.querySelector('[data-ota-notice]')?.remove();
        if(message){const notice=document.createElement('p');notice.className='notice';notice.dataset.otaNotice='true';notice.setAttribute('role','status');notice.textContent=message;target.prepend(notice);}
        setupHoverHelp();
        localizeDashboardTimes(target);
    }
    async function showFile(id) {
        const ticket=++loadingId;open('Rincian firmware','<p>Memuat rincian…</p><p data-ota-feedback role="status"></p>');
        try {
            const {data}=await axios.get(`/api/v1/firmware/${id}`,{timeout:15000});if(ticket!==loadingId||!dialog.open)return;
            const file=currentFile=data.data;
            const manage=dialog.dataset.canManage==='true', download=dialog.dataset.canDownload==='true';
            const history=(file.history||[]).map(item=>`<li><div>${e(date(item.created_at))} · ${e(item.actor)}<br>${e(item.before?.environment && item.before.environment!==item.after?.environment ? `${item.before.environment} → ${item.after.environment}` : item.before?.status && item.before.status!==item.after?.status ? `${item.before.status} → ${item.after.status}` : item.action==='firmware.updated' ? 'Catatan firmware diperbarui' : item.action)}${item.after?.reason?'<br>'+e(item.after.reason):''}</div></li>`).join('');
            open('Firmware '+file.version,`<span class="badge ${file.status==='released'?'badge-ok':''}">${e(file.status)}</span><dl>${row('Lingkungan rilis',file.environment)}${row('Ukuran',(file.size_bytes/1024).toFixed(1)+' KiB')}${row('Diunggah',date(file.created_at))}${row('Pengunggah',file.uploader)}${row('Penggunaan',file.deployments_count+' pembaruan')}<dt>SHA-256</dt><dd><code class="hash">${e(file.sha256)}</code></dd></dl><h3>Catatan rilis</h3><p class="ota-note">${e(file.release_notes)}</p><details><summary>Riwayat perubahan</summary>${history?`<ul class="plain-list">${history}</ul><small>Maksimal 20 perubahan terakhir.</small>`:'<p class="hint">Belum ada perubahan yang tercatat.</p>'}</details><p data-ota-feedback role="status"></p><div class="ota-actions">${download?`<a class="button-link secondary" href="/api/v1/firmware/${e(file.id)}/download">Unduh BIN</a>`:''}${manage?`<button class="secondary" data-ota-operation="notes">Edit catatan</button>${file.status==='draft'?'<button data-ota-operation="release">Rilis firmware</button>':''}${file.status==='released'&&file.environment==='staging'?'<button class="secondary" data-ota-operation="promote">Promosikan ke production</button>':''}${file.status==='archived'?'<button class="secondary" data-ota-operation="restore">Pulihkan ke draft</button>':'<button class="secondary" data-ota-operation="archive">Arsipkan</button>'}${file.status==='draft'&&file.deployments_count===0?'<button class="secondary" data-ota-operation="delete">Hapus draft</button>':''}`:''}</div>`);
        } catch(error){if(ticket===loadingId)fail(error);}
    }
    async function showDeployment(id) {
        const ticket=++loadingId;open('Rincian pembaruan','<p>Memuat rincian…</p><p data-ota-feedback role="status"></p>');
        try {
            const {data}=await axios.get(`/api/v1/firmware-deployments/${id}`,{timeout:15000});if(ticket!==loadingId||!dialog.open)return;const item=data.data;
            open('Rincian pembaruan',`<span class="badge">${e(item.label)}</span><dl>${row('Perangkat',item.device)}${row('Owner / outlet',`${item.owner||'—'} / ${item.outlet||'—'}`)}${row('Versi',`${item.from_version||'Belum diketahui'} → ${item.target_version}`)}${row('Lingkungan saat diminta',item.release_environment||'Belum tercatat')}${row('Diminta',date(item.created_at))}${row('Hasil diterima',date(item.terminal_at))}${row('Pelaku',item.actor)}${row('Unduhan',item.progress+'%')}</dl><p class="ota-note">${e(item.explanation)}</p><details><summary>Detail teknis</summary><dl>${row('Status',item.status)}${row('Kode',item.error_code)}${row('ID perintah',item.command_id)}</dl></details>`);
        }catch(error){if(ticket===loadingId)fail(error);}
    }
    function operation(name) {
        const file=currentFile;if(!file)return;
        const titles={notes:'Edit catatan rilis',release:'Rilis firmware',archive:'Arsipkan firmware',restore:'Pulihkan ke draft',promote:'Promosikan ke production',delete:'Hapus draft firmware'};
        const copy={release:'Firmware akan tersedia untuk dipilih. Tindakan ini tidak memulai OTA.',archive:'Firmware tidak tersedia untuk pembaruan baru. Berkas dan riwayat tetap disimpan.',restore:'Firmware kembali menjadi draft. Rilis kembali diperlukan sebelum digunakan untuk OTA.',promote:'Berkas, checksum, versi, dan ID tetap sama. Tindakan ini tidak memulai OTA.',delete:'Draft yang belum digunakan akan dihapus beserta berkasnya.'};
        open(titles[name],`<form data-ota-mutation="${name}"><p><strong>${e(file.version)} · ${e(file.environment)}</strong></p>${name==='notes'?`<label>Catatan rilis<textarea name="release_notes" rows="4" required maxlength="10000">${e(file.release_notes)}</textarea></label>`:`<p>${copy[name]}</p>`}${['restore','promote'].includes(name)?`<label>${name==='promote'?'Catatan promosi':'Alasan pemulihan'}<textarea name="reason" required maxlength="1000" rows="2"></textarea></label>`:''}<p data-ota-feedback role="status"></p><div class="ota-actions"><button type="button" class="secondary" data-ota-file="${e(file.id)}">Kembali</button><button type="submit" class="${name==='delete'?'danger':''}">${titles[name]}</button></div></form>`);
    }
    async function mutate(target) {
        if(actionBusy)return;const name=target.dataset.otaMutation, file=currentFile;const button=target.querySelector('[type=submit]');
        if(!target.reportValidity())return;
        const payload=name==='notes'?{release_notes:target.elements.release_notes.value}:['promote','restore'].includes(name)?{reason:target.elements.reason.value.trim(),...(name==='restore'?{status:'draft'}:{})}:{status:({release:'released',archive:'archived'})[name]};
        actionBusy=true;busy(button,true);feedback(target,'Menyimpan perubahan…');
        try {
            await axios({url:`/api/v1/firmware/${file.id}${name==='promote'?'/promote':''}`,method:name==='promote'?'post':name==='delete'?'delete':'patch',data:payload,timeout:30000});
            actionBusy=false;close();
            try{await refreshLibrary('Perubahan firmware tersimpan.');}catch{open('Perubahan tersimpan','<p>Daftar belum berhasil diperbarui. Muat ulang halaman untuk melihat perubahan.</p>');}
        } catch(error){feedback(target,firmwareError(error),true);}finally{actionBusy=false;busy(button,false);}
    }
    async function upload(target) {
        if(target.dataset.busy==='true')return;
        const button=target.querySelector('[type=submit]');
        if(!target.elements.bin.files.length||!target.elements.manifest.files.length||!target.elements.release_notes.value.trim()){feedback(target,'Pilih BIN dan manifest, lalu isi catatan rilis.',true);return;}
        target.dataset.busy='true';busy(button,true);feedback(target,'Mengunggah firmware…');
        try {
            await axios.post('/api/v1/firmware',new FormData(target),{onUploadProgress:event=>feedback(target,event.total&&event.loaded<event.total?`Mengunggah firmware · ${Math.floor(event.loaded/event.total*100)}%`:'Memvalidasi firmware…')});
            target.reset();target.querySelector('[data-ota-manifest-version]').textContent='Pilih manifest terlebih dahulu';feedback(target,'Firmware tervalidasi dan disimpan sebagai draft.');
            try{await refreshLibrary('Firmware tervalidasi dan disimpan sebagai draft.');}catch{feedback(target,'Firmware tersimpan sebagai draft. Muat ulang untuk memperbarui daftar.');}
        }catch(error){feedback(target,firmwareError(error),true);}finally{delete target.dataset.busy;busy(button,false);}
    }
    async function reviewDeployment() {
        if(!form||form.dataset.busy==='true')return;
        const target=form.elements.firmware_id;if(!target?.value){feedback(form,'Pilih versi tujuan terlebih dahulu.',true);return;}
        const button=form.querySelector('[type=submit]');busy(button,true);form.dataset.busy='true';
        try {
            const {data}=await axios.get(form.dataset.endpoint+'/review',{params:{firmware_id:target.value},timeout:15000});review=data.data;
            open('Tinjau pembaruan firmware',`<div class="ota-review-versions"><div><small>Terakhir dilaporkan</small><strong>${e(review.current_version||'Belum diketahui')}</strong></div><span>→</span><div><small>Versi tujuan</small><strong>${e(review.version)}</strong></div></div><dl>${row('Perangkat',review.device)}${row('Owner / outlet',`${review.owner||'—'} / ${review.outlet||'—'}`)}${row('Koneksi / operasi',`${review.online} / ${review.fsm}`)}${row('Lingkungan rilis',review.environment)}${row('Ukuran',(review.size_bytes/1024).toFixed(1)+' KiB')}<dt>SHA-256</dt><dd><code class="hash">${e(review.sha256)}</code></dd></dl><p class="notice warning">Perangkat akan restart. Keberhasilan dikonfirmasi setelah perangkat menyala kembali dan mengirim hasil akhir.</p>${review.downgrade?'<p class="notice warning">Versi tujuan lebih rendah.</p><label class="inline"><input type="checkbox" data-ota-downgrade>Saya mengizinkan pemasangan versi yang lebih rendah.</label>':''}<p data-ota-feedback role="status"></p><div class="ota-actions"><button class="secondary" data-ota-close>Batal</button><button data-ota-confirm ${review.downgrade?'disabled':''}>Mulai pembaruan</button></div>`);
        }catch(error){feedback(form,firmwareError(error),true);}finally{delete form.dataset.busy;busy(button,false);render();}
    }
    async function deploy(button) {
        if(actionBusy||!review)return;
        const payload={firmware_id:review.id,allow_downgrade:!!body.querySelector('[data-ota-downgrade]:checked'),reboot_delay_ms:3000};
        const serialized=JSON.stringify(payload);
        if(!attempt||attempt.serialized!==serialized)attempt={serialized,key:createRequestId()};
        actionBusy=true;busy(button,true);form.dataset.busy='true';
        try {
            const {data}=await axios.post(form.dataset.endpoint,payload,{headers:{'Idempotency-Key':attempt.key},timeout:30000});
            activeDeployment=data.data.id;attempt=null;form.dataset.pending='true';actionBusy=false;close();feedback(form,'Permintaan pembaruan tercatat. Menunggu respons perangkat.');
            await refreshProjection();
        }catch(error){if(dialog.open)fail(error);else feedback(form,'Permintaan tercatat. Tampilan terbaru belum berhasil dimuat; periksa riwayat pembaruan.',true);}finally{actionBusy=false;delete form.dataset.busy;busy(button,false);render();}
    }
    function render() {
        if(!form)return;
        const snapshot=document.querySelector('[data-ota-snapshot]');
        if(snapshot){form.querySelector('[data-ota-current]').textContent=snapshot.dataset.version||'Belum diketahui';if(snapshot.dataset.otaPending==='true'||activeDeployment)form.dataset.pending='true';else delete form.dataset.pending;}
        const reason=form.dataset.busy==='true'?'Menunggu pengiriman selesai.':form.dataset.pending?'Menunggu hasil pembaruan perangkat.':form.dataset.sendBlocked||'';
        const button=form.querySelector('[type=submit]');if(button)button.disabled=!!reason;
        const hint=form.querySelector('[data-disabled-reason]');if(hint)hint.textContent=reason||'Perangkat akan restart selama pembaruan.';
        // Reuse the existing device projection; no additional polling timer.
        if(activeDeployment){const result=document.querySelector(`[data-ota-result-id="${activeDeployment}"]`);if(result){feedback(form,result.dataset.otaResultText,result.dataset.otaResultKind==='bad');activeDeployment=null;delete form.dataset.pending;render();}}
    }
    form?.addEventListener('ota-availability',render);
    document.addEventListener('click',event=>{
        const button=event.target.closest('button');if(!button||button.disabled||actionBusy)return;
        if(button.hasAttribute('data-ota-close'))close();
        if(button.dataset.otaFile)showFile(button.dataset.otaFile);
        if(button.hasAttribute('data-ota-refresh')){busy(button,true);refreshLibrary().then(()=>{button.textContent='Perbarui daftar';}).catch(()=>{button.textContent='Gagal memuat; coba lagi';}).finally(()=>busy(button,false));}
        if(button.dataset.otaDeployment)showDeployment(button.dataset.otaDeployment);
        if(button.dataset.otaOperation)operation(button.dataset.otaOperation);
        if(button.hasAttribute('data-ota-confirm'))deploy(button);
    });
    document.addEventListener('submit',event=>{const target=event.target;if(target.matches('[data-ota-upload],[data-ota-mutation],[data-ota-deploy]')){event.preventDefault();if(target.matches('[data-ota-upload]'))upload(target);else if(target.matches('[data-ota-mutation]'))mutate(target);else reviewDeployment();}});
    document.addEventListener('change',async event=>{
        if(event.target.matches('[data-ota-downgrade]'))body.querySelector('[data-ota-confirm]').disabled=!event.target.checked;
        if(event.target.matches('[data-ota-upload] [name=manifest]')){
            const input=event.target, target=input.form, file=input.files[0];
            try{if(!file||file.size>65536)throw Error();const data=JSON.parse(await file.text());if(typeof data.version!=='string')throw Error();target.querySelector('[data-ota-manifest-version]').textContent=data.version;feedback(target,'');}
            catch{target.querySelector('[data-ota-manifest-version]').textContent='Versi belum tersedia';feedback(target,'Pilih manifest JSON yang valid (maksimal 64 KiB).',true);}
        }
    });
    return render;
}
