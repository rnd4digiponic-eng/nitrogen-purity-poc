import test from 'node:test';
import assert from 'node:assert/strict';
import {highlightNewSensorReading} from './sensor-highlight.js';

test('only a new sensor reading triggers sheen, including unchanged sensor values', () => {
    const classes = new Set();
    const metrics = {dataset:{sensorReading:'41'}, classList:classes};
    const panel = {querySelector: () => metrics};
    highlightNewSensorReading(panel, '41'); // First hydration, duplicate delivery or other status changes.
    assert.equal(classes.size, 0);
    metrics.dataset.sensorReading = '42'; // A new message with the same numeric values still counts.
    highlightNewSensorReading(panel, '41');
    assert.equal(classes.has('sensor-updated'), true);
    classes.clear();
    metrics.dataset.sensorReading = '';
    highlightNewSensorReading(panel, '42'); // Boot reset/no reading is not a new sample.
    assert.equal(classes.size, 0);
    metrics.dataset.sensorReading = '43';
    highlightNewSensorReading(panel, ''); // First reading after an empty state.
    assert.equal(classes.has('sensor-updated'), true);
    assert.doesNotThrow(() => highlightNewSensorReading({querySelector: () => null}, undefined));
});
