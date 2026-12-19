// A serialized, bounded DB refresh loop. Events can accelerate the next read;
// a continuous stream must never postpone it. This sends no device commands.
export function createProjectionPump({refresh, state = () => {}, interval = 2000,
    schedule = setTimeout, cancel = clearTimeout, random = Math.random}) {
    let enabled = false, timer = null, running = false, requested = false;
    let failures = 0;
    function queue(delay) {
        if (!enabled || running || timer !== null) return;
        timer = schedule(tick, delay);
    }
    async function tick() {
        timer = null;
        if (!enabled || running) return;
        running = true; requested = false;
        try { await refresh(); failures = 0; if (enabled) state(true); }
        catch { failures++; if (enabled) state(false); }
        finally {
            running = false;
            queue(failures ? Math.min(30000, interval * 2 ** Math.min(failures - 1, 4)) + Math.floor(random() * 500)
                : requested ? 250 : interval);
        }
    }
    return {
        start() { if (enabled) return; enabled = true; failures = 0; queue(0); },
        stop() { enabled = false; if (timer !== null) cancel(timer); timer = null; },
        notify() {
            if (!enabled) return;
            if (running) { requested = true; return; }
            // Keep an already scheduled refresh: no debounce starvation.
            if (timer === null) queue(250);
        },
    };
}
