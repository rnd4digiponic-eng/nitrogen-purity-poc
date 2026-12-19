<?php

namespace App\Support;

use App\Domain\Firmware\FirmwareDeployment;

final class FirmwarePresentation
{
    public static function status(FirmwareDeployment $deployment): string
    {
        $command = $deployment->command;
        if ($command && in_array($command->status, ['completed', 'failed', 'rejected', 'expired', 'terminal_timeout', 'publish_failed'], true)) return $command->status;
        if (in_array($deployment->status, ['downloading', 'downloaded'], true)) return $deployment->status;
        return $command?->status ?? $deployment->status;
    }

    public static function label(string $status): string
    {
        return match ($status) {
            'created', 'queued' => 'Menunggu pengiriman', 'published' => 'Menunggu perangkat',
            'accepted' => 'Pembaruan diterima', 'downloading' => 'Mengunduh firmware',
            'downloaded' => 'Menunggu hasil setelah restart', 'completed' => 'Pembaruan berhasil',
            'rejected' => 'Pembaruan ditolak', 'expired' => 'Tidak ada respons hingga batas waktu',
            'terminal_timeout' => 'Hasil akhir belum diterima', 'publish_failed' => 'Pengiriman gagal',
            'failed' => 'Pembaruan gagal', default => 'Status belum diketahui',
        };
    }

    public static function kind(string $status): string
    {
        return match ($status) {'completed' => 'ok', 'failed', 'rejected', 'publish_failed' => 'bad', 'expired', 'terminal_timeout' => 'warn', default => ''};
    }

    public static function explanation(FirmwareDeployment $deployment): string
    {
        $code = $deployment->command?->error_code ?? $deployment->error_code;
        $known = [
            'OTA_SHA256_MISMATCH' => 'Checksum unduhan tidak cocok. Versi baru belum diaktifkan.',
            'OTA_ROLLED_BACK' => 'Perangkat kembali ke firmware sebelumnya setelah pembaruan bermasalah.',
            'OTA_DEVICE_BUSY' => 'Perangkat sedang menjalankan operasi lain.',
            'OTA_INSUFFICIENT_MEMORY' => 'Memori perangkat belum mencukupi untuk pembaruan.',
            'OTA_BOOT_VALIDATION_FAILED' => 'Pemeriksaan firmware setelah boot tidak berhasil.',
            'OTA_TLS_VERIFY_FAILED' => 'Perangkat tidak dapat memverifikasi koneksi unduhan.',
        ];
        if (isset($known[$code])) return $known[$code];
        return match (self::status($deployment)) {
            'completed' => 'Perangkat mengonfirmasi pembaruan berhasil setelah menyala kembali.',
            'downloaded' => 'Unduhan terverifikasi. Menunggu hasil akhir setelah perangkat menyala kembali.',
            'terminal_timeout' => 'Batas tunggu terlewati. Hasil akhir belum diketahui; respons terlambat masih dapat memperbarui hasil.',
            'expired' => 'Tidak ada respons penerimaan hingga batas waktu.',
            'publish_failed' => 'Permintaan belum berhasil dikirim ke perangkat.',
            'failed', 'rejected' => 'Perangkat melaporkan pembaruan tidak berhasil. Periksa kode pada rincian.',
            default => 'Hasil akhir mengikuti respons perangkat. Unduhan 100% belum berarti pembaruan berhasil.',
        };
    }
}
