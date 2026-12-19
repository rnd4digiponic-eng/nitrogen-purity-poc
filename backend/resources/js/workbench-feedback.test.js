import test from 'node:test';
import assert from 'node:assert/strict';
import {commandKind, commandPhase, numericFieldMessage, previousAttempt} from './workbench-feedback.js';

test('only completed is success; queue and acceptance are progress',()=>{
    for(const status of ['queued','published','accepted']) assert.equal(commandKind({status}),'progress');
    assert.equal(commandKind({status:'completed'}),'success');
    for(const status of ['failed','rejected','expired','publish_failed']) assert.equal(commandKind({status}),'error');
    assert.equal(commandKind({status:'terminal_timeout'}),'warning');
    assert.equal(commandPhase('queued',true),'Dalam antrean…');
    assert.equal(commandPhase('accepted',true),'Memverifikasi…');
    assert.equal(commandPhase('accepted',false),'Menunggu hasil perangkat…');
});
test('draft corrections keep failure context without repeated prefix',()=>{
    const message=previousAttempt('Koneksi gagal.');
    assert.equal(previousAttempt(message),message);
    assert.match(message,/^Percobaan terakhir gagal/);
});
test('measurement validation accepts exact milliseconds and rejects empty, bounds and submilliseconds',()=>{
    assert.equal(numericFieldMessage('1.001',1,10,1000),'');
    for(const value of ['',0,11,'NaN','1.0001']) assert.notEqual(numericFieldMessage(value,1,10,1000),'');
});

test('stream sample count accepts integer bounds and rejects missing, fractional and out of range values',()=>{
    for (const value of [1,60,600]) assert.equal(numericFieldMessage(value,1,600,1),'');
    for (const value of ['',0,601,'NaN',1.5]) assert.notEqual(numericFieldMessage(value,1,600,1),'');
});
