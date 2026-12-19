# Status proyek Nitrogen Purity V1

Tanggal pencatatan: 30 September 2026.
Pembaruan terakhir: 12 November 2026 (Asia/Jakarta).

Dokumen ini mencatat kondisi aktual dan sumber klaimnya. Dokumen ini bukan spesifikasi produk, tidak mengubah aturan [Role Project V2.4](docs/role-project-v2.4.md), dan tidak menyatakan seluruh acceptance criteria atau production gate telah lulus.

## Checkpoint 12 November 2026: Firmware & OTA, backend dan runtime

WSL kembali dapat dipakai. Pengujian staging terpisah dengan PHP 8.4.26 dan SQLite in-memory: 11 test OTA (71 assertions) serta 47 regresi dashboard/command/permission (538 assertions) lulus. PHP lint dan kompilasi Blade lulus. Diperbaiki kegagalan audit multipart upload yang menyertakan objek file; ditambahkan validasi MIME BIN sesuai Bab 23.2 setelah pemeriksaan MIME artefak build yang tersedia.

Migration snapshot lingkungan deployment berhasil diterapkan pada MySQL lokal setelah MySQL siap menerima koneksi. Sebanyak 25 file source dan lima file build diselaraskan ke runtime dengan backup di luar repository dan verifikasi hash. Histori lama tidak diisi ulang. Tidak mengirim command perangkat atau upload firmware nyata; pengujian OTA/HIL dan concurrency MySQL tetap terpisah. Preview telah dinyatakan sementara sesuai secara UI oleh pengguna. Rincian bukti di [firmware-ota-workbench](docs/firmware-ota-workbench.md).

## Catatan historis 11 November 2026: Firmware & OTA, runtime tertahan

Revisi source dashboard/API OTA telah dikerjakan sesuai keputusan pengguna: hanya staging/production untuk upload baru, lingkungan sebagai administrasi, promosi ber-audit tanpa upload ulang, pemulihan archived ke draft, dan identitas komposit firmware tetap. Role/akun ditunda; superadmin tetap memakai akses existing. Tambahan migration menyimpan lingkungan saat deployment diminta tanpa mengarang histori lama. Preview terpisah ikut diselaraskan.

Windows: 84 test JavaScript lulus; build Vite berhasil; 51 schema/OpenAPI valid; 72 pemeriksaan Chrome headless atas fixture JS/CSS workbench lulus pada desktop/HP, tema terang/gelap. API browser dimock, bukan render/integrasi Laravel. Delapan test feature backend telah ditulis tetapi belum dijalankan. WSL gagal dengan `Wsl/CO_E_SERVER_EXEC_FAILURE`, juga dikonfirmasi pengguna. Migration, sinkronisasi runtime WSL, upload firmware nyata dan OTA perangkat belum dijalankan. Pekerjaan ini belum dinyatakan lulus fungsional backend atau HIL.

Keputusan, batas bukti, dan urutan melanjutkan tersedia di [firmware-ota-workbench](docs/firmware-ota-workbench.md). Pekerjaan jadwal pengukuran tetap ditunda.

## Acuan dan posisi pekerjaan

### Feedback Validasi online - 3 November 2026

Footer ping membedakan antrean, pengiriman, konteks offline saat permintaan dimulai, respons yang belum diterima, expiry tanpa bukti pengiriman, kegagalan pengiriman, serta hasil perangkat. Batas tunggu informasi memakai `expires_at` existing dan acuan waktu server dengan elapsed monotonic di browser. Setelah batas tersebut lewat, pesan dapat menjadi "Belum ada respons perangkat" tanpa menetapkan status command sendiri atau mengubah badge koneksi. Loading/pencegahan klik berulang tetap mengikuti command pending. Hasil ping selesai tidak berubah karena badge online/offline berganti; terminal perangkat terlambat masih dapat memperbarui hasil backend expired. Pembaruan lama tidak boleh menurunkan hasil yang sudah lebih lanjut.

API command menambahkan metadata waktu server; projection kontrol menambahkan expiry/published timestamp dan waktu server untuk reload/pemulihan. Tidak menambah polling, publish MQTT otomatis, atau tugas scheduler. Histori jadwal/UI pengukuran terjadwal ditahan atas instruksi pengguna; OTA belum dimulai dan memerlukan review Role Project serta rencana pengujian tersendiri.

Validasi agen: 78 test JavaScript lulus; 14 test backend terkait kontrol, projection, dan timeout / 199 assertions lulus di SQLite in-memory; build Vite dan 51 schema/OpenAPI lulus. Sebanyak 33 pemeriksaan Chrome headless memakai fixture komponen lokal lulus pada lebar 1440/390/320 px, tema terang/gelap: pesan, deadline, spinner, tombol, gangguan pemeriksaan/pemulihan, terminal terlambat, stale update, reload, detail teknis, serta overflow. Screenshot HP diperiksa. Ini bukan pengujian jaringan/perangkat fisik. Source/asset telah diselaraskan ke WSL dengan backup. Smoke read-only melalui HTTP kernel untuk halaman Pemantauan, projection panel, dan status command mengembalikan 200 dengan metadata waktu tersedia; login dan tiga asset runtime juga HTTP 200. Tidak mengirim command ke perangkat, mengubah jadwal, atau memulai OTA.

### Pemulihan scheduler WSL dan command timeout - 2 November 2026

Inspeksi runtime mengonfirmasi publisher aktif tetapi scheduler Laravel belum berjalan. Empat command `published` telah melewati acceptance window tanpa response; termasuk ping 31 Oktober. Masalah ini mendahului penerapan optimasi dashboard. Reconciler existing dijalankan setelah backup: keempatnya menjadi `expired / COMMAND_EXPIRED`, tanpa publish ulang atau terminal response buatan. Satu jadwal harian 12:16 Asia/Jakarta yang masih menunjuk 10 Oktober dimajukan satu kali ke 3 November 2026 12:16 WIB sesuai cron existing, dengan audit before/after. Tidak dibuat schedule run atau command pengukuran saat aktivasi.

Layanan pengguna `nitropurity-scheduler.service` kini enabled/active pada WSL operasional dan linger diaktifkan; proses pulih otomatis setelah uji penghentian mendadak. Ini berlaku selama distro WSL hidup, bukan menyalakan WSL/komputer yang mati. Heartbeat serta hasil exit dua tugas per menit tersedia di API health, halaman Alarm & pemantauan, dan CLI `scheduler:health`; heartbeat saja tidak dianggap bukti sukses tugas. Hasil hilang/stale lebih dari 180 detik atau exit gagal menurunkan status kesehatan. Housekeeping existing tetap mengikuti jadwal harian/jamnya.

Validasi agen: 156 test Unit/Feature/Contract (1.854 assertions) lulus di SQLite in-memory; empat test JavaScript kontrol perangkat lulus; unit systemd dan sintaks PHP lulus. Skenario mencakup ping offline/expiry, tidak ada hasil terminal palsu, batas accepted versus unaccepted, dedup/timezone penjadwalan, perangkat offline, disabled/future schedules, health gagal/stale/pulih, dan akses endpoint. API health serta halaman monitoring operasional merespons 200 melalui HTTP kernel; siklus scheduler nyata sebelum/sesudah pemulihan proses teramati sukses. Ini belum uji pengukuran fisik terjadwal atau ping offline perangkat oleh pengguna. [Panduan scheduler dan pengujian](docs/backend-scheduler.md) memuat langkah berikutnya serta batas kebijakan catch-up setelah downtime panjang.

### Optimasi jalur baca dashboard - 2 November 2026

UI/UX dan fungsi Pemantauan sampai Alarm & keselamatan dinyatakan lulus sementara oleh pengguna. Optimasi mempertahankan tampilan tersebut: data/panel hanya untuk submenu aktif, izin/scope dicache sepanjang satu request baca, pemeriksaan perubahan SSE singkat per perangkat, rekonsiliasi 15 detik, serta backoff kegagalan. Command lokal pending tetap diperbarui cepat. Tiga indeks tambahan membantu pembacaan pesan/command tanpa mengubah provenance atau urutan uptime. Tidak menerapkan retensi/penghapusan data.

Validasi agen: 148 test backend (1.790 assertions), 74 test JavaScript, build Vite, 51 schema/OpenAPI, dan 64 pemeriksaan browser fixture lulus. Fixture 100 perangkat/100.000 pesan menunjukkan payload Pemantauan turun 72,9% dan Alarm & keselamatan 83,8%. Uji HTTP burst 10/50/100 klien menyelesaikan 1.440 request tanpa error, tetapi latency masih dalam hitungan detik pada beban tinggi; ini belum gate kapasitas produksi. Indeks divalidasi melalui tabel sementara MySQL/EXPLAIN. Metodologi, keterbatasan, dan pemulihan dicatat pada [laporan optimasi dashboard](docs/dashboard-performance.md). Source/asset WSL telah diselaraskan dengan backup dan migration tiga indeks telah diterapkan. Smoke read-only tujuh submenu/finite SSE berhasil; tidak menjalankan command perangkat atau merestart worker MQTT.

### Kontrol sentuh dan susunan metrik HP - 29 Oktober 2026

Maksimal sampel menggunakan stepper bersama dan validasi inline bilangan bulat 1–600, tanpa petunjuk rentang permanen atau popup validasi native. Jarak label/input pengukuran diperbaiki pada pembungkus stepper. Tautan cepat riwayat diberi font tebal/latar lembut dan Reset filter menjadi tombol sekunder. Tiga kotak kalibrasi serta dua kotak keselamatan tetap horizontal pada HP dengan ukuran teks/padding adaptif; menggantikan susunan vertikal layar sempit pada perubahan sebelumnya. Data, ketelitian angka, dan kontrak command tidak berubah.

Validasi: 70 test JavaScript, build Vite, 44 test regresi PHP (594 assertions), serta fixture Blade (1 test/11 assertions) lulus. Fixture unit handler disesuaikan ke nama validator bersama setelah dua test awal gagal karena masih merujuk nama lama. Sebanyak 58 pemeriksaan Chrome headless/API mock lulus pada 1440/1024/820/390/360/320 px, tema terang/gelap dan pointer sentuh: kotak sejajar, angka utuh, target stepper 44 px, batas/input tidak valid, pemulihan error, submit valid, jarak field, serta tombol riwayat/reset. Screenshot ditinjau. Source terpilih dan asset WSL diselaraskan dengan backup. Tidak mengirim command ke perangkat; ini bukan pengujian HP fisik atau HIL.

### Label Tekanan chamber dan kotak pembacaan - 29 Oktober 2026

Label pembacaan `pressure_mbar` menjadi Tekanan chamber pada sensor, keselamatan, hasil/rincian pengukuran, serta tabel riwayat perangkat dan global. Judul kelompok pada Alarm & keselamatan menjadi Konfigurasi keselamatan tekanan. Tiga nilai Kondisi kalibrasi dan dua nilai Kondisi perangkat pada keselamatan memakai kotak dengan background, border, radius, serta padding bersama seperti N2/O2. Angka memakai aksen yang konsisten; kotak disusun vertikal pada layar sempit. Field data, satuan absolute, perhitungan, batas konfigurasi, dan command tidak diubah.

Build Vite, 51 test regresi PHP (638 assertions), dan fixture Blade (1 test/11 assertions) lulus. Sebanyak 51 pemeriksaan Chrome headless/API mock lulus pada 1440/1024/820/390/320 px dalam tema terang/gelap: label, jumlah kotak, kesamaan style dengan kotak N2/O2, serta seluruh teks/angka muat tanpa overflow. Screenshot desktop/mobile ditinjau. Source dan asset WSL diselaraskan dengan backup; tidak mengirim command perangkat, bukan HIL.

### Koreksi tooltip Tingkat dari screenshot pengguna - 29 Oktober 2026

Tooltip Tingkat pada Alarm terakhir/Riwayat alarm mewarisi `white-space: nowrap` dari header tabel sehingga teks keluar dari kotak. CSS tooltip kini membungkus teks; header tabel alarm disejajarkan secara vertikal, termasuk ketika target sentuh Tingkat memakai tinggi 44 px. Koreksi dibatasi pada tabel alarm. Build Vite dan render fixture Blade (1 test/7 assertions) lulus; 32 pemeriksaan Chrome headless/API mock lulus pada kedua submenu di 1440/390/320 px dengan pointer mouse/sentuh, hover/tap/keyboard, batas seluruh teks tooltip, dan alignment teks header. Screenshot diperiksa; source CSS dan asset WSL diperbarui dengan backup. Tidak mengirim command perangkat. Pemeriksaan sebelumnya hanya memastikan kotak tooltip berada dalam viewport, belum memastikan teks di dalamnya tidak meluap.

### Penyempurnaan kontrol perangkat dan kondisi keselamatan - 29 Oktober 2026

Rancangan yang disetujui diterapkan: tombol Validasi online dan Mulai ulang perangkat bergaya sekunder tanpa ikon saat diam, spinner standar selama menunggu, satu footer hasil dengan identitas aksi, dan Detail teknis melalui dialog. Hasil historis selesai tidak dipulihkan sebagai pemberitahuan; command pending tetap dipulihkan untuk menjaga penguncian. Kegagalan lokal tidak ditimpa hasil lama pada refresh. Riwayat perintah dan lima aktivitas terbaru tetap dipertahankan.

Alarm & keselamatan memakai satu card Kondisi keselamatan dengan area gangguan, kelompok Kondisi perangkat, serta Konfigurasi tekanan. Detail sensor terpisah dari parameter konfigurasi; layout dua kolom desktop beralih menjadi susunan vertikal di layar kecil. Hasil reset sesi berjalan berada dekat gangguan. Waktu snapshot ditampilkan sekali; event gangguan atau sumber valve lain diberi waktu penerimaan lokal. Event yang sama untuk alarm dan valve memakai satu label waktu bersama. Kesamaan sumber ditentukan oleh record pesan, bukan kesamaan detik. Tingkat alarm memakai warning/error/critical dengan tooltip pada header Tingkat.

Penjelasan tekanan menyebut acuan vakum untuk absolute dan atmosfer lokal untuk gauge. Ilustrasi psi gauge memakai asumsi atmosfer standar 1013.25 mbar secara eksplisit, bukan hasil ukur gauge lokal. Nilai tidak tersedia/tidak valid tidak menghasilkan ilustrasi. Tidak mengubah batas proteksi, admission command, firmware, atau perilaku N2 yang telah disepakati.

Validasi agen: 66 test PHP unik diperiksa bertahap pada WSL PHP 8.4 dengan SQLite in-memory dan queue palsu (58 regresi serta 8 test keselamatan; pengujian keselamatan terakhir 90 assertions). Ekspektasi pembulatan pada satu test konversi dikoreksi dari 1.99 menjadi 1.98 sebelum lulus. Sebanyak 69 test JavaScript, build Vite, fixture Blade (1 test/5 assertions), dan 36 pemeriksaan Chrome headless/API mock lulus. Pemeriksaan UI mencakup hasil historis/pending, kegagalan lokal, dialog/fokus, kelayakan reset, timestamp, tooltip, reduced motion, serta layout 1440/1024/390/320 px. Screenshot desktop, mobile, tema terang/gelap, dan detail terbuka ditinjau. Source Windows–WSL diselaraskan dengan backup. Tidak mengirim command ke perangkat atau broker, menjalankan migration, maupun restart worker; bukan bukti HIL.

### Alarm, keselamatan, dan kontrol perangkat - 28 Oktober 2026

Pemantauan menambahkan card Kontrol perangkat di bawah Pantau sensor langsung: Validasi online (`device.ping`) dan Mulai ulang perangkat (`device.restart`). Ping dapat diminta ketika status tersimpan offline; restart memakai alasan dan tinjauan, diizinkan pada idle/error tanpa operasi lain. Respons accepted belum dinyatakan berhasil; completed menjadi hasil akhir. Animasi hanya berjalan selama permintaan berlangsung dan menghormati reduced motion. Tidak ada ping atau pembacaan perangkat periodik baru.

Alarm & keselamatan diringkas menjadi gangguan aktif, konteks tekanan/valve, tinjauan reset per gangguan, dan alarm terakhir. Aksi pembacaan atas hanya Perbarui kondisi. Daftar dan kelayakan reset berasal dari snapshot pada boot yang sama, dengan alarm raised/cleared lebih baru memperbarui daftar; snapshot parsial tidak menimpa snapshot keselamatan lengkap. Progress clear memakai durasi yang dilaporkan firmware, tanpa penghitung browser. Tanpa laporan kelayakan, reset tidak diaktifkan. Catatan pemeriksaan dan konfirmasi fisik berada di dialog. Nilai tekanan dan batasnya memakai bagian sensor/config.pressure snapshot; status valve mempertahankan sumber/waktu laporan. Label Konfigurasi mengikuti Pemantauan: Batas clear, Sampel pemicu, Durasi clear; nilai dan satuan tidak diubah. Riwayat perintah mencakup ping/restart, serta alasan/pelaku restart dan reset.

Validasi agen: 58 test PHP / 890 assertions lulus di WSL PHP 8.4, SQLite in-memory dan queue palsu; 69 test JavaScript dan build Vite lulus. Fixture Blade 1 test / 5 assertions dan 19 pemeriksaan Chrome headless/API mock lulus, mencakup offline ping, penolakan klik ganda, alasan restart, accepted vs completed, konfirmasi reset, perubahan eligibility saat dialog terbuka, fault cleared, layout 1440/390/320 px, serta reduced motion. Source Windows–WSL diselaraskan dengan backup. Tidak mengirim command perangkat, mengubah database operasional, menjalankan migration, atau restart worker; hasil ini bukan bukti HIL.

### Alasan perubahan pada rincian riwayat - 28 Oktober 2026

Riwayat aktivitas → Riwayat perintah → Rincian kini menampilkan pelaku, alasan konfigurasi/Wi-Fi/kalibrasi, dan parameter yang diminta. Alasan percobaan gagal tetap tersedia. Hasil kalibrasi completed mengambil faktor sebelum/sesudah dari catatan kalibrasi dengan ID operasi dan perangkat yang sama. Nilai lama konfigurasi/Wi-Fi belum direkam lengkap dan tidak ditebak dari mirror saat ini; nama pelaku memakai record pengguna saat dilihat. Nilai konfigurasi, SSID, serta parameter/hasil kalibrasi mengikuti izin masing-masing; password Wi-Fi tidak ditampilkan dan payload mentah tidak diserialisasi ke respons. Source disalin dengan backup ke checkout WSL dashboard; tidak ada migration, perubahan status operasional, restart worker, atau command perangkat.

Validasi agen: 10 test PHP / 186 assertions lulus pada SQLite in-memory dan queue palsu, fixture Blade 1 test / 3 assertions lulus, serta 12 pemeriksaan Chrome headless desktop 1440 px dan mobile 390/320 px lulus. Pemeriksaan mencakup alasan/pelaku, escaping, izin, redaksi, status gagal, data historis, regresi riwayat, tampilan dialog dan pemulihan fokus. API browser dimock; bukan bukti HIL. Panduan pengguna diperbarui di docs/dashboard-operator-ux.md.

### Deadline publisher dan worker otomatis - 28 Oktober 2026

Tindak lanjut investigasi kalibrasi diterapkan. Publisher memakai klien terpisah dengan deadline monotonic 15 detik, koneksi TCP maksimal 5 detik, socket non-blocking, serta pemeriksaan deadline saat handshake, TLS dan PUBACK. Jalur ini tidak mengubah consumer persistent-session. Socket ditutup pada seluruh hasil; diagnostik tahap tidak mencetak payload, topik, host, credential atau pesan exception. Timeout job 30 detik menjadi pengaman proses, termasuk resolver sistem di luar polling aplikasi; lock 45 detik dan retry_after Redis 90 detik. Command accepted tidak diterbitkan ulang jika PUBACK hilang; expiry, wire immutable, dan status response yang lebih maju dipertahankan.

Template systemd pengguna WSL ditambahkan dan dipasang pada checkout WSL setelah audit menemukan antrean dashboard kosong (termasuk delayed/reserved) dan tidak ada worker manual lain. Layanan `nitropurity-dashboard-queue.service` enabled/active dengan Restart=always. Uji SIGTERM yang ditangani Laravel pada antrean kosong berhasil memicu restart otomatis (PID berubah, NRestarts bertambah); antrean tetap kosong. Template Supervisor/Compose juga memakai queue dashboard, timeout 30 detik, dan pemulihan proses; kedua lingkungan tersebut tidak dijalankan pada tahap ini. Consumer MQTT dan web server tidak diaktifkan oleh pekerjaan ini.

Validasi agen: 28 test PHP / 104 assertions lulus di WSL PHP 8.4 dengan SQLite in-memory/socket pair. Cakupan mencakup silent/partial CONNACK, PUBACK hilang, publish normal, cleanup, metadata log, retry dengan wire identik, lock terlepas, expiry, accepted/completed, credential dan regresi reconnect/ACK consumer. Tujuh probe socket loopback terisolasi lulus: handshake diam/terpotong, PUBACK hilang, publish biasa, TLS diam, sertifikat tidak tepercaya ditolak, dan TLS dengan CA tepercaya berhasil. Deadline uji 0.5 detik menghentikan kasus diam sekitar 0.5 detik; tidak perlu worker dibunuh. Unit systemd lulus verifikasi dan pemulihan runtime seperti di atas. Pengujian tidak mengirim command ke broker/perangkat operasional dan bukan HIL; penyebab gangguan jaringan pada insiden asli tetap belum ditetapkan. Tidak retry/delete failed_jobs, migration operasional, staging, commit, atau push. Checklist hardware dipertahankan. Lihat [panduan worker](docs/backend-worker-recovery.md).

### Investigasi worker saat kalibrasi dan jarak kalkulator - 28 Oktober 2026

Jarak vertikal tombol kalkulator ditambah 1rem tanpa mengecilkan area sentuh. Build Vite WSL dan enam pemeriksaan Chrome headless pada fixture desktop 1440 px/mobile 390 px lulus, termasuk keadaan setelah salin. Tidak mengirim command perangkat.

Laporan pengguna menyebut job publisher FAIL, berhasil setelah worker dijalankan ulang, kemudian worker berhenti karena timeout. Audit read-only log dan metadata failed_jobs menemukan dua kejadian (waktu UTC log): command manual dibuat 21:41:31, kedaluwarsa 21:42:31, baru gagal di worker 21:43:05; command otomatis dibuat 21:44:53, kedaluwarsa 21:45:53, dicatat failed pada 21:47:21 setelah timeout worker yang dilaporkan pengguna. Keduanya berstatus COMMAND_EXPIRED tanpa published_at/accepted_at. Exception MaxAttemptsExceededException juga dipakai Laravel ketika retryUntil sudah terlewati; namanya tidak membuktikan 20 percobaan dilakukan. Redis pada baris terminal merupakan koneksi antrean, bukan diagnosis RedisException.

Source/runtime menunjukkan timeout koneksi MQTT bawaan 60 detik, worker pengguna 30 detik, retry_after Redis 90 detik, dan batas PUBACK 10 detik baru berlaku setelah connect/publish. Probe terisolasi memakai klien terpasang dan stub TCP loopback (tanpa bootstrap aplikasi, credential, topik atau broker perangkat) mereproduksi handshake tanpa CONNACK yang belum kembali setelah tiga detik walaupun connect/socket timeout disetel satu detik. Source klien menunggu byte awal dalam readFromSocket sebelum mengevaluasi deadline handshake. Ini membuktikan celah pembatasan tunggu, tetapi log insiden tidak mempunyai trace yang menetapkan fase jaringan persis saat worker pengguna mati.

Investigasi ini tidak mengubah publisher, consumer, timeout runtime, failed_jobs, atau antrean. Tindak lanjut backend: deadline publisher yang benar-benar membatasi koneksi/handshake/PUBACK di bawah budget worker, pelepasan socket pada jalur gagal, diagnostik tahap yang tidak memuat payload/credential, serta pengelola proses untuk memulihkan worker yang keluar. Memperbesar timeout worker atau mengirim ulang command kedaluwarsa bukan perbaikan lengkap. Penyebab gangguan broker/jaringan pada kejadian asli belum terkonfirmasi.

### Penyederhanaan kalibrasi dan kalkulator faktor - 28 Oktober 2026

Submenu Kalibrasi memakai konteks tersimpan yang dibatasi permission/scope: O₂ mentah, O₂ terkalibrasi, faktor, aturan otomatis, serta waktu sejak pengukuran completed terakhir. Hasil kalibrasi completed yang revisinya lebih baru dapat memperbarui faktor tanpa menghitung ulang sampel sensor lama; faktor sampel ditampilkan bila berbeda. Timestamp pengukuran dikirim sebagai UTC eksplisit. Progress hanya membandingkan waktu berlalu dengan minimum konfigurasi, bukan menyatakan perangkat siap atau melakukan pembacaan periodik.

Aksi atas hanya Baca sensor dan Baca konfigurasi sesuai permission. Kalkulator lokal membagi 20.95 dengan O₂ mentah, membekukan sampel selama dialog terbuka, dan menyalin enam desimal melalui Clipboard API atau fallback HTTP. Pembacaan kosong/nol dan faktor di luar 0.5–1.5 tidak dapat disalin sebagai faktor valid. Tidak mengirim command atau menerapkan hasil kalkulator secara otomatis.

Panel otomatis/manual memakai tinjauan dengan alasan audit; konfirmasi ambien otomatis tetap wajib dan diperbarui ketika baseline berubah. Draf bertahan saat projection diperbarui; operasi pending mengunci kedua panel. Hasil command dan Detail teknis tetap lokal. Tata letak diratakan, istilah disamakan, desimal menggunakan titik, copy/link berlebih dihapus, dan garis faktor/metode mengikuti field lain. Validasi angka pada Kalibrasi/Konfigurasi diperbaiki agar error tetap terlihat hingga koreksi valid dan tidak tertimpa warna bantuan.

Validasi agen: 65 test JavaScript lulus di Windows/WSL; setelah penyesuaian akhir, lima test kalibrasi terkait dijalankan ulang dan lulus. Gabungan pemeriksaan PHP ConfigurationWorkbenchTest, DashboardPagesTest, dan CalibrationWorkbenchTest mencakup 48 test: 47 lulus pada putaran gabungan, satu fixture waktu membutuhkan outlet wajib; setelah fixture diperbaiki, ketujuh test CalibrationWorkbenchTest lulus (44 assertions). Fixture render SQLite in-memory lulus (1 test / 28 assertions); build Vite final lulus. Chrome headless dengan API mock lulus 66 pemeriksaan, mencakup 1440/390 px dan layout 320/800/1024 px, warna error, draf, acknowledgement, pending, terminal sukses/gagal, kalkulator, serta fallback salin. Screenshot desktop/mobile, dialog, dan tema terang diperiksa. Ini bukan HP fisik atau HIL; tidak mengirim command perangkat atau menjalankan migration operasional. Checklist hardware pengguna dipertahankan. Source Windows–WSL diselaraskan dengan backup/hash; tidak staging, commit, atau push.

### Tinggi baris password dan keadaan ikon mata - 27 Oktober 2026

Kontrol mata pada nilai profil Wi-Fi diposisikan tanpa menambah tinggi baris, sehingga garis pemisah password mengikuti baris SSID/status. Area sentuh tetap 44 px pada pointer coarse (32 px desktop); password panjang dan pesan error tetap dapat membungkus teks. Ikon seluruh kontrol password yang tersedia (login, nilai profil Wi-Fi, editor Wi-Fi) mengikuti keadaan: mata terbuka ketika terlihat, mata tercoret ketika tersembunyi. Label aksesibilitas tetap menjelaskan aksi berikutnya; login juga menyatakan keadaan melalui aria-pressed.

Validasi: 60 test JavaScript Windows, build Vite WSL, fixture render SQLite in-memory 1 test / 28 assertions, dan 30 pemeriksaan Chrome headless/API mock pada 1440 px dan sentuh 390 px lulus. Pemeriksaan mencakup kesamaan tinggi baris, area sentuh tanpa tumpang tindih tombol Ubah, teks panjang/error, ikon serta label login/editor/nilai profil, dan reset login saat halaman kembali. Screenshot desktop dan mobile diperiksa. Tidak menguji perangkat fisik atau mengirim command perangkat; checklist hardware pengguna tidak diubah.

### Konsistensi interaksi Wi-Fi, Konfigurasi, dan kontrol bersama - 27 Oktober 2026

Sebelas temuan revisi yang disetujui diterapkan: jenis feedback informasi/proses/sukses/peringatan/error dipisahkan; error pembacaan profil dan reveal tidak memakai warna sukses; tombol/badge mengikuti tahap pengiriman; dan hasil Wi-Fi tetap berada pada footer profil dengan Detail teknis terikat pada percobaan tersebut. Pesan gagal diberi konteks Percobaan terakhir gagal dan dipertahankan ketika draf dikoreksi. Hasil terminal yang belum terkonfirmasi memakai peringatan, bukan klaim gagal atau berhasil.

Terakhir dibaca pada Konfigurasi kini bersumber dari waktu penerimaan respons config.read completed terakhir, bukan synced_at yang juga berubah saat penyimpanan. Waktu tanpa bukti pembacaan ditampilkan Belum tersedia. Tidak mengubah projection konfigurasi, kontrak API/MQTT, maupun schema database.

Konfigurasi mengikuti Wi-Fi untuk tombol tanpa perubahan dengan penjelasan setelah dicoba, validasi field/alasan inline, dan feedback lokal terpisah dari hasil command. Pemulihan default memakai validasi alasan yang sama; kontrol Pengukuran memakai validasi angka inline. Field disabled, lebar area editor/nilai, label bantuan, dan footer memakai aturan bersama. Konflik revisi Wi-Fi mempertahankan draf dan menawarkan Muat nilai terakhir dibaca dengan konfirmasi. Password terlihat masih dapat disembunyikan selama pengiriman tanpa mengubah payload.

Validasi: 60 test JavaScript dan 41 test PHP / 643 assertions (ConfigurationWorkbenchTest dan DashboardPagesTest, SQLite in-memory WSL) lulus; build Vite dan fixture render 1 test / 27 assertions lulus. Chrome headless/API mock melewati 92 pemeriksaan desktop 1440 px dan sentuh 390 px, mencakup validasi, fase command, feedback per profil, redaksi, error baca/reveal, konflik revisi, pemulihan default, dan hasil belum terkonfirmasi. Screenshot desktop gelap dan HP terang/gelap diperiksa. Ini bukan pengujian perangkat fisik atau HIL. Source Windows-WSL diselaraskan dengan backup/hash. Checklist hardware pengguna dipertahankan. Tidak melakukan migration operasional, command perangkat, staging, commit, atau push.

### Penyempurnaan interaksi dan feedback Wi-Fi - 26 Oktober 2026

Baris profil dan ikon mata diringkas; tooltip mata dihapus, nama aksesibel dan target sentuh dipertahankan. Profil yang sedang digunakan terbuka pada pemuatan awal, dengan Primary sebagai fallback jika slot aktif belum tersedia. Field nonaktif mengikuti Kontrol pengukuran. Batas SSID 1–32 karakter dan password 8–64 karakter terlihat di bawah input; ketentuan password dan penjelasan batas verifikasi memakai tooltip label bersama. Validasi field/alasan memakai pesan inline berbahasa Indonesia.

Tinjau perubahan memakai aria-disabled ketika belum ada perubahan profil, sehingga percobaan klik/keyboard dapat menampilkan keterangan netral di dekat tombol tanpa membuka tinjauan. Keterangan tidak tampil sebelum dicoba dan dibersihkan ketika input berubah. Perubahan batas verifikasi saja tidak menandai draf profil berubah. Feedback command dipisahkan dari validasi lokal: penerimaan masih berupa proses netral, badge/tombol menunjukkan Menunggu verifikasi, toast antrean ganda dihapus, dan kegagalan tetap tersedia saat draf dikoreksi. WIFI_VERIFY_TIMEOUT mendapat petunjuk yang spesifik. Label Terakhir dibaca tetap dipertahankan.

Validasi: 57 test JavaScript, 40 test PHP / 636 assertions (ConfigurationWorkbenchTest dan DashboardPagesTest, SQLite in-memory WSL), build Vite, serta fixture render 1 test / 27 assertions lulus. Chrome headless/API mock melewati 47 pemeriksaan desktop 1440 px dan sentuh 390 px, termasuk pembukaan awal, batas input, alignment, kondisi tanpa perubahan, pending, kegagalan, retry, offline, dan buang draf. Screenshot editor HP dan pending desktop diperiksa. Ini bukan pengujian perangkat fisik atau HIL. Tidak mengirim command perangkat; checklist hardware tidak diubah. Source Windows-WSL diselaraskan dengan backup/hash, tanpa staging, commit, atau push.

### Penyamaan Wi-Fi dengan Konfigurasi - 26 Oktober 2026

Revisi ini menggantikan tata letak awal Wi-Fi di catatan berikutnya. Primary/Backup/Factory menggunakan kategori Konfigurasi dengan editor inline, header waktu pembacaan dan revisi bersama. Badge Sedang digunakan berasal dari active_slot respons Wi-Fi terakhir tersimpan, terpisah dari status profil enabled. Metadata mengambil respons completed tersimpan, bukan verified_at; profil tetap dapat dibaca saat offline tanpa migration.

Ikon mata mengambil password satu slot, dengan purpose audit otomatis di backend dan permission/scope/no-store tetap berlaku. Tidak ada dialog alasan akses atau timer 60 detik. Password dibersihkan saat disembunyikan, kategori ditutup, tampilan diganti, atau halaman ditinggalkan; respons tertunda dibatalkan. Form SSID/password sejajar, alasan perubahan berpindah ke tinjauan, perubahan yang sama tidak ditampilkan, dan dialog buang memakai danger/fokus aman seperti Konfigurasi. Parameter slot serta metadata API didokumentasikan di OpenAPI; kontrak MQTT/firmware tidak berubah.

Validasi: 54 test JavaScript, 45 test PHP / 682 assertions (SQLite in-memory WSL), build Vite, dan fixture render 1 test / 27 assertions lulus. Validator kontrak lulus: 51 schema dan OpenAPI valid, setelah dependency terkunci dipasang tanpa script instalasi. Chrome headless/API mock melewati 36 pemeriksaan desktop 1440 px dan sentuh 390 px, termasuk metadata, reveal per slot, pembatalan reveal tertunda, draf, dialog, sukses/gagal dan offline. Screenshot desktop/HP serta dialog diperiksa; ini bukan pengujian HP fisik atau HIL. Checklist hardware tidak diubah; tidak mengirim command perangkat, migration operasional, staging, commit, atau push.

### Perombakan workbench Wi-Fi - 26 Oktober 2026

Profil diurutkan Utama/Cadangan/Pabrik dengan status Diaktifkan/Nonaktif, SSID, revisi, dan penanda Pabrik hanya baca. Editor inline dibuka dari profil, menjaga draf saat pindah/batal, mendukung lihat password yang diketik, stepper verifikasi satu detik, dan dialog tinjauan tanpa password. Pengiriman mengikuti permission/admission/revisi dan terminal response; tinjauan offline tetap lokal. Profil aktif tetap mewajibkan password eksplisit sesuai validator.

Lihat password dipindah ke area profil. Dialog alasan akses menggantikan prompt browser; endpoint audit/no-store tetap digunakan. Batas tampilan 60 detik dihapus sesuai instruksi pengguna dan Bab 20.5 V2.4; password dibersihkan ketika dialog ditutup atau halaman ditinggalkan. Tidak mengubah kontrak, firmware, atau permission.

Validasi: 53 test JavaScript, 40 test PHP / 636 assertions (SQLite in-memory WSL), build Vite, dan fixture 1 test / 27 assertions lulus. Chrome headless/API mock melewati 26 pemeriksaan: desktop/HP, urutan profil, factory hanya baca, dialog password/audit, draf/pindah profil, tinjauan tanpa secret, terminal sukses/gagal, offline dan payload disable tanpa credential. Screenshot diperiksa; ini bukan HP fisik atau HIL. Source Windows-WSL diselaraskan dengan hash/backup; checklist hardware dipertahankan. Tidak melakukan commit, migration operasional, atau command perangkat.

### Pencarian sidebar ringkas - 26 Oktober 2026

Judul visual pencarian dihapus, dengan nama aksesibel tetap tersedia. Textbox mempertahankan bentuk/warna sebelumnya, menampilkan ikon kaca pembesar dan placeholder Cari ketika tidak aktif. Saat fokus, placeholder lengkap, petunjuk, hasil, dan navigasi keyboard dipertahankan. Tooltip hover memakai permukaan bantuan bersama dan disembunyikan saat pencarian aktif agar tidak bertumpuk.

Validasi: 2 test pencarian JavaScript, build Vite WSL, fixture SQLite 1 test / 27 assertions, dan 12 pemeriksaan Chrome headless pada lebar 1440/390 px lulus. Screenshot sidebar diperiksa. Source Windows-WSL diselaraskan; checklist hardware tidak diubah. Tidak melakukan commit atau command perangkat.

### Penyamaan fokus textbox dan dropdown - 26 Oktober 2026

Textbox, dropdown, dan textarea kini memakai satu border accent 1 px saat fokus, tanpa outline luar/box-shadow. Aturan tambahan pada panel kontrol dihapus. Fokus tombol dan checkbox/radio dipertahankan. Koreksi CSS ini tidak mengubah nilai atau perilaku input.

Validasi: build Vite WSL lulus; fixture SQLite 1 test / 27 assertions lulus. 29 pemeriksaan Chrome headless/API mock lulus pada Konfigurasi, Kontrol pengukuran, dan Pantau sensor, tema terang/gelap serta 1440/390 px. Border 1 px, tanpa outline/bayangan, ukuran field tetap, dan fokus keyboard tombol diverifikasi; screenshot diperiksa. Tidak mengulang suite PHP/JS karena perubahan hanya CSS. Source/dokumentasi Windows-WSL diselaraskan dan checklist hardware tidak diubah. Tidak melakukan commit atau command perangkat.

### Ringkasan horizontal, sidebar, dan kontrol sentuh - 26 Oktober 2026

Tiga informasi ringkasan tetap berdampingan pada HP, dengan kolom pesan terakhir lebih lebar dan aksi perangkat di baris berikutnya. Desktop mempertahankan ringkasan dan aksi berdampingan. Sidebar menghapus label Perangkat ini/nama perangkat dan hanya menekankan submenu aktif. Pointer sentuh memakai minus/plus berdampingan dengan target 44 px; desktop tetap memakai panah. Fokus bersama diperingan menjadi 2 px/offset 1 px. Tooltip ikon buka/tutup memakai permukaan bantuan pemulihan, dengan tahan sentuhan 500 ms yang tidak menjalankan aksi saat dilepas. Draf, increment, repeat, copy, dan form dua kolom dipertahankan.

Validasi: 53 test JavaScript lulus melalui npm.cmd di PowerShell; 40 test PHP / 636 assertions lulus pada SQLite in-memory di WSL; build Vite dan fixture 1 test / 27 assertions lulus. Chrome headless/API mock melewati 128 pemeriksaan, termasuk delapan submenu desktop/HP, lebar 320 px, timestamp lengkap, target sentuh di dalam input, repeat/release, tooltip hold tanpa aksi, serta fokus keyboard. Screenshot hasil akhir diperiksa. Ini emulasi browser, bukan HP fisik atau HIL. Source Windows-WSL diselaraskan; hash checklist hardware pengguna dipertahankan. Tidak melakukan staging, commit, push, atau command perangkat.

### Tata letak responsif seluruh submenu perangkat — 26 Oktober 2026

Pengulangan nama submenu di bawah nama perangkat dihapus untuk Pemantauan hingga Pembaruan firmware; nama submenu tetap pada navigasi atas. Header memakai kolom judul fleksibel dan kolom badge tersendiri agar ONLINE/OFFLINE tetap di kanan atas saat nama perangkat panjang. Seluruh delapan submenu memakai ringkasan operasi, aksi perangkat, dan footer status bersama. Tata ruang HP dirapatkan tanpa mengubah copy status, pemberitahuan offline, ukuran teks, atau memindahkan aksi perangkat dari area atas. Detail Wi-Fi yang dibuka tetap terlihat di footer bersama.

Buka semua/Tutup semua menggunakan ikon chevron ganda turun/naik dengan tooltip dan nama aksesibel. Dua tombol 44 px tetap berpasangan di kiri, dengan Pulihkan ke default di kanan. Interaksi pemulihan dan tooltip yang telah disetujui tetap dipertahankan.

Validasi: 40 test PHP / 636 assertions lulus (ConfigurationWorkbenchTest dan DashboardPagesTest), SQLite in-memory/queue fake di WSL; build Vite lulus. Fixture delapan submenu lulus 1 test / 27 assertions. 85 pemeriksaan Chrome headless lulus menggunakan API mock, mencakup desktop 1440 px, HP 390 px dengan emulasi sentuh, serta 320 px dengan nama panjang. Bukti ini adalah pengujian layout lokal, bukan pengujian HP fisik atau HIL. Checklist hardware pengguna tidak diubah; tidak mengirim command perangkat, staging, commit, atau push.

### Kontrol kategori, pemulihan default, dan penutupan dialog — 26 Oktober 2026

Konfigurasi menyediakan Buka semua/Tutup semua untuk delapan kategori tanpa menghapus draf. Pulihkan ke default memakai profil terpusat Role Project V2.4 untuk 28 path mutable, termasuk nilai awal tiga parameter TBD. Tooltip dan tinjauan menyebut versi acuan; faktor/metode kalibrasi dan Wi-Fi dipertahankan. Tinjauan menggunakan konfigurasi terakhir dalam database, menampilkan hanya perbedaan dan meminta alasan. Pemulihan penuh memerlukan config.update serta safety.configure; draf lokal harus diselesaikan terlebih dahulu.

Pengiriman dilakukan berurutan per kategori melalui config.update yang sudah ada, menunggu terminal completed serta verifikasi nilai/revisi projection sebelum melanjutkan. Kegagalan, hasil belum pasti, atau konflik revisi menghentikan tahap berikutnya. Kemajuan dan hasil sebagian tetap tampil; tidak menjanjikan rollback lintas kategori. Editor dikunci selama pemulihan. Klik area luar dan Escape menutup dialog; klik-tarik dari dalam ke luar tidak menutup. Menutup tinjauan atau konfirmasi pembuangan mempertahankan draf, termasuk alasan saat dialog dibuka kembali dengan cepat.

Validasi: 53 test JavaScript lulus di PowerShell Windows; 46 test PHP / 713 assertions pada SQLite in-memory dan queue fake di WSL; build Vite lulus. Fixture render terpisah 1 test / 11 assertions. Chrome headless/API mock melewati 28 pemeriksaan interaksi, termasuk sukses bertahap, kegagalan sebagian, offline, hak akses, backdrop/Escape, perlindungan draf, dan layout sempit. Screenshot desktop gelap dan layar sempit terang diperiksa. Ini bukan HIL; tidak mengirim command ke perangkat nyata. Source diselaraskan Windows–WSL dengan backup/hash; checklist hardware pengguna dipertahankan. Tidak staging, commit, atau push.

### Roda mouse dan klik-tahan panah textbox — 26 Oktober 2026

Sesuai klarifikasi pengguna, roda mouse tetap mengubah angka ketika pointer berada pada textbox yang aktif. Wheel vertikal memakai increment yang sama dengan klik panah textbox dan panah keyboard, tanpa langkah native browser yang berbeda. Textbox yang tidak aktif tetap membiarkan halaman bergulir; wheel horizontal dan Ctrl+wheel tidak diambil alih.

Klik kiri pada panah mengubah satu langkah saat ditekan. Klik-tahan berulang setelah 400 ms, kemudian setiap 100 ms tanpa percepatan langkah. Pelepasan tidak menambah langkah click kedua. Pengulangan berhenti pada batas angka, pointer keluar, pelepasan/cancel, kehilangan fokus, halaman disembunyikan/ditinggalkan, atau input disabled/read-only/tidak terlihat. Nilai tidak berubah tidak memicu event input/change baru. Berlaku pada stepper Konfigurasi dan Pengukuran tanpa perubahan validator, kontrak, atau firmware.

Validasi dari backend/: 47 test JavaScript lulus di PowerShell Windows; empat test stepper dengan timer terkontrol lulus di Bash WSL; build Vite WSL lulus. Chrome headless pada fixture lokal/API mock melewati 45 pemeriksaan event mouse/keyboard: persen gas, rentang, slope, sensor ms, NTP ms, detik, jumlah sampel, wheel aktif/nonaktif, klik tunggal, hold/release, keyboard repeat, batas angka, serta pembatalan hold. Tidak mengirim command perangkat. Tidak mengulang PHP/HIL karena perubahan terbatas pada JavaScript interaksi. Empat file source/test/dokumentasi diselaraskan Windows–WSL dengan backup/hash; checklist hardware pengguna dipertahankan. Tidak melakukan staging, commit atau push.

### Koreksi input, default, dan draf Konfigurasi — 25 Oktober 2026

Duabelas temuan lanjutan diterapkan sesuai anotasi pengguna. Default awal Pengukuran mengambil dua nilai terakhir dalam database tanpa syarat usia/online; operator tanpa config.view hanya memperoleh default tersebut, bukan seluruh konfigurasi. Jika database belum memiliki nilainya, field kosong wajib diisi, tanpa mengarang default atau meminta pembacaan perangkat. Form yang sedang digunakan tidak ditimpa refresh. Konversi nilai detik mempertahankan integer milidetik pada command.

Tombol angka dan ArrowUp/ArrowDown memakai increment presentasi per parameter, terpisah dari resolusi penyimpanan: detik/jam/jumlah sampel/tekanan 1 unit, persen gas/ambient 0,01, rentang/simpangan baku 0,001, slope 0,0001, sensor 100 ms dan NTP 1000 ms. Nilai pecahan tersimpan tetap dapat diedit tanpa pembulatan otomatis. Tooltip tanpa garis titik-titik dan tidak diganti polling selama terbuka. Draf memasang beforeunload hanya selama ada perubahan; review lokal tetap tersedia offline, pengiriman tetap mengikuti admission. Dialog pembuangan memakai dua aksi, copy singkat dan fokus pada kontrol. Revisi baru memperbarui editor bersih; draf nyata tetap dilindungi. Pesan kegagalan terkurasi dan status terminal dipertahankan bila refresh tampilan gagal.

Validasi: 45 test PHP / 586 assertions (ConfigurationWorkbenchTest, DashboardPagesTest, ActivityHistoryTest), SQLite in-memory dan queue fake; 45 test JavaScript; build Vite WSL. Fixture render terpisah 1 test / 11 assertions; Chrome headless 43 pemeriksaan pada desktop/sempit, gelap/terang dan reduced motion, dengan API mock, termasuk nilai awal Pengukuran operator offline dan retensi input saat refresh. Screenshot editor, dialog dan kontrol Pengukuran diperiksa. Tiga belas file source/test/dokumentasi diselaraskan Windows–WSL dengan backup dan hash. Ini bukan HIL. Tidak mengirim command perangkat, melakukan migration operasional, staging, commit atau push; checklist hardware pengguna dipertahankan.

### Konfigurasi: satu alur baca, ubah, dan tinjau — 24 Oktober 2026

Duabelas temuan UI/UX Konfigurasi yang disetujui pengguna diterapkan. Baca konfigurasi menyatu dengan kartu ringkasan dan footer aksi; judul/metadata dipadatkan. Delapan kategori memakai satu urutan dan satu tampilan baca/edit per kategori. Label dan satuan terkurasi dibagikan ke renderer dan editor; konversi detik mempertahankan resolusi milidetik, tipe serta batas API. Buzzer memakai checkbox sejajar. Tooltip istilah/rumus tersedia melalui label; faktor/metode kalibrasi tetap hanya dibaca.

Dialog peninjauan menampilkan nilai sebelumnya → nilai baru, revisi dasar serta alasan wajib. Draf dan fokus dipertahankan saat projection diperbarui. Konflik revisi membatalkan kelayakan review tanpa menghapus input; pemuatan nilai terakhir dibaca dan pembuangan draf membutuhkan pilihan eksplisit di dialog. Feedback per kategori tetap terlihat saat antrean, acceptance, terminal dan error; Detail teknis tidak menimpa hasil aksi pembacaan di ringkasan. Tidak ada toast duplikat. Keberhasilan mengikuti terminal response, bukan keberhasilan HTTP atau projection idle.

Validasi: **43 test PHP / 576 assertions** (DashboardPagesTest, ActivityHistoryTest, ConfigurationWorkbenchTest), **42 test JavaScript** pada Windows/WSL, build Vite dan view clear lulus. PHP memakai SQLite in-memory, cache/session array dan queue fake; fixture render terpisah **1 test / 9 assertions** dengan data buatan. Chrome headless memverifikasi **29 pemeriksaan** dalam enam skenario pada 1400/540 px, tema terang/gelap, reduced motion, kondisi kosong serta permission: perbandingan nilai, konversi ms, draf/konflik revisi, fokus dialog, validasi field/relasi, status pending/completed/failed, request gagal, polling terputus dan tanpa overflow. API dimock pada fixture; screenshot desktop/mobile diperiksa. Lima belas file source/test/dokumentasi diselaraskan Windows–WSL dengan backup dan SHA-256. Pemeriksaan source tidak menunjukkan kebutuhan perubahan kontrak atau firmware. Tidak mengirim command perangkat, melakukan migration operasional, staging, commit atau push. Perubahan pengguna sebelumnya, termasuk checklist hardware, dipertahankan.

### Riwayat aktivitas: konsistensi status, rincian, dan penelusuran — 23 Oktober 2026

Duabelas temuan UI/UX Riwayat aktivitas diterapkan. Alarm memakai copy operator terkurasi tanpa merek sensor/payload mentah, tingkat dan kondisi berbahasa Indonesia, serta dialog rincian aman. Pembatalan measurement ditampilkan Dibatalkan secara konsisten tanpa mengubah status protokol failed. Label waktu membedakan permintaan, respons akhir, kedaluwarsa dan batas tunggu backend; pengukuran tanpa completed_at memakai timestamp terminal command yang cocok jika tersedia, bukan mengarang waktu selesai.

Ringkasan memakai footer sinkronisasi bersama Pemantauan/Pengukuran. Urutan dan lebar kartu dipertahankan, dengan navigasi bagian, filter yang dapat dibuka, dan pagination terpisah untuk alarm/pengukuran/perintah. Filter tanggal memakai zona waktu browser yang dikirim eksplisit dan batas akhir eksklusif hari berikutnya; rentang mengikuti waktu alarm muncul atau permintaan dibuat. Tabel dipadatkan, Rincian tampil sebagai kontrol, kolom aksi hanya muncul bila ada tindakan yang diizinkan. Dialog perintah memuat ID, Salin ID, urutan waktu, status protokol/kode, dan hubungan operasi yang diverifikasi melalui ID, nama command, dan perangkat yang sama; payload/credential tidak dikirim ke dialog.

Pembaruan latar belakang menawarkan Perbarui daftar tanpa mengganti tabel yang sedang dibaca atau menambah toast. Refresh eksplisit mempertahankan scroll dan menunggu aksi/dialog selesai. Dialog memakai gaya bersama, transisi singkat, pemulihan fokus, penanganan gagal muat, dan reduced motion. Tidak mengubah lifecycle, kontrak, firmware, atau mengirim command perangkat. Perubahan checklist hardware pengguna dipertahankan.

Validasi: **34 test PHP / 403 assertions DashboardPagesTest** dan **6 test / 77 assertions ActivityHistoryTest**, ditambah fixture render terpisah **1 test / 11 assertions**, SQLite in-memory melalui Bash WSL. **38 test JavaScript** lulus di PowerShell Windows dan Bash WSL; build Vite dan view clear lulus. Enam fixture Chrome headless pada 1400/540 px, terang/gelap, kosong/terfilter/dialog dan reduced motion memeriksa privasi copy, hubungan operasi, gagal muat/coba ulang, fokus, scroll, kolom stabil dan tanpa overflow halaman. Clipboard dimock pada fixture browser; jalur API/fallback diuji unit. Ini bukan HIL atau pengujian perangkat aktif. Pemeriksaan viewer/superadmin memastikan tombol stop/cancel hanya muncul dengan permission yang sesuai. Empat belas file source/dokumentasi diselaraskan Windows-WSL dengan backup dan hash; tanpa staging, commit atau push.

### Penyederhanaan copy tooltip sensor Pengukuran — 23 Oktober 2026

Tooltip Pembacaan sensor terakhir khusus Pengukuran diganti persis sesuai teks pengguna: diawali penegasan bahwa nilai bukan hasil stabil resmi atau hasil akhir, lalu penjelasan kilau, rumus N₂, dan waktu penerimaan. Penjelasan perintah snapshot/read/stream dihapus dari tooltip ini. Tooltip Pemantauan dipertahankan. Riwayat aktivitas hanya dianalisis, belum diubah.

Validasi: fixture render Laravel melalui Bash WSL dengan SQLite in-memory **1 test / 3 assertions lulus**. Pemeriksaan HTML memastikan teks Pengukuran cocok persis setelah normalisasi whitespace pada keadaan kosong/stabil dan tooltip Pemantauan sama dengan fixture sebelumnya. Cache Blade dibersihkan. Tidak ada perubahan CSS/JS atau pengujian hardware; tidak mengulang build aset atau pemeriksaan visual browser untuk perubahan copy ini.

### Penekanan tooltip dan jarak metrik Pengukuran — 23 Oktober 2026

Paragraf Nilai ini bukan hasil akhir pengukuran di bawah timestamp kartu Pembacaan sensor terakhir dihapus. Kedua kartu hasil/sensor kembali memakai susunan heading–metrik dan jarak bersama yang sudah ada, tanpa aturan CSS tambahan. Khusus submenu Pengukuran, tooltip sensor diawali Nilai pemantauan bukan hasil pengukuran stabil resmi; kalimat tidak diulang di bagian akhir. Urutan copy tooltip Pemantauan dipertahankan.

Validasi: fixture Laravel melalui Bash WSL memakai SQLite in-memory **1 test / 3 assertions lulus**, cache Blade dibersihkan. Chrome headless memeriksa jarak timestamp–metrik pada fixture Pengukuran desktop/sempit, urutan tooltip kedua submenu, tidak ada directive Blade bocor atau kalimat ganda, dan tidak ada overflow. Jarak kedua kartu terukur sama (15 CSS px pada fixture). Tidak ada perubahan JS/CSS sehingga build aset dan suite JS tidak diulang. Tiga file template/dokumentasi diselaraskan Windows–WSL dengan hash/backup; tanpa hardware, staging, commit atau push.

### Feedback aksi tetap terlihat selama operasi — 23 Oktober 2026

Mengikuti koreksi pengguna, feedback pada footer kontrol Pemantauan dan Pengukuran tidak lagi disembunyikan ketika operasi aktif. Pengiriman, antrean, acceptance, stop/cancel, error dan hasil terminal tetap terlihat. Halaman yang dibuka saat operasi aktif memakai label projection sebagai pengisi awal bila belum ada feedback request lokal. Respons aksi yang sudah tersedia tidak ditimpa timer/render panel.

Fallback Pemantauan tidak aktif. Periksa hasil akhir di riwayat aktivitas dihapus. Setelah respons completed diterima, footer mempertahankan Pemantauan terakhir · Selesai; hasil failed tetap gagal. Perubahan projection ke idle dan countdown nol tidak menetapkan hasil selesai/gagal. Notifikasi tetap lokal tanpa toast duplikat. Tidak mengubah PHP, template, CSS, kontrak, lifecycle atau firmware.

Validasi dari backend/: **35 test JavaScript Windows (npm.cmd) dan WSL (npm) lulus**, termasuk feedback terlihat saat pending, hasil terminal tidak tertimpa render, pesan penghentian/pembatalan dan error tetap tersedia, serta countdown nol tidak menetapkan selesai. Build Vite WSL lulus. Empat fixture Chrome headless (dua panel, tema terang/gelap, jendela 1400/540 px) memeriksa feedback aktif, transisi kontrol idle, hasil akhir/error tetap terlihat dan tidak ada overflow. Fixture mensimulasikan pembaruan panel/status; tidak mengirim command atau menguji hardware. PHP tidak diuji ulang karena perubahan terbatas pada JavaScript dan dokumentasi.

Delapan file revisi termasuk dokumentasi diselaraskan Windows–WSL dengan backup dan SHA-256. Perubahan checklist hardware pengguna dipertahankan. Tidak melakukan staging, commit atau push.

### Konsistensi kontrol, notifikasi, dan jarak judul — 23 Oktober 2026

Pekerjaan 22 Oktober dilanjutkan dan verifikasi visual dituntaskan 23 Oktober. Judul dan keterangan waktu kartu Pengukuran terbaru serta Pembacaan sensor terakhir memakai struktur, ukuran teks dan jarak yang sama. Form kedua panel kontrol dipadatkan; countdown berada pada permukaan lembut dengan indikator denyut dekoratif, tanpa mengklaim persentase kemajuan. Tooltip tetap pada countdown. Spinner tombol mengikuti request/pending; reduced motion menonaktifkan animasi dan transisi. Countdown nol tetap menunggu respons akhir.

Feedback pemantauan dipindahkan ke bawah tombol seperti pengukuran. Keduanya memakai footer ringkas bersama Detail teknis, dengan warna, ukuran teks dan jarak seragam. Aksi kontrol pemantauan, pengukuran dan ringkasan perangkat memakai feedback lokal tanpa toast duplikat, termasuk gagal request, hasil terminal dan pengecekan respons terputus. Notifikasi di luar area tersebut tetap memakai kebijakan semula. Tidak mengubah lifecycle, admission, kontrak, nilai hasil atau firmware.

Validasi source revisi pada 22 Oktober: **34 test PHP / 403 assertions DashboardPagesTest** memakai SQLite in-memory melalui Bash WSL, **35 test JavaScript** pada Windows/WSL, build Vite dan view clear lulus. Fixture Laravel **1 test / 10 assertions** menghasilkan data buatan. Verifikasi Chrome headless 23 Oktober lulus pada sembilan kombinasi kondisi idle/aktif/antrean, tema terang/gelap, ukuran jendela 1400/540 px serta reduced motion: tooltip hover/fokus/klik/Escape, feedback di bawah tombol, indikator/spinner, konsistensi heading, interval disabled tanpa pergeseran, dan tanpa overflow. Reduced motion dikonfirmasi aktif melalui media query; animasi berhenti. Screenshot desktop/sempit diperiksa. Ini bukan HIL atau pengujian dashboard dengan perangkat aktif.

Duabelas file revisi termasuk dokumentasi diselaraskan Windows–WSL dengan SHA-256 dan backup. Perubahan checklist hardware pengguna dipertahankan; tidak melakukan staging, commit, push atau command perangkat.

### Perapian kartu kontrol Pemantauan dan Pengukuran — 22 Oktober 2026

Penjelasan pengaturan dipindahkan ke satu tooltip pada judul kartu ketika belum aktif. Saat aktif, bantuan judul disembunyikan dan teks countdown menjadi pemicu tooltip tanpa ikon tambahan; mendukung hover, fokus keyboard, klik/ketukan dan Escape dengan permukaan bantuan yang sama. Status proses tidak diulang pada kartu kontrol; konfirmasi yang belum diterima menampilkan Menunggu konfirmasi perangkat. Countdown nol hanya menampilkan Menunggu hasil akhir, tanpa menentukan status terminal.

Input batas waktu dan interval pengukuran dikelompokkan di atas checkbox pengiriman sampel. Interval tetap terlihat tetapi disabled ketika tidak dipilih, dan nilainya dipertahankan. Jarak label/input, kelompok form, tombol dan Detail teknis diatur konsisten pada kedua kartu. Feedback error dan penghentian/pembatalan tetap tersedia. Tidak mengubah lifecycle, nilai hasil, kontrak, firmware, animasi kartu hasil atau tata letak besar.

Validasi dari backend/: PowerShell Windows npm.cmd test **32 test JavaScript lulus**; Bash WSL Ubuntu-24.04 **34 test PHP / 403 assertions DashboardPagesTest** pada SQLite in-memory, **32 test JavaScript**, build Vite dan view clear lulus. Fixture Laravel terpisah **1 test / 10 assertions** menghasilkan halaman data buatan. Chrome headless memeriksa delapan kombinasi kondisi idle/aktif/antrean, tema terang/gelap dan ukuran jendela 1400/540 px: tooltip hover/fokus/klik/Escape, batas viewport, urutan input, interval disabled tanpa pergeseran, jarak tombol dan tanpa overflow. Screenshot desktop/sempit diperiksa. Ini bukan pengujian perangkat nyata atau HIL.

Sebelas file revisi termasuk dokumentasi diselaraskan Windows–WSL melalui pemeriksaan hash dan backup. Checklist hardware pengguna dipertahankan. Tidak melakukan staging, commit, push atau command perangkat.

### Penyempurnaan Pengukuran berdasarkan sembilan anotasi — 22 Oktober 2026

Rincian riwayat dibuka dalam dialog bergaya Detail teknis dengan backdrop blur, data lengkap per ID pengukuran, dan Salin ID. Data diminta hanya ketika dialog dibuka, dengan pemeriksaan akses perangkat dan kecocokan device/measurement; bukan query detail untuk setiap baris setiap refresh. Dialog tetap terikat pada ID terpilih ketika riwayat diperbarui, memiliki pemulihan gagal muat, mengembalikan fokus dan melindungi konten dari event close yang tertunda. Penyalinan memiliki fallback HTTP LAN dan pesan bila browser menolak clipboard. Tabel tidak melebar saat rincian dibuka.

Kontrol aktif menampilkan perkiraan sisa batas waktu berdasarkan timeout command terkait dan waktu acceptance backend, kemudian dihitung dengan clock monotonic browser. Nol hanya berarti menunggu hasil akhir; tidak menetapkan gagal/selesai, tidak mengirim command, dan tidak mengubah deadline firmware. Ringkasan parameter tambahan tidak ditampilkan sesuai arahan pengguna. Feedback acceptance tidak bersaing dengan status Berlangsung; pembatalan/error tetap tampil di panel kontrolnya. Pengumuman aksesibilitas hanya berubah saat ID/status berubah, bukan setiap detik countdown.

Status Selesai dipisahkan dari mutu Stabil. Rincian aktif hanya menampilkan data yang relevan sebelum terminal. Rincian hasil menghapus nol desimal tambahan; durasi dilaporkan dalam detik dengan nilai ms tetap tersedia. Statistik kestabilan berada dalam bagian yang dapat dibuka, dengan tooltip definisi dan rumus range, simpangan baku populasi (pembagi N), serta slope least-squares. Rumus telah dicocokkan dengan Role Project V2.4 Bab 18.3 dan firmware/src/control/stability_window.cpp; tidak mengubah algoritma/firmware. Copy sampel sementara dipadatkan, hasil akhir diberi konteks, dan nama kartu sensor pada penjelasan proses menjadi tautan lokal.

Sesuai penolakan pengguna, tidak menambahkan waktu sumber pada kartu kondisi atau tooltip tekanan/suhu, tidak mengganti gaya tombol, penekanan N₂/O₂, gaya badge, teks tautan riwayat maupun judul kolom tabel. Urutan/lebar kartu dipertahankan. Penyebutan jenis sensor tidak ditambahkan.

Validasi backend/ melalui Bash WSL Ubuntu-24.04: **100 test PHP / 1.075 assertions** pada SQLite in-memory (Unit/Feature/Contract), **32 test JavaScript**, build Vite dan whitespace lulus. JavaScript juga lulus melalui npm.cmd di PowerShell Windows. Fixture Laravel tambahan **1 test / 7 assertions** menghasilkan halaman dan respons detail data buatan. Chrome headless pada viewport 1378/518 px memeriksa dialog, hover rumus/Escape, fokus, kolom tabel stabil, gagal muat/coba ulang, countdown dan kondisi kosong, tanpa overflow halaman. Clipboard browser dimock pada fixture; jalur API/fallback juga diuji unit, bukan bukti izin clipboard pada semua browser operasional. Screenshot dialog desktop/sempit diperiksa.

Source dan dokumen progres/UX diselaraskan Windows–WSL dengan backup dan SHA-256. Perubahan pengguna pada checklist hardware dipertahankan. Tidak menjalankan perangkat, broker, migration, HIL, staging, commit atau push. Pemeriksaan browser memakai fixture lokal, bukan dashboard dengan hardware aktif; penerimaan visual dan perilaku perangkat aktual tetap perlu review pengguna.

### Konsistensi Pengukuran dan rincian respons akhir — 21 Oktober 2026

Revisi Pengukuran mengikuti enam penyesuaian pengguna: feedback dan Detail teknis start/cancel berada di panel Kontrol pengukuran, terpisah dari footer aksi snapshot/sensor dan stream; badge memiliki tooltip sesuai status; penyebutan merek/jenis sensor di UI dihapus; rincian pengukuran diperluas; animasi proses diperbarui dengan penjelasan proses tetap tersedia; urutan serta lebar kartu dipertahankan. Riwayat tetap selebar halaman di bagian bawah, dengan pratinjau lima pengukuran dan tautan ke riwayat lainnya. Status gagal/dibatalkan memakai bahasa Indonesia, kode teknis berada di rincian, dan hasil stabil terdahulu tidak menggantikan hasil gagal terbaru.

Identitas, waktu, durasi, jumlah sampel, keluaran solenoid, delapan nilai pengukuran dan tiga statistik kestabilan ditampilkan dari pengukuran terkait. Respons terminal dipilih berdasarkan perangkat, ID operasi, nama command dan status terminal; field yang ditampilkan dibatasi whitelist. Durasi monotonic dan solenoid tidak direkonstruksi dari timestamp atau snapshot terbaru. Nilai nol, false, kemiringan negatif dan pecahan detik dipertahankan; data yang tidak tersimpan diberi Tidak tersedia. Hasil tidak dihitung ulang memakai konfigurasi gas lain saat ini. Tidak mengubah kontrak, database, firmware, permission maupun aturan keselamatan.

Form pengukuran mempertahankan pengaturan ketika panel aktif berubah menjadi kontrol pembatalan. Interval pengiriman sampel hanya aktif ketika emit_samples dipilih. Penjelasan proses mengikuti antrean/tahap yang tersedia dan pilihan pengiriman sampel; animasi dekoratif tidak mengklaim persentase kemajuan dan berhenti untuk reduced motion. Pembacaan sensor terakhir dibedakan dari hasil akhir.

Validasi pada backend/ melalui Bash WSL Ubuntu-24.04, dependency tersedia: php artisan test --compact --testsuite=Unit,Feature,Contract **99 test / 1.048 assertions lulus** pada SQLite in-memory; npm test **27 test lulus**; npm run build lulus. Fixture render tambahan memakai Laravel test dengan data buatan (**1 test / 6 assertions**), tanpa command perangkat. Chrome headless menguji fixture kosong/stabil/aktif/gagal/dibatalkan pada tema terang/gelap, viewport 1378/518 px: tooltip hover/Escape tetap di viewport, tidak ada overflow halaman, form/kontrol sesuai status, pengaturan tetap tersimpan dan reduced motion menonaktifkan animasi. Screenshot desktop diperiksa; ini bukan pengujian browser dashboard operasional atau HIL.

Source revisi serta dokumen progres/UX diselaraskan Windows–WSL memakai backup dan SHA-256. Perubahan pengguna sebelumnya dipertahankan, termasuk docs/dashboard-hardware-checklist.md di Windows yang tidak ditimpa. Tidak melakukan staging, commit, push atau command perangkat. Review pengguna pada dashboard aktual masih diperlukan.

### Zona waktu lokal, jarak kartu, dan pemulihan tombol Pengukuran — 20 Oktober 2026

Label ringkasan menjadi Pesan terakhir. Timestamp pada halaman detail perangkat (status, sensor/metadata, snapshot, histori, konfigurasi) memakai elemen time dengan instant UTC dan diformat mengikuti zona browser, termasuk DST; WIB/WITA/WIT tetap dikenali. Label zona pada footer halaman perangkat ikut menyesuaikan. Konversi dijalankan saat halaman dibuka, panel diperbarui dan jendela kembali fokus, tanpa request tambahan. Fallback tanpa JavaScript tetap WIB. Timestamp API/storage tetap UTC; agregasi hari pada halaman ringkasan dan timezone jadwal tidak diubah.

Jarak judul ke isi kartu workbench Pemantauan/Pengukuran dan aktivitas pemantauan dipadatkan dengan menghilangkan margin yang bertumpuk. Audit terhadap backup revisi sebelumnya menemukan perubahan template dan CSS bersama dari pekerjaan lanjutan Pengukuran; service kalkulasi N₂, projection readings dan handler JavaScript revisi sebelumnya tetap sama. Susunan Pengukuran terbaru di atas sensor serta desain proses/hasil dipertahankan. Copy kosong tidak lagi menyimpulkan Mesin baru hanya karena histori kosong.

Penyebab tombol Mulai pengukuran loading terus: wrapper Pengukuran memakai kelas visual stream-card, sementara handler memakainya sebagai identitas perilaku streaming. Pencarian data-stream-feedback menghasilkan null dan error terjadi sebelum try/finally serta sebelum HTTP request. Perilaku streaming sekarang memakai data-stream-card khusus, dan feedback awal masuk ke try/finally. Fixture hasil pengukuran tambahan juga dilengkapi owner/outlet wajib; tidak mengubah schema atau aturan tenancy.

Validasi dari backend/ melalui Bash WSL Ubuntu-24.04 dengan dependency tersedia: php artisan test --compact --testsuite=Unit,Feature,Contract **97 test / 1.001 assertions lulus** (SQLite in-memory), npm test **25 test lulus**, npm run build lulus, view cache dibersihkan. Regresi mencakup WIB/WITA/WIT, pergantian hari, DST, UTC tidak termutasi, render halaman serta submit pengukuran berhasil/gagal tanpa busy tersangkut. Chrome headless fixture lokal memakai CSS dan handler aktual, request dimock: viewport 1378/518 px, terang/gelap, jarak heading 8,25–9,75 px dan tanpa overflow horizontal; submit serta pemulihan error lulus. Ini bukan uji perangkat nyata atau browser dashboard operasional.

Source revisi dan dua dokumen progres/UX diselaraskan Windows–WSL dengan backup serta hash. Perubahan pengguna pada docs/dashboard-hardware-checklist.md dipertahankan di Windows, tidak ditimpa/disinkronkan otomatis. Tidak menjalankan command perangkat, migration, broker/HIL, staging, commit atau push. Review pengguna pada perangkat fisik tetap diperlukan untuk penerimaan UI akhir.

### Bantuan konfigurasi N₂, tooltip sinkronisasi, dan footer ringkas — 20 Oktober 2026

Revisi Pemantauan mengikuti persetujuan pengguna: label Dashboard tersinkron memakai permukaan tooltip yang sama dengan ikon bantuan, tanpa ikon tambahan atau title native. Tooltip dapat dibuka melalui hover mouse, fokus keyboard, klik/ketukan, ditutup lewat Escape/klik luar, dan mengikuti tema. Tombol Detail teknis pada footer desktop memakai tinggi baris teks agar kemunculan hasil aksi tidak mempertinggi kartu pada kondisi satu baris. Pada layar sempit baris boleh membungkus; perangkat dengan pointer kasar mempertahankan target sentuh 44 px.

Metadata gas lain dan revisi konfirmasinya sekarang tersedia segera setelah konfirmasi config.read/config.update yang relevan pada boot aktif, meskipun belum ada sampel sensor yang cocok. N₂ tetap menunggu O₂ valid dari perangkat/boot yang sama dan sampel setelah konfirmasi (memperhitungkan age_ms). Nilai belum diketahui tidak diasumsikan nol. Pada Pemantauan, tombol kecil Baca konfigurasi muncul di samping Belum tersedia hanya saat konfigurasi diperlukan dan pengguna memiliki config.view. Jika konfigurasi sudah valid tetapi sampel belum cocok, bantuan Baca sensor mengikuti devices.view_live. Tombol memakai API/admission/idempotency yang ada, menampilkan Membaca… selama pending dan mencegah klik berulang. Tidak ada command otomatis; pembaruan dari submenu Konfigurasi terlihat melalui refresh projection yang sudah ada. Setelah terminal respons bantuan, panel dilepas dari status pending sebelum refresh agar data baru segera dirender.

Validasi WSL dari backend/: **44 test PHP / 411 assertions** (DeviceNitrogenReadingTest, DeviceReadingsTest, DashboardPagesTest), **20 test JavaScript**, pemeriksaan sintaks JavaScript dan build Vite lulus; cache view dibersihkan. Regresi baru memeriksa metadata sebelum sampel, pergantian revisi, boot baru, pergantian tombol bantuan, larangan akses viewer dan tidak adanya command otomatis. Source revisi diselaraskan Windows–WSL dengan backup serta hash; tidak melakukan staging/commit pada revisi ini.

Chrome headless pada fixture lokal dengan CSS dashboard dan handler tooltip aktual: viewport desktop 1378 px, mode terang/gelap, tinggi kartu sebelum/sesudah hasil aksi sama (118,734375 px pada fixture); ukuran huruf ketiga label sama; hover, fokus, klik, Escape, kesamaan gaya popup dan posisi dalam viewport lulus. Pada viewport 512 px, footer membungkus tanpa overflow horizontal. Ini pemeriksaan fixture, bukan dashboard dengan data operasional atau pengujian Samsung A55 fisik. Tidak mengirim command hardware, menjalankan migration, integrasi broker, HIL, atau uji beban.

### Penutupan revisi Pemantauan 19 Oktober — 20 Oktober 2026

Status implementasi revisi Pemantauan yang disetujui: selesai. Footer memakai **Aksi terakhir · nama aksi · status**, ukuran huruf seragam dengan Dashboard tersinkron, serta garis vertikal tipis sebagai pemisah pada desktop; pada layar sempit baris membungkus tanpa garis vertikal. Metadata sensor dipadatkan dengan sumber/waktu tetap tersedia. Kebocoran teks directive Blade pada paragraf metadata diperbaiki; regresi mencakup status sensor tersedia maupun memakai metadata terakhir. Penyempurnaan ini melengkapi N₂ calculated, panel empat data pendukung, kartu kondisi/keselamatan sejajar dan blur modal tanggal 19 Oktober.

Validasi penutupan di Bash WSL, dari `backend/`, menggunakan dependency yang sudah tersedia: `php artisan test --testsuite=Unit,Feature,Contract` **94 test / 950 assertions lulus**, `npm test` **20 test lulus**, dan `npm run build` lulus. PHP memakai SQLite in-memory; build hanya menghasilkan aset lokal yang diabaikan Git. Pemeriksaan diff/encoding dilakukan pada source Windows. Screenshot pengguna menjadi bukti review visual desktop sebelum perbaikan paragraf terakhir, bukan verifikasi browser otomatis/Samsung A55. Tidak menjalankan integrasi broker, command perangkat, migration, HIL atau uji beban production pada penutupan ini.

Pengguna menyetujui checkpoint pekerjaan lama terlebih dahulu (**5305be5**), diikuti commit revisi Pemantauan 19 Oktober; pencatatan dan finalisasi Git dilakukan 20 Oktober setelah sesi dilanjutkan. Pengaturan proxy loopback yang sudah ada di WSL diselaraskan ke source Windows. Panduan hardware Windows yang lebih baru dipertahankan, dengan alamat operasional diganti placeholder sebelum masuk Git; salinan asli dicadangkan di luar repository. Konfigurasi `.env`, credential, dependency dan data runtime tetap lokal. Riwayat Git WSL diselaraskan melalui transfer lokal, tanpa pemasangan remote atau push.

Langkah berikutnya: review submenu lain sesuai arahan pengguna. Penerimaan akhir pada Samsung A55, HIL dan kapasitas fleet tetap gate terpisah; kelulusan unit/feature di atas bukan kelulusan production.

### Metrik N₂ calculated dan perapian Pemantauan — 19 Oktober 2026

Dua metrik utama sekarang N₂ calculated dan O₂ terkalibrasi. Tekanan absolut, O₂ mentah, parsial O₂ dan suhu memakai satu panel empat kolom (2×2 pada ponsel). Sumber pembacaan dan waktu penerimaan digabung. Kondisi perangkat memakai Solenoid valve, profil primary/backup/factory, serta Tidak ada alarm ketika jumlah alarm backend nol; tautan dan footer kondisi dihapus. Waktu snapshot tetap tersedia di detail/tooltip, alarm aktif tetap memakai seluruh record belum cleared. Kondisi dan keselamatan tekanan memiliki tinggi sejajar saat berdampingan; label Durasi clear tetap memakai nilai ms. Sinkronisasi dan feedback aksi berada dalam satu footer yang dapat membungkus di layar sempit; toast sukses aksi ringkasan tidak diulang. Blur modal dari revisi sebelumnya dipertahankan.

Kalkulasi backend hanya untuk tampilan: 100 − O₂ terkalibrasi − other_gases_percent, dengan clamp tampilan 0–100. Dasar gas lain adalah response config.read yang membawa nilai tersebut atau config.update yang mengonfirmasi applied_paths gas lain, dengan command cocok/completed, device dan boot sama. Untuk update, nilai berasal dari payload command terenkripsi yang telah dikonfirmasi. Konfirmasi relevan dipilih menurut uptime perangkat, bukan urutan kedatangan; sampel sebelum konfirmasi (termasuk age_ms bila tersedia) tidak dipasangkan dengan konfigurasi baru. Nilai belum diketahui tidak dianggap nol; boot baru membutuhkan konfirmasi gas lain pada boot tersebut. Revisi yang ditampilkan adalah revisi konfirmasi gas lain, bukan klaim seluruh konfigurasi terbaru. Tidak mengubah firmware, MQTT, lifecycle, hasil stable resmi atau data sensor tersimpan. Pengguna devices.view mendapat nilai turunan dan asumsi gas lain, tanpa memperoleh seluruh konfigurasi atau akses perangkat di luar scope.

Validasi WSL: **41 test PHP / 351 assertions** (DeviceNitrogenReadingTest, DeviceReadingsTest, DashboardPagesTest) dan **20 test JavaScript** lulus; build Vite dan pemeriksaan whitespace lulus. Pengujian PHP memakai SQLite in-memory; tidak menjalankan command perangkat. Query tambahan mengambil satu konfirmasi gas lain relevan, ditambah satu command jika sumbernya config.update; tidak memuat seluruh histori ke PHP. Tidak menambah polling atau pekerjaan kalkulasi untuk seluruh perangkat idle. Query basis data tetap bergantung pada volume pesan perangkat; kapasitas MySQL/production belum diuji beban. Review visual browser/Samsung A55 dan HIL belum diverifikasi langsung.

### Informasi operasional pada kartu kondisi — 17 Oktober 2026

Kartu Kondisi perangkat memuat perintah valve, SSID, profil Wi-Fi berbahasa Indonesia, kekuatan sinyal, versi firmware dan jumlah alarm aktif. Wi-Fi/firmware memakai snapshot boot aktif; nilai belum tersedia ditandai, RSSI 0 pada Wi-Fi tidak terhubung tidak ditampilkan sebagai sinyal. Jumlah alarm memakai query perangkat dengan cleared_at null tanpa limit riwayat 20; snapshot tanpa fault tidak menghapus ringkasan alarm. Tautan Alarm & keselamatan mengikuti akses submenu. Tooltip valve digabung dengan tooltip kartu, tetap menjelaskan sumber keluaran dan waktu laporan. Waktu snapshot berada di footer, dengan keterangan data tersimpan saat offline. Tinggi kartu mengikuti isi; tiga nilai sensor pendukung memakai kolom berjarak seragam.

Validasi WSL: **30 test / 299 assertions DashboardPagesTest**, build Vite, dan whitespace lulus. Regresi baru memeriksa 21 alarm aktif di luar batas riwayat, pengecualian alarm cleared/perangkat lain, escaping SSID, kondisi offline/disconnected, serta snapshot boot lama. Tidak menjalankan command hardware atau mengubah lifecycle firmware. Source diselaraskan dengan hash/backup dan view cache dibersihkan. Review visual browser serta HIL belum diverifikasi langsung; muat ulang browser untuk review.

### Indikator pembacaan sensor baru — 17 Oktober 2026

Tooltip hasil sensor menjelaskan Perbarui kondisi, Baca sensor dan pemantauan langsung. Kotak O₂/tekanan pada mode gelap memakai latar slate dan angka mint lembut; warna statis mode terang dipertahankan. Kilau CSS 700 ms dipicu ketika identitas pembacaan yang ditampilkan berubah, termasuk angka yang identik. Pembukaan halaman, polling identik, perubahan status tanpa pembacaan baru, serta data kosong tidak memicu kilau. Preferensi reduced motion menonaktifkan animasi. Efek menunjukkan penerimaan pembacaan yang ditampilkan, bukan keberhasilan pengukuran atau jaminan sampel sensor baru secara fisik; tidak mengubah API, freshness, atau lifecycle perangkat.

Validasi WSL: **29 test / 277 assertions DashboardPagesTest**, **20 test JavaScript**, build Vite dan whitespace lulus. Source diselaraskan dengan backup/hash. Pengujian unit mencakup pembacaan baru dengan angka sama, polling identik dan kondisi tanpa data; browser/render animasi serta hardware belum diverifikasi langsung. Muat ulang browser untuk memuat aset terbaru.

### Kartu ringkasan Pemantauan desktop/ponsel — 17 Oktober 2026

Review screenshot pengguna menunjukkan ruang kosong feedback dan ikon bantuan yang terpisah mengganggu kesejajaran, terutama pada Samsung A55. Revisi dibatasi pada kartu paling atas: grid status teratur, dua tombol sama lebar dengan tinggi sentuh minimal 44 px, waktu pesan satu baris penuh pada layout sempit, serta indikator sinkronisasi kecil tanpa kedua ikon bantuan. Feedback disembunyikan dari layout saat belum ada respons; error dan detail teknis tetap dapat tampil. Tidak mengubah handler command, data perangkat, atau kartu lainnya.

Validasi WSL: DashboardPagesTest **29 test / 277 assertions**, build Vite, dan whitespace lulus. Aset dibangun dan view cache dibersihkan; source diselaraskan dengan verifikasi hash dan backup. Browser otomatis tidak tersedia, sehingga belum ada verifikasi render langsung pada Samsung A55. Muat ulang halaman desktop dengan Ctrl+F5 dan reload halaman ponsel untuk review jarak, tombol, serta feedback setelah aksi.

### Perapian halaman pemantauan setelah review screenshot — 17 Oktober 2026

Ringkasan status dan tombol pembacaan digabung dalam panel biasa; indikator sinkronisasi dan feedback berada di dalamnya. Kartu stream memakai satu pembungkus dan satu area status untuk start/stop, countdown, serta error; detail respons stream tersedia melalui dialog terpisah dari respons aksi pembacaan. Kondisi perangkat pada Pemantauan tidak mengulang FSM, operasi aktif dan waktu pesan. Proporsi sensor/kontrol dirapikan. Pratinjau riwayat menampilkan lima perintah sensor terbaru beserta kegagalan dan identitas yang dapat dibuka; tautan menuju Riwayat aktivitas mempertahankan akses ke daftar lengkap yang disediakan halaman tersebut. Tidak menghapus data histori atau mengubah lifecycle/API perangkat.

Validasi WSL: **29 test / 277 assertions DashboardPagesTest** memakai SQLite in-memory dan **19 test JavaScript** lulus; build Vite dan pemeriksaan whitespace lulus. Regresi memeriksa batas pratinjau tanpa menghilangkan histori, status stream tunggal, pesan error, pemulihan tombol mulai, scope serta pembacaan tanpa command tambahan. Source dicocokkan hash, dicadangkan, dan diselaraskan ke WSL. Browser otomatis belum tersedia; review visual nyata dan interaksi hardware setelah revisi ini belum diverifikasi. Tidak menjalankan consumer, worker, migration atau command hardware. Muat ulang browser dengan Ctrl+F5 setelah service dashboard lokal berjalan.

### Draft desain dashboard menyeluruh — 16 Oktober 2026

Atas permintaan pengguna, dashboard mendapat styling bersama berdasarkan screenshot Nitromax Bridge: palet terang/gelap, sidebar, kartu, tabel, kontrol, tooltip kecil dan layout responsif diseragamkan. Entry `app.css` menggunakan `dashboard.css`; tidak menambah dependency atau mengganti stack. Form administrasi dibuka sesuai kebutuhan, label operator dirapikan, aksi perangkat menjadi toolbar biasa, dan hasil teknis yang sudah disensor berada pada dialog. Heading owner · outlet dan submenu tebal dipertahankan; ringkasan perangkat tidak lagi mengambang.

Presentasi stream menambahkan stop di dekat kontrol dan perkiraan countdown dari acceptance backend. Nol tidak mengubah lifecycle, membuat hasil sukses, atau mengirim perintah otomatis. Alarm tekanan belum cleared tetap tampil pada seluruh submenu saat offline. Panel keselamatan menampilkan durasi aman yang dilaporkan snapshot boot aktif beserta waktu asal, tanpa menghitung maju di browser. Riwayat OTA perangkat ikut diperbarui dari projection. Permission/scope, konfirmasi, idempotency, unit tekanan absolute, hasil stable resmi, dan otoritas firmware tetap dipertahankan. Rincian dan batas desain ada pada [panduan UI operator](docs/dashboard-operator-ux.md).

Validasi agen di WSL: **85 test / 854 assertions** Unit/Feature/Contract SQLite in-memory lulus; setelah satu tambahan regresi snapshot safety dan penyempurnaan akhir, **28 test / 259 assertions** DashboardPagesTest lulus. **18 test JavaScript**, build Vite final dan `git diff --check` lulus. Halaman login service lokal merespons **HTTP 200**. Source terkait dicocokkan hash sebelum penyalinan, dicadangkan, diselaraskan ke WSL, kemudian aset dibangun dan kompilasi view lama dibersihkan. Tidak mengubah `.env`, konfigurasi tunnel, consumer/queue, kontrak MQTT atau firmware; tidak mengirim command hardware, migration, staging atau commit.

Browser otomatis tidak tersedia. Pemeriksaan visual/interaksi browser, ukuran layar pengguna, latensi nyata dan HIL setelah revisi ini belum dinyatakan lulus. Ini draft implementasi untuk review pengguna, bukan kelulusan seluruh Bab 28 atau production. Pengguna cukup memuat ulang dashboard dengan Ctrl+F5 untuk melihat hasil; consumer/queue tidak perlu dimulai ulang khusus perubahan desain ini.

### Perbaikan aksi dashboard melalui HTTP LAN - 14 Oktober 2026

Pengguna melaporkan Baca sensor gagal di ponsel melalui IP LAN, sementara akses localhost laptop tetap bekerja. Screenshot menunjukkan pembaruan data masih aktif, toast gagal, dan label Tersimpan yang menyesatkan. Inspeksi source menemukan pemanggilan langsung crypto.randomUUID untuk Idempotency-Key; API ini membutuhkan secure context, sedangkan HTTP IP LAN tidak mendapat pengecualian localhost. Ini penyebab kuat yang cocok dengan gejala, tetapi log browser ponsel belum diperoleh dan perpindahan SSID belum dinyatakan sebagai penyebab.

Frontend sekarang memakai randomUUID bila tersedia, dengan fallback UUID v4 dari crypto.getRandomValues untuk HTTP LAN. Tidak memakai Math.random dan tidak mengubah message_id command yang tetap dibuat backend. Jika sumber acak browser tidak tersedia, aksi berhenti sebelum pengiriman dengan pesan spesifik. Jalur error tombol/form menampilkan Permintaan gagal, bukan Tersimpan ketika response tidak ada. Tidak mengubah session, CSRF, permission, firewall, atau protokol MQTT.

Validasi agen: **17 test JavaScript** lulus, termasuk fallback tanpa randomUUID, bit versi/variant UUID, pemanggilan native, dan kegagalan tanpa cryptography; build Vite serta git diff --check lulus. Source diselaraskan Windows–WSL dengan hash dan backup. Belum menguji interaksi pada ponsel asli atau mengirim command perangkat. Muat ulang halaman ponsel agar asset baru dipakai, kemudian coba satu Baca sensor; jika masih gagal, periksa detail teknis dan riwayat command sebelum mencoba ulang. Tidak perlu restart consumer/queue worker untuk perubahan frontend ini.

### Navigasi, pencarian, dan pemantauan perangkat - 13 Oktober 2026

Sidebar memakai Pemantauan & Kendali dan toggle tema ikon seperti login. Judul Ringkasan & perangkat diselaraskan; empat metrik dan pendaftaran memiliki bantuan yang dapat dibuka dengan mouse, sentuhan atau keyboard. Delapan submenu perangkat ditempatkan menjorok langsung di bawah menu ringkasan, hanya pada detail perangkat dan mengikuti izin. Label idle tetap **Idle** sesuai permintaan pengguna; status FSM dan istilah **Terbuka/Tertutup** konsisten pada ringkasan/detail. Sumber valve memakai pemilihan laporan atau derivasi FSM boot aktif yang sama, dengan query batch pada halaman ringkasan; bukan sensor posisi fisik.

Pesan terakhir (WIB) sekarang mencatat penerimaan setiap response/event valid yang berhasil diproses dalam transaksi, termasuk retry identik dan pesan terlambat. Waktu ini tidak mengubah urutan projection, status online, boot, atau freshness sensor. Payload invalid/konflik dan transaksi gagal tidak memperbaruinya. Consumer yang sudah berjalan perlu dimulai ulang untuk memakai source baru.

Riwayat Pemantauan mencakup snapshot, sensor read, start/stop stream dengan seluruh status, termasuk selesai/gagal/kedaluwarsa. Filter diterapkan sebelum limit 20 sehingga command lain tidak menyembunyikan riwayat sensor. Waktu pembuatan, publish, acceptance dan respons akhir ditampilkan; Riwayat aktivitas tetap menampilkan seluruh jenis command. Tidak membuat log/lifecycle kedua.

Pencarian sidebar menyediakan rekomendasi menu berdasarkan tautan yang berizin, alias Indonesia/Inggris dan toleransi typo. Pencarian perangkat dilakukan server-side dalam scope owner/device, memakai nama atau substring hardware ID, maksimal delapan hasil; hardware ID tidak dikoreksi secara fuzzy. Request didebounce/dibatalkan saat query berubah, navigasi keyboard tersedia, hasil tidak dirender sebagai HTML mentah. Implementasi deterministik tanpa layanan AI eksternal atau dependency baru; belum mencakup pencarian isi log, konfigurasi atau seluruh entitas bisnis. Pencocokan nama memindai scope yang berizin dalam chunk, sehingga perlu profiling/index pencarian tambahan jika fleet menjadi sangat besar.

Validasi agen di WSL: **83 test / 800 assertions** Unit/Contract/Feature dengan SQLite in-memory, **13 test JavaScript**, dan build Vite lulus. Regresi mencakup isolasi pencarian lintas owner/device, typo, histori terminal yang tertutup limit, konsistensi valve/navigasi, dan waktu penerimaan tanpa regresi boot/FSM. Dua kegagalan awal berasal dari fixture test tanpa wire_payload dan ekspektasi escaping teks statis; diperbaiki tanpa melonggarkan implementasi. Source Windows–WSL diselaraskan setelah pemeriksaan hash dan backup. Browser tidak tersedia; review visual laptop/mobile, integrasi MySQL untuk query batch baru, dan pengujian broker/HIL ulang belum dilakukan. Tidak menjalankan perangkat/consumer operasional, migration, staging atau commit. Langkah review ada di [panduan UI operator](docs/dashboard-operator-ux.md#review-pembaruan-13-oktober-2026).

### Penyempurnaan halaman login - 13 Oktober 2026

Panel autentikasi menggunakan teks Pemantauan & Kendali. Tombol tema pada layout autentikasi menjadi ikon bulan/matahari dengan tooltip dan aria-label mengikuti aksi; preferensi tema tetap memakai penyimpanan lokal yang sudah ada. Login mendapat tombol tampil/sembunyikan sandi dan indikator Memproses... dengan spinner serta pencegahan submit ganda. Validasi browser, POST Laravel, CSRF dan autocomplete tetap digunakan; password tidak disimpan oleh JavaScript. Kontrol dipulihkan saat Back/Forward dan sandi kembali disembunyikan.

Implementasi memakai komponen Blade, stylesheet dashboard melalui Vite/Tailwind, dan entry JavaScript auth kecil tanpa dependency baru. Animasi menghormati prefers-reduced-motion. Layout autentikasi bersama turut memakai label/ikon tema baru; perilaku form ganti password tidak diubah.

Validasi agen di WSL: **21 test / 164 assertions** DashboardPagesTest lulus dengan SQLite in-memory. Smoke logika memakai DOM tiruan memeriksa reveal, form invalid, loading/submit ganda, pageshow dan tema; GET login testing menghasilkan 200 dengan CSRF, kontrol dan asset auth ter-render. Build Vite lulus. Source diselaraskan Windows–WSL dengan hash/backup. Browser tidak tersedia; pemeriksaan visual dan interaksi browser nyata belum dilakukan. Tidak mengubah akun, database operasional, MQTT, firmware, staging atau commit.

### Pemulihan koneksi consumer - 11 Oktober 2026

Pengguna melaporkan consumer berhenti dengan DataTransferException 66 setelah PINGRESP tidak diterima. Inspeksi library terpasang dan transport membuktikan reconnect belum ditangani; penyebab jaringan/broker kehilangan ping belum terkonfirmasi. Ini bukan bukti error sensor, valve, atau database.

Consumer sekarang menangani kegagalan socket/koneksi sementara dengan jeda bertahap 1–30 detik. Setiap percobaan memakai client ID yang sama, cleanSession=false, object client baru tanpa buffer parsial lama, dan subscribe ulang scope yang sama. Heartbeat ditandai disconnected ketika koneksi gagal. Publisher tidak diubah. Error credential/TLS/config serta exception handler/database tetap keluar; PUBACK tetap hanya setelah handler berhasil. Berhenti normal tidak memulai reconnect walaupun pengiriman DISCONNECT gagal. Pemulihan tidak menerbitkan ulang command perangkat, dan tidak menjamin queue broker jika persistence/retensinya tidak tersedia.

Launcher `backend/scripts/hardware-consumer.php` menggantikan blok PHP panjang pada panduan hardware, memakai guard target/environment yang sama serta stable client ID lama. Tidak membuat credential baru atau mengubah konfigurasi perangkat. Log retry hanya memuat kelas/kode error dan jeda. Panduan membedakan escape terminal dari error MQTT dan melarang consumer ganda dengan client ID sama.

Validasi agen: **77 test / 757 assertions** Unit/Contract/Feature di WSL menggunakan SQLite in-memory lulus. Lima regresi baru mencakup cabang ping timeout asli library dengan socket palsu, reconnect/subscription/session ID, capped backoff, credential gagal, handler gagal tanpa ACK/retry, serta penghentian normal. Guard launcher menolak environment testing sebelum koneksi broker. Source dan panduan diselaraskan ke WSL dengan hash/backup. Belum menjalankan integrasi broker hidup, menguji gangguan jaringan nyata, atau melakukan HIL ulang. Tidak menjalankan consumer operasional, queue worker, migration, flash, staging atau commit.

### Revisi dashboard setelah laporan hardware - 10 Oktober 2026

Pengguna melaporkan telah menguji hardware langsung dan menemukan pembaruan operasi/valve/sensor tidak konsisten, navigasi terlalu panjang, serta formulir dan histori terlalu teknis. Laporan ini adalah bukti pengguna, bukan kelulusan seluruh HIL. Belum ada bukti terukur bahwa laptop menjadi penyebab jeda tombol.

Pekerjaan 9 Oktober sempat tertahan batas kuota dan diselesaikan pada 10 Oktober. Halaman perangkat dipisahkan melalui sidebar sesuai tugas/izin; kontrol pengukuran dan streaming ditempatkan dekat pembacaan. Pembaruan local memakai GET projection pendek dan berurutan, berhenti saat tab tersembunyi, dengan status gagal/pulih; tidak membuat polling MQTT tersembunyi. Production tetap dapat menerima SSE. Nama operasi menggantikan ID sebagai informasi utama; detail penelusuran tetap tersedia.

Valve menggunakan laporan output pada boot aktif atau derivasi FSM yang dilabeli, bukan klaim posisi fisik. Metadata sensor tidak lagi hilang hanya karena sampel yang lebih ringkas masuk. Pembacaan diurutkan numerik berdasarkan uptime. Snapshot lama tidak menimpa FSM/operasi yang lebih baru; sampel terlambat tidak membuka kembali measurement terminal. Reset fault memilih alarm latched aktif dan admission mengizinkan idle/error tanpa operasi aktif sesuai V2.4. Otoritas keselamatan tetap firmware.

Pembuatan jadwal memakai harian/mingguan, hari, waktu dan dropdown zona waktu; kontrak cron backend tetap. Histori mendapat kartu outlet dan grafik titik stabil/penanda kegagalan, dibatasi record pada halaman aktif dengan label eksplisit. Rentang keep-alive tetap 15–120 detik sesuai tabel konfigurasi V2.4. Keputusan UX, batas data dan panduan review ada di [revisi UI operator](docs/dashboard-operator-ux.md).

Validasi agen di WSL: **72 test / 718 assertions** Unit/Contract/Feature dengan SQLite in-memory, **11 test JavaScript**, serta build Vite lulus. Test reset semula gagal karena request test tidak memiliki header idempotency wajib; header diperbaiki tanpa melonggarkan API. Source diselaraskan Windows–WSL dengan hash dan backup sebelum penyalinan. Test bukan operasi terhadap database lokal/hardware.

Browser tidak tersedia untuk inspeksi agen. Review visual, latensi aktual, pengulangan integrasi MySQL/Redis/MQTT dan HIL versi UI ini masih perlu dilakukan. Countdown stream, grafik perjalanan sampel/progress, clear-window aktual dan analitik lintas halaman belum dinyatakan selesai. Tidak menjalankan consumer/worker/broker, migration, flash, staging atau commit. Panduan hardware/simulator telah diberi peta menu baru.

### Persiapan pengujian dashboard dengan hardware - 8 Oktober 2026

Tersedia [panduan hardware](docs/dashboard-hardware-checklist.md) terpisah dari simulator: pemeriksaan source/service/antrean, pembukaan dashboard, monitor MQTT, consumer dengan scope hardware tunggal, queue worker, pembacaan awal, measurement bertahap, pemulihan, penutupan, dan pencatatan bukti. Endpoint dan identitas operasional dimasukkan operator di terminal; tidak disimpan pada panduan baru. Tahap awal tidak membuka valve; measurement memerlukan verifikasi rig oleh operator. Kalibrasi, pressure trip, perubahan Wi-Fi, OTA dan HIL recovery mempunyai gate terpisah.

Script `backend/scripts/hardware-preflight.php` hanya membaca konfigurasi, database lokal, cache/queue Redis, assignment, jadwal dan pekerjaan tertunda. Tidak terhubung broker, mem-publish command, menghapus antrean, atau mengubah data. Exit 0 hanya kesiapan backend untuk koneksi, bukan kelulusan hardware. Guard menolak environment selain local, config cache, dan database yang tidak sesuai. Operasi lama/antrean tidak kosong harus ditinjau sebelum worker dijalankan; consumer khusus tidak mengisolasi shared queue.

Inspeksi menemukan ISO timestamp mentah pada binding SQL histori kalibrasi dan alarm cleared. Keduanya kini dikonversi menjadi objek UTC, mempertahankan null untuk waktu kalibrasi tidak diketahui dan fallback waktu penerimaan untuk alarm cleared sesuai perilaku sebelumnya. Empat regresi menguji kedua jalur dengan waktu UTC/null serta deduplikasi. Perbaikan tidak mengubah kontrak, timezone storage, admission atau otoritas safety firmware.

Validasi agen di WSL: **65 test / 653 assertions** Unit/Contract/Feature lulus menggunakan SQLite in-memory; PHP lint preflight lulus dan guard environment testing menolak dengan exit 1 sesuai harapan. Pengujian pertama menemukan fixture details kosong terserialisasi sebagai array; fixture tes diperbaiki menjadi object sesuai schema sebelum suite lulus. Belum mengulang integrasi MySQL untuk dua jalur baru, belum menjalankan preflight pada database operasional, dan belum menjalankan broker/hardware. Source/dokumen persiapan diselaraskan ke WSL dengan pemeriksaan hash. Tidak ada migration, flash, staging atau commit.

Catatan mode terang/gelap: source tombol persisten dan CSS sudah disalin ke WSL pada pekerjaan sebelumnya. **18 test dashboard / 117 assertions** serta smoke logika tema lulus. Build asset setelah perubahan tema sebelumnya tertahan batas kuota; pengguna telah diberi perintah build, tetapi hasil build/review visual belum dilaporkan. Panduan hardware memuat langkah build jika belum dilakukan. Ini tidak mengubah kelulusan backend di atas.

### Konsistensi waktu dashboard - 8 Oktober 2026

Audit source menemukan datetime UTC mentah pada histori measurement/command, alarm/audit, heartbeat MQTT, firmware, jadwal, dan token POS. Formatter presentasi terpusat kini menampilkan waktu dalam Asia/Jakarta (WIB), termasuk panel perangkat dinamis, timestamp sinkronisasi NTP snapshot, dan konfigurasi. Nilai kosong tetap kosong/placeholder; konversi tidak memutasi objek datetime model. Ringkasan pengukuran stabil hari ini menggunakan rentang hari WIB dengan batas awal/akhir dikonversi ke UTC.

Jadwal berikutnya ditampilkan dalam zona jadwalnya, dengan label zona eksplisit (termasuk offset untuk zona DST). Input kedaluwarsa POS dilabeli zona waktu browser sesuai perilaku input datetime-local yang sudah ada. Detail teknis JSON diberi label timestamp API dalam UTC. Database, API/MQTT, ekspor CSV, dan clock operasi tetap tidak diubah. Acuan: Role Project V2.4 glosarium UTC, Bab 25.1, dan Bab 29.4. WIB adalah pilihan presentasi dashboard saat ini, bukan kewajiban semua pengguna produk memakai WIB.

Validasi agen: **21 test / 127 assertions** untuk DashboardPages dan DashboardTime lulus di WSL dengan SQLite in-memory. Cakupan meliputi render halaman berisi data dan panel dinamis, pergantian tanggal UTC/WIB, null, objek Carbon tidak termutasi, zona jadwal/DST, dan batas hari lokal. Build Vite berhasil. Source diselaraskan ke WSL dengan verifikasi hash sebelum penyalinan dan cadangan di luar repository. Tidak ada migration, operasi broker/perangkat, staging, atau commit. Review visual browser setelah perubahan belum dilakukan; lakukan hard refresh dan cek waktu sesuai checklist.

### Perbaikan datetime live sample - 8 Oktober 2026

Laporan pengguna: consumer berhenti dengan MySQL 1292 saat measurement memakai live sample. `storeMeasurementSample()` mengirim ISO timestamp MQTT langsung melalui Query Builder `updateOrInsert()`; jalur tersebut tidak menerapkan datetime cast Eloquent. Perbaikan mengikat timestamp sebagai objek UTC sebelum penyimpanan SQL, mempertahankan null ketika waktu perangkat belum valid. Payload pesan tetap mempertahankan timestamp wire aslinya. Tidak mengubah kontrak, schema database, batas operasi, atau waktu perangkat.

Tiga kasus regresi mencakup UTC dengan pecahan detik, UTC detik penuh, waktu tidak valid/null, deduplikasi, serta larangan memperlakukan sample sebagai hasil final. Suite Unit/Contract/Feature di WSL dengan SQLite in-memory lulus **56 test / 583 assertions (exit 0)**. Probe MySQL pada tabel TEMPORARY terpisah mereproduksi error 1292 untuk binding ISO mentah dan meluluskan tiga binding yang diperbaiki. Tabel sementara dibersihkan; tabel/data operasional tidak diubah oleh probe. Bukti probe bukan pengulangan end-to-end broker.

Source dan test sudah diselaraskan ke WSL. Consumer belum dijalankan ulang oleh agen. Exception database tetap tidak ditelan: transaksi harus berhasil sebelum PUBACK. Pemulihan memakai consumer dengan client ID persistent yang sama; redelivery bergantung pada sesi/pesan yang masih disimpan broker. Periksa terminal/status measurement lama sebelum membuat measurement baru. Tidak memerlukan migration, seed, atau build asset. Tidak ada staging/commit.

### Checkpoint UX perangkat — 6 Oktober 2026

Penutupan pekerjaan dilanjutkan pada 7 Oktober: menyelesaikan sinkronisasi perbaikan terakhir pada inisialisasi editor, tombol muat ulang nilai form, format JavaScript, dan dokumentasi ke WSL. Perubahan awal dan hasil suite lengkap di bawah berasal dari 6 Oktober; review visual dan pengujian broker sesudah perubahan tetap belum dinyatakan lulus.

Verifikasi akhir 7 Oktober: **16 test dashboard / 73 assertions**, **7 test JavaScript**, dan build Vite lulus di WSL (exit 0). `git diff --check` bersih di Windows dan WSL; 32 path perubahan/untracked Windows lolos pemeriksaan UTF-8 tanpa BOM, LF, dan newline akhir. Ini adalah pengujian terarah atas sisa perubahan frontend/render, bukan pengulangan integrasi MQTT atau HIL.

Laporan pengguna: checklist simulator dijalankan sesuai skenario; screenshot menunjukkan command pembacaan completed, measurement baru completed/stable, dan histori lama expired. Keluhan berikutnya berfokus pada hasil pembacaan yang kurang terlihat, pengaturan berbasis JSON, alur measurement, dan jeda tombol. Ini adalah bukti pengguna pada UI sebelum perubahan berikut, bukan hasil pengujian ulang agen terhadap broker.

Perubahan tahap ini:

- Respons `sensor.read` memperbarui projection sensor. Respons dari boot berbeda atau pembacaan dengan uptime lebih lama tidak menimpa data sensor baru; lifecycle command tetap dicatat. Snapshot dari boot lama juga tidak mengganti boot projection saat ini.
- Halaman perangkat menampilkan sumber, waktu penerimaan WIB, dan ID pembacaan. Nilai sensor yang sama tetap dapat dikenali sebagai pembacaan baru. Valve hanya dinyatakan diketahui jika snapshot boot saat ini memuat perintah valve; ini bukan sensor posisi fisik.
- Panel kondisi, hasil snapshot, sensor, safety, konfigurasi, hasil measurement, dan riwayat diperbarui dari GET database setelah event/terminal. Tidak membuat MQTT command saat membuka atau memperbarui panel. Form yang sedang diisi dipertahankan.
- Konfigurasi tersimpan ditampilkan per kelompok beserta revisi/waktu. Editor memakai seluruh path yang didukung validator backend, hanya mengirim nilai yang berubah, meminta alasan dan konfirmasi, serta mempertahankan expected revision. Kelompok pressure memerlukan `safety.configure`; konfigurasi lengkap tidak dibuka hanya dengan izin `devices.view`.
- Form Wi-Fi primary/backup menggantikan JSON; factory hanya dibaca. Password tidak diisi otomatis, perubahan tetap staged verify/commit. Reveal tetap memakai audit dan dibersihkan setelah 60 detik atau saat tab disembunyikan.
- Measurement memakai detik pada input utama, feedback status pada form, dan ringkasan hasil stabil. Tombol menunjukkan pengiriman segera dan menunggu status terminal sebelum diaktifkan kembali untuk aksi yang sama. Belum ada grafik sampel atau countdown streaming.
- SSE menyediakan koneksi singkat (`once=1`) yang dipakai halaman pada environment local, cursor awal menghindari replay notifikasi historis, dan tab tersembunyi menutup stream. Ini mengurangi waktu worker web lokal ditempati SSE 25 detik. Penyebab/penurunan latency end-to-end pada laptop pengguna belum diukur; bukan kesimpulan bahwa hardware laptop bermasalah.

Validasi agen di WSL: **53 test / 556 assertions** Unit+Contract+Feature lulus, **7 test JavaScript** lulus, build Vite berhasil. Database tes SQLite in-memory; tidak menjalankan migration/seed pada database dashboard, broker, atau hardware. Source perubahan disalin ke WSL dan asset dibangun di sana; salinan source sebelumnya disimpan sementara di luar repository. Tidak ada staging/commit.

Pemeriksaan browser langsung tahap ini belum berhasil: inventory browser kosong dan in-app browser tidak tersedia. Render Blade, izin/scope, fixture respons, payload helper, dan build teruji; hasil visual/interaksi browser setelah perubahan masih harus mengikuti [checklist simulator](docs/dashboard-simulator-checklist.md). Cakupan baru ini belum membuktikan semua Bab 28, seluruh konfigurasi perangkat, atau HIL lulus. Temuan sensor/valve pada catatan 5 Oktober di bawah adalah kondisi historis yang ditangani tahap ini.

- Role Project V2.4 sudah disahkan oleh pengguna dan tetap menjadi source of truth normatif.
- Base code V1 sudah dibangun sebagai monorepo firmware, backend, kontrak, simulator, dan infrastruktur.
- Provisioning konteks Codex, lingkungan backend WSL, dan dashboard lokal sudah dilakukan. Pengujian backend dan integrasi terbatas dengan perangkat simulasi telah berhasil sesuai cakupannya. Tahap aktif adalah perbaikan dashboard dan kesesuaian Bab 28 sebelum integrasi firmware melalui dashboard.
- OTA belum diuji dan sengaja akan diuji bersama backend/integrasi.
- Repository belum dapat disebut production-ready.

Sumber keputusan normatif dan baseline firmware: penegasan pengguna pada 30 September 2026. Status backend terbaru bersumber dari output dan laporan pengguna dalam sesi 1–3 Oktober 2026 serta inspeksi source pada 3 Oktober 2026; batas buktinya dijelaskan di bawah.

## Baseline repository

| Item | Kondisi saat pemeriksaan sebelum penulisan konteks | Sumber |
|---|---|---|
| Commit baseline | `69beaa6f05f4843885e0184b4e7422e3cf0ea3de` | Pemeriksaan Git |
| Pesan commit | `chore(repo): establish Role Project V2.4 baseline` | Pemeriksaan Git |
| `main` | Menunjuk commit baseline | Pemeriksaan Git pada tahap analisis |
| Branch pekerjaan konteks | `chore/codex-project-context` | Pemeriksaan Git |
| Working tree sebelum penulisan | Bersih | Pemeriksaan Git |
| Remote | Belum dikonfigurasi | Pemeriksaan Git |
| Identitas GitHub untuk remote berikutnya | Akun kerja `rnddigiponic`, bukan akun pribadi | Keputusan pengguna; bukan bukti login atau remote terpasang |

Pekerjaan konteks ini menambahkan `AGENTS.md`, `firmware/AGENTS.md`, `backend/AGENTS.md`, dan `PROJECT_STATUS.md` sebagai perubahan dokumentasi yang terpisah dari baseline. Perubahan konteks ini tidak mengubah source/runtime, dependency, konfigurasi perangkat, ataupun hasil validasi baseline. Kondisi working tree pada tabel merupakan snapshot sebelum penulisan empat file tersebut.

### Checkpoint source backend dan kesesuaian salinan

Pemeriksaan read-only pada 3 Oktober 2026 menemukan kedua repository (Windows untuk penyuntingan dan WSL untuk eksekusi backend) berada pada HEAD `a30932128a636445ff771362fc51444d2c2198a0`, pesan `docs: add Codex project guidance and project status`, pada branch `chore/codex-project-context`, tanpa remote. Ini adalah commit dokumentasi setelah baseline `69beaa6`, bukan commit yang memuat perbaikan backend berikutnya.

Audit mencakup 465 file tracked dan untracked yang tidak diabaikan Git. Sebanyak 454 file sama byte-per-byte; 11 file pengaturan Git (`.gitattributes` dan sejumlah `.gitignore`) hanya berbeda CRLF/LF. Setelah normalisasi CRLF menjadi LF, tidak ditemukan perbedaan isi atau file source yang hilang pada salah satu salinan. Ketiga perbaikan backend dan ketujuh file test/fixture di bawah sama byte-per-byte. `git diff --check` bersih pada kedua salinan. File ignored, dependency, konfigurasi rahasia, artefak, dan data service berada di luar cakupan perbandingan ini. Perbedaan line ending lama tidak diperbaiki dalam pekerjaan checkpoint.

Perubahan implementasi yang menjadi dasar hasil backend terbaru, relatif terhadap HEAD tersebut:

| File | Perubahan dan alasan |
|---|---|
| `backend/routes/console.php` | Memberi nama pada scheduled callback sebelum `onOneServer()`, mengatasi kegagalan bootstrap Laravel |
| `backend/bootstrap/app.php` | Menghapus import global `Throwable` yang tidak berpengaruh dan memicu PHP warning |
| `backend/app/Domain/Fleet/Device.php` | Menetapkan `DeviceFactory` secara eksplisit melalui `UseFactory`, mengatasi resolusi namespace factory |
| `backend/tests/Fixtures/RedisWorkerProbe.php` | Job penanda untuk membuktikan eksekusi oleh proses queue worker terpisah |
| `backend/tests/Integration/RedisQueueWorkerTest.php` | Pengujian Redis queue dengan prefix acak dan opt-in |
| `backend/tests/Integration/MqttInboundResponseTest.php` | Penerimaan respons dari broker, lifecycle, deduplikasi, dan rollback data uji |
| `backend/tests/Fixtures/MqttPipelineConsumer.php` | Consumer uji terbatas yang menjalankan client dan processor backend dalam proses terpisah |
| `backend/tests/Integration/MqttCommandPipelineTest.php` | Command service, Redis queue, publisher worker, broker, respons simulasi, dan hasil MySQL yang di-commit |
| `backend/tests/Fixtures/ScopedMqttConsume.php` | Launcher per proses untuk command `mqtt:consume` sebenarnya, dengan topik simulasi dan client ID khusus |
| `backend/tests/Integration/MqttConsumerRestartTest.php` | Penerimaan respons yang dikirim saat consumer mati setelah consumer baru memakai sesi MQTT yang sama |

Hasil pengujian terbaru berlaku pada working copy dengan perubahan tersebut, bukan pada HEAD dokumentasi saja. Pengaitan hasil eksekusi dengan salinan WSL berasal dari laporan pengguna dan perbandingan source; pemeriksaan checkpoint ini tidak menjalankan ulang pengujian integrasi. Ketiga `AGENTS.md` dan aturan produk tidak diubah oleh checkpoint ini.

## Implementasi yang terlihat pada source

Inspeksi repository menemukan modul firmware untuk driver, kontrol/FSM, task, network, protocol, storage, diagnostics, dan LCD; serta backend untuk API/dashboard, command service, messaging worker, tenancy, POS, scheduling, dan pengelolaan firmware. Kontrak MQTT/HTTP, simulator, konfigurasi Compose, dan workflow CI juga tersedia.

Pemeriksaan statis menemukan 54 registrasi `RUN_TEST` pada 16 direktori suite native dan 51 file schema MQTT. Ini memverifikasi struktur/jumlah pada source, bukan keberhasilan eksekusi.

Keberadaan modul atau workflow tidak membuktikan seluruh perilaku, integrasi, atau CI telah lulus.

## Hasil pengujian dan sumber klaim

| Pengujian | Status terbaru | Tanggal/snapshot | Sumber dan batas klaim |
|---|---|---|---|
| Native firmware | Berhasil 54/54 test case | 30 September 2026; snapshot yang menjadi `69beaa6` | Laporan pengguna; tidak dijalankan ulang dalam pekerjaan konteks |
| Host firmware | Berhasil untuk seluruh skenario yang tercantum pada output pengujian | 30 September 2026; snapshot yang menjadi `69beaa6` | Laporan pengguna; tidak menambah asumsi mengenai skenario di luar output |
| Build ESP32 | Environment `nitropurity_esp32` berhasil | 30 September 2026; snapshot yang menjadi `69beaa6` | Laporan pengguna; bukan bukti OTA berhasil |
| HIL firmware | Lulus sementara | Tanggal rinci dan identitas BIN belum dicatat di repository | Pernyataan pengguna berdasarkan pengujian pengguna; bukan kelulusan seluruh acceptance criteria/production gate |
| OTA | Belum diuji | Direncanakan bersama backend/integrasi | Penegasan pengguna |
| Backend dan integrasi | Suite dasar dan empat skenario integrasi terbatas berhasil; bukan kelulusan seluruh integrasi | WSL, source setelah perbaikan dan penambahan test | Output pengguna; rincian dan batas cakupan di bawah |

Pengguna menegaskan bahwa setelah native test, host test, dan build ESP32 tersebut, source hanya di-commit menjadi baseline `69beaa6` tanpa perubahan logis source. Hubungan hasil pengujian dengan snapshot baseline berasal dari penegasan ini; pekerjaan konteks tidak mereproduksi pengujian tersebut.

Checkpoint lama mencatat keberhasilan contract test, simulator test, dan asset build dashboard. Catatan tersebut bersifat historis dan belum diverifikasi ulang terhadap baseline ini. Jangan memindahkan tanggal atau cakupan pengujian firmware ke pengujian komponen lain.

### Lingkungan backend yang sudah diprovisikan

Tabel dan bagian kesiapan source di bawah merekam pemeriksaan awal 3 Oktober sebelum provisioning web. Untuk perkembangan sesudahnya, gunakan checkpoint dashboard berikut; keterangan "belum tersedia" pada snapshot awal bukan status terbaru.

| Komponen | Kondisi dan sumber |
|---|---|
| Platform lokal | Ubuntu 24.04 LTS pada WSL2; penyimpanan distro dan swap ditempatkan di drive D menurut output provisioning pengguna |
| Batas WSL | RAM 4 GB, 2 processor, swap 2 GB; konfigurasi dan output pengguna, bukan jaminan ruang/RAM bebas saat ini |
| PHP dan dependency | PHP CLI 8.4.26, PHPUnit 12.5.35; Composer dependency development terpasang sesuai lockfile, berdasarkan output pengguna |
| Pemilihan PHP | `composer.json` menyatakan `^8.3`, tetapi dependency Symfony pada lockfile memerlukan `>=8.4.1`; PHP 8.4 digunakan untuk memenuhi dependency terkunci |
| MySQL | Server lokal WSL 8.0.46; database disposable `nitropuritytest`; koneksi aplikasi dan account scope pengujian telah diverifikasi pengguna. Tidak menyimpan password di dokumen ini |
| Redis | Server lokal WSL 7.0.15 dan ekstensi PhpRedis 6.3.0 menurut output pengguna; probe memakai database logis 14/15 dan prefix pengujian |
| MQTT | Broker pengujian eksternal milik pengguna; anonymous tanpa TLS pada tahap ini. TCP, subscription, publish QoS 1, dan penerimaan pesan telah diperiksa. Endpoint tidak dicatat di dokumen repository |
| Perangkat fisik | Dimatikan menurut pengguna selama pengujian MQTT backend; respons berasal dari simulasi, bukan firmware fisik |
| Web lokal | Inspeksi WSL pada 3 Oktober menemukan `.env`, `.env.testing`, config cache, `node_modules`, manifest build Vite, dan marker Vite dev server belum tersedia |
| Frontend runtime | Node.js Linux belum ditemukan; `npm` yang terlihat melalui PATH mengarah ke instalasi Windows. Jangan menyamakan kondisi ini dengan Node/npm Linux yang siap dipakai |

Composer sistem sebelumnya menampilkan deprecation warning pada PHP 8.4; instalasi dependency dilaporkan berhasil. Penyelarasan tooling tersebut dan runtime deployment masih perlu ditindaklanjuti, tanpa mengubah lockfile hanya untuk menghilangkan warning.

### Hasil backend dan integrasi terbatas

Sumber utama tabel ini adalah output terminal yang dikirim pengguna dalam sesi 1–3 Oktober 2026. Setiap hasil di bawah mempunyai exit code `0`. Tidak semua output menyertakan waktu eksekusi; jangan menganggap tanggal checkpoint sebagai tanggal eksekusi semua test. Hasil consumer restart dilaporkan pada 3 Oktober 2026. Angka assertions bukan jumlah skenario; pada test pipeline sebagian assertions berasal dari polling kesiapan proses.

| Pengujian | Hasil yang dilaporkan | Batas bukti |
|---|---|---|
| Unit | 4 test, 6 assertions | Setelah perbaikan bootstrap dan scheduler |
| Contract PHP | 2 test, 330 assertions | Fixture dan validator backend; bukan pertukaran pesan firmware fisik |
| Feature SQLite | 4 test, 18 assertions | Database in-memory; setelah perbaikan factory |
| Gabungan Unit, Contract, Feature | 10 test, 354 assertions | Eksekusi gabungan dengan SQLite, cache/session array, dan queue sync |
| Feature MySQL | 4 test, 18 assertions | Eksekusi pada database disposable MySQL lokal; bukan MySQL 8.4 CI/deployment |
| Redis cache dan worker probe | Write/read/delete cache berhasil; worker antrean kosong keluar normal | Probe awal saja; eksekusi job dibuktikan test berikutnya |
| `RedisQueueWorkerTest` | 1 test, 10 assertions | Job Redis diproses worker PHP terpisah; tidak memakai MQTT |
| Publish transport MQTT | Publish QoS 1/PUBACK dan payload di subscriber Windows sesuai menurut pengguna | Command simulasi, retain=false; belum lifecycle melalui database/queue |
| `MqttInboundResponseTest` | 1 test, 40 assertions | Respons diproses, command completed, duplicate tidak menambah pesan/realtime, data di-rollback. Tidak membuktikan durable commit |
| `MqttCommandPipelineTest` | 1 test, 153 assertions | Queue dispatch setelah commit, worker publisher terpisah, broker, respons simulasi, consumer fixture terpisah, hasil dibaca ulang melalui koneksi MySQL baru, dan cleanup |
| `MqttConsumerRestartTest` | 1 test, 37 assertions | Command `mqtt:consume` sebenarnya dibatasi ke topik simulasi; respons dikirim ketika consumer mati, diterima setelah proses baru memakai client ID sama, tanpa publish ulang; hasil commit dan cleanup diperiksa |

Empat test integrasi memerlukan opt-in masing-masing; hasil skipped pada eksekusi default bukan kelulusan integrasi. Persistent session yang diuji pada consumer restart adalah penyimpanan pesan oleh broker selama consumer berhenti, bukan bukti broker restart, reconnect otomatis setelah gangguan jaringan, atau crash di antara commit database dan PUBACK. Test pipeline tidak menggantikan pengujian HTTP/RBAC, dashboard, dan firmware end-to-end. Tidak ada pengujian OTA baru dalam rangkaian ini.

### Kesiapan dashboard berdasarkan source

Route, Blade, dan JavaScript sudah tersedia untuk login/ganti password, Fleet/detail perangkat, Measurement, Owner & Outlet, Schedule, Firmware, Access, serta Alarm & Audit. Detail perangkat memuat aksi seperti Refresh live (snapshot), Read sensor, measurement/cancel, stream, konfigurasi, kalibrasi, dan firmware sesuai permission. Keberadaan UI ini belum membuktikan halaman atau aksi tersebut berhasil di browser.

Vite terkunci pada 7.3.6 dan `laravel-vite-plugin` pada 2.1.0; keduanya memerlukan Node `^20.19.0 || >=22.12.0` menurut `backend/package-lock.json`. Workflow backend memakai major Node 22. Node 22 dengan versi yang memenuhi lockfile menjadi pilihan provisioning lokal yang selaras dengan workflow; belum dipasang pada pemeriksaan ini. Asset dibangun melalui `npm ci` lalu `npm run build` dari `backend/` setelah runtime Linux tersedia.

Seeder default hanya membuat role/permission; akun login awal harus dibuat secara eksplisit melalui `users:create-superadmin` setelah seed. Source meminta pergantian password pada login pertama. Gunakan input password interaktif, bukan argumen CLI yang terekam dalam history. Halaman Fleet kosong mengarahkan provisioning perangkat melalui API/admin; jangan menganggap form pendaftaran perangkat sudah tersedia di Fleet.

Dashboard/HIL memerlukan database lokal persisten terpisah dari `nitropuritytest` agar pengujian `RefreshDatabase` tidak menghapus akun, konfigurasi, atau histori pengamatan. Database tersebut, akun aplikasinya, APP_KEY lokal, dan konfigurasi web belum diprovisikan pada checkpoint ini. Membuka login/menu dapat dilakukan sebelum perangkat fisik dinyalakan dan sebelum seluruh acceptance test selesai.

### Checkpoint dashboard dan audit Bab 28 — 3 Oktober 2026

Menurut output/laporan pengguna setelah snapshot awal: Node Linux 22.23.3 dan npm 10.9.9 sudah digunakan; `npm ci` dan build Vite berhasil dengan exit 0 dan manifest tersedia. Database aplikasi persisten `nitropuritylocal` dengan akun aplikasi terpisah telah diprovisikan, tiga migration dan seed role/permission berhasil, `.env` diabaikan Git, APP_KEY tersedia, dan konfigurasi efektif menggunakan MySQL, Redis cache/queue, serta session database. Login superadmin dan pergantian password berhasil menurut pengguna. Data owner/outlet sudah dibuat pengguna; database ini tidak boleh dipakai untuk test `RefreshDatabase`.

Screenshot pengguna menunjukkan masalah tampilan dan HTTP 500 pada Access. Inspeksi log WSL serta test regresi agen mereproduksi `Attempt to read property "id" on array`. Perbaikan satu baris pada `DashboardController::access()` mengeksekusi query owner dengan `get()` setelah pembatasan scope; tidak mengubah aturan izin. Source perbaikan dan `DashboardPagesTest.php` disalin ke WSL dengan pemeriksaan target.

Eksekusi agen pada working copy setelah perbaikan, PHP 8.4.26 / PHPUnit 12.5.35: gabungan Unit, Contract, Feature **16 test, 379 assertions, exit 0**. Enam test baru memeriksa Access superadmin, pilihan owner/outlet sesuai izin owner manager, viewer 403, guest redirect, kewajiban ganti password 409, serta render tujuh halaman lainnya tanpa command/job perangkat baru. Dua kasus Access gagal dengan error 500 yang sama sebelum perbaikan dan berhasil setelahnya. Database SQLite in-memory, cache/session array, queue sync; Vite dinonaktifkan hanya dalam test. Tidak menguji visual/JavaScript atau memakai database aplikasi persisten, broker, maupun hardware. Pengguna kemudian mengonfirmasi Access berhasil tanpa error 500.

[Matriks Bab 28](docs/dashboard-ch28-matrix.md) mencatat kemampuan UI/API, kekurangan, bukti, dan prioritas. Temuan meliputi UI pengelolaan akun yang belum lengkap, form JSON, live/safety/countdown, konfirmasi OTA, monitoring antrean Redis, dan pemberian otomatis permission POS kepada superadmin oleh seeder. Sidebar kiri adalah arahan desain pengguna, bukan ketentuan posisi menu dalam V2.4. Matriks dan kelulusan render bukan bukti seluruh Bab 28 lulus. Perbaikan layout, permission, dan fungsi lain belum termasuk checkpoint ini.

### Checkpoint perapian dashboard — 3 Oktober 2026

Pengguna mengonfirmasi Access sudah berhasil tanpa error 500. Pekerjaan berikutnya memperbarui layout menjadi sidebar kiri dengan area kerja terang, font sistem, form/tabel/checkbox konsisten, dan navigasi mobile. Login/ganti password memakai layout autentikasi bersama. Tidak ada dependency baru atau perubahan aturan produk.

Fungsi yang ditambahkan/diperbaiki: registrasi perangkat melalui Fleet sesuai izin global; form role berbasis checkbox; warning token POS tanpa expiry dan panel token sekali tampil; konfirmasi rotasi/revoke/OTA; feedback validasi dan hasil aksi; redaksi output teknis; guard UI untuk offline/nonaktif dan operasi eksklusif; pembaruan projection melalui GET backend setelah event/terminal; valve unknown tanpa data; monitoring halaman membaca queue yang dikonfigurasi. Seeder mengecualikan permission POS dari role manusia dan API role menolaknya. Record role lama tidak diubah karena tidak dilakukan reseed atau migration pada database persisten.

Eksekusi agen di WSL pada source setelah perubahan: **22 test, 402 assertions** untuk Unit/Contract/Feature dengan SQLite in-memory; **4 test JavaScript lulus**; build Vite berhasil pada Node Linux 22.23.3. Chrome headless memeriksa hasil render Blade dengan data fiktif terisolasi: **10 halaman desktop dan 4 halaman mobile**, tidak ditemukan overflow halaman atau exception JavaScript. Pemeriksaan interaksi meliputi payload form role, token POS tampil/sembunyi, batal OTA tanpa request, tombol offline, dan sidebar/Escape. Asset dibangun pada repository WSL untuk dashboard lokal. Pengujian browser tersebut memakai endpoint mock; tidak membuktikan aksi API/perangkat nyata berhasil.

[Matriks Bab 28](docs/dashboard-ch28-matrix.md) diperbarui. Kepatuhan penuh masih tertunda: pengelolaan akun/multi-scope, edit/assignment, countdown streaming, clear-window progress, metadata OTA, API health Redis, penyesuaian permission legacy, dan OTA end-to-end. Keberhasilan layout/render tidak menutup gap tersebut. Tidak mengubah database aplikasi, firmware, atau tiga file AGENTS; tidak ada staging/commit.

### Review pengguna dan pemetaan navigasi Bab 28.4

Pengguna mengonfirmasi bahwa Access berhasil dibuka tanpa HTTP 500 dan hasil perapian dashboard cukup memuaskan berdasarkan review visual awal. Pernyataan ini bukan kelulusan seluruh fungsi dashboard atau acceptance criteria.

Sidebar menyediakan tujuh kelompok utama: Ringkasan & perangkat, Riwayat pengukuran, Jadwal pengukuran, Alarm & pemantauan, Owner & outlet, Firmware & OTA, serta Pengguna & akses.

Enam belas cakupan menu/page pada Bab 28.4 dipetakan ke tujuh kelompok tersebut dan bagian pada detail perangkat. Live/sensor/stream, konfigurasi, Wi-Fi, kalibrasi, fault reset, dan tindakan OTA berada pada detail perangkat. Users/roles/permissions dan POS berada pada Pengguna & akses. Pengelompokan tersebut tidak berarti seluruh fungsi Bab 28 sudah lengkap.

Kekurangan dan batas bukti tetap mengikuti [matriks Bab 28](docs/dashboard-ch28-matrix.md), termasuk pengelolaan akun/multi-scope, edit/assignment perangkat, countdown streaming, clear-window progress, metadata/progres OTA, API health, dan pengujian hardware end-to-end. Repository belum dinyatakan production-ready.

### Checkpoint konsistensi monitoring antrean — 4 Oktober 2026

Pengguna menyelesaikan commit `ceef419` (`feat(backend): checkpoint dashboard improvements and integration tests`) pada branch Windows `chore/codex-project-context`. Pemeriksaan agen sebelum perubahan tahap ini mengonfirmasi HEAD tersebut dan working tree Windows bersih. Riwayat WSL masih berada pada `a309321` dengan perubahan lokal; riwayat Git kedua salinan belum diselaraskan. Perbandingan 472 file tracked Windows terhadap WSL sebelum perubahan menemukan isi source sama setelah normalisasi CRLF/LF; hanya `PROJECT_STATUS.md` WSL tertinggal dari pembaruan review pengguna. File ignored dan data runtime tidak termasuk audit.

Halaman monitoring dan API `/api/v1/system/health` sekarang memakai pembaca antrean bersama `QueueHealth`: koneksi dan nama antrean berasal dari konfigurasi. API tidak lagi memakai jumlah seluruh tabel `jobs` untuk menggambarkan antrean Redis. Driver sync dilaporkan 0; kegagalan pembacaan antrean menghasilkan `queue_depth: null` dan tampilan “Tidak tersedia”, tanpa mengirim detail exception ke respons. Bentuk field API lainnya dan aturan permission tidak diubah.

Eksekusi agen pada source `ceef419` ditambah perbaikan ini, melalui WSL PHP 8.4.26 / PHPUnit 12.5.35: Unit, Contract, Feature **27 test, 428 assertions, exit 0**. Lima test baru memeriksa konsistensi halaman/API, antrean tidak tersedia, nama koneksi sync khusus, isolasi nama antrean database, serta penolakan guest/pengguna tanpa izin audit. Test memakai SQLite in-memory, cache/session array, dan mock antrean Redis; tidak membuktikan gangguan Redis nyata atau kesehatan MQTT. Kegagalan cache heartbeat/database secara keseluruhan dan scope audit/health yang lebih luas masih memerlukan pengujian terpisah.

Empat file PHP perubahan tahap ini disalin ke WSL setelah pemeriksaan target. Tidak ada perubahan asset sehingga build frontend tidak diperlukan. Tidak menjalankan migration/seed pada database aplikasi, worker, command perangkat, staging, atau commit baru.

### Persiapan pengujian dashboard dengan simulator — 4 Oktober 2026

Pengguna tidak berada bersama hardware pada 4 Oktober dan meminta pengujian/perbaikan dashboard dilanjutkan menggunakan simulator. Screenshot dan respons API pengguna menunjukkan queue depth 0 pada halaman maupun API, antrean `redis · dashboard`, serta MQTT worker belum melaporkan koneksi/heartbeat. Pemeriksaan ini mengonfirmasi tampilan lokal pada kondisi antrean kosong, bukan kelulusan worker atau komunikasi perangkat.

Perangkat fisik telah terdaftar dengan owner/outlet menurut screenshot pengguna, tetapi detail dashboard masih unknown dan belum memiliki data sensor. Simulator akan memakai record perangkat, hardware ID sintetis, owner, dan outlet uji terpisah yang diberi label SIMULASI. Data pengukuran simulator tidak boleh diperlakukan sebagai hasil hardware atau dicampur dengan histori outlet operasional. Status daya hardware hari ini tidak dikonfirmasi.

Inspeksi source simulator menemukan dukungan koneksi, snapshot, sensor one-shot, measurement, streaming, serta skenario tambahan yang disederhanakan. Delapan test offline `simulator/test/protocol.test.js` lulus di WSL Node 22.23.3 melalui Node test runner, tanpa broker. Source simulator yang diperiksa sama dengan salinan Windows; dependency `simulator/node_modules` belum terpasang pada WSL. Belum ada proses simulator/consumer/worker baru yang dijalankan dalam tahap persiapan ini dan belum ada record simulasi yang dibuat agen.

Urutan simulasi: registrasi data uji terpisah; persiapan dependency dan scope consumer/antrean; koneksi dan snapshot/sensor; lalu measurement/stream serta perbaikan UI berdasarkan bukti. Skenario normal simulator memakai interval dipercepat dan flag stable dari fixture; perilaku fault reset serta OTA juga disederhanakan. Kelulusan simulasi tidak membuktikan stabilitas sensor, interlock/aktuator, persistensi/reboot, atau OTA firmware fisik.

### Perbaikan credential MQTT anonymous — 4 Oktober 2026

Pengguna mengonfirmasi registrasi perangkat simulasi dengan owner/outlet uji terpisah, instalasi 44 package simulator melalui `npm ci` (exit 0), dan delapan test simulator lulus melalui `npm test`. Consumer terbatas ke simulator kemudian gagal sebelum koneksi broker dengan `ConfigurationInvalidException`: username kosong ditolak library MQTT. Tulisan “MQTT consumer started” bukan bukti koneksi berhasil.

`backend/config/mqtt.php` kini mengubah username string kosong menjadi null; password kosong juga menjadi null ketika username tidak ada. Username/password yang berisi nilai tetap dipertahankan, termasuk string `0`, spasi dalam credential, serta password kosong pada username yang berisi nilai. Username berisi spasi saja tetap ditolak, tidak diam-diam menjadi anonymous. Perbaikan dipakai consumer dan publisher, tanpa mengganti `.env`, endpoint, TLS, atau dependency.

Enam kasus regresi memeriksa konfigurasi sampai settings transport dan validator library tanpa jaringan. Gabungan Unit/Contract/Feature di WSL PHP 8.4.26 / PHPUnit 12.5.35 lulus **33 test, 441 assertions, exit 0**, memakai SQLite in-memory dan cache/session array. Source konfigurasi dan test sudah disalin ke WSL setelah verifikasi target. Koneksi consumer ke broker setelah perbaikan masih menunggu pemeriksaan runtime pengguna; belum ada pengiriman command simulator atau hardware oleh agen pada tahap ini.

### Handoff Antigravity dan pemulihan simulasi — 5 Oktober 2026

Agen membaca pesan/laporan kerja pada satu percakapan Antigravity lokal yang tersedia. Ini bukan akses otomatis ke seluruh akun/cloud atau riwayat lintas aplikasi. Percakapan berakhir tanpa laporan penyelesaian setelah pekerjaan boot transition. Antigravity melaporkan verifikasi expiry 37 test / 454 assertions, JavaScript 4 test, dan simulator 8 test; hasil tersebut dicatat sebagai laporan historis Antigravity, bukan eksekusi ulang semuanya pada tahap ini.

Audit awal terhadap 477 path source tracked/untracked non-ignored menemukan perubahan logika boot `IncomingMessageProcessor` hanya ada di WSL, sementara Windows masih memakai logika lama. `BootTransitionTest` tersedia di kedua salinan dengan perbedaan newline akhir. Git Windows tetap pada `ceef419`, WSL pada `a309321`; penyamaan isi file bukan penyamaan riwayat Git. Perubahan monitoring, credential MQTT, dan expiry yang sudah ada dipertahankan.

Regresi dibuktikan agen: memakai processor Windows lama, test boot gagal karena projection tetap offline. Processor WSL hasil Antigravity lulus 38 test / 463 assertions. Penyebab: Wi-Fi/MQTT dari boot baru sudah tersimpan sebelum event online, lalu keberadaannya keliru dianggap bukti boot lama. Logika kini membandingkan urutan kedatangan pesan tersimpan terhadap boot projection aktif, bukan mengurutkan UUID atau membandingkan counter lintas boot. Perbaikan diselaraskan ke Windows/WSL; test ditambah untuk reset counter lintas boot, replay online/boot lama, dan LWT koneksi lama versus koneksi aktif. Ini belum membuktikan seluruh permutasi out-of-order, terutama boot yang sama sekali belum pernah diamati.

Pemeriksaan runtime awal: MySQL/Redis aktif, simulator dan consumer aktif, tetapi tidak ada queue worker. Tujuh pekerjaan menunggu pada antrean dashboard, seluruhnya menargetkan simulator. Worker terbatas dengan guard target/publish menutup lima command kedaluwarsa sebagai `expired / COMMAND_EXPIRED`, termasuk measurement/cancel lama, tanpa mengirim ulang keduanya. Dua pekerjaan handshake diproses sesuai boot aktif; snapshot baru completed. Catatan failed_jobs dari expiry tetap dipertahankan, tidak dihapus demi membuat monitoring tampak bersih. Perbaikan `PublishDeviceCommand::failed()` membedakan expiry dari kegagalan publish dan menjaga status respons yang sudah lebih lanjut; empat test regresinya termasuk suite di bawah.

Eksekusi simulator melalui broker dan database lokal:

- Snapshot, `sensor.read`, dan `config.read` baru completed. Dua pembacaan terakhir memakai antrean terisolasi dan worker terbatas. Konfigurasi tekanan tersimpan pada revision 1; tidak ada command perubahan konfigurasi.
- Satu `measurement.start` baru, `emit_samples=false`, mengungkap error MySQL saat respons accepted: query update menulis waktu ISO langsung ke kolom `started_at` dan melewati cast model. Consumer berhenti tanpa PUBACK atas pesan yang gagal diproses. Perbaikan mengikat objek waktu UTC agar SQL memakai format datetime yang diterima MySQL.
- Consumer pemulihan dibatasi 12 detik pada dua topik simulator dan menggunakan sesi persisten yang sama. Broker mengirim ulang accepted beserta rangkaian terminal; measurement yang sama menjadi completed/stable tanpa publish ulang command. Hasil fixture: 3 sample, N2 99.948%, O2 0.052%, pressure 1013.2 mbar absolute; FSM idle dan operasi aktif kosong. Histori tetap terkait owner/outlet simulasi.
- Consumer pemulihan dan worker agen telah berhenti setelah tugas terbatas selesai. Untuk klik dashboard berikutnya, pengguna perlu menjalankan consumer dan queue worker berkelanjutan. Jangan membuka consumer kedua dengan client ID sama saat consumer lama masih hidup.

Validasi final agen: Unit/Contract/Feature **40 test, 488 assertions, exit 0** pada PHP 8.4.26 / PHPUnit 12.5.35, SQLite in-memory, cache/session array. Test acceptance memeriksa format waktu SQL UTC, status, dedup, dan active operation; keberhasilan pemulihan di MySQL lokal menjadi bukti runtime terpisah. Tidak menjalankan ulang empat suite integrasi opt-in, build frontend, atau seluruh pengujian browser pada tahap ini. Tidak menjalankan migration/reseed, mengubah credential, staging, atau commit. Hardware fisik tidak menjadi target.

Pengujian berikutnya: pengguna meninjau histori measurement simulasi dan threshold tekanan di dashboard; hidupkan consumer/worker untuk aksi berikutnya; lalu uji measurement dari browser, streaming/stop, cancel/timeout, dan gap matriks Bab 28. Temuan source yang masih terbuka: pembacaan sensor one-shot belum memperbarui projection sensor; indikator valve memakai last_seen_at sehingga event koneksi saja dapat menampilkan default CLOSED tanpa snapshot; waktu/hasil lama setelah reboot perlu dibedakan dari keadaan baru; histori measurement kedaluwarsa perlu direkonsiliasi dengan status command. Simulator memakai timing dipercepat dan flag stable fixture, sehingga hasil di atas bukan HIL, pengujian interlock, atau bukti kepatuhan penuh V2.4.

### Penutupan handoff — 6 Oktober 2026

Pemeriksaan lanjutan agen terhadap 478 path source tracked/untracked non-ignored menemukan kode dan test Windows–WSL sudah sama setelah normalisasi CRLF/LF. Hanya dua dokumen status/matriks WSL tertinggal dari pembaruan 5 Oktober; keduanya kemudian diselaraskan. HEAD/riwayat Git tidak diubah. Pemeriksaan whitespace, UTF-8 tanpa BOM, LF, dan newline akhir pada file perubahan tahap handoff lulus. Tidak ada perubahan kode tambahan atau pengulangan test pada 6 Oktober; hasil 40 test / 488 assertions dan simulasi MySQL/MQTT di atas berasal dari eksekusi 5 Oktober.

Saat pemeriksaan 6 Oktober, MySQL/Redis aktif; tidak ditemukan proses PHP web/consumer/queue worker atau Node simulator berjalan. Kondisi online/hasil measurement yang tersimpan tidak membuktikan proses simulator masih aktif hari ini. Langkah berikutnya adalah membuka kembali web, consumer terbatas ke simulator, simulator, dan queue worker sebelum menguji aksi baru dari browser. Review histori hasil yang sudah tersimpan dapat dilakukan setelah web aktif. Pengujian browser dan gap fungsi yang dicatat sebelumnya masih terbuka.

### Konsistensi histori expiry dan persiapan browser — 6 Oktober 2026

Screenshot pengguna memperlihatkan hasil stable checkpoint sebelumnya, tetapi measurement lama masih queued dengan tombol Cancel padahal command pemulainya expired. Inspeksi menunjukkan publisher/reconciler sebelumnya hanya memperbarui command pada jalur expiry. `ReconcileUnacceptedMeasurements` kini menyelaraskan measurement yang masih queued dengan status backend expired/publish_failed melalui predicate SQL terhadap command yang sama. Respons accepted/terminal yang sudah diproyeksikan tidak ditimpa; tidak dibuat nilai purity, quality stable, atau waktu selesai fiktif. Pemanggilan tersedia dari publisher dan timeout reconciler, termasuk perbaikan record historis. Terminal perangkat yang terlambat tetap dapat merekonsiliasi expired menjadi hasil aktual.

Enam kasus baru menguji expiry/failure publisher, expiry tanpa publish, perbaikan histori, perlindungan accepted/completed, terminal terlambat beserta dedup, dan pembatasan target perangkat. Unit/Contract/Feature **46 test / 519 assertions, exit 0** di WSL, SQLite in-memory dan cache/session array. Empat file source/test tahap ini diselaraskan Windows–WSL; tidak ada perubahan kontrak MQTT, migration, atau asset frontend.

Pemeriksaan runtime menemukan heartbeat consumer kosong dan dua job simulator kedaluwarsa (cancel dan snapshot), tanpa reserved/delayed jobs. Worker terbatas memproses tepat dua job dengan transport MQTT dinonaktifkan. Satu measurement historis simulator diperbaiki menjadi expired/COMMAND_EXPIRED; record completed/stable tidak berubah. Antrean dashboard kemudian 0. Tidak ada command baru yang dikirim ke broker atau hardware pada tahap ini. Failed jobs historis tetap disimpan.

Pengguna belum menjalankan consumer/worker/simulator saat laporan screenshot. [Panduan startup dan skenario browser](docs/dashboard-simulator-checklist.md) menjelaskan tiga terminal tambahan, consumer dua topik simulator, worker dashboard, startup simulator, dan pengujian pembacaan/measurement baru. Badge online yang tersimpan sebelum consumer aktif belum membuktikan koneksi saat ini. Pengujian browser baru, pembaruan sensor one-shot, serta gap live/safety lainnya tetap terbuka. Belum ada staging atau commit.

## HIL, override sementara, dan bukti

- Override `calibration.min_idle_hours=0` pernah digunakan sementara untuk HIL menurut pengguna. Source repository sudah dikembalikan ke rentang resmi V2.4 `10–720`, sesuai penegasan pengguna dan inspeksi validator firmware/backend.
- Pemakaian override tersebut tidak mengubah kontrak produk. Kondisi konfigurasi perangkat yang terpasang setelah pemulihan belum dikonfirmasi secara terpisah; jangan menyimpulkannya hanya dari source yang sudah dipulihkan.
- Log HIL mentah sudah diarsipkan di luar repository menurut pengguna. Log tersebut dapat memuat data sensitif dan tidak boleh dimasukkan ke Git.
- Jika diperlukan bukti dalam repository, gunakan ringkasan hasil yang telah disensor dan disiapkan dalam pekerjaan terpisah yang diizinkan. Jangan menyalin log mentah atau lokasi penyimpanan sensitif.
- Cakupan rinci kelulusan sementara, identitas/hash BIN HIL, serta status setiap skenario yang tidak disebutkan secara eksplisit masih belum dikonfirmasi di dokumen ini.

## Pekerjaan dan keputusan tertunda

| Item | Status |
|---|---|
| Lingkungan backend | WSL2 sudah digunakan; Windows native dan Docker Compose tidak dipakai untuk eksekusi pengujian backend ini. Penyelarasan runtime CI/deployment masih tertunda |
| Dashboard lokal | Provisioning, login/ganti password, Access, dan review visual awal perapian berhasil menurut pengguna. Pengujian fungsi browser lebih luas dan kelengkapan Bab 28 masih tertunda |
| Pengujian backend lanjutan | Suite dasar dan empat test integrasi telah berhasil sesuai cakupannya; HTTP/session/CSRF, lint menyeluruh, route runtime, dashboard browser, cross-owner lebih luas, dan skenario kegagalan masih perlu diverifikasi |
| Integrasi perangkat | Provision owner/outlet/perangkat dan scope akses, worker berkelanjutan, snapshot/sensor, measurement/cancel, histori/realtime, serta POS perlu diuji dengan firmware fisik |
| Pemulihan dan beban | Restart consumer saat tidak aktif sudah diuji; broker restart, gangguan jaringan, crash commit/PUBACK, race response cepat, soak, dan kapasitas belum dinyatakan lulus |
| OTA end-to-end | Belum dilakukan; mencakup jalur backend/perangkat dan skenario kegagalan/rollback sesuai V2.4 |
| Remote GitHub | Belum dibuat; URL/nama repository dan konfigurasi autentikasi belum ditetapkan di dokumen ini |
| Soak dan gate production lainnya | Status belum dikonfirmasi, termasuk kelengkapan validasi mekanik dan proteksi tekanan independen |

Nilai dan persetujuan sebelum production tetap mengikuti Bab 34 serta Definition of Done V2.4. Tidak ada perubahan threshold, scope acceptance, atau pengecualian production yang disahkan melalui dokumen status ini.

## Dokumentasi dan konfigurasi yang perlu ditindaklanjuti

Temuan berikut berasal dari inspeksi read-only dan checkpoint sebelumnya. Dokumen lama dan konfigurasi tidak diperbaiki dalam pembaruan status ini.

| Lokasi | Temuan dan implikasi |
|---|---|
| `README.md`, bagian status build | Masih mencatat hambatan checksum/build ESP32; sudah dilewati menurut laporan pengguna terbaru |
| `docs/WORK_CHECKPOINT.md` | Masih mencatat 7 suite/19 native test dan build/HIL sebagai pekerjaan berikutnya; pertahankan sebagai catatan historis, bukan status terkini |
| `docs/backend-installation.md` | Contoh `mqtt:consume --once` tidak didukung signature command saat ini; yang tersedia adalah consumer berkelanjutan `mqtt:consume` |
| Quick start simulator pada `README.md` | Opsi `--scenario` tidak dibaca source; skenario dipilih melalui `SIM_SCENARIO` |
| Setup environment simulator | Source tidak memuat `.env` otomatis; menyalin file saja belum memasukkan variabel ke process |
| `firmware/test/test_protocol/README.md` | Menunjuk `simulator/test/contracts.test.js` yang tidak ditemukan; validator kontrak tersedia di `contracts/` |
| `docs/repository-management.md` | Menyebut `main` sebagai release tervalidasi dan alur `develop`; baseline pada `main` saat ini bukan bukti production readiness. Kebijakan branch berikutnya belum diselaraskan |
| Panduan HIL | Berisi prosedur, template, dan checklist kosong; bukan laporan kelulusan semua skenario. Referensi paket patch sementara eksternal tidak otomatis tersedia dalam repository |
| Setup backend lokal dan Compose | Contoh environment menggunakan hostname service Compose, sedangkan port MySQL/Redis tidak dipublikasikan ke host; rute koneksi harus disesuaikan setelah lingkungan dipilih |
| `backend/phpunit.xml` | Default SQLite in-memory. Temuan lama tentang direktori `Integration` yang tidak tersedia sudah teratasi dengan empat test opt-in; suite default dapat melewatinya sehingga tidak otomatis membuktikan integrasi |
| `backend/package.json` | Temuan awal tentang file test JavaScript yang belum tersedia sudah teratasi; empat test helper dashboard lulus pada checkpoint 3 Oktober. Ini bukan cakupan seluruh interaksi browser |
| `.github/workflows/` | Workflow tersedia tidak membuktikan CI sudah berjalan. Workflow firmware belum memanggil host script; tidak ditemukan job khusus simulator, integrasi, atau HIL |
| Runtime backend CI/deployment | Workflow backend masih PHP 8.3 sedangkan dependency terkunci memerlukan PHP >=8.4.1; lingkungan lokal yang berhasil menggunakan PHP 8.4.26. Compose/CI memakai MySQL 8.4 dan Redis 7.4, berbeda dari versi lokal yang diuji |
| Dashboard monitoring | Halaman dan API kini memakai koneksi/nama antrean yang dikonfigurasi; test terbatas lulus pada 4 Oktober. Gangguan service nyata dan scope audit/health secara menyeluruh belum diverifikasi |
| Web server lokal dan realtime | Endpoint SSE menjaga request hingga sekitar 25 detik pada source. Rencana web server lokal perlu memperhitungkan request bersamaan agar stream tidak menghambat aksi dashboard; belum divalidasi di browser |

## Urutan berikutnya dan pembaruan status

1. Review tampilan sidebar dan fungsi baru pada browser lokal; Access, login, dan ganti password sudah dikonfirmasi pengguna.
2. Lanjutkan penutupan gap fungsi pada matriks Bab 28; kerangka sidebar dan pemeriksaan desktop/mobile terisolasi sudah dilakukan.
3. Lengkapi alur perangkat, live/safety, dan measurement sebelum aksi hardware melalui UI; lanjutkan penutupan gap akun, POS, monitoring, dan OTA sesuai matriks.
4. Provision owner/outlet/perangkat serta worker/consumer dengan scope pengujian yang jelas. Setelah siap, uji koneksi firmware, snapshot, dan pembacaan sensor sebelum aksi fisik.
5. Uji measurement/cancel, histori/realtime, konfigurasi, kalibrasi, jadwal/POS, lalu OTA dan skenario kegagalan sesuai V2.4. Gate production tetap terpisah dari kesiapan demo dashboard lokal.
6. Perbarui status hanya berdasarkan bukti atau pernyataan pengguna yang jelas, dengan tanggal, snapshot source, cakupan, dan sumber klaim.

Pisahkan selalu keputusan normatif, implementasi yang terlihat pada source, hasil eksekusi, laporan pengguna, catatan historis, pekerjaan tertunda, dan hal yang belum dikonfirmasi. Jangan mengubah status menjadi production-ready hanya karena salah satu kelompok pengujian berhasil.
