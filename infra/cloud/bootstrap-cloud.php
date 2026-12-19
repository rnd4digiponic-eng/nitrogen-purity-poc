<?php

declare(strict_types=1);

use App\Domain\Fleet\Device;
use App\Domain\Fleet\DeviceStateProjection;
use App\Domain\Tenancy\Outlet;
use App\Domain\Tenancy\Owner;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;

$basePath = is_dir('/var/www/html') ? '/var/www/html' : getcwd();
require $basePath.'/vendor/autoload.php';
$app = require $basePath.'/bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

$userCount = DB::table('users')->count();
$superEmail = strtolower(trim((string) env('CLOUD_SUPERADMIN_EMAIL', '')));
$superPassword = (string) env('CLOUD_SUPERADMIN_PASSWORD', '');
$superName = trim((string) env('CLOUD_SUPERADMIN_NAME', 'Superadmin')) ?: 'Superadmin';

if ($userCount === 0) {
    if ($superEmail !== '' && $superPassword !== '') {
        if (strlen($superPassword) < 12) {
            fwrite(STDERR, "[bootstrap] ERROR: CLOUD_SUPERADMIN_PASSWORD minimal 12 karakter.\n");
            exit(1);
        }
        $exitCode = Artisan::call('users:create-superadmin', [
            'email' => $superEmail,
            '--name' => $superName,
            '--password' => $superPassword,
        ]);
        $out = trim(Artisan::output());
        if ($out !== '') {
            echo $out."\n";
        }
        if ($exitCode !== 0) {
            exit($exitCode);
        }
    } else {
        echo "[bootstrap] INFO: Belum ada akun di DB dan CLOUD_SUPERADMIN_EMAIL/PASSWORD belum diisi.\n";
    }
} else {
    echo "[bootstrap] Akun pengguna sudah ada ({$userCount}), melewati pembuatan superadmin awal.\n";
}

$ownerCode = trim((string) env('CLOUD_OWNER_CODE', ''));
$ownerName = trim((string) env('CLOUD_OWNER_NAME', ''));
$outletCode = trim((string) env('CLOUD_OUTLET_CODE', ''));
$outletName = trim((string) env('CLOUD_OUTLET_NAME', ''));
$outletAddress = trim((string) env('CLOUD_OUTLET_ADDRESS', ''));
$outletTimezone = trim((string) env('CLOUD_OUTLET_TIMEZONE', 'Asia/Jakarta')) ?: 'Asia/Jakarta';

$rawHw = (string) env('CLOUD_DEVICE_HARDWARE_ID', '');
$hw = strtolower(str_replace(':', '', trim($rawHw)));
$devName = trim((string) env('CLOUD_DEVICE_NAME', ''));
if ($devName === '' && $hw !== '') {
    $devName = 'Device '.$hw;
}

$actorId = $superEmail !== '' ? DB::table('users')->where('email', $superEmail)->value('id') : null;

$messages = DB::transaction(function () use (
    $ownerCode,
    $ownerName,
    $outletCode,
    $outletName,
    $outletAddress,
    $outletTimezone,
    $hw,
    $devName,
    $actorId
): array {
    $out = [];
    $owner = null;
    $outlet = null;

    if ($ownerCode !== '' && $ownerName !== '') {
        $owner = Owner::query()->where('code', $ownerCode)->first();
        if (! $owner) {
            $owner = Owner::create([
                'code' => $ownerCode,
                'name' => $ownerName,
                'status' => 'active',
            ]);
            $out[] = "[bootstrap] Owner dibuat: {$owner->name} ({$owner->code}).";
        } else {
            $out[] = "[bootstrap] Owner sudah ada: {$owner->name} ({$owner->code}).";
        }

        if ($outletCode !== '' && $outletName !== '') {
            $outlet = Outlet::query()
                ->where('owner_id', $owner->id)
                ->where('code', $outletCode)
                ->first();
            if (! $outlet) {
                $outlet = $owner->outlets()->create([
                    'code' => $outletCode,
                    'name' => $outletName,
                    'address' => $outletAddress !== '' ? $outletAddress : null,
                    'timezone' => $outletTimezone,
                    'status' => 'active',
                ]);
                $out[] = "[bootstrap] Outlet dibuat: {$outlet->name} ({$outlet->code}).";
            } else {
                $out[] = "[bootstrap] Outlet sudah ada: {$outlet->name} ({$outlet->code}).";
            }
        }
    }

    if (preg_match('/^[0-9a-f]{12}$/', $hw)) {
        $device = Device::query()->where('hardware_id', $hw)->first();
        if (! $device) {
            $device = Device::create([
                'hardware_id' => $hw,
                'name' => $devName,
                'current_owner_id' => $owner?->id,
                'current_outlet_id' => $outlet?->id,
                'status' => 'active',
            ]);
            DeviceStateProjection::create([
                'device_id' => $device->id,
                'online_status' => 'unknown',
                'fsm' => 'unknown',
            ]);
            if ($owner && $outlet) {
                DB::table('device_assignments')->insert([
                    'device_id' => $device->id,
                    'owner_id' => $owner->id,
                    'outlet_id' => $outlet->id,
                    'assigned_at' => now('UTC'),
                    'assigned_by' => $actorId,
                ]);
                $out[] = "[bootstrap] Perangkat terdaftar & terhubung ke {$owner->code}/{$outlet->code}: {$device->name} ({$device->hardware_id}).";
            } else {
                $out[] = "[bootstrap] Perangkat terdaftar: {$device->name} ({$device->hardware_id}).";
            }
        } elseif (($device->current_owner_id === null || $device->current_outlet_id === null) && $owner && $outlet) {
            DB::table('device_assignments')
                ->where('device_id', $device->id)
                ->whereNull('unassigned_at')
                ->update(['unassigned_at' => now('UTC')]);
            DB::table('device_assignments')->insert([
                'device_id' => $device->id,
                'owner_id' => $owner->id,
                'outlet_id' => $outlet->id,
                'assigned_at' => now('UTC'),
                'assigned_by' => $actorId,
            ]);
            $device->update([
                'current_owner_id' => $owner->id,
                'current_outlet_id' => $outlet->id,
            ]);
            $out[] = "[bootstrap] Perangkat {$device->name} ({$device->hardware_id}) dihubungkan ke {$owner->name} / {$outlet->code}.";
        } else {
            $out[] = "[bootstrap] Perangkat sudah terdaftar: {$device->name} ({$device->hardware_id}).";
        }
    } elseif ($hw !== '') {
        $out[] = '[bootstrap] PERINGATAN: CLOUD_DEVICE_HARDWARE_ID bukan 12 hex lowercase, dilewati.';
    }

    return $out;
});

foreach ($messages as $line) {
    echo $line."\n";
}

