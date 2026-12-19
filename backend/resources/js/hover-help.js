const initialized = new WeakSet();

export function setupHoverHelp(root = document) {
    for (const tip of root.querySelectorAll('[data-sync-help], [data-hover-help]')) {
        if (initialized.has(tip)) continue;
        initialized.add(tip);
        let timer;
        const trigger = tip.querySelector('summary');
        tip.addEventListener('pointerenter', event => {
            clearTimeout(timer);
            if (event.pointerType === 'mouse') tip.open = true;
        });
        tip.addEventListener('pointerleave', event => {
            if (event.pointerType === 'mouse') timer = setTimeout(() => { if (!trigger.matches(':focus-visible')) tip.open = false; }, 150);
        });
        trigger.addEventListener('focus', () => { if (trigger.matches(':focus-visible')) tip.open = true; });
        tip.addEventListener('focusout', event => { if (!tip.contains(event.relatedTarget)) tip.open = false; });
    }
}
