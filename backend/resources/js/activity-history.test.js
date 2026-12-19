import test from 'node:test';
import assert from 'node:assert/strict';
import {projectionParams, historyVersion, setupActivityHistory} from './activity-history.js';

test('projection refresh retains date filters and each history page', () => {
    assert.deepEqual(projectionParams('?section=history&commands_page=2&measurements_page=3&from=2026-10-23&history_timezone=Asia%2FJakarta&command_status=cancelled'), {
        section:'history', commands_page:'2', measurements_page:'3', from:'2026-10-23', history_timezone:'Asia/Jakarta', command_status:'cancelled', panels:1,
    });
    assert.deepEqual(projectionParams('?activity_detail=private-id&activity_kind=command&measurement_detail=other'), {panels:1, section:'live'});
});

test('history revision is independent of browser-localized dates', () => {
    const revision = 'a'.repeat(64);
    assert.equal(historyVersion(`<div data-history-snapshot="${revision}"><time>23 Oktober</time></div>`), revision);
    assert.equal(historyVersion(`<div data-history-snapshot="${revision}"><time>October 23</time></div>`), revision);
    assert.equal(historyVersion('<div>other panel</div>'), null);
});

test('history waits for explicit refresh, keeps latest update, and protects pending actions and dialogs', t => {
    const previous = {document:globalThis.document, window:globalThis.window};
    t.after(() => { globalThis.document=previous.document; globalThis.window=previous.window; });
    let click, busy=false, dialog=false, applied=0, focused=0;
    const markup = char => `<div data-history-snapshot="${char.repeat(64)}"></div>`;
    const panel = {innerHTML:markup('a'), querySelector(selector) {
        return selector === '[data-history-snapshot]' ? {dataset:{historySnapshot:historyVersion(this.innerHTML)}} : busy ? {} : null;
    }};
    const button = {hidden:true, addEventListener:(_event,fn)=>{click=fn;}};
    const feedback = {textContent:''};
    globalThis.window = {scrollY:260, scrollTo:({top})=>{assert.equal(top,260);}};
    globalThis.document = {querySelector(selector) {
        if(selector==='[data-panel="history"]')return panel;
        if(selector==='[data-history-apply]')return button;
        if(selector==='[data-history-feedback]')return feedback;
        if(selector==='dialog[open]')return dialog?{}:null;
        if(selector==='.history-jumps a')return {focus:()=>{focused++;}};
        return null;
    }};
    const defer=setupActivityHistory(()=>{applied++;});
    assert.equal(defer(markup('a')),true);assert.equal(button.hidden,true);
    defer(markup('b'));defer(markup('c'));
    assert.equal(panel.innerHTML,markup('a'));assert.equal(button.hidden,false);
    busy=true;click();assert.equal(applied,0);
    busy=false;dialog=true;click();assert.equal(applied,0);
    dialog=false;click();assert.equal(panel.innerHTML,markup('c'));
    assert.equal(applied,1);assert.equal(focused,1);assert.equal(button.hidden,true);
    defer(markup('d'));defer(markup('c'));
    assert.equal(button.hidden,true);assert.equal(feedback.textContent,'');
});
