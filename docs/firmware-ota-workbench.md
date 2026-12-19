# Firmware & OTA: keputusan dan status penerapan

Checkpoint 12 November 2026. Acuan normatif: [Role Project V2.4](role-project-v2.4.md), khususnya Bab 23 dan 29; proses pengujian/rilis mengikuti [release process](release-process.md). Dokumen ini membedakan source, preview, dan runtime operasional.

## Perilaku yang disepakati

- Upload baru menerima `staging` dan `production`. Ini kategori administrasi, bukan pembatas perangkat tujuan atau bukti firmware sudah lulus pengujian. `environment` dalam manifest tetap merupakan target build, bukan kategori rilis.
- Identitas backend tetap `project + version + environment + sha256`. BIN/manifest identik boleh diunggah pada lingkungan berbeda sebagai record baru. Versi yang sama dengan SHA berbeda juga tetap mengikuti aturan backend tersebut; UI menyertakan hash pendek untuk membedakan pilihan.
- Promosi hanya dari staging/released ke production/released. ID, versi, file dan SHA tetap. Catatan promosi wajib; audit menyimpan pelaku, waktu dan lingkungan sebelum/sesudah. Jika record production dengan identitas sama sudah ada, promosi ditolak, tanpa menggabungkan histori.
- Lingkungan saat deployment dibuat disimpan pada `firmware_deployments.release_environment`. Histori lama yang belum menyimpan konteks ini tetap null, bukan diturunkan dari label firmware saat ini. Record lingkungan local lama tidak dihapus atau dikonversi otomatis.
- Arsip dipulihkan ke draft dengan alasan, kemudian dirilis kembali. Hapus fisik hanya untuk draft yang belum dipakai. Arsip/hapus ditolak saat ada command queued/published/accepted/terminal_timeout terkait.
- Superadmin tetap menggunakan akses yang ada. Penamaan role khusus, pemberian akses akun, dan perubahan akses teknisi ditunda ke pekerjaan menu akun. Tidak ada perubahan assignment role dalam pekerjaan ini.

## Dashboard

Pustaka menyediakan upload BIN/manifest, versi dari manifest, catatan rilis, tooltip lingkungan/status, jumlah penggunaan, rincian, unduh sesuai permission, serta aksi lifecycle. Daftar dapat diperbarui tanpa membuang isian upload. Histori memiliki filter dan pagination. Pada HP, tabel menjadi susunan informasi per record.

Halaman perangkat menyediakan versi terakhir dilaporkan, pilihan firmware released, dan tinjauan yang membaca kembali kondisi dari API. Downgrade memerlukan persetujuan eksplisit. Endpoint deploy tetap melakukan validasi/admission saat benar-benar diminta. UI mempertahankan idempotency key saat hasil request belum diketahui; tidak mengirim retry OTA otomatis.

Progress unduhan tidak menjadi hasil akhir. Completed mengikuti respons terminal perangkat setelah boot; terminal_timeout berarti hasil belum diketahui. Pembaruan perangkat memakai mekanisme projection yang sudah ada tanpa polling tambahan. Penanda snapshot OTA dipisahkan dari penanda form pending agar panel tetap dapat menerima hasil baru. Format waktu dan tooltip mengikuti komponen dashboard bersama.

## Bukti dan batas pemeriksaan

Pemeriksaan Windows, PowerShell, dengan dependency Node dari lockfile:

- `npm test` dari `backend/`: 84 test JavaScript lulus, termasuk enam test feedback firmware.
- `npm run build` dari `backend/`: build Vite berhasil. Build pertama dibatasi sandbox saat esbuild membaca direktori induk; pengulangan dengan akses yang diperlukan berhasil.
- `npm test` dari `contracts/`: 51 schema dan OpenAPI valid.
- Chrome headless dengan fixture lokal memakai JS/CSS workbench aktual: 72 pemeriksaan lulus pada 1440/1024/390/320 px, tema terang/gelap. Cakupan: escaping metadata, dialog tanpa overflow, persetujuan downgrade, pending/hasil terminal, promosi, isian upload tetap ada, hover tooltip dan posisi tooltip. API dimock; ini bukan render Blade atau pengujian integrasi Laravel.

- Preview mandiri: 32 pemeriksaan Chrome headless lulus pada 1440/390 px, tema terang/gelap; promosi/histori, pemulihan draft, perlindungan file yang pernah dipakai, upload identik lintas lingkungan, penolakan duplikat, dan dialog tanpa overflow. Screenshot HP diperiksa. Seluruh aksi preview berada dalam memori browser.

WSL pulih pada 12 November setelah pengguna menghentikan proses WslService yang macet dan service berjalan kembali. Pengujian dilaksanakan di staging terpisah pada Ubuntu, PHP 8.4.26, dependency Composer sesuai lockfile runtime, SQLite in-memory, queue palsu, serta storage test:

- `php vendor/bin/phpunit --filter=FirmwareWorkbenchTest --display-warnings`: 11 test, 71 assertions lulus. Delapan test awal ditambah penolakan MIME yang salah, retry deployment idempotent, dan migration naik/turun yang menjaga histori lama tetap null.
- Regresi `DashboardPagesTest`, `DashboardProjectionTest`, `CommandWirePayloadTest`, `CommandTimeoutReconcilerTest`, `PublishCommandExpiryTest`, dan `ScopedPermissionTest`: 47 test, 538 assertions lulus.
- PHP lint pada source PHP yang disinkronkan dan `php artisan view:cache` di staging lulus.

Test pertama menemukan HTTP 500 pada audit upload karena objek UploadedFile ikut masuk JSON. Audit HTTP kini mencatat input tanpa objek file atau path temporer; redaksi secret tetap berlaku. Test memastikan upload berhasil dan field file tidak masuk audit. Validasi MIME BIN eksplisit `application/octet-stream` juga ditambahkan sesuai Bab 23.2; artefak BIN build yang tersedia diperiksa read-only dan cocok. Pemeriksaan SHA, ukuran, magic byte dan marker internal tetap dipertahankan.

Migration `2026_11_10_000001_capture_firmware_release_environment.php` telah diterapkan pada MySQL runtime lokal. Percobaan pertama terhenti sebelum migration karena MySQL belum menerima koneksi; setelah service siap, migration berhasil. Tidak menjalankan migration lain, seed, atau pengisian histori lama. Source terpilih (25 file) dan asset build (5 file) disinkronkan dengan backup di luar repository; hash source/runtime cocok. Cache Blade runtime dibersihkan; config dan route sebelumnya tidak dicache. Saat verifikasi sesudah sinkronisasi, tidak ada migration tertunda, pustaka/deployment OTA masih kosong, dan jumlah command tidak berubah.

Smoke runtime melalui HTTP kernel Laravel dengan autentikasi/sesi dalam memori lulus untuk halaman Firmware & OTA, delapan submenu perangkat (Pemantauan sampai Pembaruan firmware), serta projection panel OTA. Semua asset yang dirujuk manifest tersedia. Pemeriksaan memakai GET dan tidak menambah command; ini verifikasi render/backend dengan data runtime, bukan uji browser fisik atau MQTT/HIL.

## Tahap berikutnya

Preview dinyatakan sementara sesuai secara UI oleh pengguna. Tinjau kembali UI pada dashboard aktual, kemudian uji upload BIN/manifest, lifecycle pustaka, dan OTA perangkat dengan target yang ditetapkan. Upload firmware nyata, transfer OTA, reboot/rollback, serta concurrency MySQL belum diuji oleh pemeriksaan di atas. Pengujian jadwal pengukuran tetap ditunda. Dashboard, consumer, dan tunnel dijalankan pengguna.

Preview di [docs/previews](previews/README.md) hanya simulasi dalam memori. Promosi dan pemulihannya membantu review UX, bukan bukti server telah memproses perubahan.
