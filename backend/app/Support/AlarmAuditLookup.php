<?php

namespace App\Support;

use App\Application\DeviceAccessService;
use App\Domain\Fleet\Device;
use App\Domain\Identity\User;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Messaging\DeviceMessage;
use App\Domain\Monitoring\DeviceAlarm;
use Carbon\CarbonImmutable;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class AlarmAuditLookup
{
    public function __construct(private readonly CommandAuditLookup $commandLookup) {}

    public function find(User $user, string $id, DeviceAccessService $access): ?array
    {
        $id = trim($id);
        if (! Str::isUuid($id)) {
            return null;
        }

        $alarm = DeviceAlarm::query()->whereKey($id)->first();
        if (! $alarm) {
            return null;
        }

        $device = Device::query()->with(['owner', 'outlet'])->find($alarm->device_id);
        if (! $device || ! $access->allows($user, $device, 'audit.view')) {
            return null;
        }

        $alarmEvents = DeviceMessage::query()
            ->where('device_id', $device->id)
            ->where('topic_kind', 'event')
            ->whereIn('name', ['alarm.raised', 'alarm.cleared'])
            ->where('payload->data->alarm_id', $alarm->alarm_id)
            ->orderBy('id')
            ->get();

        $raisedEvents = $alarmEvents->where('name', 'alarm.raised')->values();
        $clearedEvents = $alarmEvents->where('name', 'alarm.cleared')->values();

        $firstRaisedEvent = $raisedEvents->first();
        $latestRaisedEvent = $raisedEvents->last();
        $latestClearedEvent = $clearedEvents->last();

        $firstRaisedAt = $firstRaisedEvent?->occurred_at ?? $firstRaisedEvent?->received_at ?? $alarm->raised_at;
        $latestRaisedAt = $latestRaisedEvent?->occurred_at ?? $latestRaisedEvent?->received_at ?? $alarm->raised_at;
        $clearReason = data_get($latestClearedEvent?->payload, 'data.clear_reason');
        $bootIds = $alarmEvents->pluck('boot_id')->filter()->unique()->values()->all();

        $firstAt = CarbonImmutable::parse($firstRaisedEvent?->received_at ?? $alarm->raised_at, 'UTC')->utc();
        $latestAt = CarbonImmutable::parse($latestRaisedEvent?->received_at ?? $alarm->raised_at, 'UTC')->utc();

        $supportingQuery = DeviceMessage::query()
            ->where('device_id', $device->id)
            ->where('topic_kind', 'event')
            ->whereIn('name', ['sensor.error', 'sensor.connection_lost', 'sensor.connection_restored', 'fsm.changed'])
            ->whereBetween('received_at', [$firstAt->subSeconds(120), $latestAt->addSeconds(60)]);
        if ($bootIds !== []) {
            $supportingQuery->whereIn('boot_id', $bootIds);
        }
        $supportingEvents = $supportingQuery->orderBy('id')->limit(100)->get();

        $clearedAtRef = $latestClearedEvent?->received_at ?? $alarm->cleared_at;
        if ($clearedAtRef !== null) {
            $clearedUtc = CarbonImmutable::parse($clearedAtRef, 'UTC')->utc();
            if ($clearedUtc->greaterThan($latestAt->addSeconds(30))) {
                $recoveryQuery = DeviceMessage::query()
                    ->where('device_id', $device->id)
                    ->where('topic_kind', 'event')
                    ->where('name', 'fsm.changed')
                    ->whereBetween('received_at', [$clearedUtc->subSeconds(30), $clearedUtc->addSeconds(30)]);
                if ($bootIds !== []) {
                    $recoveryQuery->whereIn('boot_id', $bootIds);
                }
                $supportingEvents = $supportingEvents
                    ->concat($recoveryQuery->orderBy('id')->limit(20)->get())
                    ->unique('id')
                    ->values();
            }
        }

        [$sensorEvidence, $primarySensorMessage] = $this->buildSensorEvidence($supportingEvents, $latestAt);

        $endAt = $alarm->cleared_at
            ? CarbonImmutable::parse($alarm->cleared_at, 'UTC')->utc()
            : CarbonImmutable::now('UTC');

        $resetCommands = DeviceCommand::query()
            ->where('device_id', $device->id)
            ->where('name', 'fault.reset')
            ->whereBetween('issued_at', [$firstAt->subSeconds(5), $endAt->addSeconds(120)])
            ->orderByDesc('issued_at')
            ->limit(5)
            ->get()
            ->filter(function (DeviceCommand $cmd) use ($alarm) {
                $payload = $this->decodeCommandPayload($cmd);
                $faultCodes = data_get($payload, 'data.fault_codes');
                if (! is_array($faultCodes) || $faultCodes === []) {
                    return true;
                }

                return in_array($alarm->code, $faultCodes, true);
            })
            ->map(function (DeviceCommand $cmd) {
                $payload = $this->decodeCommandPayload($cmd);
                $reason = data_get($payload, 'data.reason');

                return (object) [
                    'message_id' => $cmd->message_id,
                    'status' => $cmd->status,
                    'issued_at' => $cmd->issued_at,
                    'terminal_at' => $cmd->terminal_at,
                    'error_code' => $cmd->error_code,
                    'reason' => is_string($reason) && trim($reason) !== '' ? $reason : null,
                    'actor_type' => $cmd->actor_type,
                    'actor_id' => $cmd->actor_id,
                ];
            })
            ->values();

        $mergedEvents = $alarmEvents
            ->concat($supportingEvents)
            ->unique('id')
            ->sort(function (DeviceMessage $a, DeviceMessage $b) {
                $aMs = (int) CarbonImmutable::parse($a->occurred_at ?? $a->received_at, 'UTC')->getTimestampMs();
                $bMs = (int) CarbonImmutable::parse($b->occurred_at ?? $b->received_at, 'UTC')->getTimestampMs();

                return ($aMs <=> $bMs)
                    ?: (($a->sequence ?? 0) <=> ($b->sequence ?? 0))
                    ?: ($a->id <=> $b->id);
            })
            ->values();

        $eventsTotalCount = $mergedEvents->count();
        if ($eventsTotalCount > 100) {
            $pinnedIds = array_values(array_filter([
                $firstRaisedEvent?->id,
                $latestRaisedEvent?->id,
                $primarySensorMessage?->id,
                $latestClearedEvent?->id,
            ]));
            $pinned = $mergedEvents->whereIn('id', $pinnedIds);
            $head = $mergedEvents->take(20);
            $tail = $mergedEvents->slice(-76);
            $mergedEvents = $head
                ->concat($pinned)
                ->concat($tail)
                ->unique('id')
                ->sort(function (DeviceMessage $a, DeviceMessage $b) {
                    $aMs = (int) CarbonImmutable::parse($a->occurred_at ?? $a->received_at, 'UTC')->getTimestampMs();
                    $bMs = (int) CarbonImmutable::parse($b->occurred_at ?? $b->received_at, 'UTC')->getTimestampMs();

                    return ($aMs <=> $bMs)
                        ?: (($a->sequence ?? 0) <=> ($b->sequence ?? 0))
                        ?: ($a->id <=> $b->id);
                })
                ->take(100)
                ->values();
        }

        $events = $mergedEvents->map(fn (DeviceMessage $msg) => [
            'id' => $msg->id,
            'name' => $msg->name,
            'message_id' => $msg->message_id,
            'boot_id' => $msg->boot_id,
            'sequence' => $msg->sequence,
            'connection_seq' => $msg->connection_seq,
            'uptime_ms' => data_get($msg->payload, 'uptime_ms'),
            'occurred_at' => $msg->occurred_at,
            'received_at' => $msg->received_at,
            'payload_hash' => $msg->payload_hash,
            'summary' => $this->summarizeEvent($msg),
            'payload_json' => $this->commandLookup->prettyJson($msg->payload),
        ])->values();

        $auditLogs = DB::table('audit_logs')
            ->where('entity_id', $alarm->alarm_id)
            ->where(fn ($q) => $q->whereNull('device_id')->orWhere('device_id', $device->id))
            ->orderBy('id')
            ->limit(20)
            ->get()
            ->map(function (object $entry) {
                $before = is_string($entry->before ?? null) ? json_decode($entry->before, true) : null;
                $after = is_string($entry->after ?? null) ? json_decode($entry->after, true) : null;

                return (object) [
                    'id' => $entry->id,
                    'action' => $entry->action,
                    'actor_type' => $entry->actor_type,
                    'actor_id' => $entry->actor_id,
                    'entity_type' => $entry->entity_type,
                    'created_at' => $entry->created_at,
                    'before_json' => $before !== null ? $this->commandLookup->prettyJson($before) : null,
                    'after_json' => $after !== null ? $this->commandLookup->prettyJson($after) : null,
                ];
            });

        $causeNote = null;
        if ($alarm->code === 'SENSOR_FRAME_TIMEOUT') {
            $causeNote = $sensorEvidence['summary']
                ?? (SensorErrorInspector::classifyAlarmCause($device->id, null, $alarm->raised_at)['summary'] ?? null);
        }

        $firstParsed = CarbonImmutable::parse($firstRaisedAt, 'UTC');
        $clearedParsed = $alarm->cleared_at ? CarbonImmutable::parse($alarm->cleared_at, 'UTC') : null;

        return [
            'alarm' => $alarm,
            'device' => $device,
            'first_raised_at' => $firstRaisedAt,
            'latest_raised_at' => $latestRaisedAt,
            'raised_event_count' => $raisedEvents->count(),
            'clear_reason' => is_string($clearReason) && trim($clearReason) !== '' ? $clearReason : null,
            'duration' => $this->commandLookup->formatDuration($firstParsed, $clearedParsed),
            'details_json' => $this->commandLookup->prettyJson($alarm->details),
            'cause_note' => $causeNote,
            'sensor_evidence' => $sensorEvidence,
            'reset_commands' => $resetCommands,
            'events' => $events,
            'events_total_count' => $eventsTotalCount,
            'audit_logs' => $auditLogs,
        ];
    }

    public function recent(
        User $user,
        DeviceAccessService $access,
        ?string $deviceId = null,
        int $limit = 20,
    ): Collection {
        $allowedDeviceIds = $this->commandLookup->visibleDevices($user, $access)->pluck('id')->all();
        if ($allowedDeviceIds === []) {
            return collect();
        }

        $query = DB::table('device_alarms')
            ->join('devices', 'devices.id', '=', 'device_alarms.device_id')
            ->whereIn('device_alarms.device_id', $allowedDeviceIds)
            ->select([
                'device_alarms.alarm_id',
                'device_alarms.device_id',
                'device_alarms.code',
                'device_alarms.severity',
                'device_alarms.raised_at',
                'device_alarms.cleared_at',
                'device_alarms.latched',
                'devices.name as device_name',
                'devices.hardware_id',
            ]);

        if ($deviceId !== null && $deviceId !== '') {
            if (! in_array($deviceId, $allowedDeviceIds, true)) {
                return collect();
            }
            $query->where('device_alarms.device_id', $deviceId);
        }

        $rows = $query
            ->orderByRaw('device_alarms.cleared_at IS NULL DESC')
            ->orderByDesc('device_alarms.raised_at')
            ->orderByDesc('device_alarms.alarm_id')
            ->limit($limit)
            ->get();

        foreach ($rows as $row) {
            $cause = $row->code === 'SENSOR_FRAME_TIMEOUT'
                ? SensorErrorInspector::classifyAlarmCause($row->device_id, null, $row->raised_at)
                : null;
            $row->cause_note = $cause['summary'] ?? null;
        }

        return $rows;
    }

    private function buildSensorEvidence(Collection $supportingEvents, CarbonImmutable $latestAt): array
    {
        $sensorErrors = $supportingEvents->where('name', 'sensor.error')->values();
        if ($sensorErrors->isEmpty()) {
            return [null, null];
        }

        $targetMs = (int) $latestAt->addSeconds(5)->getTimestampMs();
        $primary = $sensorErrors
            ->filter(fn (DeviceMessage $msg) => (int) CarbonImmutable::parse($msg->received_at ?? $msg->occurred_at, 'UTC')->getTimestampMs() <= $targetMs)
            ->last() ?? $sensorErrors->last();

        if (! $primary) {
            return [null, null];
        }

        $errCode = data_get($primary->payload, 'data.code');
        $rawFrame = data_get($primary->payload, 'data.raw_frame');
        $consecutiveCount = data_get($primary->payload, 'data.consecutive_count');
        $parsed = SensorErrorInspector::parseRawFrame(is_string($rawFrame) ? $rawFrame : null);
        $summaryInfo = SensorErrorInspector::summarizeSensorError(
            is_string($errCode) ? $errCode : null,
            is_string($rawFrame) ? $rawFrame : null,
        );

        $checks = [];
        if ($parsed !== null) {
            $tempOut = $parsed['temperature_c'] > SensorErrorInspector::FIRMWARE_MAX_TEMP_CELSIUS || $parsed['temperature_c'] < 0.0;
            $checks[] = [
                'parameter' => 'Suhu internal sensor (T)',
                'value' => sprintf('%.1f °C', $parsed['temperature_c']),
                'limit' => '0.0 – 45.0 °C (spek sensor -30.0 – 60.0 °C)',
                'status' => $tempOut ? 'MELEWATI BATAS' : 'NORMAL',
                'tone' => $tempOut ? 'bad' : 'ok',
            ];

            $ppOut = $parsed['pp_o2'] < 0.0 || $parsed['pp_o2'] > 300.0;
            $checks[] = [
                'parameter' => 'Parsial O₂ (O)',
                'value' => sprintf('%.1f mbar', $parsed['pp_o2']),
                'limit' => '0.0 – 300.0 mbar',
                'status' => $ppOut ? 'MELEWATI BATAS' : 'NORMAL',
                'tone' => $ppOut ? 'bad' : 'ok',
            ];

            $pOut = $parsed['pressure_mbar'] < 500.0 || $parsed['pressure_mbar'] > 1200.0;
            $checks[] = [
                'parameter' => 'Tekanan chamber (P)',
                'value' => sprintf('%.0f mbar abs', $parsed['pressure_mbar']),
                'limit' => '500 – 1200 mbar',
                'status' => $pOut ? 'MELEWATI BATAS' : 'NORMAL',
                'tone' => $pOut ? 'bad' : 'ok',
            ];

            $o2Out = $parsed['oxygen_raw'] < 0.0 || $parsed['oxygen_raw'] > 25.0;
            $checks[] = [
                'parameter' => 'O₂ mentah (%)',
                'value' => sprintf('%.2f %%', $parsed['oxygen_raw']),
                'limit' => '0.0 – 25.0 %',
                'status' => $o2Out ? 'MELEWATI BATAS' : 'NORMAL',
                'tone' => $o2Out ? 'bad' : 'ok',
            ];

            $statusOk = $parsed['status'] === '0000';
            $checks[] = [
                'parameter' => 'Status sensor (e)',
                'value' => $parsed['status'],
                'limit' => '0000 (normal)',
                'status' => $statusOk ? 'NORMAL' : 'ERROR',
                'tone' => $statusOk ? 'ok' : 'bad',
            ];
        }

        $temps = [];
        foreach ($sensorErrors as $ev) {
            $rf = data_get($ev->payload, 'data.raw_frame');
            $p = SensorErrorInspector::parseRawFrame(is_string($rf) ? $rf : null);
            if ($p !== null) {
                $temps[] = $p['temperature_c'];
            }
        }

        return [[
            'error_code' => is_string($errCode) ? $errCode : null,
            'raw_frame' => is_string($rawFrame) ? $rawFrame : null,
            'consecutive_count' => is_numeric($consecutiveCount) ? (int) $consecutiveCount : null,
            'summary' => $summaryInfo['summary'] ?? null,
            'checks' => $checks,
            'sensor_error_count' => $sensorErrors->count(),
            'temp_min_c' => $temps !== [] ? min($temps) : null,
            'temp_max_c' => $temps !== [] ? max($temps) : null,
            'message_id' => $primary->message_id,
            'boot_id' => $primary->boot_id,
            'sequence' => $primary->sequence,
            'connection_seq' => $primary->connection_seq,
            'uptime_ms' => data_get($primary->payload, 'uptime_ms'),
            'occurred_at' => $primary->occurred_at,
            'received_at' => $primary->received_at,
            'payload_hash' => $primary->payload_hash,
            'payload_json' => $this->commandLookup->prettyJson($primary->payload),
        ], $primary];
    }

    private function summarizeEvent(DeviceMessage $msg): string
    {
        $data = data_get($msg->payload, 'data', []);
        if (! is_array($data)) {
            $data = [];
        }

        if ($msg->name === 'sensor.error') {
            $parts = array_filter([
                is_string($data['code'] ?? null) ? $data['code'] : null,
            ]);
            $parsed = SensorErrorInspector::parseRawFrame(is_string($data['raw_frame'] ?? null) ? $data['raw_frame'] : null);
            if ($parsed !== null) {
                $parts[] = sprintf('T %+.1f °C', $parsed['temperature_c']);
                $parts[] = sprintf('P %.0f mbar', $parsed['pressure_mbar']);
                $parts[] = sprintf('O₂ %.2f%%', $parsed['oxygen_raw']);
                $parts[] = 'e='.$parsed['status'];
            }
            if (is_numeric($data['consecutive_count'] ?? null)) {
                $parts[] = 'consecutive='.$data['consecutive_count'];
            }

            return $parts !== [] ? implode(' · ', $parts) : 'sensor.error';
        }

        if ($msg->name === 'alarm.raised') {
            $parts = array_filter([
                is_string($data['code'] ?? null) ? $data['code'] : null,
                isset($data['latched']) ? ('latched='.($data['latched'] ? 'ya' : 'tidak')) : null,
                is_numeric($data['details']['consecutive_count'] ?? null) ? 'consecutive='.$data['details']['consecutive_count'] : null,
                is_numeric($data['details']['last_frame_age_ms'] ?? null) && (int) $data['details']['last_frame_age_ms'] > 0
                    ? 'frame_age='.$data['details']['last_frame_age_ms'].' ms'
                    : null,
            ]);

            return $parts !== [] ? implode(' · ', $parts) : 'alarm.raised';
        }

        if ($msg->name === 'alarm.cleared') {
            $parts = array_filter([
                is_string($data['code'] ?? null) ? $data['code'] : null,
                is_string($data['clear_reason'] ?? null) ? $data['clear_reason'] : null,
            ]);

            return $parts !== [] ? implode(' · ', $parts) : 'alarm.cleared';
        }

        if ($msg->name === 'fsm.changed') {
            $from = is_string($data['from'] ?? null) ? $data['from'] : '?';
            $to = is_string($data['to'] ?? null) ? $data['to'] : '?';
            $reason = is_string($data['reason'] ?? null) ? $data['reason'] : null;

            return $from.' → '.$to.($reason ? ' ('.$reason.')' : '');
        }

        if ($msg->name === 'sensor.connection_lost') {
            $parts = array_filter([
                is_numeric($data['frame_timeout_ms'] ?? null) ? 'timeout='.$data['frame_timeout_ms'].' ms' : null,
                is_numeric($data['last_frame_age_ms'] ?? null) ? 'age='.$data['last_frame_age_ms'].' ms' : null,
            ]);

            return $parts !== [] ? implode(' · ', $parts) : 'Koneksi sensor terputus';
        }

        if ($msg->name === 'sensor.connection_restored') {
            $parts = array_filter([
                is_numeric($data['downtime_ms'] ?? null) ? 'downtime='.$data['downtime_ms'].' ms' : null,
                is_string($data['sensor_status'] ?? null) ? 'status='.$data['sensor_status'] : null,
            ]);

            return $parts !== [] ? implode(' · ', $parts) : 'Koneksi sensor pulih';
        }

        return '—';
    }

    private function decodeCommandPayload(DeviceCommand $command): ?array
    {
        try {
            $payload = $command->payload;
            if (is_array($payload)) {
                return $payload;
            }
        } catch (DecryptException) {
            // Fall back for raw JSON payloads written directly in tests.
        }

        $raw = $command->getRawOriginal('payload');
        if (! is_string($raw) || trim($raw) === '') {
            return null;
        }

        $decoded = json_decode($raw, true);

        return is_array($decoded) ? $decoded : null;
    }
}

