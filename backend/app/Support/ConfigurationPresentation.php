<?php

namespace App\Support;

final class ConfigurationPresentation
{
    public static function groups(): array
    {
        return ['measurement'=>'Pengukuran', 'stability'=>'Kriteria stabil', 'sensor'=>'Pembacaan sensor',
            'calibration'=>'Pengaturan kalibrasi', 'pressure'=>'Keselamatan tekanan', 'buzzer'=>'Buzzer',
            'time'=>'Sinkronisasi waktu', 'mqtt'=>'Koneksi MQTT'];
    }

    /** Presentation units only; API values and validation rules remain unchanged. */
    public static function fields(): array
    {
        $definitions = [
            'measurement.default_timeout_ms'=>['Batas waktu pengukuran','detik',1000],
            'measurement.sample_event_interval_ms'=>['Interval sampel','detik',1000],
            'measurement.other_gases_percent'=>['Asumsi gas lain','%',1,'Nilai asumsi untuk perhitungan N₂ calculated = 100 − O₂ terkalibrasi − asumsi gas lain.'],
            'stability.window_samples'=>['Jumlah sampel dalam jendela','sampel'],
            'stability.min_stable_duration_ms'=>['Durasi stabil minimum','detik',1000],
            'stability.max_range_percent'=>['Rentang maksimum','%',1,'Selisih nilai tertinggi dan terendah dalam jendela sampel. Rumus: R = max(xᵢ) − min(xᵢ).'],
            'stability.max_stddev_percent'=>['Simpangan baku maksimum','%',1,'Sebaran nilai dalam jendela terhadap rata-rata. Rumus populasi: σ = √(Σ(xᵢ − x̄)² / N), dengan x̄ = Σxᵢ / N.'],
            'stability.max_abs_slope_percent_per_s'=>['Laju perubahan maksimum','%/detik',1,'Batas nilai absolut kemiringan regresi terhadap waktu. Rumus: |b| = |Σ((tᵢ − t̄)(xᵢ − x̄)) / Σ(tᵢ − t̄)²|. t dalam detik; x adalah nilai sampel dalam jendela.'],
            'sensor.max_frame_age_ms'=>['Usia frame maksimum','ms',1,'Usia maksimum data sensor yang masih dapat digunakan.'],
            'sensor.frame_timeout_ms'=>['Batas tunggu frame','ms',1,'Batas waktu menunggu frame sensor yang valid.'],
            'sensor.read_timeout_ms'=>['Batas waktu pembacaan sensor','ms'],
            'calibration.factor'=>['Faktor kalibrasi','',1,'Hasil kalibrasi terakhir. Perubahan faktor dilakukan melalui submenu Kalibrasi.'],
            'calibration.method'=>['Metode kalibrasi',''],
            'calibration.min_idle_hours'=>['Waktu idle minimum','jam'],
            'calibration.ambient_min_percent'=>['Batas bawah O₂ mentah ambien','%'],
            'calibration.ambient_max_percent'=>['Batas atas O₂ mentah ambien','%'],
            'calibration.auto_timeout_ms'=>['Batas waktu kalibrasi otomatis','detik',1000],
            'pressure.clear_mbar'=>['Batas clear','mbar abs'],
            'pressure.warning_mbar'=>['Batas peringatan','mbar abs'],
            'pressure.trip_mbar'=>['Batas trip','mbar abs',1,'Ambang tekanan absolut pemicu penghentian demi keselamatan. Batas pemulihan < peringatan < trip.'],
            'pressure.trip_consecutive_samples'=>['Sampel pemicu','sampel'],
            'pressure.clear_duration_ms'=>['Durasi clear','detik',1000],
            'buzzer.enabled'=>['Buzzer',''],
            'time.ntp_resync_hours'=>['Interval sinkronisasi','jam'],
            'time.ntp_sync_timeout_ms'=>['Batas waktu sinkronisasi','ms'],
            'time.ntp_max_valid_age_hours'=>['Usia waktu valid maksimum','jam'],
            'time.ntp_urgent_cooldown_ms'=>['Jeda sinkronisasi mendesak','ms'],
            'time.ntp_recent_sync_guard_ms'=>['Jeda setelah sinkronisasi','ms'],
            'time.command_clock_skew_tolerance_ms'=>['Toleransi selisih waktu perintah','ms'],
            'mqtt.keepalive_seconds'=>['Keepalive','detik',1,'Interval keepalive koneksi MQTT; bukan interval pengiriman data sensor.'],
        ];
        $fields = array_map(fn ($item) => ['label'=>$item[0], 'unit'=>$item[1], 'scale'=>$item[2] ?? 1, 'help'=>$item[3] ?? null], $definitions);
        foreach ($fields as $path => &$field) {
            $field['increment'] = match (true) {
                $path === 'stability.max_abs_slope_percent_per_s' => 0.0001,
                in_array($path, ['stability.max_range_percent', 'stability.max_stddev_percent']) => 0.001,
                $field['unit'] === '%' => 0.01,
                $field['unit'] === 'ms' && str_starts_with($path, 'sensor.') => 100,
                $field['unit'] === 'ms' => 1000,
                default => 1,
            };
        }
        unset($field);
        $fields['calibration.factor']['decimals'] = 6;
        return $fields;
    }

    public static function value(mixed $value, array $field): string
    {
        if ($value === null) return '—';
        if (is_bool($value)) return $value ? 'Aktif' : 'Nonaktif';
        if (is_numeric($value)) return (isset($field['decimals']) ? number_format($value / $field['scale'], $field['decimals'], '.', '') : $value / $field['scale']).($field['unit'] ? ' '.$field['unit'] : '');
        if (!is_scalar($value)) return '—';
        return ['auto'=>'Otomatis', 'manual'=>'Manual', 'factory'=>'Pabrik'][(string) $value] ?? (string) $value;
    }
}
