<?php

namespace App\Application;

use App\Domain\Fleet\Device;
use App\Domain\Messaging\DeviceMessage;

final class DeviceDashboardReadings
{
    /** Same valve provenance for fleet and detail, using one bounded-result query. */
    public function valvesForDevices(\Illuminate\Support\Collection $devices): array
    {
        $ids = $devices->filter(fn ($d) => $d->state?->boot_id)->pluck('id');
        if ($ids->isEmpty()) return [];
        $ranked = DeviceMessage::query()->select('device_messages.*')
            ->selectRaw("ROW_NUMBER() OVER (PARTITION BY device_messages.device_id, CASE WHEN name = 'fsm.changed' THEN 0 ELSE 1 END ORDER BY CAST(JSON_EXTRACT(payload, '$.uptime_ms') AS DECIMAL(20,0)) DESC, device_messages.id DESC) AS position")
            ->whereIn('device_messages.device_id', $ids)
            ->whereExists(fn ($q) => $q->selectRaw('1')->from('device_state_projections')
                ->whereColumn('device_state_projections.device_id', 'device_messages.device_id')
                ->whereColumn('device_state_projections.boot_id', 'device_messages.boot_id'))
            ->where(function ($q) {
                $q->where('name', 'fsm.changed')->orWhere(function ($output) {
                    $output->where(fn ($q) => $q->whereNotNull('payload->data->solenoid_open')->orWhereNotNull('payload->data->details->solenoid_open')->orWhereNotNull('payload->data->fsm->solenoid_open'))
                        ->where(fn ($q) => $q->whereIn('name', ['alarm.raised', 'alarm.cleared'])->orWhereExists(fn ($command) => $command->selectRaw('1')->from('device_commands')
                            ->whereColumn('device_commands.message_id', 'device_messages.message_id')->whereColumn('device_commands.device_id', 'device_messages.device_id')));
                });
            });
        $messages = DeviceMessage::query()->fromSub($ranked, 'latest_outputs')->where('position', 1)->get();
        $valves = [];
        foreach ($messages->groupBy('device_id') as $id => $items) {
            $output = $items->first(fn ($m) => $m->name !== 'fsm.changed');
            $transition = $items->firstWhere('name', 'fsm.changed');
            $valve = null;
            if ($output) {
                $value = data_get($output->payload, 'data.solenoid_open', data_get($output->payload, 'data.details.solenoid_open', data_get($output->payload, 'data.fsm.solenoid_open')));
                if (is_bool($value)) $valve = ['open' => $value, 'basis' => 'reported', 'at' => $output->received_at,
                    'source_id' => $output->id, 'source_name' => $output->name, 'source_kind' => $output->topic_kind];
            }
            if ($transition && (! $output || $transition->payload['uptime_ms'] > $output->payload['uptime_ms'])) {
                $fsm = $transition->payload['data']['to'];
                $known = ['booting', 'idle', 'measurement_precheck', 'measurement_sampling', 'measurement_finalizing', 'calibration_precheck', 'calibration_sampling', 'calibration_finalizing', 'ota_precheck', 'ota_downloading', 'ota_verifying', 'restarting', 'error'];
                $valve = in_array($fsm, $known, true) ? ['open' => $fsm === 'measurement_sampling', 'basis' => 'fsm', 'at' => $transition->received_at,
                    'source_id' => $transition->id, 'source_name' => $transition->name, 'source_kind' => $transition->topic_kind] : null;
            }
            $valves[$id] = $valve;
        }
        return $valves;
    }

    /** Provenance for stored readings; this never contacts the device. */
    public function forDevice(Device $device): array
    {
        if (! $device->state?->boot_id) return ['snapshot' => null, 'sensor' => null, 'metadata' => null, 'valve' => null,
            'nitrogen' => app(DeviceNitrogenReading::class)->forReading($device, null)];
        $messages = collect();
        foreach (['device.snapshot.read', 'sensor.read', 'sensor.stream.sample', 'measurement.sample', 'fsm.changed'] as $name) {
            $query = DeviceMessage::query()->where('device_id', $device->id)
                ->where('boot_id', $device->state->boot_id)->where('name', $name);
            if (in_array($name, ['device.snapshot.read', 'sensor.read'], true)) {
                $query->where('status', 'completed')->whereExists(fn ($q) => $q->selectRaw('1')
                    ->from('device_commands')->whereColumn('device_commands.message_id', 'device_messages.message_id')
                    ->whereColumn('device_commands.device_id', 'device_messages.device_id'));
            }
            if ($message = $query->orderByRaw("CAST(JSON_EXTRACT(payload, '$.uptime_ms') AS DECIMAL(20,0)) DESC")->orderByDesc('id')->first()) $messages->push($message);
        }
        $snapshot = $messages->firstWhere('name', 'device.snapshot.read');
        $sensor = $messages->sortByDesc(fn ($m) => $m->payload['uptime_ms'])->first(fn ($m) =>
            $m->name !== 'fsm.changed' && ($m->name !== 'device.snapshot.read' || isset($m->payload['data']['sensor'])));

        $metadata = $messages->sortByDesc(fn ($m) => $m->payload['uptime_ms'])->first(fn ($m) =>
            $m->name === 'sensor.read' || ($m->name === 'device.snapshot.read' && isset($m->payload['data']['sensor'])));
        $valve = $this->valvesForDevices(collect([$device]))[$device->id] ?? null;

        return ['snapshot' => $snapshot, 'sensor' => $sensor, 'metadata' => $metadata, 'valve' => $valve,
            'nitrogen' => app(DeviceNitrogenReading::class)->forReading($device, $sensor)];
    }
}
