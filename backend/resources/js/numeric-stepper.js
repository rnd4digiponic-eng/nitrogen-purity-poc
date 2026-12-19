// Interaction increments are independent of wire precision and browser step validity.
export function steppedValue(value, increment, direction, min, max) {
    if (String(value).trim() === '') return min;
    const current = Number(value);
    if (!Number.isFinite(current)) return null;
    return Math.min(max, Math.max(min, Number((current + increment * direction).toFixed(9))));
}

export function createStepRepeater(change) {
    let timer;
    const stop = () => { clearTimeout(timer); timer = undefined; };
    const repeat = direction => {
        if (!change(direction)) { stop(); return; }
        timer = setTimeout(() => repeat(direction), 100);
    };
    return {
        stop,
        start(direction) {
            stop();
            if (change(direction)) timer = setTimeout(() => repeat(direction), 400);
        },
    };
}

export function setupNumericStepper(input, increment, label) {
    input.step = 'any';
    const wrapper = document.createElement('div'); wrapper.className = 'numeric-stepper';
    input.before(wrapper); wrapper.append(input);
    const controls = document.createElement('span'); controls.className = 'numeric-stepper-buttons';
    const buttons = [];
    const change = direction => {
        if (input.disabled || input.readOnly || !input.isConnected || document.hidden || !input.getClientRects().length) return false;
        const value = steppedValue(input.value, increment, direction, Number(input.min), Number(input.max));
        if (value === null || (input.value !== '' && value === Number(input.value))) return false;
        input.focus({preventScroll:true}); input.value = String(value);
        input.dispatchEvent(new Event('input', {bubbles:true}));
        input.dispatchEvent(new Event('change', {bubbles:true}));
        return true;
    };
    const repeater = createStepRepeater(change);
    let hold;
    const stopHold = () => { repeater.stop(); hold?.abort(); hold = undefined; };
    for (const [direction, symbol, action] of [[1,'▴','Tambah'],[-1,'▾','Kurangi']]) {
        const button = document.createElement('button'); button.type = 'button'; button.tabIndex = -1;
        button.dataset.direction = direction;
        const arrow = document.createElement('span'); arrow.className = 'stepper-arrow'; arrow.textContent = symbol;
        const touch = document.createElement('span'); touch.className = 'stepper-touch'; touch.textContent = direction > 0 ? '+' : '\u2212';
        arrow.setAttribute('aria-hidden', 'true'); touch.setAttribute('aria-hidden', 'true');
        button.append(arrow, touch); button.setAttribute('aria-label', `${action} ${label}`);
        let pointerHandled = false;
        button.addEventListener('pointerdown', event => {
            if (event.button !== 0 || !event.isPrimary || button.disabled) return;
            event.preventDefault(); stopHold(); pointerHandled = true;
            hold = new AbortController();
            const options = {signal:hold.signal};
            window.addEventListener('pointerup', e => { if (e.pointerId === event.pointerId) stopHold(); }, options);
            window.addEventListener('pointercancel', stopHold, options);
            window.addEventListener('blur', stopHold, options);
            window.addEventListener('pagehide', stopHold, options);
            document.addEventListener('visibilitychange', stopHold, options);
            input.addEventListener('blur', stopHold, options);
            button.addEventListener('pointerleave', stopHold, options);
            repeater.start(direction);
        });
        button.addEventListener('click', event => {
            // A physical click was already applied on pointerdown, including a held click.
            // Keep keyboard/assistive/programmatic activation (detail=0) available.
            if (!pointerHandled || event.detail === 0) change(direction);
            pointerHandled = false;
        });
        controls.append(button); buttons.push(button);
    }
    wrapper.addEventListener('wheel', event => {
        if (document.activeElement !== input || input.disabled || input.readOnly || event.ctrlKey || !event.deltaY) return;
        event.preventDefault(); stopHold();
        change(event.deltaY < 0 ? 1 : -1);
    }, {passive:false});
    input.addEventListener('keydown', event => {
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault(); stopHold(); change(event.key === 'ArrowUp' ? 1 : -1);
        }
    });
    const sync = () => {
        if (input.disabled || input.readOnly) stopHold();
        buttons.forEach(button => button.disabled = input.disabled || input.readOnly);
    };
    new MutationObserver(sync).observe(input, {attributes:true, attributeFilter:['disabled','readonly']});
    sync(); wrapper.append(controls);
}
