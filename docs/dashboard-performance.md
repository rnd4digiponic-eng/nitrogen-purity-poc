# Optimasi pembacaan dashboard

Status validasi: 2 November 2026. Cakupan ini mempertahankan UI/UX Pemantauan sampai Alarm & keselamatan yang dinyatakan lulus sementara oleh pengguna. Acuan produk tetap [Role Project V2.4](role-project-v2.4.md).

## Perubahan

- Controller membaca data dan merender fragmen submenu aktif. Konfigurasi lengkap tidak lagi ikut dikirim pada pembaruan submenu lain. Dependensi perhitungan N2, defaults pengukuran, sumber tekanan/valve, dan timestamp tetap dipertahankan.
- Izin dan scope dihitung sekali per request pembacaan. Tidak ada cache lintas request/user. Pencabutan izin berlaku pada request berikutnya; jalur mutasi dan worker tetap memakai pemeriksaan langsung.
- Browser menggunakan pembacaan SSE terbatas (`once=1`, `device_id`, `after`) untuk memeriksa perubahan perangkat yang sedang dibuka. Revisi juga memperhitungkan perubahan server, termasuk command queued/expired tanpa event MQTT. Endpoint SSE lama tetap tersedia.
- Panel dimuat saat berubah, saat command lokal masih pending, saat halaman kembali aktif, atau saat rekonsiliasi 15 detik. Pemeriksaan berjalan serial dengan jeda 2 detik setelah request selesai; tab tersembunyi berhenti. Kegagalan memakai backoff sampai sekitar 30 detik dengan jitter, bukan request bertumpuk.
- Cursor ditangkap sebelum membaca proyeksi. Revisi baru diakui setelah pembaruan berhasil. Request memiliki timeout; respons login/malformed tidak dianggap tersinkron.
- Tiga indeks tambahan menyaring pesan per perangkat/boot/nama dan daftar command per perangkat/nama/waktu. Tidak mengubah pemilihan berdasarkan uptime dan urutan pesan.

Tidak ada penghapusan histori, perubahan kontrak command MQTT, polling perangkat otomatis, perubahan lifecycle command, atau refactor tampilan. Batas realtime menjadi 120 request/menit per pengguna agar sesuai pembacaan singkat; banyak tab milik satu pengguna tetap berbagi batas tersebut.

## Perbandingan query dan payload

Fixture SQLite terisolasi: 100 perangkat, 100 outlet, 100.000 pesan sensor sintetis. Pengukuran berikut memakai pengguna superadmin dan endpoint fragmen; ukuran merupakan JSON sebelum kompresi, bukan seluruh halaman atau total trafik jaringan.

| Submenu | Query sebelum → sesudah | Byte sebelum → sesudah |
|---|---:|---:|
| Pemantauan | 41 → 21 | 29.681 → 8.029 |
| Pengukuran | 36 → 19 | 30.509 → 8.857 |
| Riwayat aktivitas | 42 → 14 | 31.620 → 3.604 |
| Konfigurasi | 35 → 11 | 28.514 → 22.148 |
| Wi-Fi | 35 → 9 | 28.514 → 485 |
| Kalibrasi | 38 → 19 | 30.956 → 2.927 |
| Alarm & keselamatan | 38 → 19 | 25.847 → 4.195 |

Payload Pemantauan berkurang 72,9%; Alarm & keselamatan 83,8%. Pemeriksaan idle pada fixture HTTP hanya mengirim body SSE 136 byte. Angka ini tidak mencakup header, TLS, respons ketika ada event, maupun rekonsiliasi panel berkala.

## Uji HTTP serentak

WSL PHP 8.4 CLI server dengan delapan worker tambahan, localhost, SQLite fixture read-only. Sebanyak 100 akun sintetis memiliki scope perangkat masing-masing. Tiga burst per skenario 10/50/100 klien, total 1.440 request valid dan nol error. Sumber sebelum/sesudah memakai database fixture sama; tiga indeks baru hanya ada pada varian sesudah. Autentikasi fixture memakai guard Laravel tanpa login password berulang; antrean dipalsukan. Tidak ada publikasi MQTT.

| Klien serentak | p95 panel sebelum | p95 panel sesudah | p95 pemeriksaan idle sesudah |
|---:|---:|---:|---:|
| 10 | 3.848 ms | 1.705 ms | 327 ms |
| 50 | 16.818 ms | 7.206 ms | 1.454 ms |
| 100 | 29.091 ms | 5.863 ms | 4.830 ms |

Ini eksperimen burst pendek, bukan soak test atau bukti SLA produksi. Waktu respons dipengaruhi warm-up dan beban host; hasil 100 klien tidak selalu lebih lambat daripada 50, sehingga jangan mengekstrapolasi kapasitas linear. P95 panel 100 klien masih dalam hitungan detik. Pengujian tidak memakai Nginx/PHP-FPM/MySQL/Redis/MQTT produksi, tidak mengukur konsumsi CPU/RAM secara representatif, dan tidak menggantikan gate 100–500 perangkat pada test plan.

## Bukti regresi dan indeks

- Backend Unit/Feature/Contract: 148 test, 1.790 assertions lulus pada SQLite in-memory. Cakupan termasuk owner/device scope, pencabutan izin, panel per submenu, lifecycle, data/provenance dan redaksi yang sudah ada.
- JavaScript: 74 test lulus; build Vite lulus.
- Kontrak: 51 schema dan OpenAPI valid melalui `npm test` dari `contracts/` (PowerShell/Node lokal).
- Chrome headless/API mock: 64 pemeriksaan lulus. Lebar 1440/1024/820/390/360/320 px, tema terang/gelap, stepper/validasi, kotak horizontal, idle, gagal-refresh/pulih, jeda/resume, dan command pending. Screenshot desktop/mobile ditinjau. Ini bukan pengujian HP fisik atau HIL.
- MySQL 8.0: DDL indeks diuji pada salinan tabel sementara, tanpa mengubah baris operasional. EXPLAIN memilih `device_messages_dashboard_read` untuk filter pembacaan dan `device_commands_dashboard_recent` untuk command terbaru. Pengurutan JSON uptime masih memakai filesort; indeks belum menghilangkan seluruh biaya histori yang membesar.
- Diff diperiksa terhadap source WSL agar perubahan lama pengguna tidak tertimpa. Tidak ada staging Git, commit, atau push.

## Penerapan dan pemulihan

Penerapan lokal WSL selesai pada 2 November 2026: 19 file source/dokumentasi diselaraskan dan asset teruji diterapkan, dengan backup di luar repository. Migration khusus berhasil menambahkan ketiga indeks; pemeriksaan keberadaan indeks lulus. Smoke melalui HTTP kernel memakai transaksi MySQL read-only berhasil pada tujuh submenu dan finite SSE, tanpa job dipublikasikan. Build ulang identik dengan bundle yang diuji browser; tiga test endpoint (79 assertions) juga lulus pada staging baru.

Source terpilih dan asset perlu diselaraskan sebagai satu versi untuk deployment berikutnya. Migration khusus: `backend/database/migrations/2026_10_31_000001_index_dashboard_reads.php`; jangan menjalankan seluruh migration pending atau `migrate:fresh` pada database operasional. Pengujian dan fixture selalu memakai database terpisah.

Jika perlu memulihkan aplikasi, kembalikan source/manifest asset pasangan sebelumnya dari backup. Indeks bersifat tambahan dan kompatibel dengan source lama, sehingga tidak perlu langsung dihapus. Bila harus menghapus indeks, gunakan rollback migration khusus tersebut setelah memastikan batch/target; jangan rollback migration lain. Tidak perlu menghapus data atau merestart worker MQTT untuk perubahan jalur baca ini. Tab yang sudah terbuka perlu memuat ulang agar memakai bundle baru.

## Batas pekerjaan lanjutan

Sebelum menyatakan siap 100 outlet: lakukan soak test pada spesifikasi deployment yang dituju, dengan kombinasi dashboard idle/stream/pengukuran, lalu ukur p95/p99, CPU/RAM, koneksi database, queue lag dan latensi command. Pertumbuhan tabel pesan, realtime, serta sampel tetap perlu dipantau. Kebijakan retensi/arsip belum disepakati dan tidak diterapkan. Indeks menambah biaya penyimpanan dan penulisan, sehingga throughput ingest juga perlu diuji pada deployment sasaran.

Rekonsiliasi 15 detik menutup perubahan yang tidak masuk revisi/event; misalnya metadata histori lama di luar 20 command terbaru. Command aktif diperiksa terpisah. Penambahan cache lintas request atau pemindahan transport realtime memerlukan uji invalidasi dan isolasi tenant tersendiri.
