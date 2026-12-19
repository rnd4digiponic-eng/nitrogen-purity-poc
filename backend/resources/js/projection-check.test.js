import test from 'node:test';
import assert from 'node:assert/strict';
import {createProjectionCheck, readProjectionSignal} from './projection-check.js';

const frame = (revision = 'a'.repeat(64), event = false) => `retry: 3000\n\n${event ? 'event: device-update\ndata: {}\n\n' : ': keepalive\n\n'}event: dashboard-state\ndata: ${JSON.stringify({revision})}\n\n`;

test('unchanged reads skip rendering, events and server command revisions refresh', async () => {
    let time = 0, text = frame(), reads = 0;
    const check = createProjectionCheck({now:()=>time,read:async()=>{reads++;return text;}});
    assert.equal(await check.needed(), true); assert.equal(reads,0); check.committed();
    assert.equal(await check.needed(), true); check.committed(); // First revision.
    time=2000; assert.equal(await check.needed(), false);
    text=frame('b'.repeat(64)); assert.equal(await check.needed(),true); check.committed();
    text=frame('b'.repeat(64),true); assert.equal(await check.needed(),true); check.committed();
    text=frame('b'.repeat(64)); assert.equal(await check.needed(),false);
    time=17000; assert.equal(await check.needed(),true); check.committed();
    assert.equal(await check.needed(true),true); // Pending local commands retain fast reads.
    check.invalidate(); assert.equal(await check.needed(),true); // Resume reconciles immediately.
});

test('a failed full refresh does not acknowledge a server-only revision', async () => {
    let text = frame();
    const check = createProjectionCheck({read: async () => text});
    check.committed();
    assert.equal(await check.needed(), true); check.committed();
    assert.equal(await check.needed(), false);
    text = frame('b'.repeat(64));
    assert.equal(await check.needed(), true);
    // The caller fails before committed(); the next attempt must refresh again.
    assert.equal(await check.needed(), true);
    check.committed();
    assert.equal(await check.needed(), false);
});

test('malformed/login/error responses never masquerade as synchronized or consume a revision', async () => {
    for(const text of ['<html>login</html>',': keepalive\n\n','event: dashboard-state\ndata: {}\n\n']) {
        assert.throws(()=>readProjectionSignal(text));
    }
    assert.equal(readProjectionSignal(frame().replaceAll('\n','\r\n')).revision,'a'.repeat(64));
    let fail=true;
    const check=createProjectionCheck({read:async()=>{if(fail)throw new Error('offline');return frame();}});
    check.committed(); await assert.rejects(check.needed()); fail=false;
    assert.equal(await check.needed(),true);
});
