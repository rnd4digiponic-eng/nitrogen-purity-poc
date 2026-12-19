# Release Process

1. Bekukan requirement dan kontrak.
2. Jalankan contract, firmware, backend, integration, dan HIL test.
3. Review perubahan safety dan migration.
4. Naikkan `FIRMWARE_VERSION` bila firmware berubah.
5. Build production; simpan BIN, SHA-256, manifest, map/size report.
6. Buat release note berisi perubahan, risiko, konfigurasi, dan bukti test.
7. Tag commit dan upload artifact melalui dashboard firmware.
8. Canary satu device, observasi, lalu rollout bertahap.
9. Catat rollback criteria dan pemilik keputusan.

## Pengelolaan pustaka OTA

Lingkungan rilis hanya staging/production dan bersifat administratif. Permission OTA serta admission perangkat tetap berlaku sama untuk keduanya. Unggahan tersimpan sebagai draft; released mengizinkan pemilihan OTA, bukan sertifikasi kelulusan uji.

Setelah pengujian, pengelola dapat mempromosikan staging/released ke production/released dengan catatan. BIN/versi/hash/ID tetap; histori promosi dicatat. Promosi tidak mengirim OTA. Upload ulang artefak identik di lingkungan berbeda tetap menjadi record berbeda sesuai kunci unik existing. Konflik promosi dengan record production existing tidak digabung otomatis.

Arsip dapat dipulihkan ke draft dengan alasan; release ulang tetap diperlukan. Histori pemakaian tidak dihapus. Pengaturan role khusus dan akun penerima akses ditunda ke pekerjaan menu akun; superadmin tetap dapat mengakses seluruh aksi.
