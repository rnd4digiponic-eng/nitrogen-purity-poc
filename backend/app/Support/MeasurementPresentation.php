<?php

namespace App\Support;

use App\Domain\Fleet\Device;
use App\Domain\Measurement\Measurement;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Messaging\DeviceMessage;
use Illuminate\Support\Arr;

final class MeasurementPresentation
{
    public const FIELDS = ['measurement_id', 'solenoid_open', 'sample_count', 'started_at', 'completed_at', 'duration_ms',
        'oxygen_raw_percent', 'calibration_factor', 'oxygen_calibrated_percent', 'other_gases_percent',
        'nitrogen_percent_calculated', 'pp_o2_mbar', 'pressure_mbar', 'temperature_celsius',
        'window_range_percent', 'window_stddev_percent', 'window_slope_percent_per_s', 'quality'];

    public static function pending(?Measurement $measurement): bool
    {
        return $measurement && in_array($measurement->status, ['queued', 'accepted', 'active'], true);
    }

    public static function stable(?Measurement $measurement): bool
    {
        return $measurement?->status === 'completed' && $measurement->quality === 'stable';
    }

    public static function label(?Measurement $measurement): string
    {
        if (! $measurement) return 'Belum ada data';
        if (self::stable($measurement)) return 'Stabil';
        if ($measurement->terminal_error_code === 'MEASUREMENT_CANCELLED') return 'Dibatalkan';

        return match ($measurement->status) {
            'queued' => 'Dalam antrean', 'accepted' => 'Diterima perangkat', 'active' => 'Berlangsung',
            'cancelled' => 'Dibatalkan', 'failed' => 'Gagal', 'rejected' => 'Ditolak',
            'expired' => 'Kedaluwarsa', 'terminal_timeout' => 'Belum ada respons akhir',
            'publish_failed' => 'Gagal dikirim', default => 'Tanpa hasil stabil',
        };
    }

    public static function description(?Measurement $measurement): string
    {
        if (! $measurement) return 'Hasil pengukuran akan tampil setelah perangkat menyelesaikan pengukuran.';
        if (self::stable($measurement)) return 'Pembacaan memenuhi kriteria kestabilan perangkat, bukan penilaian pencapaian target kemurnian. N₂ dihitung dari O₂ terkalibrasi dan asumsi gas lain pada pengukuran ini.';
        if (self::pending($measurement)) return $measurement->status === 'queued'
            ? 'Permintaan masih dalam antrean. Pengukuran belum dikonfirmasi oleh perangkat.'
            : 'Pengukuran belum menghasilkan hasil akhir. Sampel selama proses merupakan nilai sementara.';
        if ($measurement->status === 'cancelled' || $measurement->terminal_error_code === 'MEASUREMENT_CANCELLED') return 'Pengukuran dibatalkan. Tidak ada hasil akhir untuk pengukuran ini.';

        return match ($measurement->terminal_error_code) {
            'MEASUREMENT_STABILITY_TIMEOUT' => 'Pembacaan belum stabil hingga batas waktu berakhir. Tidak ada hasil akhir untuk pengukuran ini.',
            'PRESSURE_OVER_LIMIT' => 'Pengukuran dihentikan karena tekanan melewati batas keselamatan. Periksa kondisi perangkat sebelum mencoba kembali.',
            'DEVICE_BUSY' => 'Perangkat sedang menjalankan operasi lain sehingga permintaan pengukuran ditolak.',
            default => $measurement->status === 'terminal_timeout'
                ? 'Backend belum menerima respons akhir. Periksa status perangkat sebelum mengirim permintaan baru.'
                : 'Pengukuran tidak menghasilkan hasil stabil. Periksa rincian pengukuran untuk informasi kegagalan.',
        };
    }

    public static function tone(?Measurement $measurement): string
    {
        return self::stable($measurement) ? 'ok' : (self::pending($measurement) ? 'warn' : ($measurement && self::label($measurement) !== 'Dibatalkan' ? 'bad' : ''));
    }

    public function details(Device $device, ?Measurement $measurement): array
    {
        if (! $measurement || $measurement->device_id !== $device->id) return ['data' => [], 'emit_samples' => null, 'ended_at' => null];
        $terminal = DeviceMessage::query()->where('device_id', $device->id)->where('message_id', $measurement->id)
            ->where('name', 'measurement.start')->where('topic_kind', 'response')->where('message_stage', 'terminal')
            ->where('status', $measurement->status)->orderBy('id')->first();
        $payload = $terminal?->payload['data'] ?? [];
        if (($payload['measurement_id'] ?? $measurement->id) !== $measurement->id) $payload = [];
        $data = Arr::only($measurement->toArray(), self::FIELDS);
        $data['measurement_id'] = $measurement->id;
        // Only this operation's terminal response supplies duration and actuator output.
        $data = array_replace($data, Arr::only($payload, self::FIELDS));
        $command = DeviceCommand::query()->where('device_id', $device->id)->whereKey($measurement->id)->where('name', 'measurement.start')->first();
        $timeout = (int) data_get($command?->payload, 'data.timeout_ms', 0);
        $remaining = self::pending($measurement) && $command?->accepted_at && $timeout > 0
            ? max(0, $timeout - max(0, (int) $command->accepted_at->diffInMilliseconds(now(), false))) : null;

        return ['data' => $data, 'emit_samples' => data_get($command?->payload, 'data.emit_samples'),
            'remaining_ms' => $remaining,
            'ended_at' => $data['completed_at'] ?? $terminal?->occurred_at ?? $command?->terminal_at];
    }

    public static function number(mixed $value, string $unit = ''): string
    {
        if (! is_numeric($value)) return 'Tidak tersedia';
        $text = rtrim(rtrim(number_format((float) $value, 6, '.', ''), '0'), '.');
        return ($text === '-0' ? '0' : $text).$unit;
    }
}
