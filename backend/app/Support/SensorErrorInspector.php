<?php

namespace App\Support;

use App\Domain\Messaging\DeviceMessage;
use Carbon\CarbonImmutable;
use Throwable;

final class SensorErrorInspector
{
    public const FIRMWARE_MAX_TEMP_CELSIUS = 45.0;

    public static function parseRawFrame(?string $raw): ?array
    {
        if (! is_string($raw)) {
            return null;
        }
        $trimmed = trim($raw);
        if (! preg_match('/^O\s+([+-]?\d+(?:\.\d+)?)\s+T\s+([+-]?\d+(?:\.\d+)?)\s+P\s+([+-]?\d+(?:\.\d+)?)\s+%\s+([+-]?\d+(?:\.\d+)?)\s+e\s+([0-9A-Za-z]{4})$/', $trimmed, $m)) {
            return null;
        }

        $ppO2 = (float) $m[1];
        $temp = (float) $m[2];
        $pressure = (float) $m[3];
        $oxygen = (float) $m[4];
        if (! is_finite($ppO2) || ! is_finite($temp) || ! is_finite($pressure) || ! is_finite($oxygen)) {
            return null;
        }

        return [
            'pp_o2' => $ppO2,
            'temperature_c' => $temp,
            'pressure_mbar' => $pressure,
            'oxygen_raw' => $oxygen,
            'status' => $m[5],
        ];
    }

    public static function isTemperatureOnlyOutOfRange(
        ?string $code,
        ?string $rawFrame,
        float $firmwareMaxC = self::FIRMWARE_MAX_TEMP_CELSIUS,
        float $maxRecoverableC = 60.0,
    ): ?float {
        if ($code !== 'LUMINOX_VALUE_OUT_OF_RANGE') {
            return null;
        }
        $parsed = self::parseRawFrame($rawFrame);
        if ($parsed === null || ! self::otherReadingsWithinSpec($parsed)) {
            return null;
        }
        $temp = $parsed['temperature_c'];

        return ($temp > $firmwareMaxC && $temp <= $maxRecoverableC) ? $temp : null;
    }

    public static function summarizeSensorError(?string $code, ?string $rawFrame): ?array
    {
        if ($code === 'LUMINOX_VALUE_OUT_OF_RANGE') {
            $parsed = self::parseRawFrame($rawFrame);
            if ($parsed !== null && self::otherReadingsWithinSpec($parsed)) {
                $temp = $parsed['temperature_c'];
                if ($temp > self::FIRMWARE_MAX_TEMP_CELSIUS && $temp <= 60.0) {
                    return [
                        'kind' => 'temperature_high',
                        'temperature_c' => $temp,
                        'summary' => sprintf('Terdeteksi suhu internal sensor %.1f °C (melewati batas validasi 45.0 °C).', $temp),
                    ];
                }
                if ($temp > 60.0) {
                    return [
                        'kind' => 'temperature_over_spec',
                        'temperature_c' => $temp,
                        'summary' => sprintf('Terdeteksi suhu internal sensor %.1f °C (melewati batas operasi sensor).', $temp),
                    ];
                }
                if ($temp < 0.0) {
                    return [
                        'kind' => 'temperature_low',
                        'temperature_c' => $temp,
                        'summary' => sprintf('Terdeteksi suhu internal sensor %.1f °C (di bawah batas validasi 0.0 °C).', $temp),
                    ];
                }
            }

            return [
                'kind' => 'value_out_of_range',
                'temperature_c' => null,
                'summary' => 'Pembacaan sensor berada di luar rentang validasi perangkat.',
            ];
        }
        if ($code === 'LUMINOX_STATUS_ERROR') {
            return [
                'kind' => 'status_error',
                'temperature_c' => null,
                'summary' => 'Sensor melaporkan status gangguan internal.',
            ];
        }
        if ($code === 'LUMINOX_INVALID_FRAME') {
            return [
                'kind' => 'invalid_frame',
                'temperature_c' => null,
                'summary' => 'Format data dari sensor tidak valid.',
            ];
        }

        return null;
    }

    public static function classifyAlarmCause(string $deviceId, ?string $bootId, mixed $alarmRaisedAt): ?array
    {
        $query = DeviceMessage::query()
            ->where('device_id', $deviceId)
            ->where('topic_kind', 'event')
            ->where('name', 'sensor.error');

        if ($bootId !== null) {
            $query->where('boot_id', $bootId);
        }

        $windowMatched = false;
        if ($alarmRaisedAt instanceof \DateTimeInterface || (is_string($alarmRaisedAt) && trim($alarmRaisedAt) !== '')) {
            try {
                $at = CarbonImmutable::parse($alarmRaisedAt, 'UTC')->utc();
                $query->whereBetween('received_at', [$at->subSeconds(120), $at->addSeconds(120)]);
                $windowMatched = true;
            } catch (Throwable) {
                $windowMatched = false;
            }
        }

        if (! $windowMatched) {
            if ($bootId === null) {
                return null;
            }
            $clearedId = DeviceMessage::query()
                ->where('device_id', $deviceId)
                ->where('boot_id', $bootId)
                ->where('topic_kind', 'event')
                ->where('name', 'alarm.cleared')
                ->get(['id', 'payload'])
                ->filter(fn (DeviceMessage $msg) => data_get($msg->payload, 'data.code') === 'SENSOR_FRAME_TIMEOUT')
                ->max('id');
            if ($clearedId !== null) {
                $query->where('id', '>', $clearedId);
            }
        }

        $latest = $query->orderByDesc('sequence')->orderByDesc('id')->first();
        if (! $latest) {
            return null;
        }

        return self::summarizeSensorError(
            data_get($latest->payload, 'data.code'),
            data_get($latest->payload, 'data.raw_frame'),
        );
    }

    public static function notesForAlarms(string $deviceId, iterable $alarms): array
    {
        $targets = [];
        foreach ($alarms as $alarm) {
            if (($alarm->code ?? null) === 'SENSOR_FRAME_TIMEOUT' && isset($alarm->alarm_id)) {
                $targets[] = $alarm;
            }
        }
        if ($targets === []) {
            return [];
        }

        $notes = [];
        foreach ($targets as $alarm) {
            $cause = self::classifyAlarmCause($deviceId, null, $alarm->raised_at ?? null);
            if ($cause !== null && ! empty($cause['summary'])) {
                $notes[$alarm->alarm_id] = $cause['summary'];
            }
        }

        return $notes;
    }

    private static function otherReadingsWithinSpec(array $parsed): bool
    {
        return $parsed['status'] === '0000'
            && $parsed['pp_o2'] >= 0.0 && $parsed['pp_o2'] <= 300.0
            && $parsed['pressure_mbar'] >= 500.0 && $parsed['pressure_mbar'] <= 1200.0
            && $parsed['oxygen_raw'] >= 0.0 && $parsed['oxygen_raw'] <= 25.0;
    }
}

