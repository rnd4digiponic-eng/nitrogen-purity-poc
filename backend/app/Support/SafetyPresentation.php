<?php

namespace App\Support;

use App\Domain\Fleet\Device;
use App\Domain\Messaging\DeviceMessage;
use Illuminate\Support\Facades\DB;

final class SafetyPresentation
{
    public function forDevice(Device $device, array $readings): array
    {
        // A partial snapshot must not hide the latest complete safety snapshot on this boot.
        $snapshot = $device->state?->boot_id ? DeviceMessage::query()->where('device_id', $device->id)
            ->where('boot_id', $device->state->boot_id)->where('name', 'device.snapshot.read')
            ->where('topic_kind', 'response')->where('status', 'completed')->whereNotNull('payload->data->faults->active')
            ->whereExists(fn ($q) => $q->selectRaw('1')->from('device_commands')->whereColumn('device_commands.message_id', 'device_messages.message_id')
                ->whereColumn('device_commands.device_id', 'device_messages.device_id'))
            ->orderByRaw("CAST(JSON_EXTRACT(payload, '$.uptime_ms') AS DECIMAL(20,0)) DESC")->orderByDesc('id')->first() : null;
        $data = $snapshot?->payload['data'] ?? [];
        $faultSource = $snapshot;
        $faults = collect($data['faults']['active'] ?? [])->keyBy('code')->all();
        if (! $snapshot) {
            foreach (DB::table('device_alarms')->where('device_id', $device->id)->whereNull('cleared_at')->get() as $alarm) {
                $faults[$alarm->code] = ['code'=>$alarm->code, 'severity'=>$alarm->severity, 'latched'=>(bool) $alarm->latched,
                    'reset_eligible'=>null, 'raised_at'=>$alarm->raised_at];
            }
        } else {
            // Events newer than the snapshot supersede its list; a new alarm needs a fresh eligibility report.
            $events = DeviceMessage::query()->where('device_id', $device->id)->where('boot_id', $device->state->boot_id)
                ->where('topic_kind', 'event')->whereIn('name', ['alarm.raised','alarm.cleared'])
                ->whereRaw("CAST(JSON_EXTRACT(payload, '$.uptime_ms') AS DECIMAL(20,0)) > ?", [$snapshot->payload['uptime_ms']])
                ->orderByRaw("CAST(JSON_EXTRACT(payload, '$.uptime_ms') AS DECIMAL(20,0)) ASC")->orderBy('id')->get();
            foreach ($events as $event) {
                $faultSource = $event;
                $entry = $event->payload['data'];
                if ($event->name === 'alarm.cleared') unset($faults[$entry['code']]);
                else $faults[$entry['code']] = array_intersect_key($entry, array_flip(['code','severity','latched']))
                    + ['reset_eligible'=>null, 'raised_at'=>$event->occurred_at?->toIso8601String()];
            }
        }
        $rows = [];
        foreach ($faults as $code => $fault) {
            $details = $fault['details'] ?? [];
            // An uptime is not a wall-clock timestamp. Only event history provides the latter.
            $raisedAt = $fault['raised_at'] ?? DB::table('device_alarms')->where('device_id', $device->id)
                ->where('code', $code)->whereNull('cleared_at')->orderByDesc('raised_at')->value('raised_at');
            $alarmId = DB::table('device_alarms')->where('device_id', $device->id)
                ->where('code', $code)->whereNull('cleared_at')->orderByDesc('raised_at')->value('alarm_id');
            $cause = $code === 'SENSOR_FRAME_TIMEOUT'
                ? SensorErrorInspector::classifyAlarmCause($device->id, $device->state?->boot_id, $raisedAt)
                : null;
            $rows[] = ['alarm_id'=>$alarmId, 'code'=>$code, 'label'=>FaultPresentation::label($code), 'severity'=>$fault['severity'] ?? 'error',
                'latched'=>($fault['latched'] ?? false) === true, 'eligible'=>$fault['reset_eligible'] ?? null, 'raised_at'=>$raisedAt,
                'cause_note'=>$cause['summary'] ?? null,
                'safe_ms'=>$details['safe_duration_ms'] ?? null, 'required_ms'=>$details['required_duration_ms'] ?? null];
        }
        $valve = $readings['valve'];
        return ['known'=>$snapshot !== null, 'at'=>$snapshot?->received_at?->toIso8601String(), 'faults'=>$rows,
            'source_id'=>$snapshot?->id,
            'fault_update_at'=>$faultSource && $faultSource->id !== $snapshot?->id ? $faultSource->received_at?->toIso8601String() : null,
            'valve_shares_fault_update'=>$faultSource && $faultSource->id !== $snapshot?->id && ($valve['source_id'] ?? null) === $faultSource->id,
            'valve_separate_source'=>$valve !== null && ($valve['source_id'] ?? null) !== $snapshot?->id,
            'gauge_estimate_psi'=>self::gaugeEstimate($data['sensor']['pressure_mbar'] ?? null),
            'pressure'=>array_intersect_key($data['config']['pressure'] ?? [], array_flip(['warning_mbar','trip_mbar','clear_mbar','trip_consecutive_samples','clear_duration_ms'])),
            'sensor'=>array_intersect_key($data['sensor'] ?? [], array_flip(['pressure_mbar','age_ms','sensor_status'])),
            'valve'=>$valve];
    }

    /** Illustration at standard atmosphere, never an observed local gauge pressure. */
    public static function gaugeEstimate(mixed $absoluteMbar): ?string
    {
        if (! is_numeric($absoluteMbar) || ! is_finite((float) $absoluteMbar) || $absoluteMbar < 0) return null;
        $psi = round(((float) $absoluteMbar - 1013.25) / 68.9475729, 2);
        return number_format($psi == 0 ? 0 : $psi, 2, '.', '');
    }
}
