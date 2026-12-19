import test from 'node:test';
import assert from 'node:assert/strict';
import {formatDashboardTime, localizeDashboardTimes} from './dashboard-time.js';

test('one UTC instant follows Indonesian zones and crosses midnight', () => {
    const instant = '2026-10-20T16:30:01.123Z';
    assert.equal(formatDashboardTime(instant, 'Asia/Jakarta'), '20-10-2026 23:30:01 WIB');
    assert.equal(formatDashboardTime(instant, 'Asia/Makassar'), '21-10-2026 00:30:01 WITA');
    assert.equal(formatDashboardTime(instant, 'Asia/Jayapura', true), '21-10-2026 01:30:01.123 WIT');
});

test('DST repeated hours retain distinct offsets; invalid instants are not current time', () => {
    assert.equal(formatDashboardTime('2026-11-01T05:30:00Z', 'America/New_York'), '01-11-2026 01:30:00 America/New_York (UTC-04:00)');
    assert.equal(formatDashboardTime('2026-11-01T06:30:00Z', 'America/New_York'), '01-11-2026 01:30:00 America/New_York (UTC-05:00)');
    assert.equal(formatDashboardTime('invalid', 'Asia/Jakarta'), null);
});

test('initial and replacement panel timestamps are localized without changing UTC attributes', () => {
    const instant = '2026-10-20T02:30:00Z';
    const element = {dateTime: instant, dataset: {}, textContent: 'fallback'};
    const root = {querySelectorAll: selector => selector === '[data-dashboard-time]' ? [element] : []};
    localizeDashboardTimes(root);
    const expected = formatDashboardTime(instant, Intl.DateTimeFormat().resolvedOptions().timeZone);
    assert.equal(element.textContent, expected);
    element.textContent = 'new fragment fallback';
    localizeDashboardTimes(root);
    assert.equal(element.textContent, expected);
    assert.equal(element.dateTime, instant);
});
