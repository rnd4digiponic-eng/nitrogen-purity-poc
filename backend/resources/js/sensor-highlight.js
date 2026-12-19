// Compare reading identity, not its numeric value or the last device message.
// Initial HTML already carries the identity, so the first projection does not flash.
export function highlightNewSensorReading(panel, previousReading) {
    const metrics = panel.querySelector('[data-sensor-reading]');
    const reading = metrics?.dataset.sensorReading;
    if (!reading || reading === previousReading) return;
    metrics.classList.add('sensor-updated');
}
