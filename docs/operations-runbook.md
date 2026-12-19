# Operations Runbook

## Device offline

1. Periksa retained `device.connection` dan `last_seen_at`.
2. Periksa Wi-Fi profile aktif/RSSI melalui snapshot saat device kembali online.
3. Jangan mem-publish command retained.
4. POS tetap membaca last stable measurement dari database dan menandai stale.

## Pressure trip

1. Jangan mereset fault sebelum memeriksa regulator, restrictor, tubing, relief, dan valve.
2. Pastikan valve commanded closed.
3. Tunggu pressure valid `<= clear_mbar` terus selama `clear_duration_ms`.
4. Refresh safety on-demand, lalu lakukan `fault.reset` dengan reason audit.
5. Jangan melanjutkan produksi jika penyebab mekanis belum ditemukan.

## Outbox penuh

Firmware menutup admission operasi mutating baru, mempertahankan terminal/safety, dan membuang hanya noncritical. Pulihkan broker/storage; jangan menghapus record terminal secara manual.

## OTA gagal

Periksa terminal error, deployment record, checksum, ukuran slot, TLS, dan rollback status. Download 100% bukan tanda sukses; tunggu post-boot terminal.
