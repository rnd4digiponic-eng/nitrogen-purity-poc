import test from 'node:test';
import assert from 'node:assert/strict';
import {wifiChanges, wifiValidation, wifiCommandFeedback} from './wifi-workbench.js';

test('Wi-Fi review omits unchanged fields and never includes a password value', () => {
    const previous={enabled:true,ssid:'Test network'};
    assert.deepEqual(wifiChanges(previous,{...previous,password:''}),[]);
    assert.deepEqual(wifiChanges(previous,{...previous,password:'fixture-secret'}),[['Password','Password akan diperbarui']]);
    assert.deepEqual(wifiChanges(previous,{enabled:false,ssid:'unsent',password:'unsent'}),[['Status profil','Diaktifkan → Nonaktif']]);
    assert.deepEqual(wifiChanges(previous,{...previous,ssid:'New network',password:''}),[['Nama jaringan','Test network → New network']]);
});

test('verification deadline alone is not a persistent profile change', () => {
    const value={enabled:false,ssid:'saved',password:'',verify_seconds:'100'};
    assert.deepEqual(wifiChanges({...value,verify_seconds:'60'},value),[]);
    assert.deepEqual(wifiValidation(value),{});
});

test('Wi-Fi validation follows V2.4 and ignores credentials for disabled profiles', () => {
    const value={enabled:true,ssid:'s',password:'12345678',verify_seconds:'10'};
    assert.deepEqual(wifiValidation(value),{});
    assert.deepEqual(wifiValidation({...value,ssid:'s'.repeat(32),password:'p'.repeat(64),verify_seconds:'120'}),{});
    for(const ssid of ['', 's'.repeat(33)]) assert.ok(wifiValidation({...value,ssid}).ssid);
    for(const password of ['', '1234567', 'p'.repeat(65)]) assert.ok(wifiValidation({...value,password}).password);
    for(const verify_seconds of ['', '9','121','10.5','bad']) assert.ok(wifiValidation({...value,verify_seconds}).verify_seconds);
    assert.deepEqual(wifiValidation({...value,enabled:false,ssid:'',password:''}),{});
});

test('accepted is progress; terminal timeout guidance retains the actual failure', () => {
    assert.equal(wifiCommandFeedback({status:'accepted'}).kind,'progress');
    assert.match(wifiCommandFeedback({status:'accepted'}).text,/Menunggu hasil/);
    assert.equal(wifiCommandFeedback({status:'completed'}).kind,'success');
    const failed=wifiCommandFeedback({status:'failed',error_code:'WIFI_VERIFY_TIMEOUT'});
    assert.equal(failed.kind,'error'); assert.match(failed.text,/melewati batas waktu/);
    assert.match(wifiCommandFeedback({status:'terminal_timeout'}).text,/belum terkonfirmasi/);
});
