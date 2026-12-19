export function measurementRemainingLabel(milliseconds) {
    if (milliseconds <= 0) return 'Menunggu hasil akhir';
    const seconds = Math.ceil(milliseconds / 1000);
    return `Sisa waktu ± ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function setupMeasurementPresentation(root = document, {tick = setInterval, now = () => performance.now()} = {}) {
    const card = root.querySelector('[data-measurement-card]');
    if (!card) return () => {};
    const form = card.querySelector('form[data-kind=measurement]');
    const start = form?.querySelector('button[type=submit]');
    const checkbox = form?.elements.emit_samples;
    const interval = form?.elements.sample_interval_seconds;
    let cancelWasFocused = false;
    let countdown, deadline = 0, announced;
    const render = () => {
        const state = card.querySelector('[data-measurement-state]');
        const pending = state?.dataset.measurementState === 'pending';
        const hadStartFocus = start && document.activeElement === start;
        if (form) form.hidden = pending;
        const help = card.querySelector('[data-control-help]');
        if (help) { help.hidden = pending; if (pending) help.open = false; }
        if (checkbox && interval) {
            interval.disabled = !checkbox.checked;
        }
        if (pending && hadStartFocus) state.querySelector('button')?.focus({preventScroll:true});
        if (!pending && cancelWasFocused && document.activeElement === document.body) start?.focus({preventScroll:true});
        cancelWasFocused = state?.contains(document.activeElement) ?? false;
        const feedback = card.querySelector('[data-measurement-feedback]');
        if (pending && feedback && !feedback.textContent.trim()) feedback.textContent = `Pengukuran · ${state.dataset.measurementLabel}`;
        if (feedback?.textContent.trim()) feedback.hidden = false;
        const next = state?.querySelector('[data-measurement-remaining]');
        if (next !== countdown) { countdown = next; deadline = now() + Number(next?.dataset.measurementRemaining ?? 0); }
        if (countdown) {
            const remaining = Math.max(0, deadline - now());
            countdown.textContent = measurementRemainingLabel(remaining);
            countdown.dataset.countdownEnded = String(remaining <= 0);
        }
        const announcement = card.querySelector('[data-measurement-announcement]');
        const key = `${state?.dataset.measurementId}:${state?.dataset.measurementStatus}`;
        if (announcement && announced !== key) {
            announcement.textContent = state?.dataset.measurementId ? `Pengukuran · ${state.dataset.measurementLabel}` : '';
            announced = key;
        }
    };
    checkbox?.addEventListener('change', render);
    tick(() => { if (!document.hidden) render(); }, 1000);
    render();
    return render;
}
