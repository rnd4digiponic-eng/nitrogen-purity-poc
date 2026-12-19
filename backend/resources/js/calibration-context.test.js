import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateFactor, calibrationElapsed, durationLabel} from './calibration-context.js';

test('calculator divides the reference by raw O2, preserves six decimals and validates the unrounded factor',()=>{
    assert.deepEqual(calculateFactor(19.62),{raw:19.62,value:'1.067788',inRange:true});
    assert.equal(calculateFactor(20.95).value,'1.000000');
    for(const value of [null,undefined,'',0,-1,'bad',Infinity,Number.MIN_VALUE])assert.equal(calculateFactor(value),null);
    assert.equal(calculateFactor(10).inRange,false);
    assert.equal(calculateFactor(50).inRange,false);
    assert.equal(calculateFactor(20.95/1.5000001).inRange,false);
});

test('elapsed uses a UTC instant and reports remaining time without claiming calibration readiness',()=>{
    const end='2026-10-27T01:00:00+00:00', now=Date.parse('2026-10-28T01:30:00Z');
    const time=calibrationElapsed(end,72,now);
    assert.equal(durationLabel(time.elapsed),'24 jam 30 menit');
    assert.equal(durationLabel(time.remaining,true),'47 jam 30 menit');
    assert.equal(time.progress,24.5/72*100);
    assert.deepEqual(calibrationElapsed(end,24,now),{elapsed:88200000,remaining:0,progress:100});
    assert.equal(durationLabel(1,true),'0 jam 1 menit');
    for(const date of [null,'bad','2026-10-29T01:00:00Z'])assert.equal(calibrationElapsed(date,72,now),null);
    for(const minimum of [null,undefined,0,'bad'])assert.equal(calibrationElapsed(end,minimum,now).progress,null);
});
