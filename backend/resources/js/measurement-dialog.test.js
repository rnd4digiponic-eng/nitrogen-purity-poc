import test from 'node:test';
import assert from 'node:assert/strict';
import {copyMeasurementId} from './measurement-dialog.js';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

for (const secure of [true, false]) {
    test(`copy measurement ID uses ${secure ? 'Clipboard API' : 'HTTP LAN fallback'} without losing focus`, async t => {
        const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
        const previousDocument = globalThis.document;
        let copied, removed = false, restored = false, field;
        Object.defineProperty(globalThis, 'navigator', {configurable:true, value:{clipboard:secure ? {writeText:async value => { copied = value; }} : undefined}});
        globalThis.document = {
            activeElement:{focus:() => { restored = true; }},
            createElement:() => field = {select() {},remove:() => { removed = true; }},
            querySelector:() => ({append() {}}), execCommand:() => { copied = field.value; return true; },
        };
        t.after(() => {
            if (previousNavigator) Object.defineProperty(globalThis,'navigator',previousNavigator); else delete globalThis.navigator;
            globalThis.document = previousDocument;
        });
        assert.equal(await copyMeasurementId('measurement-id'),true);
        assert.equal(copied,'measurement-id');
        if (!secure) { assert.equal(removed,true); assert.equal(restored,true); }
    });
}

for (const failure of [false, true]) {
    test(`cancel handler prevents duplicate clicks and ${failure ? 'recovers from request error' : 'waits for terminal response'}`, async () => {
        const source = readFileSync(new URL('./app.js',import.meta.url),'utf8');
        const handler = source.slice(source.indexOf("document.addEventListener('click', async event"),source.indexOf('function formPayload'));
        let click, resolveRequest, rejectRequest, requests = 0, message;
        const button = {disabled:false,textContent:'Batalkan pengukuran',dataset:{payload:'{}',method:'post',endpoint:'/cancel',loadingLabel:'Mengirim pembatalan…'}};
        runInNewContext(handler, {
            document:{addEventListener:(_name,fn) => { click=fn; }}, window:{confirm:()=>true},
            request:() => { requests++;return new Promise((resolve,reject) => {resolveRequest=resolve;rejectRequest=reject;}); },
            updateActionAvailability:() => {button.disabled=Boolean(button.dataset.pending);},
            print() {}, commandToast() {}, measurementCardFor:()=>({}), feedback:(_button,text)=>{message=text;},errorMessage:e=>e.message,
        });
        const event={target:{closest:()=>button}};
        const first=click(event);await click(event);
        assert.equal(requests,1);assert.equal(button.disabled,true);assert.equal(button.textContent,'Mengirim pembatalan…');
        if (failure) rejectRequest(new Error('Koneksi terputus'));
        else {button.dataset.pending='cancel-command';resolveRequest({data:{meta:{status_url:'/status'}}});}
        await first;
        assert.equal(button.dataset.busy,undefined);
        assert.equal(button.disabled,!failure);
        if (failure) assert.equal(message,'Koneksi terputus');
    });
}
