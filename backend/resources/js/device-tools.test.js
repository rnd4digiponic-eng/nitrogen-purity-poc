import test from 'node:test';
import assert from 'node:assert/strict';
import {toolBlocked,toolPayload,toolFeedback} from './device-tools.js';
const context={status:'active',online:'online',fsm:'idle',operation:null};
test('ping can probe stale offline status, but not inactive or restarting devices',()=>{
    assert.equal(toolBlocked('ping',{...context,online:'offline'}),'');
    assert.ok(toolBlocked('ping',{...context,status:'inactive'}));
    assert.ok(toolBlocked('ping',{...context,fsm:'restarting'}));
    assert.deepEqual(toolPayload('ping'),{data:{},ttl_seconds:15});
});
test('restart and reset enforce operation and reported eligibility',()=>{
    assert.equal(toolBlocked('restart',{...context,fsm:'error'}),'');
    assert.ok(toolBlocked('restart',{...context,operation:'active'}));
    assert.ok(toolBlocked('restart',{...context,online:'offline'}));
    for(const eligible of [null,false,undefined])assert.ok(toolBlocked('reset',context,{latched:true,eligible}));
    assert.equal(toolBlocked('reset',context,{latched:true,eligible:true}),'');
    assert.ok(toolBlocked('reset',context,{latched:false,eligible:true}));
    assert.ok(toolBlocked('ping',context,null,true));
});
test('review requires reason and fresh reset confirmation, payload is scoped',()=>{
    assert.throws(()=>toolPayload('restart',''));
    assert.throws(()=>toolPayload('restart','x'.repeat(80)));
    assert.throws(()=>toolPayload('reset','checked','PRESSURE_OVER_LIMIT',false));
    assert.deepEqual(toolPayload('restart',' maintenance '),{data:{delay_ms:1500,reason:'maintenance'},ttl_seconds:60});
    assert.deepEqual(toolPayload('reset','checked','PRESSURE_OVER_LIMIT',true),{data:{fault_codes:['PRESSURE_OVER_LIMIT'],reason:'checked'},ttl_seconds:60});
});
test('accepted restart is not success and lost responses are not proof of offline',()=>{
    assert.equal(toolFeedback('restart',{status:'accepted'}).kind,'progress');
    assert.match(toolFeedback('restart',{status:'accepted'}).text,/boot/);
    assert.equal(toolFeedback('restart',{status:'completed'}).kind,'success');
    assert.equal(toolFeedback('ping',{status:'terminal_timeout'}).kind,'warning');
    assert.doesNotMatch(toolFeedback('ping',{status:'expired'}).text,/offline/i);
    assert.match(toolFeedback('reset',{status:'rejected',error_code:'PRESSURE_NOT_SAFE_TO_RESET'}).text,/tekanan/);
});
