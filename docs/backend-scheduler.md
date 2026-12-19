# Scheduler WSL dan pengujian timeout

Scheduler, publisher queue, dan MQTT consumer adalah proses terpisah. Dokumen ini menargetkan checkout `~/projects/nitrogen-purity/backend` di Ubuntu WSL, dengan MySQL dan Redis operasional. Perintah di bawah memakai Bash, bukan PowerShell.

## Layanan otomatis

Template: [nitropurity-scheduler.service](../infra/systemd/nitropurity-scheduler.service). Layanan menjalankan `php artisan schedule:work`, pulih otomatis jika proses keluar, dan mengikuti systemd pengguna. Jangan menjalankan scheduler manual atau cron Laravel kedua pada instalasi yang sama.

Sebelum pemasangan pertama, periksa jadwal enabled yang `next_run_at`-nya sudah lewat. Dispatcher saat ini berangkat dari tanggal jatuh tempo tersimpan, sehingga aktivasi setelah downtime panjang dapat mengejar kejadian lama. Pemajuan jadwal pada pemulihan 2 November adalah tindakan satu kali yang diaudit, bukan perubahan kebijakan catch-up produk.

Pemasangan dari root repository WSL, setelah audit jadwal:

```bash
mkdir -p ~/.config/systemd/user
cp infra/systemd/nitropurity-scheduler.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now nitropurity-scheduler.service
```

`loginctl enable-linger "$USER"` memungkinkan layanan pengguna tetap berjalan tanpa terminal login selama WSL hidup. Ini tidak menyalakan komputer atau distro WSL yang sedang mati. Setelah downtime panjang, periksa jadwal tertunda sebelum menghidupkan kembali lingkungan operasional; kebijakan melewati atau mengejar jadwal perlu ditetapkan tersendiri.

```bash
systemctl --user status nitropurity-scheduler.service
systemctl --user restart nitropurity-scheduler.service
systemctl --user stop nitropurity-scheduler.service
```

Stop sengaja tidak memicu restart otomatis. Tidak diperlukan restart queue publisher untuk perubahan scheduler ini.

## Tugas dan kesehatan

- Setiap menit: rekonsiliasi expiry command, kemudian dispatch jadwal pengukuran.
- Setiap hari: hapus catatan `failed_jobs` lebih tua dari 168 jam, mengikuti tugas existing. Ini tidak menghapus histori command/pengukuran.
- Setiap jam: hapus token unduhan firmware kedaluwarsa, mengikuti tugas existing.

```bash
cd ~/projects/nitrogen-purity/backend
php artisan scheduler:health
php artisan schedule:list
```

`scheduler:health` hanya membaca cache dan mengembalikan exit 0 untuk `healthy`, exit 1 untuk `degraded`/`unavailable`. Heartbeat dan hasil dua tugas per menit harus segar (maksimal 180 detik). Hasil tugas dicatat dari exit sukses/gagal pemanggilan oleh scheduler, bukan hanya keberadaan proses. Setelah start, tunggu batas menit berikutnya.

Halaman **Alarm & pemantauan** dan API existing `/api/v1/system/health` menampilkan informasi sama. Field tambahan API `scheduler` memuat `status`, `last_tick_at`, `stale_after_seconds`, serta `tasks` dengan `status` dan `finished_at`. Pembatasan akses existing tetap berlaku. Pemantauan ini tidak membuktikan consumer/publisher sehat, tugas housekeeping sukses, atau seluruh pengukuran berhasil. Dispatcher dapat menyelesaikan pemeriksaan dengan sukses sambil mencatat run individual sebagai `failed`.

Untuk diagnosis lokal, gunakan `journalctl --user -u nitropurity-scheduler.service -n 30`. Jangan menyalin log operasional mentah ke repository atau laporan publik.

## Uji pengguna: ping saat offline

1. Pastikan `scheduler:health` menunjukkan `healthy` dan publisher queue berjalan.
2. Dengan perangkat offline, tekan **Validasi online** satu kali.
3. Ping memiliki acceptance window 15 detik. Rekonsiliasi berjalan per menit: status biasanya menjadi `expired` dalam hingga sekitar 75 detik sejak permintaan; beri hingga sekitar 90 detik termasuk pembaruan dashboard.
4. Periksa detail teknis: `expired` / `COMMAND_EXPIRED`, tanpa hasil sukses perangkat yang dibuat-buat. Tombol kembali dapat digunakan. Refresh halaman tidak boleh menghidupkan kembali spinner command lama.
5. Jika tetap pending, periksa heartbeat, kedua hasil tugas, dan status layanan. Jangan mengulang command berkali-kali untuk menutupi kegagalan scheduler.

`expired` berarti tidak ada acceptance/terminal yang teramati dalam jendela penerimaan. Respons perangkat sah yang terlambat tetap boleh merekonsiliasi status menurut V2.4. Command yang sudah accepted menggunakan timeout operasi + grace, bukan expiry penerimaan.

## Uji pengguna: jadwal pengukuran

1. Pastikan consumer MQTT, publisher, scheduler, dan perangkat online; perangkat idle serta sudah terpasang pada owner/outlet.
2. Buat atau ubah jadwal uji melalui dashboard dengan zona waktu Asia/Jakarta dan waktu beberapa menit ke depan. Periksa `next_run_at`, opsi measurement, serta jadwal lain agar tidak berbenturan.
3. Pada waktu jatuh tempo, periksa satu schedule run dan satu command `measurement.start` dengan `trigger=schedule`. Status run `created` berarti command dibuat; keberhasilan pengukuran tetap mengikuti terminal response perangkat.
4. Periksa Riwayat aktivitas dan hasil pengukuran. Akhiri uji dengan menonaktifkan/menghapus jadwal uji agar tidak berulang esok hari.
5. Uji offline terpisah: run dicatat gagal dan tidak menerbitkan measurement baru ketika admission menolak perangkat offline. Lihat histori run, bukan hanya indikator scheduler.

## Pengujian otomatis terisolasi

Jalankan dari `backend/` dengan konfigurasi PHPUnit SQLite in-memory, cache array dan queue fake pada test penjadwalan/offline. Jangan arahkan test ke database operasional.

```bash
php artisan test --compact --filter='SchedulerHealthTest|MonitoringHealthTest|CommandTimeoutReconcilerTest|ScheduleDispatchTest'
```

Test memeriksa expiry ping tanpa respons, tidak membuat hasil terminal palsu, batas acceptance versus operasi, heartbeat hilang/stale/gagal/pulih, akses health, timezone jadwal, dedup run, perangkat offline, serta jadwal disabled/belum jatuh tempo. Ini tidak menggantikan pengujian perangkat fisik oleh pengguna.

## Hasil penerapan 2 November 2026

- Source dan unit diterapkan ke checkout WSL dengan backup di luar repository. Empat command lama direkonsiliasi menjadi `expired / COMMAND_EXPIRED`; tidak diterbitkan ulang.
- Satu jadwal existing tetap enabled, cron `16 12 * * *`, Asia/Jakarta. `next_run_at` dimajukan dari 10 Oktober ke **3 November 2026 12:16 WIB**; before/after dicatat dalam audit. Tidak mengubah opsi pengukuran atau hasil lama. Jadwal uji baru dapat dibuat pengguna beberapa menit ke depan.
- Layanan enabled/active dan linger aktif. Penghentian mendadak proses utama diuji saat tidak ada child task berjalan: systemd memulihkan proses dengan PID baru, lalu heartbeat dan kedua tugas kembali sukses. Tidak menjalankan consumer MQTT kedua atau merestart publisher.
- `scheduler:health` menunjukkan healthy; API health dan halaman monitoring mengembalikan 200 pada pemeriksaan HTTP kernel. Tidak ada schedule run/command pengukuran baru selama aktivasi.
- 156 test backend / 1.854 assertions serta empat test JavaScript kontrol perangkat lulus. Validasi unit systemd dan sintaks PHP lulus. Pengujian fisik offline dan pengukuran terjadwal masih akan dilakukan pengguna.

Untuk membatalkan aktivasi layanan, gunakan `systemctl --user disable --now nitropurity-scheduler.service`. Backup source dapat dipakai untuk pemulihan setelah meninjau perubahan berikutnya. Jangan mengembalikan status command expired atau tanggal jadwal Oktober secara otomatis; keduanya harus ditinjau terhadap respons perangkat serta jadwal saat pemulihan. Linger adalah pengaturan pengguna bersama dengan worker publisher, sehingga jangan mematikannya tanpa memeriksa layanan pengguna lain.
