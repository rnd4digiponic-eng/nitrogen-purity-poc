import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source = readFileSync(new URL('./app.js', import.meta.url), 'utf8');
const slice = (from, to) => source.slice(source.indexOf(from), source.indexOf(to));

test('stream, measurement and snapshot use local feedback without duplicate command toasts', () => {
    const notifications = [];
    const context = {
        document:{querySelector:()=>({})},
        toast:(...args)=>notifications.push(args),
    };
    runInNewContext(slice('const streamCardFor =', 'if (result) {') + '\nthis.notify = commandToast;', context);
    for (const target of ['[data-stream-card]','[data-measurement-card]','.monitoring-console','[data-config-group]']) {
        const origin = {closest:s=>s===target?{}:null,matches:()=>false};
        for (const message of ['Dalam antrean','Diterima perangkat','Selesai','Koneksi terputus']) context.notify(origin,message,message==='Koneksi terputus');
    }
    assert.equal(notifications.length,0);
    context.notify({closest:()=>null,matches:()=>false},'Pengaturan disimpan',false);
    assert.deepEqual(notifications,[['Pengaturan disimpan',false]]);
});

for (const kind of ['stream','measurement']) {
    test(`${kind} keeps stop/cancel and request errors in its own feedback`, () => {
        const box = {dataset:{},hidden:true};
        const state = {dataset:{streamState:'pending',measurementState:'pending'}};
        const card = {querySelector:s=>s.includes('state')?state:box};
        const origin = {dataset:{method:kind==='stream'?'delete':'post'},closest:s=>s===`[data-${kind}-card]`?card:null,matches:()=>false};
        const context = {document:{querySelector:()=>null}};
        runInNewContext(slice('const streamCardFor =','if (result) {') + slice('function feedback(', 'function savedFeedback(') + '\nthis.report=feedback;',context);
        const start = {...origin,dataset:{method:'post'}};
        for (const label of ['Dalam antrean','Diterima perangkat','Selesai']) {
            const text = `${kind==='stream'?'Pemantauan':'Pengukuran'} · ${label}`;
            context.report(start,text);
            assert.equal(box.hidden,false);
            assert.equal(box.textContent,text);
        }
        context.report(origin,kind==='stream'?'Dalam antrean':'Pembatalan · Dalam antrean');
        assert.equal(box.hidden,false);
        assert.match(box.textContent,kind==='stream'?/^Penghentian/:/^Pembatalan/);
        context.report(origin,'Koneksi terputus',true);
        assert.equal(box.hidden,false);
        assert.equal(box.dataset.error,'true');
        assert.match(box.textContent,/Koneksi terputus/);
    });
}
