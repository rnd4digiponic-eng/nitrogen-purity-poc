import {setupDialogDismiss} from './dialog-dismiss.js';

export function calculateFactor(raw) {
    if (raw === null || raw === undefined || String(raw).trim() === '' || !Number.isFinite(Number(raw)) || Number(raw) <= 0) return null;
    const value = 20.95 / Number(raw);
    if (!Number.isFinite(value)) return null;
    return {raw:Number(raw), value:value.toFixed(6), inRange:value >= .5 && value <= 1.5};
}

export function calibrationElapsed(completedAt, minimumHours, now = Date.now()) {
    const completed = completedAt ? Date.parse(completedAt) : NaN;
    if (!Number.isFinite(completed) || !Number.isFinite(now) || completed > now) return null;
    const elapsed = now - completed;
    const minimum = Number(minimumHours) * 3600000;
    if (minimumHours === null || minimumHours === undefined || !Number.isFinite(minimum) || minimum <= 0) return {elapsed, remaining:null, progress:null};
    return {elapsed, remaining:Math.max(0, minimum - elapsed), progress:Math.min(100, elapsed / minimum * 100)};
}

export function durationLabel(ms, roundUp = false) {
    const minutes = Math.max(0, (roundUp ? Math.ceil : Math.floor)(ms / 60000));
    return `${Math.floor(minutes / 60)} jam ${minutes % 60} menit`;
}

export function setupCalibrationContext(initial) {
    let context = initial, timer;
    const root = document.querySelector('[data-panel="calibration-context"]');
    if (!root) return () => {};
    const node = (tag, text, className) => {const n=document.createElement(tag);if(text)n.textContent=text;if(className)n.className=className;return n;};
    const dialog = node('dialog', '', 'technical-dialog calibration-calculator');
    const title = node('h2', 'Hitung faktor'); title.id='calibration-calculator-title';dialog.setAttribute('aria-labelledby',title.id);
    const formula = node('p', '', 'calibration-formula'), label = node('label', 'Faktor hasil hitung');
    const result = node('input');result.readOnly=true;result.id='calibration-calculated-factor';label.htmlFor=result.id;
    const status = node('p', '', 'hint');status.setAttribute('role','status');
    const actions=node('div','','config-form-actions'), close=node('button','Tutup','secondary'), copy=node('button','Salin faktor');
    close.type=copy.type='button';copy.dataset.calibrationCopy='';actions.append(close,copy);
    dialog.append(title,formula,label,result,status,actions);document.body.append(dialog);setupDialogDismiss(dialog);
    close.addEventListener('click',()=>dialog.close());
    dialog.addEventListener('close',()=>root.querySelector('[data-calibration-calculate]')?.focus({preventScroll:true}));
    root.addEventListener('click',event=>{
        if(!event.target.closest('[data-calibration-calculate]'))return;
        // Freeze this sample and result while the calculator is open.
        const calculation=calculateFactor(context?.sensor?.oxygen_raw_percent);
        formula.textContent=calculation ? `20.95 ÷ ${calculation.raw}` : 'Pembacaan O₂ mentah belum tersedia atau tidak valid.';
        result.value=calculation?.value ?? '';result.hidden=label.hidden=!calculation;
        copy.disabled=!calculation || !calculation.inRange;
        status.textContent=calculation && !calculation.inRange ? 'Hasil di luar rentang faktor 0.5–1.5.' : '';
        dialog.showModal();(copy.disabled ? close : copy).focus();
    });
    copy.addEventListener('click',async()=>{
        const value=result.value;
        try {
            if(!navigator.clipboard?.writeText)throw new Error('Clipboard unavailable');
            await navigator.clipboard.writeText(value);status.textContent='Faktor disalin.';
        } catch {
            result.focus();result.select();
            // Keep one-click copying available on HTTP LAN, where Clipboard API may be absent.
            let copied=false;
            try {copied=document.execCommand('copy');} catch {}
            status.textContent=copied ? 'Faktor disalin.' : 'Pilih Salin pada nilai yang ditandai.';
            if(copied)copy.focus({preventScroll:true});
        }
    });
    function tick() {
        const elapsed=root.querySelector('[data-calibration-elapsed]'), remaining=root.querySelector('[data-calibration-remaining]'), progress=root.querySelector('[data-calibration-progress]');
        if(!elapsed || !remaining || !progress)return;
        const time=calibrationElapsed(context?.last_measurement_at,context?.settings?.min_idle_hours);
        elapsed.textContent=time ? durationLabel(time.elapsed) : 'Belum tersedia';
        remaining.textContent=!time ? 'Waktu pengukuran belum dapat dihitung.' : time.remaining===null ? 'Waktu idle minimum belum tersedia.' : time.remaining===0 ? 'Minimum waktu terpenuhi' : `Sisa ${durationLabel(time.remaining,true)}`;
        progress.hidden=time?.progress==null;progress.value=time?.progress ?? 0;
    }
    function start(){clearInterval(timer);tick();timer=setInterval(tick,30000);}
    window.addEventListener('pagehide',()=>clearInterval(timer));window.addEventListener('pageshow',start);start();
    return data=>{context=data;tick();};
}
