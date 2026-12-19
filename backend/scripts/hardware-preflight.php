<?php

// Read-only local readiness check. Does not connect to MQTT or start any worker.
use App\Domain\Fleet\Device;
use App\Domain\Monitoring\QueueHealth;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

require __DIR__.'/../vendor/autoload.php';

$hardwareId = $argv[1] ?? '';
$broker = $argv[2] ?? '';
$port = $argv[3] ?? '';
if (!preg_match('/^[0-9a-f]{12}$/D', $hardwareId) || $broker === '' || !ctype_digit($port)) {
    fwrite(STDERR, "Usage: php scripts/hardware-preflight.php HARDWARE_ID BROKER PORT\n");
    exit(2);
}
$failures = 0;
$check = function (bool $ok, string $label) use (&$failures): void {
    echo ($ok ? '[OK] ' : '[STOP] ').$label.PHP_EOL;
    if (!$ok) $failures++;
};
try {
    $app = require __DIR__.'/../bootstrap/app.php';
    $app->make(Kernel::class)->bootstrap();
    $check($app->environment('local') && !$app->configurationIsCached(), 'Environment local, tanpa cache konfigurasi');
    $check(config('database.default') === 'mysql' && config('database.connections.mysql.database') === 'nitropuritylocal', 'Database konfigurasi nitropuritylocal / MySQL');
    if ($failures) exit(1);
    $check(DB::connection()->getDriverName() === 'mysql' && DB::selectOne('SELECT DATABASE() AS name')->name === 'nitropuritylocal', 'Database efektif nitropuritylocal');
    if ($failures) exit(1);
    $check(config('mqtt.host') === $broker && (int) config('mqtt.port') === (int) $port && config('mqtt.namespace') === 'nitropurity', 'Endpoint dan namespace MQTT sesuai target');
    $check(config('mqtt.username') === null && config('mqtt.password') === null && config('mqtt.tls') === false, 'Profil broker uji anonymous tanpa TLS sesuai sesi ini');
    $check(config('cache.default') === 'redis', 'Cache Redis');
    Cache::store('redis')->get('hardware-preflight:read-only');
    $check(true, 'Koneksi baca cache Redis');
    $queue = app(QueueHealth::class)->snapshot();
    $check($queue['queue_connection'] === 'redis' && $queue['queue_name'] === 'dashboard', 'Queue redis / dashboard');
    $check($queue['queue_depth'] === 0, 'Antrean dashboard kosong (termasuk delayed/reserved)');
    $check(is_file(__DIR__.'/../public/build/manifest.json'), 'Manifest asset tersedia (bukan bukti build terbaru)');
    $device = Device::query()->with(['owner', 'outlet', 'state'])->where('hardware_id', $hardwareId)->first();
    $check($device !== null, 'Record hardware terdaftar');
    if (!$device) exit(1);
    echo 'Target: '.$hardwareId.' / '.$device->name.PHP_EOL;
    echo 'Owner/outlet: '.($device->owner?->name ?? '-').' / '.($device->outlet?->name ?? '-').PHP_EOL;
    $check($device->status === 'active' && $device->owner?->status === 'active' && $device->outlet?->status === 'active'
        && $device->outlet?->owner_id === $device->current_owner_id, 'Device, owner, outlet aktif dan assignment sesuai');
    $pending = DB::table('device_commands')->whereIn('status', ['queued', 'published', 'accepted'])->count();
    $check($pending === 0, 'Tidak ada command queued/published/accepted pada seluruh database: '.$pending);
    $uncertain = DB::table('device_commands')->where('device_id', $device->id)->where('status', 'terminal_timeout')->count();
    $check($uncertain === 0 && $device->state?->active_operation_id === null, 'Tidak ada operasi target yang belum jelas hasil akhirnya');
    $activeMeasurements = DB::table('measurements')->where('device_id', $device->id)->whereIn('status', ['queued', 'accepted', 'active'])->count();
    $check($activeMeasurements === 0, 'Tidak ada measurement target yang masih aktif/menunggu');
    $check(!DB::table('schedules')->where('enabled', true)->exists(), 'Tidak ada jadwal otomatis aktif; sesi ini manual');
    echo 'INFO failed_jobs historis: '.DB::table('failed_jobs')->count().' (jangan retry massal)'.PHP_EOL;
    echo 'INFO alarm aktif target: '.DB::table('device_alarms')->where('device_id', $device->id)->whereNull('cleared_at')->count().PHP_EOL;
    echo 'INFO firmware tersimpan: '.($device->firmware_version ?? 'belum diketahui').PHP_EOL;
    echo 'INFO status tersimpan: '.($device->state?->online_status ?? 'unknown').' (bukan bukti perangkat sedang hidup)'.PHP_EOL;
    echo $failures ? "STOP: selesaikan temuan sebelum menyalakan worker/hardware.\n"
        : "READY UNTUK TAHAP KONEKSI. Rig fisik, firmware terpasang, dan broker masih perlu diverifikasi operator.\n";
    exit($failures ? 1 : 0);
} catch (Throwable $error) {
    // Exception messages can contain connection credentials or operational SQL.
    fwrite(STDERR, 'STOP: pemeriksaan gagal ('.$error::class."). Periksa log lokal tanpa membagikan credential.\n");
    exit(1);
}
