import test from 'node:test';
import assert from 'node:assert/strict';
import {remainingLabel, setupStreamPresentation} from './stream-presentation.js';

test('countdown rounds up and never declares completion at zero', () => {
    assert.equal(remainingLabel(600000), 'Sisa durasi ± 10:00');
    assert.equal(remainingLabel(1001), 'Sisa durasi ± 0:02');
    assert.equal(remainingLabel(0), 'Menunggu hasil akhir');
    assert.equal(remainingLabel(-1000), 'Menunggu hasil akhir');
});

test('stream projection shares one status, preserves errors and restores start controls', t => {
    const feedback = {dataset:{}, hidden:true, textContent:''};
    const start = {hidden:false};
    const fields = {hidden:false};
    const help = {hidden:false,open:true};
    const card = {querySelector: s => s === '[data-control-help]' ? help : feedback};
    const form = {closest: () => card, querySelector: selector => selector === 'fieldset' ? fields : start};
    const state = {dataset:{streamState:'pending', streamLabel:'Diterima perangkat'}, querySelector: () => null, contains: () => false};
    t.mock.method(globalThis, 'setInterval', () => 1);
    const oldDocument = globalThis.document;
    globalThis.document = {querySelector: selector => selector.startsWith('form') ? form : state, activeElement:null};
    t.after(() => { if (oldDocument === undefined) delete globalThis.document; else globalThis.document = oldDocument; });
    const render = setupStreamPresentation();
    assert.equal(feedback.hidden, false);
    assert.equal(feedback.textContent, 'Pemantauan · Diterima perangkat');
    assert.equal(help.hidden, true); assert.equal(help.open, false);
    assert.equal(start.hidden, true);
    assert.equal(fields.hidden, true);
    feedback.dataset.error = 'true'; feedback.textContent = 'Permintaan stop gagal'; feedback.hidden = false;
    render();
    assert.equal(feedback.textContent, 'Permintaan stop gagal');
    assert.equal(feedback.hidden, false);
    feedback.dataset.error = 'false'; feedback.textContent = 'Penghentian · Dalam antrean'; render();
    assert.equal(feedback.hidden, false);
    feedback.textContent = 'Diterima perangkat';
    feedback.dataset.error = 'false'; render();
    state.dataset.streamState = 'idle'; render();
    assert.equal(start.hidden, false);
    assert.equal(fields.hidden, false);
    assert.equal(help.hidden, false);
    // An idle projection is not itself proof that the command completed.
    assert.equal(feedback.textContent, 'Diterima perangkat');
    assert.equal(feedback.hidden, false);
    feedback.textContent = 'Pemantauan terakhir · Selesai'; render(); render();
    assert.equal(feedback.textContent, 'Pemantauan terakhir · Selesai');
    assert.equal(feedback.hidden, false);
    state.dataset.streamState = 'pending'; render();
    assert.equal(feedback.textContent, 'Pemantauan terakhir · Selesai');
    state.dataset.streamState = 'idle'; render();
    assert.equal(feedback.textContent, 'Pemantauan terakhir · Selesai');
    feedback.textContent = 'Gagal · SENSOR_ERROR'; render();
    assert.equal(feedback.textContent, 'Gagal · SENSOR_ERROR');
});
