import test from 'node:test';
import assert from 'node:assert/strict';
import {calibrationValidation, calibrationPayload, calibrationFeedback} from './calibration-workbench.js';

test('calibration seconds preserve milliseconds, factor preserves six decimals, blank and invalid values rejected',()=>{
    assert.equal(calibrationPayload('auto','120.125',' checked ',true).data.timeout_ms,120125);
    assert.equal(calibrationPayload('manual','1.097433','reference',false).data.factor,1.097433);
    for(const [mode,value] of [['auto',''],['auto','9'],['auto','601'],['auto','20.0001'],['manual',''],['manual','0.49'],['manual','1.500001'],['manual','1.0000001']]) assert.ok(calibrationValidation(mode,value).value);
});
test('ambient acknowledgement is explicit and reason limits differ by command',()=>{
    assert.ok(calibrationValidation('auto',120,'reason',false).ack);
    assert.ok(calibrationValidation('auto',120,'a'.repeat(80),true).reason);
    assert.deepEqual(calibrationValidation('manual',1.1,'a'.repeat(119),false),{});
    assert.ok(calibrationValidation('manual',1.1,'a'.repeat(120),false).reason);
    assert.throws(()=>calibrationPayload('auto',120,'reason',false));
    assert.deepEqual(calibrationPayload('auto',120,' reason ',true).data,{timeout_ms:120000,target_oxygen_percent:20.95,acknowledge_ambient_assumption:true,reason:'reason'});
});
test('acceptance remains progress and unknown outcomes never claim success or rollback',()=>{
    for(const status of ['queued','published','accepted'])assert.equal(calibrationFeedback({name:'calibration.auto.start',status}).kind,'progress');
    for(const command of [null,{status:'terminal_timeout'}])assert.equal(calibrationFeedback(command).kind,'warning');
    assert.equal(calibrationFeedback({status:'completed'}).kind,'success');
    assert.match(calibrationFeedback({status:'failed',error_code:'CALIBRATION_NVS_WRITE_FAILED'}).text,/faktor lama tetap aktif/);
    assert.match(calibrationFeedback({status:'rejected',error_code:'CALIBRATION_IDLE_TIME_NOT_MET'}).text,/Waktu minimum/);
});
