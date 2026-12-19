<?php

namespace App\Application;

use App\Domain\Fleet\Device;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Messaging\DeviceMessage;

final class DeviceNitrogenReading
{
    /** Display-only derivation. No commands, measurement records, or full configuration exposure. */
    public function forReading(Device $device, ?DeviceMessage $reading): array
    {
        $missing = ['value' => null, 'other_gases' => null, 'revision' => null,
            'reason' => 'Konfigurasi gas lain belum tersedia untuk pembacaan ini.', 'action' => 'config'];
        if (! $device->state?->boot_id) return $missing;

        // Fetch one relevant confirmation, scoped to this device and physical boot.
        // Latest gas confirmation is deliberately NOT filtered to an older sample's uptime:
        // an old sample must not silently be paired with newly changed assumptions.
        $confirmation = DeviceMessage::query()
            ->where('device_id', $device->id)->where('boot_id', $device->state->boot_id)
            ->where('topic_kind', 'response')->where('status', 'completed')
            ->where(function ($q) {
                $q->where(fn ($q) => $q->where('name', 'config.read')
                    ->whereNotNull('payload->data->measurement->other_gases_percent'))
                    ->orWhere(fn ($q) => $q->where('name', 'config.update')
                        ->whereJsonContains('payload->data->applied_paths', 'measurement.other_gases_percent'));
            })
            ->whereExists(fn ($q) => $q->selectRaw('1')->from('device_commands')
                ->whereColumn('device_commands.message_id', 'device_messages.message_id')
                ->whereColumn('device_commands.device_id', 'device_messages.device_id')
                ->whereColumn('device_commands.name', 'device_messages.name')
                ->where('device_commands.status', 'completed'))
            ->orderByRaw("CAST(JSON_EXTRACT(payload, '$.uptime_ms') AS DECIMAL(20,0)) DESC")
            ->orderByDesc('id')->first();
        if (! $confirmation) return $missing;

        $other = data_get($confirmation->payload, 'data.measurement.other_gases_percent');
        if ($confirmation->name === 'config.update') {
            $command = DeviceCommand::query()->where('device_id', $device->id)
                ->where('message_id', $confirmation->message_id)->first();
            $other = collect(data_get($command?->payload, 'data.changes', []))
                ->firstWhere('path', 'measurement.other_gases_percent')['value'] ?? null;
        }
        $revision = data_get($confirmation->payload, 'data.config_revision');
        if (! is_numeric($other) || ! is_finite((float) $other) || $other < 0 || $other > 20
            || ! is_numeric($revision)) return $missing;

        // Confirmed configuration remains visible even before a compatible sensor sample arrives.
        $result = ['value' => null, 'other_gases' => (float) $other, 'revision' => (int) $revision,
            'reason' => 'Pembacaan O₂ terkalibrasi belum tersedia.', 'action' => 'sensor'];
        if (! $reading || $reading->device_id !== $device->id || $reading->boot_id !== $device->state->boot_id) return $result;
        $sensor = $reading->name === 'device.snapshot.read'
            ? data_get($reading->payload, 'data.sensor', []) : data_get($reading->payload, 'data', []);
        $oxygen = $sensor['oxygen_calibrated_percent'] ?? null;
        if (! is_numeric($oxygen) || ! is_finite((float) $oxygen)) return $result;

        $sampleUptime = data_get($reading->payload, 'uptime_ms');
        $confirmedUptime = data_get($confirmation->payload, 'uptime_ms');
        $age = $sensor['age_ms'] ?? 0;
        if (! is_numeric($sampleUptime) || ! is_numeric($confirmedUptime) || ! is_numeric($age)
            || $age < 0 || $confirmedUptime > $sampleUptime - $age) {
            return array_replace($result, ['reason' => 'Menunggu pembacaan sensor setelah konfirmasi konfigurasi gas lain.']);
        }

        return array_replace($result, ['value' => max(0, min(100, 100 - (float) $oxygen - (float) $other)),
            'reason' => null, 'action' => null]);
    }
}
