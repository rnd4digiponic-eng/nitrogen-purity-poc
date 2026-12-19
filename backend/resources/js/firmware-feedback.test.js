import test from 'node:test';
import assert from 'node:assert/strict';
import {escapeFirmwareText,firmwareError} from './firmware-feedback.js';

test('firmware metadata and release notes cannot inject dialog markup',()=>{
    assert.equal(escapeFirmwareText('<img src="x" onerror=\'alert(1)\'>&'), '&lt;img src=&quot;x&quot; onerror=&#39;alert(1)&#39;&gt;&amp;');
    assert.equal(escapeFirmwareText(null),'—');
});
test('validation errors from the application envelope remain actionable',()=>{
    assert.equal(firmwareError({response:{data:{error:{message:'Data request tidak valid.',details:{bin:['BIN dan manifest tidak cocok.'],reason:['Catatan diperlukan.']}}}}}), 'BIN dan manifest tidak cocok. Catatan diperlukan.');
});
test('promotion conflict is not reported as a generic upload failure',()=>{
    assert.match(firmwareError({response:{data:{error:{code:'CONFLICT',message:'FIRMWARE_PRODUCTION_EXISTS'}}}}),/record production/);
});
test('pending OTA prevents archive with a meaningful explanation',()=>{
    assert.match(firmwareError({response:{data:{error:{message:'FIRMWARE_DEPLOYMENT_PENDING'}}}}),/belum selesai/);
});
test('composite duplicate message names all relevant identity fields',()=>{
    const message=firmwareError({response:{data:{error:{message:'FIRMWARE_ARTIFACT_EXISTS'}}}});
    for(const word of ['versi','lingkungan','checksum'])assert.ok(message.includes(word));
});
test('network failure does not claim command rejection or device failure',()=>{
    const message=firmwareError(new Error('Network Error'));
    assert.match(message,/belum dapat dikonfirmasi/);
    assert.doesNotMatch(message,/Perangkat offline|Pembaruan gagal/);
});
