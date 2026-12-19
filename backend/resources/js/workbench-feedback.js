import {terminalStatuses} from './dashboard-utils.js';

export function commandKind(command) {
    if (command?.status === 'completed') return 'success';
    if (command?.status === 'terminal_timeout') return 'warning';
    return terminalStatuses.has(command?.status) ? 'error' : 'progress';
}

export function commandPhase(status, wifi = false) {
    return ({sending:'Mengirim…', queued:'Dalam antrean…', published:'Menunggu perangkat…',
        accepted:wifi ? 'Memverifikasi…' : 'Menunggu hasil perangkat…'})[status] ?? 'Menunggu hasil perangkat…';
}

export function setFeedback(box, text, kind = 'info') {
    box.textContent = text;
    box.dataset.kind = kind;
    box.classList.toggle('error', kind === 'error');
}

export function previousAttempt(text) {
    return text.startsWith('Percobaan terakhir') ? text : `Percobaan terakhir gagal. ${text}`;
}

export function setFieldError(input, box, message = '') {
    input.setAttribute('aria-invalid', String(Boolean(message)));
    box.textContent = message;
}

export function reasonValidation(input, id, label = 'alasan perubahan') {
    const error = document.createElement('small');
    error.id = id; error.className = 'config-field-error'; error.setAttribute('aria-live', 'polite');
    input.after(error); input.setAttribute('aria-describedby', id);
    const clear = () => setFieldError(input, error);
    input.addEventListener('input', clear);
    return {clear, validate() {
        input.value = input.value.trim();
        const valid = Array.from(input.value).length >= 1 && Array.from(input.value).length <= 79;
        setFieldError(input, error, valid ? '' : `Isi ${label}, maksimal 79 karakter.`);
        if (!valid) input.focus();
        return valid;
    }};
}

export function numericFieldMessage(value, min, max, scale = 1) {
    if (String(value).trim() === '') return 'Isi nilai terlebih dahulu.';
    const number = Number(value), scaled = number * scale;
    if (!Number.isFinite(number)) return 'Masukkan angka yang valid.';
    if (number < min) return `Nilai minimum ${min}.`;
    if (number > max) return `Nilai maksimum ${max}.`;
    if (Math.abs(scaled - Math.round(scaled)) > 1e-7) return scale === 1 ? 'Gunakan bilangan bulat.' : `Gunakan maksimal ${Math.round(Math.log10(scale))} angka desimal.`;
    return '';
}

export function setupNumericValidation(form, scale = 1000) {
    form.noValidate = true;
    const fields = [...form.querySelectorAll('input[type=number]')].map((input, index) => {
        const box = document.createElement('small'); box.id = `${form.id || form.dataset.kind}-error-${index}`;
        box.className = 'config-field-error'; box.setAttribute('aria-live','polite');
        (input.closest('.numeric-stepper') ?? input).after(box);
        input.setAttribute('aria-describedby', [input.getAttribute('aria-describedby'),box.id].filter(Boolean).join(' '));
        const validate = () => {
            const message = input.disabled ? '' : numericFieldMessage(input.value, Number(input.min), Number(input.max), scale);
            input.setCustomValidity(''); setFieldError(input,box,message); return !message;
        };
        input.addEventListener('input',()=>{if(input.getAttribute('aria-invalid')==='true')validate();});
        input.addEventListener('blur',validate);
        return {input,validate};
    });
    return () => {
        const invalid = fields.filter(field=>!field.validate());
        invalid[0]?.input.focus(); return invalid.length===0;
    };
}
