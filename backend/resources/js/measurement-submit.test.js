import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {setFeedback} from './workbench-feedback.js';

// Exercise the actual form handler and feedback routing with a measurement card
// that shares stream styling but has no stream-only feedback controls.
const source = readFileSync(new URL('./app.js', import.meta.url), 'utf8');
const snippet = (start, end) => source.slice(source.indexOf(start), source.indexOf(end));
const routing = source.match(/const streamCardFor = [^\n]+/)[0];
const handlers = routing + '\n' + source.match(/const measurementCardFor = [^\n]+/)[0] + '\n'
    + source.match(/const configCardFor = [^\n]+/)[0] + '\n'
    + snippet('function feedback(', 'function savedFeedback(')
    + snippet('function formPayload(', "document.querySelectorAll('.api-json-form')");

for (const failure of [false, true]) {
    test(`measurement with shared stream styling submits and releases busy state (${failure ? 'failure' : 'success'})`, async () => {
        let submit, requestCount = 0, feedbackBox;
        const button = {disabled: false, dataset: {}};
        const wrapper = {querySelector: () => null};
        const form = {
            dataset: {kind: 'measurement', endpoint: '/api/v1/devices/test/measurements', method: 'post'},
            elements: {timeout_seconds: {value: '100'}, sample_interval_seconds: {value: '2.002'}, emit_samples: {checked: true}},
            closest: selector => selector === '.stream-card' ? wrapper : null,
            matches: () => false,
            querySelector: selector => selector === '.form-feedback' ? feedbackBox : button,
            append: box => { feedbackBox = box; },
            addEventListener: (_type, handler) => { submit = handler; },
        };
        runInNewContext(handlers, {
            document: {querySelectorAll: () => [form], createElement: () => ({dataset:{},classList:{add(){},toggle(){}},setAttribute() {}})},
            numericValidation: new WeakMap(), setFeedback,
            window: {confirm: () => true},
            request: async (endpoint, method, payload) => {
                requestCount++;
                assert.equal(button.dataset.busy, 'true');
                assert.equal(endpoint, form.dataset.endpoint);
                assert.equal(method, 'post');
                assert.deepEqual(JSON.parse(JSON.stringify(payload)), {data: {trigger: 'dashboard', timeout_ms: 100000, emit_samples: true, sample_interval_ms: 2002}, ttl_seconds: 60});
                if (failure) throw new Error('Network unavailable');
                return {data: {data: {status: 'queued'}}};
            },
            savedFeedback: () => {},
            errorMessage: error => error.message,
            commandToast() {},
            updateActionAvailability() {},
        });
        await submit({preventDefault() {}});
        assert.equal(requestCount, 1);
        assert.equal(button.disabled, false);
        assert.equal(button.dataset.busy, undefined);
        assert.equal(feedbackBox.textContent, failure ? 'Network unavailable' : 'Menyimpan permintaan…');
    });
}
