import test from 'node:test';
import assert from 'node:assert/strict';
import {createProjectionPump} from './projection-pump.js';
function clock() {
    let id = 0; const jobs = new Map();
    return {jobs, schedule(fn, delay) { jobs.set(++id, {fn, delay}); return id; }, cancel(id) { jobs.delete(id); },
        async next() { const [id, job] = jobs.entries().next().value; jobs.delete(id); await job.fn(); },
    };
}
test('continuous events cannot postpone refresh, hidden pages stop requests', async () => {
    const timer = clock(); let calls = 0;
    const pump = createProjectionPump({...timer, refresh: async () => { calls++; }});
    pump.start(); for (let i=0;i<100;i++) pump.notify();
    assert.equal(timer.jobs.size,1); await timer.next(); assert.equal(calls,1);
    for (let i=0;i<100;i++) pump.notify();
    assert.equal([...timer.jobs.values()][0].delay,2000);
    await timer.next(); assert.equal(calls,2);
    pump.stop(); pump.notify(); assert.equal(timer.jobs.size,0);
    pump.start(); await timer.next(); assert.equal(calls,3); pump.stop();
});
test('in-flight reads serialize; a failed read retries and reports recovery', async () => {
    const timer = clock(); let release; const statuses = []; let calls=0;
    const pump = createProjectionPump({...timer, state: ok => statuses.push(ok), refresh: async () => {
        calls++; if(calls===1) await new Promise(resolve => release=resolve); if(calls===2) throw new Error('offline');
    }});
    pump.start(); const pending=timer.next();
    for(let i=0;i<20;i++) pump.notify(); assert.equal(calls,1); assert.equal(timer.jobs.size,0);
    release(); await pending; assert.equal(timer.jobs.size,1);
    await timer.next(); await timer.next(); assert.deepEqual(statuses,[true,false,true]); pump.stop();
});

test('failures back off with jitter, recovery restores interval and pause cancels retry', async () => {
    const timer=clock();let fail=true;
    const pump=createProjectionPump({...timer,random:()=>0.5,refresh:async()=>{if(fail)throw new Error('offline');}});
    pump.start();
    for(const delay of [2250,4250,8250,16250,30250,30250]) {
        await timer.next();assert.equal([...timer.jobs.values()][0].delay,delay);
    }
    fail=false;await timer.next();assert.equal([...timer.jobs.values()][0].delay,2000);
    pump.stop();assert.equal(timer.jobs.size,0);
});
