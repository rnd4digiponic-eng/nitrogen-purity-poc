export function remainingLabel(milliseconds) {
    if (milliseconds <= 0) return 'Menunggu hasil akhir';
    const seconds = Math.ceil(milliseconds / 1000);
    return `Sisa durasi ± ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function setupStreamPresentation() {
    const form = document.querySelector('form[data-kind=stream]');
    if (!form) return () => {};
    let element, deadline = 0;
    let stopWasFocused = false;
    const render = () => {
        const state = document.querySelector('[data-stream-state]');
        const pending = state?.dataset.streamState === 'pending';
        const card = form.closest('[data-stream-card]');
        const help = card?.querySelector('[data-control-help]');
        if (help) { help.hidden = pending; if (pending) help.open = false; }
        const feedback = card?.querySelector('[data-stream-feedback]');
        // Reopening an active stream can have no local request feedback yet.
        // Otherwise preserve the action response, including its terminal result.
        if (pending && feedback && !feedback.textContent.trim()) feedback.textContent = `Pemantauan · ${state.dataset.streamLabel}`;
        if (feedback?.textContent.trim()) feedback.hidden = false;
        const start = form.querySelector('button[type=submit]');
        const startHadFocus = document.activeElement === start;
        // Preserve input values while hiding the start controls for an existing request.
        form.querySelector('fieldset').hidden = pending;
        start.hidden = pending;
        if (pending && startHadFocus) state.querySelector('button')?.focus({preventScroll:true});
        if (!pending && stopWasFocused && document.activeElement === document.body) start.focus({preventScroll:true});
        stopWasFocused = state?.contains(document.activeElement) ?? false;
        const countdown = state?.querySelector('[data-stream-remaining]');
        if (countdown !== element) {
            element = countdown;
            deadline = performance.now() + Number(countdown?.dataset.streamRemaining ?? 0);
        }
        if (element) {
            const remaining = Math.max(0, deadline - performance.now());
            element.textContent = remainingLabel(remaining);
            element.dataset.countdownEnded = String(remaining <= 0);
        }
    };
    // Browsers suspend this interval in the back/forward cache and resume it on return.
    setInterval(() => { if (!document.hidden) render(); }, 1000);
    render();
    return render;
}
