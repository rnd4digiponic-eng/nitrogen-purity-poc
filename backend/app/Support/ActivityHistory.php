<?php

namespace App\Support;

use App\Domain\Fleet\Device;
use App\Domain\Measurement\Measurement;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Messaging\DeviceMessage;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

final class ActivityHistory
{
    public const OPERATIONS = ['device.ping', 'device.restart', 'measurement.start', 'measurement.cancel', 'sensor.stream.start', 'sensor.stream.stop',
        'device.snapshot.read', 'sensor.read', 'config.read', 'config.update', 'wifi.config.read', 'wifi.config.update',
        'calibration.auto.start', 'calibration.manual.apply', 'fault.reset', 'firmware.update'];

    public function listing(Request $request, Device $device): array
    {
        $filters = $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => array_filter(['nullable', 'date_format:Y-m-d', $request->filled('from') ? 'after_or_equal:from' : null]),
            'history_timezone' => ['nullable', 'timezone:all'],
            'alarm_state' => ['nullable', Rule::in(['active', 'cleared'])],
            'measurement_status' => ['nullable', Rule::in(['stable', 'cancelled', 'failed', 'pending'])],
            'command_status' => ['nullable', Rule::in(['completed', 'cancelled', 'failed', 'pending'])],
            'command_name' => ['nullable', Rule::in(self::OPERATIONS)],
            'alarms_page' => ['nullable', 'integer', 'min:1'],
            'measurements_page' => ['nullable', 'integer', 'min:1'],
            'commands_page' => ['nullable', 'integer', 'min:1'],
        ]);
        $timezone = $filters['history_timezone'] ?? DashboardTime::TIMEZONE;
        $period = function ($query, string $column) use ($filters, $timezone) {
            if (! empty($filters['from'])) $query->where($column, '>=', CarbonImmutable::parse($filters['from'], $timezone)->startOfDay()->utc());
            if (! empty($filters['to'])) $query->where($column, '<', CarbonImmutable::parse($filters['to'], $timezone)->addDay()->startOfDay()->utc());
        };
        $alarms = DB::table('device_alarms')->where('device_id', $device->id);
        $period($alarms, 'raised_at');
        if (($filters['alarm_state'] ?? '') === 'active') $alarms->whereNull('cleared_at');
        if (($filters['alarm_state'] ?? '') === 'cleared') $alarms->whereNotNull('cleared_at');
        $measurements = Measurement::query()->where('device_id', $device->id);
        $period($measurements, 'created_at');
        match ($filters['measurement_status'] ?? '') {
            'stable' => $measurements->where('status', 'completed')->where('quality', 'stable'),
            'cancelled' => $measurements->where(fn ($q) => $q->where('status', 'cancelled')->orWhere('terminal_error_code', 'MEASUREMENT_CANCELLED')),
            'failed' => $measurements->whereIn('status', ['failed', 'rejected', 'expired', 'terminal_timeout', 'publish_failed'])
                ->where(fn ($q) => $q->whereNull('terminal_error_code')->orWhere('terminal_error_code', '!=', 'MEASUREMENT_CANCELLED')),
            'pending' => $measurements->whereIn('status', ['queued', 'accepted', 'active']),
            default => null,
        };
        $commands = DB::table('device_commands')->where('device_id', $device->id)
            ->select(['message_id', 'name', 'status', 'issued_at', 'published_at', 'accepted_at', 'terminal_at', 'error_code']);
        $period($commands, 'issued_at');
        if (! empty($filters['command_name'])) $commands->where('name', $filters['command_name']);
        match ($filters['command_status'] ?? '') {
            'completed' => $commands->where('status', 'completed'),
            'cancelled' => $commands->where('name', 'measurement.start')->where('status', 'failed')->where('error_code', 'MEASUREMENT_CANCELLED'),
            'failed' => $commands->whereIn('status', ['failed', 'rejected', 'expired', 'terminal_timeout', 'publish_failed'])
                ->where(fn ($q) => $q->where('name', '!=', 'measurement.start')->orWhere('status', '!=', 'failed')->orWhereNull('error_code')->orWhere('error_code', '!=', 'MEASUREMENT_CANCELLED')),
            'pending' => $commands->whereIn('status', ['queued', 'published', 'accepted']),
            default => null,
        };
        // Each table keeps its own page and the same filters; fragment endpoints never leak into navigation URLs.
        $query = $request->except(['panels', 'activity_detail', 'activity_kind', 'measurement_detail']);
        $alarmPages = $alarms->orderByRaw('cleared_at IS NULL DESC')->orderByDesc('raised_at')->orderByDesc('alarm_id')->paginate(10, ['*'], 'alarms_page')->appends($query)->fragment('alarm-history');
        $measurementPages = $measurements->orderByDesc('created_at')->orderByDesc('id')->paginate(15, ['*'], 'measurements_page')->appends($query)->fragment('measurement-history');
        $commandPages = $commands->orderByDesc('created_at')->orderByDesc('message_id')->paginate(20, ['*'], 'commands_page')->appends($query)->fragment('command-history');
        return ['filters' => $filters, 'timezone' => $timezone, 'alarms' => $alarmPages, 'measurements' => $measurementPages, 'commands' => $commandPages];
    }

    public static function cancelled(object $command): bool
    {
        return $command->name === 'measurement.start' && $command->status === 'failed' && $command->error_code === 'MEASUREMENT_CANCELLED';
    }

    public static function commandLabel(object $command): string
    {
        return self::cancelled($command) ? 'Dibatalkan' : ($command->status === 'publish_failed' ? 'Gagal dikirim' : OperatorLabels::commandStatus($command->status));
    }

    public static function commandTone(object $command): string
    {
        return self::cancelled($command) ? '' : ($command->status === 'completed' ? 'ok' : (in_array($command->status, ['failed', 'rejected', 'expired', 'terminal_timeout', 'publish_failed'], true) ? 'bad' : 'warn'));
    }

    public static function commandTimeLabel(object $command): string
    {
        if (! $command->terminal_at) return 'Diminta';
        return match ($command->status) {
            'completed', 'failed', 'rejected' => 'Respons akhir',
            'expired' => 'Kedaluwarsa', 'terminal_timeout' => 'Batas tunggu berakhir',
            'publish_failed' => 'Pengiriman gagal', default => 'Status terakhir',
        };
    }

    // User-facing descriptions are curated, never copied from firmware messages or raw payloads.
    public static function description(?string $code): string
    {
        return match ($code) {
            null, '' => '—',
            'SENSOR_FRAME_TIMEOUT' => 'Data sensor tidak diterima dalam batas waktu.',
            'MEASUREMENT_CANCELLED' => 'Pengukuran dibatalkan.',
            'MEASUREMENT_STABILITY_TIMEOUT' => 'Pembacaan belum stabil hingga batas waktu berakhir.',
            'PRESSURE_OVER_LIMIT' => 'Tekanan melewati batas keselamatan.',
            'PRESSURE_WARNING' => 'Tekanan mencapai batas peringatan.',
            'DEVICE_BUSY' => 'Perangkat sedang menjalankan operasi lain.',
            default => 'Perangkat melaporkan gangguan. Periksa kode pada rincian.',
        };
    }

    public static function safeCode(?string $code): string
    {
        return $code && preg_match('/^[A-Z0-9_]{1,64}$/D', $code) && ! preg_match('/LUMINOX|OPTICAL/i', $code) ? $code : 'Tidak tersedia';
    }

    public static function severity(string $value): array
    {
        return match ($value) {
            'critical' => ['critical', 'bad'], 'error' => ['error', 'bad'],
            'warning', 'warn' => ['warning', 'warn'], default => ['Tidak diketahui', ''],
        };
    }

    public function detail(Device $device, string $kind, string $id): array
    {
        if ($kind === 'alarm') {
            $alarm = DB::table('device_alarms')->where('device_id', $device->id)->where('alarm_id', $id)->first();
            abort_unless($alarm, 404);
            $cause = $alarm->code === 'SENSOR_FRAME_TIMEOUT'
                ? SensorErrorInspector::classifyAlarmCause($device->id, null, $alarm->raised_at)
                : null;
            return ['kind' => 'alarm', 'entry' => $alarm, 'related' => null, 'cause_note' => $cause['summary'] ?? null];
        }
        $command = DeviceCommand::query()->where('device_id', $device->id)->whereKey($id)->firstOrFail();
        $related = null;
        $pairs = ['measurement.cancel' => ['measurement_id', 'measurement.start'], 'sensor.stream.stop' => ['stream_id', 'sensor.stream.start']];
        if (isset($pairs[$command->name])) {
            [$field, $name] = $pairs[$command->name];
            $target = data_get($command->payload, 'data.'.$field);
            if (is_string($target) && Str::isUuid($target)) $related = DeviceCommand::query()->where('device_id', $device->id)->where('name', $name)->whereKey($target)->first(['message_id', 'name']);
        } elseif (in_array($command->name, ['measurement.start', 'sensor.stream.start'], true)) {
            $terminal = DeviceMessage::query()->where('device_id', $device->id)->where('message_id', $id)->where('name', $command->name)
                ->where('topic_kind', 'response')->where('message_stage', 'terminal')->where('status', $command->status)->orderBy('id')->first();
            $isMeasurement = $command->name === 'measurement.start';
            $target = data_get($terminal?->payload, 'data.'.($isMeasurement ? 'cancelled_by_message_id' : 'stopped_by_message_id'));
            if (is_string($target) && Str::isUuid($target)) {
                $candidate = DeviceCommand::query()->where('device_id', $device->id)->where('name', $isMeasurement ? 'measurement.cancel' : 'sensor.stream.stop')->whereKey($target)->first();
                if (data_get($candidate?->payload, 'data.'.($isMeasurement ? 'measurement_id' : 'stream_id')) === $id) $related = $candidate;
            }
        }
        return ['kind' => 'command', 'entry' => $command, 'related' => $related];
    }
}
