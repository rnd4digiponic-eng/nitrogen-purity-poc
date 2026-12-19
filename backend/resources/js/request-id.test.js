import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createRequestId} from './request-id.js';
import {errorMessage} from './dashboard-utils.js';

test('native UUID uses the crypto receiver when available', () => {
    const crypto = {randomUUID() { assert.equal(this, crypto); return 'native-uuid'; }};
    assert.equal(createRequestId(crypto), 'native-uuid');
});
test('HTTP LAN fallback preserves randomness with UUID v4 version and variant bits', () => {
    for (const value of [0, 255]) {
        const crypto = {getRandomValues(bytes) { assert.equal(this, crypto); return bytes.fill(value); }};
        assert.equal(createRequestId(crypto), value === 0 ? '00000000-0000-4000-8000-000000000000' : 'ffffffff-ffff-4fff-bfff-ffffffffffff');
    }
});
test('HTTP LAN fallback produces distinct request identities without randomUUID', () => {
    const crypto = {getRandomValues: bytes => webcrypto.getRandomValues(bytes)};
    const ids = Array.from({length: 100}, () => createRequestId(crypto));
    assert.equal(new Set(ids).size, 100);
    for (const id of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
test('missing cryptography stops the request with a specific browser message', () => {
    assert.throws(() => createRequestId(null), error => {
        assert.equal(error.code, 'BROWSER_CRYPTO_UNAVAILABLE');
        assert.match(errorMessage(error), /Permintaan belum dikirim/);
        return true;
    });
});
