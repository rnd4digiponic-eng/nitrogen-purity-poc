import test from 'node:test';
import assert from 'node:assert/strict';
import {setupMeasurementPresentation, measurementRemainingLabel} from './measurement-presentation.js';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

test('measurement keeps settings, disables omitted samples and returns from active state', t => {
    let onChange;
    const label = {hidden:false};
    const checkbox = {checked:true, addEventListener: (_type, fn) => { onChange = fn; }};
    const interval = {value:'3', closest: () => label};
    const start = {};
    const form = {elements:{emit_samples:checkbox, sample_interval_seconds:interval}, querySelector: () => start};
    let countdown = null;
    const state = {dataset:{measurementState:'idle',measurementId:'first',measurementStatus:'active',measurementLabel:'Berlangsung'}, contains: () => false, querySelector: () => countdown};
    const feedback = {dataset:{}, textContent:'Pengukuran · Dalam antrean'};
    const announcement = {};
    const help = {hidden:false,open:true};
    const card = {querySelector: s => s === '[data-control-help]' ? help : s.startsWith('form') ? form : s.includes('feedback') ? feedback : s.includes('announcement') ? announcement : state};
    const prior = globalThis.document;
    globalThis.document = {activeElement:null};
    t.after(() => { globalThis.document = prior; });
    let time = 0, timer;
    const render = setupMeasurementPresentation({querySelector: () => card}, {tick: fn => { timer = fn; }, now: () => time});
    checkbox.checked = false; onChange();
    assert.equal(interval.disabled, true); assert.equal(label.hidden, false);
    state.dataset.measurementState = 'pending'; render();
    assert.equal(form.hidden, true); assert.equal(feedback.hidden, false);
    assert.equal(feedback.textContent, 'Pengukuran · Dalam antrean');
    assert.equal(help.hidden, true); assert.equal(help.open, false);
    countdown = {dataset:{measurementRemaining:'31000'}}; render();
    assert.equal(countdown.textContent, 'Sisa waktu ± 0:31');
    time = 31000; timer();
    assert.equal(countdown.textContent, 'Menunggu hasil akhir');
    assert.equal(form.hidden,true);
    assert.equal(announcement.textContent,'Pengukuran · Berlangsung');
    assert.equal(feedback.hidden,false);
    feedback.textContent = 'Pembatalan · Dalam antrean'; feedback.hidden = false; render();
    assert.equal(feedback.hidden,false);
    state.dataset.measurementState = 'idle'; render();
    assert.equal(form.hidden, false); assert.equal(interval.value, '3');
    assert.equal(help.hidden, false);
    feedback.textContent = 'Pengukuran terakhir · Selesai'; render();
    assert.equal(feedback.textContent, 'Pengukuran terakhir · Selesai');
    assert.equal(feedback.hidden, false);
    checkbox.checked = true; onChange();
    assert.equal(interval.disabled, false); assert.equal(label.hidden, false);
});

test('measurement countdown rounds up without declaring failure or completion', () => {
    assert.equal(measurementRemainingLabel(120000), 'Sisa waktu ± 2:00');
    assert.equal(measurementRemainingLabel(1), 'Sisa waktu ± 0:01');
    assert.equal(measurementRemainingLabel(-1000), 'Menunggu hasil akhir');
});

test('measurement start/cancel details never overwrite the device action or stream result', () => {
    const source = readFileSync(new URL('./app.js', import.meta.url), 'utf8');
    const routing = source.match(/const streamCardFor = [^\n]+/)[0] + '\n' + source.match(/const measurementCardFor = [^\n]+/)[0] + '\n' + source.match(/const configCardFor = [^\n]+/)[0] + '\n' + source.match(/const calibrationCardFor = [^\n]+/)[0];
    const printing = source.slice(source.indexOf('function print('), source.indexOf('const idempotencyKey'));
    const measurementToggle = {hidden:true};
    const streamToggle = {hidden:true};
    const measurementCard = {querySelector: () => measurementToggle};
    const streamCard = {querySelector: () => streamToggle};
    const context = {
        document:{querySelector: () => measurementCard},
        redact: value => value, terminalStatuses:new Set(['completed']), statusLabel:s => s,
        result:{textContent:'original'}, actionStatus:{parentElement:{hidden:true},dataset:{},textContent:'Aksi perangkat'},
        technicalDialog:{open:false}, lastActionResult:'snapshot', lastStreamResult:'stream', lastMeasurementResult:null,
    };
    runInNewContext(routing + '\n' + printing + '\nthis.printResult = print;', context);
    const start = {closest: s => s === '[data-measurement-card]' ? measurementCard : null, matches: () => false};
    const cancel = {closest: () => null, matches: selector => selector === '[data-measurement-action]'};
    for (const origin of [start, cancel]) context.printResult({data:{name:'measurement.start',status:'completed'}}, origin);
    assert.equal(context.lastActionResult, 'snapshot'); assert.equal(context.lastStreamResult, 'stream');
    assert.equal(context.actionStatus.textContent, 'Aksi perangkat'); assert.equal(context.result.textContent, 'original');
    assert.equal(measurementToggle.hidden, false);
    context.printResult({data:{name:'sensor.stream.start',status:'accepted'}}, {closest:s => s === '[data-stream-card]' ? streamCard : null, matches:()=>false});
    assert.equal(streamToggle.hidden,false);
    assert.equal(context.lastActionResult,'snapshot');
});
