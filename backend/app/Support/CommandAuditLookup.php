<?php

namespace App\Support;

use App\Application\AuditLogger;
use App\Application\DeviceAccessService;
use App\Domain\Identity\User;
use App\Domain\Measurement\Measurement;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Messaging\DeviceMessage;
use App\Domain\Fleet\Device;
use App\Domain\Scheduling\Schedule;
use Carbon\CarbonInterface;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class CommandAuditLookup
{
    private const EXTRA_SECRET_KEYS = [
        'password',
        'password_confirmation',
        'wifi_password',
        'passphrase',
        'token',
        'token_hash',
        'access_token',
        'download_token',
        'authorization',
        'cookie',
        'url',
        'download_url',
        'wire_payload',
        'secret',
        'api_key',
    ];

    public const VALID_STATUSES = [
        'queued',
        'published',
        'accepted',
        'completed',
        'failed',
        'rejected',
        'expired',
        'terminal_timeout',
        'publish_failed',
    ];

    public function __construct(private readonly AuditLogger $audit) {}

    public function find(User $user, string $id, DeviceAccessService $access): ?array
    {
        $id = trim($id);
        if (! Str::isUuid($id)) {
            return null;
        }

        $command = DeviceCommand::query()
            ->with(['device.owner', 'device.outlet'])
            ->whereKey($id)
            ->first();

        if (! $command || ! $command->device || ! $access->allows($user, $command->device, 'audit.view')) {
            return null;
        }

        $payload = $this->decodeCommandPayload($command);
        $actorLabel = $this->resolveActorLabel($command);

        $timeline = [
            [
                'key' => 'issued_at',
                'label' => 'Diminta (issued_at)',
                'time' => $command->issued_at,
                'note' => null,
            ],
            [
                'key' => 'expires_at',
                'label' => 'Batas kedaluwarsa (expires_at)',
                'time' => $command->expires_at,
                'note' => ($ttl = $this->formatDuration($command->issued_at, $command->expires_at)) !== null ? 'TTL '.$ttl : null,
            ],
            [
                'key' => 'published_at',
                'label' => 'Dikirim ke broker (published_at)',
                'time' => $command->published_at,
                'note' => $this->formatDuration($command->issued_at, $command->published_at),
            ],
            [
                'key' => 'accepted_at',
                'label' => 'Diterima perangkat (accepted_at)',
                'time' => $command->accepted_at,
                'note' => $this->formatDuration($command->published_at ?? $command->issued_at, $command->accepted_at),
            ],
            [
                'key' => 'terminal_at',
                'label' => 'Respons akhir (terminal_at)',
                'time' => $command->terminal_at,
                'note' => $this->formatDuration($command->accepted_at ?? $command->published_at ?? $command->issued_at, $command->terminal_at),
            ],
        ];

        $totalDuration = $this->formatDuration($command->issued_at, $command->terminal_at);

        $messages = DeviceMessage::query()
            ->where('device_id', $command->device_id)
            ->where('message_id', $command->message_id)
            ->orderBy('id')
            ->get()
            ->map(fn (DeviceMessage $msg) => [
                'id' => $msg->id,
                'topic_kind' => $msg->topic_kind,
                'message_stage' => $msg->message_stage,
                'name' => $msg->name,
                'status' => $msg->status,
                'boot_id' => $msg->boot_id,
                'sequence' => $msg->sequence,
                'connection_seq' => $msg->connection_seq,
                'uptime_ms' => data_get($msg->payload, 'uptime_ms'),
                'occurred_at' => $msg->occurred_at,
                'received_at' => $msg->received_at,
                'payload_hash' => $msg->payload_hash,
                'payload_json' => $this->prettyJson($msg->payload),
            ])
            ->values();

        $measurement = null;
        $measurementSampleCount = null;
        if ($command->name === 'measurement.start') {
            $measurement = Measurement::query()
                ->where('device_id', $command->device_id)
                ->whereKey($command->message_id)
                ->first();
            if ($measurement) {
                $measurementSampleCount = DB::table('measurement_samples')
                    ->where('measurement_id', $command->message_id)
                    ->count();
            }
        }

        $scheduleRun = DB::table('schedule_runs')
            ->where('command_id', $command->message_id)
            ->first();

        $relatedCommand = $this->resolveRelatedCommand($command, $payload);

        $firmwareDeployment = null;
        if ($command->name === 'firmware.update') {
            $firmwareDeployment = DB::table('firmware_deployments')
                ->leftJoin('firmware_files', 'firmware_files.id', '=', 'firmware_deployments.firmware_id')
                ->where('firmware_deployments.command_id', $command->message_id)
                ->where('firmware_deployments.device_id', $command->device_id)
                ->first([
                    'firmware_deployments.id',
                    'firmware_deployments.status',
                    'firmware_files.version',
                    'firmware_files.sha256',
                ]);
        }

        $auditLogs = DB::table('audit_logs')
            ->where('entity_id', $command->message_id)
            ->where(fn ($q) => $q->whereNull('device_id')->orWhere('device_id', $command->device_id))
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
                    'before_json' => $before !== null ? $this->prettyJson($before) : null,
                    'after_json' => $after !== null ? $this->prettyJson($after) : null,
                ];
            });

        $causeNote = null;
        if ($command->error_code === 'SENSOR_FRAME_TIMEOUT') {
            $cause = SensorErrorInspector::classifyAlarmCause(
                $command->device_id,
                null,
                $command->terminal_at ?? $command->issued_at,
            );
            $causeNote = $cause['summary'] ?? null;
        }

        return [
            'command' => $command,
            'device' => $command->device,
            'actor_label' => $actorLabel,
            'timeline' => $timeline,
            'total_duration' => $totalDuration,
            'request_payload_json' => $this->prettyJson($payload),
            'messages' => $messages,
            'measurement' => $measurement,
            'measurement_sample_count' => $measurementSampleCount,
            'schedule_run' => $scheduleRun,
            'related_command' => $relatedCommand,
            'firmware_deployment' => $firmwareDeployment,
            'audit_logs' => $auditLogs,
            'cause_note' => $causeNote,
        ];
    }

    public function recent(
        User $user,
        DeviceAccessService $access,
        ?string $deviceId = null,
        ?string $status = null,
        int $limit = 20,
    ): Collection {
        $allowedDeviceIds = $this->visibleDevices($user, $access)->pluck('id')->all();
        if ($allowedDeviceIds === []) {
            return collect();
        }

        $query = DB::table('device_commands')
            ->join('devices', 'devices.id', '=', 'device_commands.device_id')
            ->whereIn('device_commands.device_id', $allowedDeviceIds)
            ->select([
                'device_commands.message_id',
                'device_commands.device_id',
                'device_commands.name',
                'device_commands.status',
                'device_commands.error_code',
                'device_commands.actor_type',
                'device_commands.issued_at',
                'device_commands.terminal_at',
                'devices.name as device_name',
                'devices.hardware_id',
            ]);

        if ($deviceId !== null && $deviceId !== '') {
            if (! in_array($deviceId, $allowedDeviceIds, true)) {
                return collect();
            }
            $query->where('device_commands.device_id', $deviceId);
        }

        if ($status !== null && in_array($status, self::VALID_STATUSES, true)) {
            $query->where('device_commands.status', $status);
        }

        return $query
            ->orderByDesc('device_commands.created_at')
            ->orderByDesc('device_commands.message_id')
            ->limit($limit)
            ->get();
    }

    public function visibleDevices(User $user, DeviceAccessService $access): Collection
    {
        $query = Device::query()->select(['id', 'name', 'hardware_id'])->orderBy('name');
        $access->constrainDevices($query, $user, 'audit.view');

        return $query->get();
    }

    public function redactPayload(mixed $value, ?string $key = null): mixed
    {
        if ($key !== null) {
            $lower = strtolower($key);
            if (in_array($lower, self::EXTRA_SECRET_KEYS, true)
                || str_contains($lower, 'password')
                || str_contains($lower, 'secret')
                || $this->audit->redact('probe', $key) === '[REDACTED]') {
                return '[REDACTED]';
            }
        }

        if (is_object($value)) {
            $value = get_object_vars($value);
        }

        if (! is_array($value)) {
            return $value;
        }

        foreach ($value as $childKey => $child) {
            $value[$childKey] = $this->redactPayload($child, (string) $childKey);
        }

        return $value;
    }

    public function prettyJson(mixed $value): string
    {
        if ($value === null) {
            return 'Tidak tersedia';
        }

        $redacted = $this->redactPayload($value);
        if (is_array($redacted)) {
            if ($redacted === []) {
                $redacted = (object) [];
            } elseif (array_key_exists('data', $redacted) && $redacted['data'] === []) {
                $redacted['data'] = (object) [];
            }
        }

        return json_encode($redacted, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    }

    public function formatDuration(?CarbonInterface $from, ?CarbonInterface $to): ?string
    {
        if ($from === null || $to === null) {
            return null;
        }

        $ms = (int) round($from->diffInMilliseconds($to, false));
        $prefix = $ms < 0 ? '-' : '';
        $abs = abs($ms);

        if ($abs < 1000) {
            return $prefix.$abs.' ms';
        }

        return $prefix.number_format($abs / 1000, 3).' dtk';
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

    private function resolveActorLabel(DeviceCommand $command): string
    {
        if ($command->actor_type === 'user') {
            $actor = $command->actor_id ? User::query()->find($command->actor_id, ['id', 'name', 'email']) : null;

            return $actor ? "{$actor->name} ({$actor->email})" : 'Pengguna';
        }

        if ($command->actor_type === 'schedule') {
            $schedule = $command->actor_id ? Schedule::query()->find($command->actor_id, ['id', 'cron_rule', 'timezone']) : null;

            return $schedule ? 'Jadwal otomatis · '.ScheduleLabel::describe($schedule->cron_rule) : 'Jadwal otomatis';
        }

        if ($command->actor_type === 'system') {
            return 'Sistem otomatis';
        }

        return $command->actor_type;
    }

    private function resolveRelatedCommand(DeviceCommand $command, ?array $payload): ?DeviceCommand
    {
        $pairs = [
            'measurement.cancel' => ['measurement_id', 'measurement.start'],
            'sensor.stream.stop' => ['stream_id', 'sensor.stream.start'],
        ];

        if (isset($pairs[$command->name])) {
            [$field, $targetName] = $pairs[$command->name];
            $target = data_get($payload, 'data.'.$field);
            if (is_string($target) && Str::isUuid($target)) {
                return DeviceCommand::query()
                    ->where('device_id', $command->device_id)
                    ->where('name', $targetName)
                    ->whereKey($target)
                    ->first(['message_id', 'name', 'status']);
            }

            return null;
        }

        if (in_array($command->name, ['measurement.start', 'sensor.stream.start'], true)) {
            $terminal = DeviceMessage::query()
                ->where('device_id', $command->device_id)
                ->where('message_id', $command->message_id)
                ->where('name', $command->name)
                ->where('topic_kind', 'response')
                ->where('message_stage', 'terminal')
                ->where('status', $command->status)
                ->orderBy('id')
                ->first();

            $isMeasurement = $command->name === 'measurement.start';
            $target = data_get($terminal?->payload, 'data.'.($isMeasurement ? 'cancelled_by_message_id' : 'stopped_by_message_id'));
            if (is_string($target) && Str::isUuid($target)) {
                $candidate = DeviceCommand::query()
                    ->where('device_id', $command->device_id)
                    ->where('name', $isMeasurement ? 'measurement.cancel' : 'sensor.stream.stop')
                    ->whereKey($target)
                    ->first();

                if ($candidate) {
                    $candidatePayload = $this->decodeCommandPayload($candidate);
                    if (data_get($candidatePayload, 'data.'.($isMeasurement ? 'measurement_id' : 'stream_id')) === $command->message_id) {
                        return $candidate;
                    }
                }
            }
        }

        return null;
    }
}

