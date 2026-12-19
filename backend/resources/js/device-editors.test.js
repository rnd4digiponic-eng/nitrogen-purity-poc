import test from 'node:test';
import assert from 'node:assert/strict';
import {configChanges, wifiPayload} from './device-editors.js';

test('config changes preserve types and omit values that have not changed', () => {
    assert.deepEqual(configChanges({buzzer: {enabled: true}, pressure: {trip_mbar: 1150}}, {'buzzer.enabled': false, 'pressure.trip_mbar': 1150}), [{path: 'buzzer.enabled', value: false}]);
    assert.deepEqual(configChanges({measurement: {other_gases_percent: 0.1}}, {'measurement.other_gases_percent': 0}), [{path: 'measurement.other_gases_percent', value: 0}]);
});
test('disabled wifi profile never submits stale SSID or password', () => {
    const result = wifiPayload({slot: 'backup', enabled: false, ssid: 'old', password: 'test-only', verify_seconds: '60', reason: 'Disable backup'}, 4);
    assert.deepEqual(result.data, {expected_revision: 4, slot: 'backup', enabled: false, verify_timeout_ms: 60000, reason: 'Disable backup'});
});
test('enabled wifi uses explicitly entered credentials and known revision', () => {
    const values = {slot: 'primary', enabled: true, ssid: 'test', password: 'test-only', verify_seconds: '30', reason: 'Test'};
    assert.equal(wifiPayload(values, 3).data.verify_timeout_ms, 30000);
    assert.equal(wifiPayload(values, 3).data.password, 'test-only');
    assert.throws(() => wifiPayload(values, null), /Baca profil/);
});
