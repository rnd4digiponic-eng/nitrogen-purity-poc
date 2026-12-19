<?php

namespace App\Support;

use App\Domain\Fleet\Device;
use App\Domain\Messaging\DeviceMessage;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

final class CalibrationPresentation
{
    /** Narrow, stored-only context for users authorized to calibrate this device. */
    public function forDevice(Device $device, array $readings): array
    {
        $config = DB::table('device_configs')->where('device_id', $device->id)->first();
        $settings = $config ? (json_decode($config->config, true)['calibration'] ?? []) : [];
        $result = DeviceMessage::query()->where('device_id', $device->id)->where('topic_kind', 'response')
            ->whereIn('name', ['calibration.auto.start', 'calibration.manual.apply'])->where('status', 'completed')
            ->whereExists(fn ($q) => $q->selectRaw('1')->from('device_commands')
                ->whereColumn('device_commands.message_id', 'device_messages.message_id')
                ->whereColumn('device_commands.device_id', 'device_messages.device_id'))
            ->orderByRaw("CAST(JSON_EXTRACT(payload, '$.data.config_revision') AS UNSIGNED) DESC")
            ->orderByDesc('id')->first();
        $completed = data_get($result?->payload, 'data', []);
        $useResult = $result && (! $config || ($completed['config_revision'] ?? -1) >= $config->revision);
        $message = $readings['sensor'];
        $sensor = data_get($message?->payload, $message?->name === 'device.snapshot.read' ? 'data.sensor' : 'data', []);
        $sampleFactor = $sensor['calibration_factor'] ?? ($message?->name === 'device.snapshot.read' ? data_get($message->payload, 'data.calibration.factor') : null);
        $lastMeasurement = DB::table('measurements')->where('device_id', $device->id)->where('status', 'completed')->max('completed_at');

        return [
            'last_result' => $result ? ['message_id' => $result->message_id] + array_intersect_key($completed, array_flip(['method', 'previous_factor', 'new_factor', 'stable_raw_oxygen_percent', 'config_revision'])) : null,
            'settings' => array_intersect_key($settings, array_flip(['min_idle_hours', 'ambient_min_percent', 'ambient_max_percent', 'auto_timeout_ms'])),
            'timeout_seconds' => isset($settings['auto_timeout_ms']) ? $settings['auto_timeout_ms'] / 1000 : null,
            'factor' => $useResult ? ($completed['new_factor'] ?? null) : ($settings['factor'] ?? null),
            'method' => $useResult ? ($completed['method'] ?? null) : ($settings['method'] ?? null),
            'revision' => $useResult ? ($completed['config_revision'] ?? null) : $config?->revision,
            'settings_revision' => $config?->revision,
            'updated_at' => $useResult ? $result->received_at?->toIso8601String() : $config?->synced_at,
            'source' => $useResult ? 'Hasil kalibrasi perangkat' : 'Konfigurasi tersimpan',
            'sensor' => array_intersect_key($sensor, array_flip(['oxygen_raw_percent', 'oxygen_calibrated_percent', 'sensor_status'])),
            'sample_factor' => $sampleFactor,
            'sensor_id' => $message?->id,
            'sensor_at' => $message?->received_at?->toIso8601String(),
            'sensor_before_calibration' => $result && (! $message || $message->received_at->lt($result->received_at)),
            'last_measurement_at' => $lastMeasurement ? CarbonImmutable::parse($lastMeasurement, 'UTC')->toIso8601String() : null,
        ];
    }
}
