// This identifies an HTTP request for idempotency; MQTT command IDs remain server-owned.
export function createRequestId(crypto = globalThis.crypto) {
    if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID();
    // getRandomValues is available on plain HTTP LAN pages, unlike randomUUID.
    if (typeof crypto?.getRandomValues !== 'function') {
        const error = new Error('Secure random generator unavailable');
        error.code = 'BROWSER_CRYPTO_UNAVAILABLE';
        throw error;
    }
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
