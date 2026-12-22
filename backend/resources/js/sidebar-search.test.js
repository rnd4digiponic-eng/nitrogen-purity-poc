import {test} from 'node:test';
import assert from 'node:assert/strict';
import {menuScore} from './sidebar-search.js';

test('menu search recognizes Indonesian, English aliases and typos', () => {
    for (const q of ['jadwal', 'schedule', 'schedul', 'penjadwlan']) assert.ok(menuScore(q, 'Jadwal pengukuran', '/schedules') > 0, q);
    assert.ok(menuScore('konfigrasi', 'Konfigurasi', 'config') > 0);
    assert.ok(menuScore('wi-fi', 'Wi-Fi', 'wifi') > 0);
    assert.ok(menuScore('DEVICE', 'Ringkasan & perangkat', '/') > 0);
    assert.ok(menuScore('audit perintah', 'Audit perintah & alarm', '/audit/commands') > 0);
    assert.ok(menuScore('audit alarm', 'Audit perintah & alarm', '/audit/commands') > 0);
    assert.ok(menuScore('lacak id', 'Audit perintah & alarm', '/audit/commands') > 0);
    assert.ok(menuScore('pengguna', 'Pengguna & akses', '/access') > menuScore('penggna', 'Pengguna & akses', '/access'));
});
test('menu search requires all query terms and rejects unrelated queries', () => {
    assert.equal(menuScore('jadwal pizza', 'Jadwal pengukuran', '/schedules'), 0);
    assert.equal(menuScore('zz', 'Pemantauan', 'live'), 0);
    assert.equal(menuScore('<script>alert(1)</script>', 'Wi-Fi', 'wifi'), 0);
    assert.ok(menuScore('pantau sensor', 'Pemantauan', 'live') > 0);
});
