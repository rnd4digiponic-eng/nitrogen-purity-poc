import {terminalStatuses} from './dashboard-utils.js';

export function commandTime(value) {
    if (!value) return NaN;
    return Date.parse(/Z$|[+-]\d\d:\d\d$/.test(value) ? value : value.replace(' ', 'T') + 'Z');
}

// Anchor to server time; a phone's clock must not decide whether the wait has elapsed.
export function createServerClock(initial, monotonic = () => performance.now()) {
    let server = commandTime(initial), observed = monotonic();
    const now = () => server + Math.max(0, monotonic() - observed);
    return {
        now,
        sync(value) {
            const next = commandTime(value);
            if (!Number.isFinite(next)) return;
            server = Number.isFinite(server) ? Math.max(now(), next) : next;
            observed = monotonic();
        },
    };
}

export function acceptToolUpdate(current, next) {
    if (!next) return false;
    if (!current) return true;
    if (current.message_id !== next.message_id) {
        return !(commandTime(next.issued_at) < commandTime(current.issued_at));
    }
    const deviceTerminal = new Set(['completed', 'failed', 'rejected']);
    if (deviceTerminal.has(current.status) && next.status !== current.status) return false;
    if (terminalStatuses.has(current.status) && !terminalStatuses.has(next.status)) return false;
    if (current.status === 'accepted' && ['queued', 'published'].includes(next.status)) return false;
    if (current.status === 'published' && next.status === 'queued') return false;
    return true;
}

export function pingFeedback(command, {now = NaN, initialOffline = false, interrupted = false} = {}) {
    const status = command?.status;
    if (status === 'completed') return {kind: 'success', text: 'Perangkat merespons.'};
    if (status === 'rejected') return {kind: 'error', text: 'Permintaan ditolak perangkat.'};
    if (status === 'failed') return {kind: 'error', text: 'Validasi gagal.'};
    if (status === 'publish_failed') return {kind: 'error', text: 'Permintaan gagal dikirim.'};
    if (status === 'expired') return {kind: 'warning', text: command.published_at
        ? 'Tidak ada respons hingga batas waktu.' : 'Pengiriman belum terkonfirmasi.'};
    if (status === 'terminal_timeout') return {kind: 'warning', text: 'Hasil validasi belum diterima.'};
    if (interrupted || !command) return {kind: 'warning', text: 'Pemeriksaan respons terputus.'};
    // Acceptance expiry does not apply once the device has accepted an operation.
    if (status !== 'accepted' && now >= commandTime(command.expires_at)) {
        return {kind: 'warning', text: command.published_at || status === 'published'
            ? 'Belum ada respons perangkat.' : 'Pengiriman belum terkonfirmasi.'};
    }
    if (status === 'queued') return {kind: 'progress', text: 'Menunggu pengiriman.'};
    return {kind: 'progress', text: initialOffline && status !== 'accepted'
        ? 'Status terakhir offline. Menunggu respons…' : 'Menunggu respons perangkat…'};
}
