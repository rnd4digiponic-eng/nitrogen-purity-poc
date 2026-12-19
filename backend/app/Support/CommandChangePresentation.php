<?php

namespace App\Support;

use App\Application\DeviceAccessService;
use App\Domain\Fleet\Device;
use App\Domain\Identity\User;
use App\Domain\Messaging\DeviceCommand;
use Illuminate\Support\Facades\DB;

final class CommandChangePresentation
{
    public function forCommand(DeviceCommand $command, Device $device, User $viewer): ?array
    {
        if (! in_array($command->name, ['config.update', 'wifi.config.update', 'calibration.auto.start', 'calibration.manual.apply', 'device.restart', 'fault.reset'], true)) return null;

        $data = $command->payload['data'] ?? [];
        $access = app(DeviceAccessService::class);
        $can = fn (string $permission) => $access->allows($viewer, $device, $permission);
        $rows = [];
        $result = [];
        if ($command->name === 'device.restart' && isset($data['delay_ms'])) $rows[] = ['Jeda mulai ulang', ConfigurationPresentation::value($data['delay_ms'], ['scale'=>1000, 'unit'=>'detik'])];
        if ($command->name === 'fault.reset') foreach ($data['fault_codes'] ?? [] as $code) $rows[] = ['Gangguan', FaultPresentation::label($code)];

        // Select individual presentation fields; never expose the encrypted payload or current mirrors.
        if ($command->name === 'config.update' && $can('config.view')) {
            $fields = ConfigurationPresentation::fields();
            foreach ($data['changes'] ?? [] as $change) {
                $field = $fields[$change['path'] ?? ''] ?? null;
                if ($field) $rows[] = [$field['label'], ConfigurationPresentation::value($change['value'] ?? null, $field)];
            }
        } elseif ($command->name === 'wifi.config.update') {
            $rows[] = ['Profil', ['primary'=>'Primary', 'backup'=>'Backup', 'factory'=>'Factory'][$data['slot'] ?? ''] ?? 'Tidak tersedia'];
            if (isset($data['enabled'])) $rows[] = ['Status profil', $data['enabled'] ? 'Diaktifkan' : 'Dinonaktifkan'];
            if ($can('wifi.view_secret') && isset($data['ssid']) && is_string($data['ssid'])) $rows[] = ['Nama jaringan', $data['ssid']];
            if (array_key_exists('password', $data)) $rows[] = ['Password', $command->status === 'completed' ? 'Password diubah' : 'Perubahan password diminta'];
            if (isset($data['verify_timeout_ms'])) $rows[] = ['Batas verifikasi', ConfigurationPresentation::value($data['verify_timeout_ms'], ['scale'=>1000, 'unit'=>'detik'])];
        } elseif (str_starts_with($command->name, 'calibration.') && ($can('config.view') || $can('calibration.auto') || $can('calibration.manual'))) {
            $rows[] = ['Metode kalibrasi', $command->name === 'calibration.auto.start' ? 'Otomatis' : 'Manual'];
            $factor = ['scale'=>1, 'unit'=>'', 'decimals'=>6];
            if (isset($data['factor'])) $rows[] = ['Faktor kalibrasi baru', ConfigurationPresentation::value($data['factor'], $factor)];
            if (isset($data['timeout_ms'])) $rows[] = ['Batas waktu', ConfigurationPresentation::value($data['timeout_ms'], ['scale'=>1000, 'unit'=>'detik'])];
            if (isset($data['target_oxygen_percent'])) $rows[] = ['Referensi O₂', ConfigurationPresentation::value($data['target_oxygen_percent'], ['scale'=>1, 'unit'=>'%'])];

            // Only the matching successful operation provides historical before/after values.
            $calibration = $command->status === 'completed'
                ? DB::table('calibrations')->where('device_id', $device->id)->where('id', $command->message_id)->first() : null;
            if ($calibration) {
                $result[] = ['Faktor kalibrasi', ConfigurationPresentation::value($calibration->previous_factor, $factor).' → '.ConfigurationPresentation::value($calibration->new_factor, $factor)];
                if ($calibration->raw_reference !== null) $result[] = ['O₂ mentah stabil', ConfigurationPresentation::value($calibration->raw_reference, ['scale'=>1, 'unit'=>'%'])];
            }
        }

        $actor = match ($command->actor_type) {
            'user' => DB::table('users')->where('id', $command->actor_id)->value('name') ?? 'Pengguna tidak tersedia',
            'system' => 'Sistem',
            'schedule' => 'Jadwal otomatis',
            'api_client' => 'Klien API',
            default => 'Tidak tersedia',
        };

        return ['actor'=>$actor, 'reason'=>is_string($data['reason'] ?? null) && trim($data['reason']) !== '' ? $data['reason'] : 'Tidak tercatat',
            'requested'=>$rows, 'result'=>$result];
    }
}
