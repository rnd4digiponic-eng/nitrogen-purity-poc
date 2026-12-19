import test from 'node:test';
import assert from 'node:assert/strict';
import {configInputValue, configDisplay, configChanges, configRelations, configCommandFeedback, configRefreshFeedback, configRequestError} from './configuration-workbench.js';

test('seconds preserve millisecond resolution and reject invalid ranges without rounding user input', () => {
    const field = {scale:1000, unit:'detik'}, rule = ['integer',1000,10000];
    for (const ms of [1000,1001,2002,4321,9999,10000]) assert.equal(configInputValue(String(ms / 1000), field, rule), ms);
    for (const input of ['', ' ', 'abc', '0.999', '10.001', '1.0001', 'Infinity']) assert.throws(() => configInputValue(input,field,rule));
    assert.equal(configDisplay(4321,field), '4.321 detik');
    assert.deepEqual(configChanges({measurement:{sample_event_interval_ms:2002}}, {'measurement.sample_event_interval_ms':configInputValue('2.002',field,rule)}), []);
});

test('confirmed terminal outcomes are retained when the display refresh fails', () => {
    assert.match(configRefreshFeedback({name:'config.update',status:'completed'}), /^Perubahan konfigurasi berhasil diterapkan\. Tampilan terbaru belum berhasil dimuat\.$/);
    assert.match(configRefreshFeedback({name:'config.read',status:'completed'}), /^Konfigurasi berhasil dibaca\./);
    assert.match(configCommandFeedback({name:'config.update',status:'failed',error_code:'CONFIG_REVISION_CONFLICT'}), /Baca konfigurasi terbaru/);
    assert.doesNotMatch(configRefreshFeedback({name:'config.update',status:'failed'}), /berhasil diterapkan/);
    assert.match(configCommandFeedback({name:'config.update',status:'terminal_timeout'}), /sebelum mengirim ulang/);
    assert.match(configCommandFeedback({name:'config.update',status:'rejected',error_code:'DEVICE_BUSY'}), /Tunggu hingga selesai/);
    assert.match(configRequestError({response:{data:{message:'CONFIG_REVISION_CONFLICT'}}}, () => 'fallback'), /Baca konfigurasi terbaru/);
});
test('booleans, zero and fractional thresholds retain wire types', () => {
    const unit = {scale:1,unit:'%'};
    assert.equal(configInputValue(false,unit,['boolean',0,1]),false);
    assert.equal(configInputValue('0',unit,['number',0,20]),0);
    assert.equal(configInputValue('0.0001',unit,['number',0.0001,1]),0.0001);
    assert.equal(configDisplay(false,unit),'Nonaktif');
    assert.equal(configDisplay(undefined,unit),'—');
});
test('cross-field pressure and ambient constraints also include unchanged baseline values', () => {
    const values = {pressure:{clear_mbar:1050,warning_mbar:1100,trip_mbar:1150}, calibration:{ambient_min_percent:19,ambient_max_percent:21.5}};
    assert.match(configRelations(values,{'pressure.warning_mbar':1150}),/peringatan/);
    assert.match(configRelations(values,{'pressure.clear_mbar':1100}),/pemulihan/);
    assert.equal(configRelations(values,{'pressure.warning_mbar':1120}),'');
    assert.match(configRelations(values,{'calibration.ambient_max_percent':18}),/Batas bawah/);
    assert.equal(configRelations(values,{'calibration.ambient_min_percent':20}),'');
});
test('config reading and applying use distinct feedback and success requires terminal completed', () => {
    assert.equal(configCommandFeedback({name:'config.read',status:'completed'}),'Konfigurasi berhasil dibaca.');
    assert.equal(configCommandFeedback({name:'config.update',status:'completed'}),'Perubahan konfigurasi berhasil diterapkan.');
    for (const status of ['queued','published','accepted','failed','rejected','expired','terminal_timeout','publish_failed']) {
        assert.doesNotMatch(configCommandFeedback({name:'config.update',status}),/berhasil/);
    }
});
