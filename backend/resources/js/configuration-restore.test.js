import test from 'node:test';
import assert from 'node:assert/strict';
import {restorePlan, runRestore} from './configuration-restore.js';
import {setupDialogDismiss} from './dialog-dismiss.js';

test('restore excludes unchanged values and preserves complete category batches', () => {
    const defaults = {values:{'pressure.clear_mbar':1050,'pressure.warning_mbar':1100,'pressure.trip_mbar':1150,'buzzer.enabled':true}};
    assert.deepEqual(restorePlan({values:{buzzer:{enabled:true},pressure:{clear_mbar:1000}}}, defaults), [
        {group:'pressure',changes:[{path:'pressure.clear_mbar',value:1050},{path:'pressure.warning_mbar',value:1100},{path:'pressure.trip_mbar',value:1150}]},
    ]);
});

function harness() {
    const state = {revision:40,values:{buzzer:{enabled:false},mqtt:{keepalive_seconds:15}}};
    const plan = restorePlan(state,{values:{'buzzer.enabled':true,'mqtt.keepalive_seconds':30}});
    const sent = [], progress = [];
    const options = {plan,revision:40,current:()=>state,blocked:()=>'',progress:(...args)=>progress.push(args),send:async (changes, revision) => {
        sent.push({changes,revision});
        for (const {path,value} of changes) { const [group,key] = path.split('.'); state.values[group][key] = value; }
        state.revision++; return {status:'completed'};
    }};
    return {state,options,sent,progress};
}
test('restore waits for completion and advances only from verified configuration', async () => {
    const {options,sent} = harness();
    assert.equal(await runRestore(options),42);
    assert.deepEqual(sent.map(call=>call.revision),[40,41]);
});
test('failure and unknown outcome stop subsequent batches without reporting rollback', async () => {
    for (const status of ['failed','rejected','terminal_timeout',undefined]) {
        const {options,progress} = harness(); let calls = 0;
        options.send = async () => { calls++; return {status}; };
        await assert.rejects(runRestore(options)); assert.equal(calls,1);
        assert.equal(progress.filter(([,state])=>state==='Diterapkan').length,0);
    }
});
test('stale projection or changed revision stops even after a completed response', async () => {
    const {options,progress} = harness(); let calls = 0;
    options.send = async () => { calls++; return {status:'completed'}; };
    await assert.rejects(runRestore(options),/diverifikasi/); assert.equal(calls,1);
    assert.ok(progress.some(([,state])=>state==='Diterapkan'));
});
test('admission, initial revision conflict and connectivity failures never continue', async () => {
    for (const kind of ['blocked','conflict','network']) {
        const {state,options,sent} = harness();
        if (kind === 'blocked') options.blocked = () => 'Offline';
        if (kind === 'conflict') state.revision++;
        if (kind === 'network') options.send = async () => { throw new Error('Network'); };
        await assert.rejects(runRestore(options)); assert.equal(sent.length,0);
    }
});
test('backdrop requires a primary pointer starting and ending outside, never text-selection drag', () => {
    const handlers = {};
    const dialog = {open:true,getBoundingClientRect:()=>({left:100,right:400,top:100,bottom:400}),addEventListener:(type,fn)=>handlers[type]=fn,close(){this.open=false;}};
    setupDialogDismiss(dialog);
    const event = (x,button=0,id=1) => ({target:dialog,clientX:x,clientY:200,button,pointerId:id});
    for (const [down,up] of [[event(200),event(50)],[event(50),event(200)],[event(50,2),event(50,2)],[event(50),event(50,0,2)]]) {
        handlers.pointerdown(down); handlers.pointerup(up); assert.equal(dialog.open,true);
    }
    handlers.pointerdown(event(50)); handlers.pointercancel(); handlers.pointerup(event(50)); assert.equal(dialog.open,true);
    handlers.pointerdown(event(50)); handlers.pointerup(event(50)); assert.equal(dialog.open,false);
});
