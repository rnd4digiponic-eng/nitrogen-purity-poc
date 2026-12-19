import test from 'node:test';
import assert from 'node:assert/strict';
import {scheduleRule} from './schedule-utils.js';
test('friendly schedules preserve local hour and weekday including Sunday', () => {
    assert.equal(scheduleRule({frequency:'daily',time:'08:05'}),'5 8 * * *');
    assert.equal(scheduleRule({frequency:'weekly',time:'23:59',weekday:'0'}),'59 23 * * 0');
});
test('rejects malformed or out-of-range schedule fields', () => {
    for(const time of ['24:00','08:60','8:00','* * * * *','']) assert.throws(()=>scheduleRule({frequency:'daily',time}));
    assert.throws(()=>scheduleRule({frequency:'weekly',time:'08:00',weekday:'7'}));
    assert.throws(()=>scheduleRule({frequency:'unknown',time:'08:00'}));
});
