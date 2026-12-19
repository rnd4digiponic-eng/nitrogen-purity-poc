import test from 'node:test';
import assert from 'node:assert/strict';
import {steppedValue, createStepRepeater} from './numeric-stepper.js';

test('one-second increments preserve stored fractional values without millisecond stepping', () => {
    assert.equal(steppedValue('100', 1, -1, 10, 600), 99);
    assert.equal(steppedValue('1', 1, 1, 1, 10), 2);
    assert.equal(steppedValue('2.002', 1, 1, 1, 10), 3.002);
    assert.equal(steppedValue('10', 1, -1, 5, 120), 9);
});

test('held arrows wait before repeating the same increment and stop on release', t => {
    t.mock.timers.enable({apis:['setTimeout']});
    let value = 0;
    const repeater = createStepRepeater(direction => {
        value = steppedValue(value, .01, direction, 0, 20); return true;
    });
    repeater.start(1);
    assert.equal(value, .01);
    t.mock.timers.tick(399); assert.equal(value, .01);
    t.mock.timers.tick(1); assert.equal(value, .02);
    t.mock.timers.tick(100); assert.equal(value, .03);
    repeater.stop();
    t.mock.timers.tick(1000); assert.equal(value, .03);
});

test('repeat reaches a limit without emitting unchanged steps or restarting after stop', t => {
    t.mock.timers.enable({apis:['setTimeout']});
    let value = 9800, calls = 0;
    const repeater = createStepRepeater(direction => {
        calls++;
        const next = steppedValue(value, 100, direction, 1000, 10000);
        if (next === value) return false;
        value = next; return true;
    });
    repeater.start(1); assert.equal(value, 9900);
    t.mock.timers.tick(400); assert.equal(value, 10000);
    t.mock.timers.tick(100); assert.equal(calls, 3);
    t.mock.timers.tick(2000); assert.equal(calls, 3);
    repeater.start(-1); assert.equal(value, 9900);
    repeater.stop(); t.mock.timers.tick(1000); assert.equal(value, 9900);
});
test('small thresholds step precisely and controls clamp at field limits', () => {
    assert.equal(steppedValue('0.05', .001, 1, .001, 5), .051);
    assert.equal(steppedValue('0.005', .0001, -1, .0001, 1), .0049);
    assert.equal(steppedValue('0', .01, 1, 0, 20), .01);
    assert.equal(steppedValue('600', 1, 1, 10, 600), 600);
    assert.equal(steppedValue('1', 1, -1, 1, 10), 1);
    assert.equal(steppedValue('2501', 100, 1, 100, 10000), 2601);
    assert.equal(steppedValue('invalid', 1, 1, 1, 10), null);
});
