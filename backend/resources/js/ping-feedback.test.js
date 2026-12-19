import test from 'node:test';
import assert from 'node:assert/strict';
import {acceptToolUpdate, commandTime, createServerClock, pingFeedback} from './ping-feedback.js';

const issued='2026-11-03T01:00:00.000Z';
const expires='2026-11-03T01:00:15.000Z';
const published={message_id:'ping',status:'published',issued_at:issued,expires_at:expires,published_at:issued};

test('waiting feedback distinguishes queue, last offline state and missing response at deadline',()=>{
    assert.equal(pingFeedback({...published,status:'queued',published_at:null},{initialOffline:true}).text,'Menunggu pengiriman.');
    assert.equal(pingFeedback(published,{initialOffline:true}).text,'Status terakhir offline. Menunggu respons…');
    assert.equal(pingFeedback(published,{now:commandTime(expires)-1}).kind,'progress');
    assert.equal(pingFeedback(published,{now:commandTime(expires)}).text,'Belum ada respons perangkat.');
    assert.equal(published.status,'published');
    assert.equal(pingFeedback({...published,status:'queued',published_at:null},{now:commandTime(expires)}).text,'Pengiriman belum terkonfirmasi.');
    assert.equal(pingFeedback({...published,status:'accepted'},{now:commandTime(expires)+60000}).kind,'progress');
});

test('terminal feedback requires delivery evidence and never infers offline from silence',()=>{
    assert.equal(pingFeedback({...published,status:'expired'}).text,'Tidak ada respons hingga batas waktu.');
    assert.equal(pingFeedback({...published,status:'expired',published_at:null}).text,'Pengiriman belum terkonfirmasi.');
    assert.equal(pingFeedback({...published,status:'publish_failed'}).text,'Permintaan gagal dikirim.');
    assert.equal(pingFeedback({...published,status:'rejected'}).text,'Permintaan ditolak perangkat.');
    assert.equal(pingFeedback({...published,status:'failed'}).text,'Validasi gagal.');
    assert.equal(pingFeedback({...published,status:'completed'},{initialOffline:true,interrupted:true}).text,'Perangkat merespons.');
    assert.equal(pingFeedback(published,{interrupted:true}).text,'Pemeriksaan respons terputus.');
});

test('server clock survives polling and resume without restarting the 15 second wait or using client wall clock',()=>{
    let elapsed=0;
    const clock=createServerClock(issued,()=>elapsed);
    elapsed=14000;
    clock.sync('2026-11-03T01:00:10Z'); // An older in-flight response cannot move time back.
    assert.equal(clock.now(),commandTime(issued)+14000);
    elapsed=16000;
    assert.equal(pingFeedback(published,{now:clock.now()}).kind,'warning');
    const restored=createServerClock('2026-11-03T01:01:00Z',()=>0);
    assert.equal(pingFeedback(published,{now:restored.now()}).kind,'warning');
    assert.equal(commandTime('2026-11-03 01:00:15.000000'),commandTime(expires));
    const missing=createServerClock(null,()=>elapsed);
    assert.equal(pingFeedback(published,{now:missing.now()}).kind,'progress');
    missing.sync(expires);
    assert.equal(pingFeedback(published,{now:missing.now()}).kind,'warning');
});

test('late device terminal can reconcile expiry but stale updates cannot regress successful results',()=>{
    assert.equal(acceptToolUpdate({...published,status:'expired'},{...published,status:'completed'}),true);
    for(const status of ['queued','published','accepted','expired','terminal_timeout','failed']){
        assert.equal(acceptToolUpdate({...published,status:'completed'},{...published,status}),false);
    }
    assert.equal(acceptToolUpdate(published,{...published,status:'queued'}),false);
    assert.equal(acceptToolUpdate(published,{...published,message_id:'old',issued_at:'2026-11-02T01:00:00Z'}),false);
    assert.equal(acceptToolUpdate({...published,status:'completed'},{...published,message_id:'new',issued_at:'2026-11-03T01:01:00Z',status:'queued'}),true);
});
