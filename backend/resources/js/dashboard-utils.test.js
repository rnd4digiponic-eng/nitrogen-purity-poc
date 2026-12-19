import test from 'node:test';
import assert from 'node:assert/strict';
import {actionDisabledReason, redact, statusLabel, terminalStatuses, errorMessage} from './dashboard-utils.js';

test('technical output redacts nested credentials without changing the response', () => {
    const input = {data: {message_id: 'command', profiles: [{password: 'secret'}], token: 'raw', url: 'signed', wire_payload: 'wire'}};
    const output = redact(input);
    assert.equal(output.data.message_id, 'command');
    for (const key of ['token', 'url', 'wire_payload']) assert.equal(output.data[key], '[disembunyikan]');
    assert.equal(output.data.profiles[0].password, '[disembunyikan]');
    assert.equal(input.data.token, 'raw');
});
test('unknown/offline and exclusive busy actions are blocked; safe stop remains available online', () => {
    const ready = {status: 'active', online: 'online', fsm: 'idle', operation: null, assigned: true};
    assert.equal(actionDisabledReason(ready, true, true), '');
    assert.ok(actionDisabledReason({...ready, online: 'unknown'}));
    assert.ok(actionDisabledReason({...ready, status: 'disabled'}));
    assert.ok(actionDisabledReason({...ready, fsm: 'measurement'}, true));
    assert.ok(actionDisabledReason({...ready, operation: 'active'}, true));
    assert.equal(actionDisabledReason({...ready, fsm: 'measurement', operation: 'active'}, false), '');
    assert.ok(actionDisabledReason({...ready, assigned: false}, true, true));
});
test('downloaded 100 percent is not terminal success', () => {
    assert.equal(terminalStatuses.has('downloaded'), false);
    assert.notEqual(statusLabel('downloaded'), statusLabel('completed'));
    assert.equal(terminalStatuses.has('completed'), true);
    assert.equal(statusLabel('accepted'), 'Diterima perangkat');
});
test('validation and expired sessions get readable feedback', () => {
    assert.equal(errorMessage({response: {data: {errors: {name: ['Nama wajib diisi.']}}}}), 'Nama wajib diisi.');
    assert.match(errorMessage({response: {status: 419}}), /Sesi/);
});
