// A finite SSE read avoids holding a PHP worker while the browser is idle.
export function readProjectionSignal(text) {
    let revision = null, changed = false;
    for (const frame of String(text).replace(/\r\n/g, '\n').split('\n\n')) {
        const lines = frame.split('\n');
        const event = lines.find(line => line.startsWith('event:'))?.slice(6).trim();
        if (event === 'device-update') changed = true;
        if (event === 'dashboard-state') {
            const json = lines.filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n');
            revision = JSON.parse(json).revision;
        }
    }
    if (typeof revision !== 'string' || !/^[a-f0-9]{64}$/.test(revision)) throw new Error('Invalid projection signal');
    return {revision, changed};
}

export function createProjectionCheck({read, now = Date.now, reconcileAfter = 15000}) {
    let lastFull = null, revision = null, pendingRevision = null;
    return {
        invalidate() { lastFull = null; },
        committed() { lastFull = now(); revision = pendingRevision; },
        async needed(busy = false) {
            if (busy || lastFull === null || now() - lastFull >= reconcileAfter) return true;
            const signal = readProjectionSignal(await read());
            const changed = signal.changed || revision !== signal.revision;
            pendingRevision = signal.revision;
            return changed;
        },
    };
}
