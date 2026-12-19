<?php

namespace App\Support;

final class OperatorLabels
{
    public static function commandStatus(string $status): string
    {
        return ['queued' => 'Dalam antrean', 'published' => 'Dikirim ke broker', 'accepted' => 'Diterima perangkat',
            'completed' => 'Selesai', 'failed' => 'Gagal', 'rejected' => 'Ditolak', 'expired' => 'Kedaluwarsa',
            'terminal_timeout' => 'Belum ada respons akhir'][$status] ?? $status;
    }

    public static function operation(?string $name): string
    {
        return [
            'device.ping' => 'Validasi online', 'device.restart' => 'Mulai ulang perangkat',
            'measurement.start' => 'Pengukuran', 'measurement.cancel' => 'Batalkan pengukuran',
            'sensor.stream.start' => 'Pemantauan sensor', 'sensor.stream.stop' => 'Hentikan pemantauan',
            'device.snapshot.read' => 'Perbarui kondisi', 'sensor.read' => 'Baca sensor',
            'config.read' => 'Baca konfigurasi', 'config.update' => 'Ubah konfigurasi',
            'wifi.config.read' => 'Baca Wi-Fi', 'wifi.config.update' => 'Ubah Wi-Fi',
            'calibration.auto.start' => 'Kalibrasi otomatis', 'calibration.manual.apply' => 'Kalibrasi manual',
            'fault.reset' => 'Reset gangguan', 'firmware.update' => 'Pembaruan firmware',
        ][$name ?? ''] ?? ($name ? 'Operasi perangkat' : 'Tidak ada');
    }

    public static function state(?string $state): string
    {
        return [
            'idle' => 'Idle', 'unknown' => 'Belum diketahui', 'booting' => 'Memulai perangkat',
            'measurement_precheck' => 'Memeriksa kesiapan', 'measurement_sampling' => 'Mengukur',
            'measurement_finalizing' => 'Menyelesaikan pengukuran', 'error' => 'Gangguan aktif',
            'calibration_precheck' => 'Memeriksa kalibrasi', 'calibration_sampling' => 'Mengkalibrasi',
            'calibration_finalizing' => 'Menyimpan kalibrasi',
            'ota_downloading' => 'Mengunduh firmware', 'ota_verifying' => 'Memverifikasi firmware',
            'ota_precheck' => 'Menyiapkan pembaruan', 'restarting' => 'Memulai ulang',
        ][$state ?? ''] ?? ($state ? str_replace('_', ' ', $state) : 'Belum diketahui');
    }
}
