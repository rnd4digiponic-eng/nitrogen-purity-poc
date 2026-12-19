// Native Escape/close retains the dialog's existing close handlers and draft semantics.
export function setupDialogDismiss(dialog) {
    let outsidePointer;
    const outside = event => {
        const rect = dialog.getBoundingClientRect();
        return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
    };
    dialog.addEventListener('pointerdown', event => {
        outsidePointer = event.button === 0 && event.target === dialog && outside(event) ? event.pointerId : undefined;
    });
    dialog.addEventListener('pointerup', event => {
        const dismiss = outsidePointer !== undefined && event.pointerId === outsidePointer && event.target === dialog && outside(event);
        outsidePointer = undefined;
        if (dismiss && dialog.open) dialog.close();
    });
    for (const name of ['pointercancel', 'close', 'cancel']) dialog.addEventListener(name, () => { outsidePointer = undefined; });
}
