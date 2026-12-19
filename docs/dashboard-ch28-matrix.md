# Matriks dashboard terhadap Role Project V2.4 Bab 28

Tanggal pemeriksaan: 3 Oktober 2026 (Asia/Jakarta).
Pembaruan monitoring antrean: 4 Oktober 2026 (Asia/Jakarta).
Pembaruan simulasi dan handoff: 5 Oktober 2026 (Asia/Jakarta).
Verifikasi konsistensi source/dokumentasi dan histori expiry: 6 Oktober 2026 (Asia/Jakarta).
Penutupan sinkronisasi UX perangkat: 7 Oktober 2026 (Asia/Jakarta).

Acuan normatif: [Role Project V2.4 Bab 28](role-project-v2.4.md#28-dashboard-rbac-dan-owner-scope). Snapshot: HEAD `a30932128a636445ff771362fc51444d2c2198a0` ditambah perubahan working copy yang dicatat di [status proyek](../PROJECT_STATUS.md), perbaikan query Access, dan `DashboardPagesTest`. Matriks ini adalah catatan audit dan backlog, bukan perubahan spesifikasi atau kelulusan production.

## Pembaruan kerangka dan fungsi dashboard

Checkpoint 10 Oktober: laporan pengguna berasal dari hardware asli. Revisi terbaru menyediakan halaman tugas perangkat dalam sidebar, loop GET projection pendek untuk local, provenance metadata sensor/valve, perlindungan snapshot/sampel terlambat, reset dari alarm aktif, jadwal harian/mingguan dan dropdown zona waktu, serta kartu/grafik histori per outlet untuk halaman aktif. Rincian, riset, dan panduan review: [dashboard operator](dashboard-operator-ux.md). Bab 28.4 tetap dipetakan ke fungsi/menu sesuai izin; jumlah link sidebar tidak menjadi bukti seluruh fungsi selesai.

Bukti agen 10 Oktober: 72 test / 718 assertions Unit/Contract/Feature (SQLite), 11 test JavaScript dan build Vite lulus. Belum ada review visual browser atau HIL ulang setelah revisi. Countdown streaming, grafik progres/sampel, clear-window aktual, agregasi histori lintas halaman dan gap modul lain tetap terbuka. Catatan berikut adalah checkpoint historis.

Checkpoint terbaru 6 Oktober: pengguna melaporkan skenario browser simulator sebelumnya berhasil. Tahap UX berikutnya menambahkan panel snapshot/sensor dengan waktu dan ID, projection `sensor.read`, guard respons boot lama, ringkasan measurement, refresh panel/riwayat melalui GET database, dan editor konfigurasi/Wi-Fi tanpa JSON. Editor konfigurasi memakai rules backend, revision check, permission `config.view`/`config.update` dan tambahan `safety.configure` untuk pressure. Wi-Fi primary/backup melalui verifikasi; password tidak otomatis terungkap. SSE local memakai koneksi singkat agar tidak menahan worker selama 25 detik.

Bukti terbaru: **53 test / 556 assertions**, **7 test JavaScript**, build Vite lulus di WSL. Browser tidak tersedia pada sesi agen ini, sehingga review visual dan submit form baru melalui broker masih pending. Countdown streaming, grafik/progress measurement lebih lengkap, clear-window aktual, dan gap modul lain pada tabel tetap terbuka. Hasil ini tidak menyatakan kepatuhan penuh Bab 28. Catatan checkpoint lama berikut tetap dipertahankan sebagai histori.

Checkpoint lanjutan 3 Oktober 2026: pengguna mengonfirmasi Access sudah terbuka tanpa HTTP 500. Sidebar kiri, layout autentikasi, tipografi, tabel, form, responsivitas, dan umpan balik aksi diperbarui dengan Blade/Vite yang sama, tanpa dependency baru. Navigasi tetap mengikuti permission. Detail teknis dipisahkan dari status tindakan; credential disensor dari panel teknis dan token POS ditempatkan pada panel sekali tampil yang bisa dikosongkan.

Tambahan fungsi: form registrasi perangkat untuk izin global `devices.assign`, pilihan role dengan checkbox permission, warning expiry POS, konfirmasi rotasi/revoke dan OTA, pembatasan aksi berdasarkan online/status/FSM, serta GET projection setelah event atau terminal response. GET tersebut membaca backend dan tidak membuat command MQTT. Nilai valve tanpa bukti penerimaan data ditampilkan sebagai belum diketahui. Monitoring halaman membaca driver/nama queue aktif dan menampilkan tidak tersedia bila pembacaan gagal.

Seeder baru tidak otomatis memberi `pos.measurements.read` kepada role manusia; API role menolak permission itu. Seeder **tidak dijalankan pada database persisten**, sehingga assignment lama yang telanjur ada tidak otomatis dicabut. Koreksi data lama tetap pekerjaan terpisah.

Bukti eksekusi agen: gabungan Unit/Contract/Feature **22 test, 402 assertions**, empat test JavaScript lulus, dan build Vite berhasil pada Node Linux 22.23.3. Pemeriksaan Chrome headless memakai halaman Blade hasil render SQLite in-memory dan data fiktif, bukan sesi/data pengguna: 10 halaman desktop dan empat halaman mobile tanpa overflow halaman atau exception JavaScript; payload form role, panel token POS, pembatalan OTA tanpa request, tombol offline, dan sidebar/Escape diperiksa. Pemeriksaan ini bukan bukti API/broker/hardware end-to-end. Foto/screenshot QA dan fixture sementara berada di luar repository.

Tidak ada migration/seed ke database aplikasi, pengiriman command perangkat, staging, atau commit. Countdown streaming, clear-window progress, pengelolaan pengguna lengkap/multi-scope, dan OTA fisik belum selesai. Tabel di bawah diperbarui hanya pada baris yang terdampak.

## Pembaruan monitoring antrean — 4 Oktober 2026

Checkpoint UI di atas sudah di-commit pengguna sebagai `ceef419`. Tahap berikutnya menyamakan sumber queue depth halaman monitoring dan API `/api/v1/system/health` melalui [QueueHealth](../backend/app/Domain/Monitoring/QueueHealth.php). Keduanya membaca koneksi/nama antrean aktif; API tidak lagi menghitung semua row tabel `jobs`. Kegagalan pembacaan menghasilkan null/“Tidak tersedia”, bukan nol. Tidak mengubah aturan produk, permission, atau field API selain perilaku nilai queue depth ini.

[MonitoringHealthTest](../backend/tests/Feature/MonitoringHealthTest.php) menambahkan lima skenario: konsistensi halaman/API Redis, pembacaan gagal tanpa bocoran exception, driver sync dengan nama koneksi khusus, antrean database sesuai nama tanpa konsumsi job, serta guest/izin audit. Gabungan Unit/Contract/Feature lulus **27 test, 428 assertions** di WSL dengan SQLite in-memory dan mock Redis. Ini bukan simulasi Redis mati secara keseluruhan: cache heartbeat dan database masih tersedia dalam test. Scope audit/health lintas tenant, heartbeat MQTT, dan gangguan service nyata tetap tertunda.

## Rencana validasi simulator — 4 Oktober 2026

Pengguna tidak bersama hardware hari ini. Tahap berikutnya memakai simulator dengan record perangkat, hardware ID sintetis, owner/outlet berlabel simulasi terpisah. Fokus pertama adalah koneksi, snapshot, dan sensor one-shot; setelah itu baru measurement, streaming, dan gap UI terkait. Delapan test protokol offline simulator lulus; broker/dashboard end-to-end belum dijalankan dengan simulator ini. Interval dipercepat, hasil stable dari fixture, serta penyederhanaan safety/OTA tidak dapat menjadi bukti HIL atau kelulusan aturan firmware. Laporan tiap skenario harus membedakan source, mock, simulasi MQTT, dan hardware.

## Bukti simulasi lanjutan — 5 Oktober 2026

Source boot transition hasil Antigravity diselaraskan Windows/WSL dan diuji ulang: boot baru setelah Wi-Fi/MQTT, reset counter, replay boot lama, dan LWT saat reconnect. Antrean dashboard sempat tertahan karena queue worker tidak berjalan meskipun consumer/simulator aktif. Worker terbatas memproses hanya target simulator; command kedaluwarsa tidak dikirim ulang. Snapshot, sensor.read, dan config.read baru completed melalui broker; config revision 1 tersimpan.

Measurement menemukan bug waktu ISO pada query update accepted yang ditolak MySQL dan menghentikan consumer. Setelah binding datetime UTC diperbaiki, sesi persisten memulihkan respons belum di-ACK dan measurement yang sama completed/stable, 3 sample, tanpa publish ulang. FSM kembali idle. Suite dasar final 40 test / 488 assertions lulus di SQLite in-memory; pemulihan MySQL/broker adalah bukti terpisah. Rincian dan batas bukti ada pada [status proyek](../PROJECT_STATUS.md).

Ini menguji jalur backend melalui CLI/service dan simulator, belum seluruh interaksi browser atau hardware. Gap tambahan untuk 28.5: sensor.read completed belum memproyeksikan sensor terbaru; last_seen_at belum cukup sebagai bukti valve diketahui; state/sensor lama perlu ditandai setelah reboot. Measurement lama yang command-nya expired masih perlu konsistensi histori. Consumer/worker pengujian agen berhenti setelah tugas terbatas selesai; pengguna perlu menjalankan keduanya untuk klik dashboard berikutnya.

## Konsistensi histori expiry — 6 Oktober 2026

Measurement queued kini mengikuti status delivery backend expired/publish_failed tanpa membentuk hasil perangkat. Publisher dan timeout reconciler memakai predicate status agar respons accepted/terminal tidak ditimpa. Terminal terlambat tetap dapat memperbarui hasil. Enam kasus baru ditambahkan; suite dasar 46 test / 519 assertions lulus. Perbaikan runtime dibatasi pada satu histori measurement simulator; hasil stable dipertahankan. Dua job kedaluwarsa diproses tanpa publish MQTT dan antrean menjadi kosong.

Gap histori queued-versus-expired pada checkpoint sebelumnya tertutup untuk jalur yang diuji; streaming/cancel browser, consumer freshness, projection sensor/valve, dan lifecycle lain tetap perlu verifikasi. [Checklist simulator](dashboard-simulator-checklist.md) memuat startup dan skenario browser berikutnya. Tidak ada klaim pengujian browser baru hanya dari perbaikan source ini.

## Cara membaca

- **Source tersedia**: implementasi terlihat; bukan bukti perilaku sudah lulus.
- **Sebagian**: implementasi ada tetapi ada kekurangan yang disebutkan.
- **Gap**: persyaratan belum tersedia atau berbeda pada source yang diperiksa.
- **Teruji terbatas**: hanya skenario dan lingkungan yang disebutkan telah dijalankan.
- **Belum diverifikasi**: perlu pengujian khusus; tidak otomatis gagal maupun lulus.

Audit mencakup controller, route, Blade, JavaScript, seeder, dan service terkait. Ini bukan audit keamanan menyeluruh. Bukti browser berasal dari screenshot/laporan pengguna dan pemeriksaan Chrome headless terisolasi pada checkpoint perapian di atas. Test HTTP tidak menjalankan JavaScript, CSS, atau hardware.

## Peta bukti source

Path pada tabel berikut relatif terhadap `backend/`.

| Kode | Sumber |
|---|---|
| WEB | [DashboardController](../backend/app/Http/Controllers/DashboardController.php), [web routes](../backend/routes/web.php) |
| UI | [layout](../backend/resources/views/components/layout.blade.php), [CSS](../backend/resources/css/app.css), [JavaScript](../backend/resources/js/app.js) |
| ACCESS | [Access view](../backend/resources/views/access/index.blade.php), [IdentityController](../backend/app/Http/Controllers/Api/IdentityController.php), [User](../backend/app/Domain/Identity/User.php) |
| RBAC | [RoleSeeder](../backend/database/seeders/RoleSeeder.php), [PermissionSeeder](../backend/database/seeders/PermissionSeeder.php), [API routes](../backend/routes/api.php), [DeviceAccessService](../backend/app/Application/DeviceAccessService.php) |
| POS | [ApiClientController](../backend/app/Http/Controllers/Api/ApiClientController.php), [PosTokenService](../backend/app/Application/PosTokenService.php), [AuthenticatePosClient](../backend/app/Http/Middleware/AuthenticatePosClient.php) |
| DEVICE | [device view](../backend/resources/views/devices/show.blade.php), [DeviceCommandController](../backend/app/Http/Controllers/Api/DeviceCommandController.php), [command service](../backend/app/Application/CreateDeviceCommandService.php) |
| OTA | [firmware view](../backend/resources/views/firmware/index.blade.php), [FirmwareController](../backend/app/Http/Controllers/Api/FirmwareController.php), [FirmwareFileService](../backend/app/Application/FirmwareFileService.php) |
| INBOUND | [IncomingMessageProcessor](../backend/app/Domain/Messaging/IncomingMessageProcessor.php) |
| TEST | [DashboardPagesTest](../backend/tests/Feature/DashboardPagesTest.php), [ScopedPermissionTest](../backend/tests/Feature/ScopedPermissionTest.php), [PosMeasurementTest](../backend/tests/Feature/PosMeasurementTest.php) |

## 28.1 Role dan 28.3 permission

| Persyaratan | Kondisi dan bukti | Tindak lanjut / bukti yang dibutuhkan |
|---|---|---|
| Enam preset role manusia beserta scope | Source tersedia: enam preset ada di RBAC; global/owner dibedakan | Uji matriks aksi keenam role, termasuk larangan mengubah superadmin |
| Superadmin membuat role dan memilih menu/aksi | Sebagian: API create/update role ada; UI create kini memakai checkbox permission per kelompok | Edit role dan pengujian dampak seluruh permission masih diperlukan |
| POS bukan user/password dashboard | Source tersedia: POS memakai model/service/middleware terpisah | Uji token POS ditolak pada seluruh route manusia, secret, command, dan firmware |
| Seluruh permission minimum terdaftar | Source tersedia: 33 key Bab 28.3 ada pada PermissionSeeder | Uji setiap action, bukan hanya keberadaan key |
| Permission action diperiksa backend; menu bukan pengaman tunggal | Source tersedia: middleware permission dan pemeriksaan scope pada service/controller; TEST mencakup sebagian owner scope | Uji HTTP lintas owner/device/outlet, termasuk akun dengan beberapa role dan scope gabungan |
| Permission POS tidak otomatis diberikan pada role manusia | Perbaikan source teruji: seeder mengecualikan permission POS dan API role menolaknya | Record role lama pada database persisten belum disesuaikan; tidak ada reseed otomatis |
| `pressure.*` memerlukan `config.update` dan `safety.configure` | Source tersedia: route config memakai permission pertama; DeviceCommandController memeriksa permission tambahan | Test HTTP kedua kombinasi izin dan lintas owner |

## 28.2 POS API client

| Persyaratan | Kondisi dan bukti | Tindak lanjut / bukti yang dibutuhkan |
|---|---|---|
| Create: nama, outlet scope, expiry, actor berizin | Source tersedia pada POS; form ACCESS memilih banyak outlet | Uji batas 1–120 karakter, 1–100 UUID unik, expiry, dan owner relation |
| Token 32 random byte, base64url, prefix; hash SHA-256 dan prefix tersimpan | Source tersedia pada PosTokenService | Test bentuk token, hash, redaksi log/audit, serta tidak ada raw token pada list/detail |
| Raw token hanya sekali saat create/rotate | UI kini memiliki panel sekali tampil dan tombol hapus tampilan; panel teknis melakukan redaksi | Browser mock create/hide teruji; lifecycle API dan redaksi log menyeluruh belum diuji |
| Bearer header ke endpoint POS final | Source tersedia pada middleware; transport query/body/cookie token ditolak | Test transport dan status error |
| Rotate transaksional langsung mencabut token lama | Source tersedia pada PosTokenService | Uji token lama gagal segera, token baru berhasil, termasuk kegagalan transaksi |
| Disable/revoke dan expiry menolak akses berikutnya | Sebagian: API update/revoke dan validasi token tersedia; UI hanya rotate/revoke | Tambah kontrol disable/edit expiry/scope; uji 401 pada batas waktu dan setelah pencabutan |
| Null expiry diizinkan dengan warning UI | Warning tersedia pada form dan badge daftar/detail POS | Verifikasi dengan client persisten dan tanggal nyata masih diperlukan |
| Status, prefix, scope, expiry, last-used, creator, audit terlihat | Sebagian: lima field pertama ada; creator dan audit terkait client belum disajikan | Tambah creator dan akses audit yang dibatasi permission/scope |
| Allowlist hanya `pos.measurements.read`; tidak login dashboard/publish MQTT | Source tersedia: permission ditetapkan service, bukan pilihan form | Test negatif terhadap route terlarang; test POS terdahulu hanya sebagian cakupan |
| Scope outlet sesuai owner dan validasi relation | Source tersedia pada controller/service; TEST POS menguji scope tertentu | Uji create/update lintas tenant dan client dengan banyak outlet/owner |

## 28.4 Cakupan menu/page

Jumlah halaman atau posisi menu tidak ditetapkan Bab 28. Sidebar kiri adalah arahan UX pengguna pada 3 Oktober 2026. Pengelompokan diperbolehkan selama kemampuan berikut dapat ditemukan dan permission tetap benar.

| No. | Kemampuan | UI dan API saat ini | Kekurangan / validasi berikutnya |
|---|---|---|---|
| 1 | Overview owner/fleet | `/`, WEB, daftar dan statistik dari database | Teruji render; uji statistik dan scope dengan data representatif |
| 2 | Owners global | `/organizations`, API owners create/update | Form create ada; UI edit belum ada; uji global-only |
| 3 | Outlets | `/organizations`, API outlet create/update | Form create ada; UI edit belum ada; uji scope |
| 4 | Devices/list/detail | Fleet, detail, dan form registrasi global dengan pilihan outlet | Registrasi API teruji tanpa command; UI edit/assignment ulang belum lengkap |
| 5 | Live state/sensor/stream | DEVICE dan endpoint command | Sebagian; rincian gap pada 28.5 |
| 6 | Measurements/history/export | `/measurements`, CSV API dan detail perangkat | Render teruji; uji export, histori stable/failed dan owner scope |
| 7 | Schedules | `/schedules`, create/enable/disable/delete; API update/runs | UI masih raw cron; belum form edit lengkap dan histori eksekusi |
| 8 | General config | DEVICE, refresh dan PATCH config | Masih editor JSON; belum form parameter yang mudah digunakan |
| 9 | Wi-Fi profiles/reveal | DEVICE, refresh/reveal dan PATCH profil | Editor JSON hardcoded primary; belum pengelolaan semua profil yang jelas |
| 10 | Calibration | DEVICE, form auto/manual dan API | Perlu histori/status yang mudah dibaca serta uji permission/state |
| 11 | Alarms/fault reset | `/monitoring`, banner/reset di DEVICE | Rincian safety pada 28.5; belum uji hardware |
| 12 | Firmware library | `/firmware`, upload/release/archive dan API | Uploader/deployment count belum tampil; rincian pada 28.6 |
| 13 | OTA deployments | Daftar di `/firmware`, deploy di DEVICE, API status | Belum dialog lengkap dan realtime progress terstruktur |
| 14 | Users/roles/permissions | Access bertab anchor, create user, role checkbox dan API identity | Reset/disable/edit pengguna serta multi-scope UI masih tertunda |
| 15 | POS API clients | `/access`, API clients | Sebagian; rincian pada 28.2 |
| 16 | Audit/system health | Halaman dan API membaca koneksi/nama antrean aktif melalui pembaca bersama; test Redis mock dan antrean database lulus | Scope audit/health lintas tenant dan gangguan service nyata perlu audit/pengujian lebih lanjut |

## 28.5 Perilaku detail perangkat

| Persyaratan | Kondisi dan bukti | Tindak lanjut / bukti yang dibutuhkan |
|---|---|---|
| Membuka halaman membaca projection, tidak meminta device | Source tersedia; TEST membuka detail tanpa row command/job baru | Uji browser untuk memastikan tidak ada command tersembunyi setelah JS aktif |
| Refresh Live = satu snapshot; Read Sensor = one-shot | Tombol/payload ada pada DEVICE | Uji klik → API → broker → projection → UI |
| Stream interval/duration/max samples, maksimal 10 menit, countdown | Sebagian: input dan batas 600000 ms ada; countdown tidak ada | Tambah countdown berdasar lifecycle, uji selesai/stop/reconnect |
| FSM/status realtime | Sebagian: JS memperbarui teks FSM dan badge koneksi via SSE | Uji reconnect, dedup/order, dan kondisi data belum tersedia |
| Badge dari connection projection dan `last_received_at` | Sebagian: badge memakai projection; UI memakai field `last_seen_at` | Telusuri pemetaan waktu penerimaan; uji retained lama dan reconnect |
| Action disabled berdasarkan permission/state, API tetap memvalidasi | Sebagian: menu/aksi menurut permission, JS menonaktifkan perangkat offline/nonaktif dan aksi eksklusif saat tidak idle | Test JS dan browser offline lulus; pending command lintas tab dan semua state firmware belum teruji |
| Measurement accepted/progress/sample/final/failed dan command ID | Sebagian: histori/lifecycle ID dan panel JSON polling status ada; SSE umumnya hanya toast | Tampilkan tahap, sample, final/error secara terstruktur; uji setiap tahap |
| Stable sebagai hasil sah, failed hanya diagnosis | Source tersedia: nilai purity ditampilkan hanya quality stable | Uji kombinasi status/quality dan pastikan kegagalan tidak disajikan sebagai hasil final |
| Safety current absolute, warning/trip/clear, latch, clear-window progress, commanded valve | Sebagian: threshold/current/valve/banner ada; clear duration konfigurasi bukan progres aktual | Tambah latch/progres aktual; gunakan unknown saat projection belum tersedia, bukan mengasumsikan CLOSED |
| Unit `mbar absolute`, event atau Refresh Safety satu snapshot, tanpa polling perangkat tersembunyi | Sebagian: unit safety tertulis; Refresh Safety khusus belum ada; widget tidak lengkap diperbarui event | Lengkapi snapshot/projection/UI; polling GET status command yang ada bukan publish periodik ke device |
| Critical banner tetap saat offline/pressure turun; reset setelah pemeriksaan/refresh dan validasi firmware | Source banner berdasarkan alarm belum cleared; form reset ada | Uji banner bertahan dan penolakan `PRESSURE_NOT_SAFE_TO_RESET`; pandu pemeriksaan regulator/refresh sebelum reset |

## 28.6 OTA

| Persyaratan | Kondisi dan bukti | Tindak lanjut / bukti yang dibutuhkan |
|---|---|---|
| Upload BIN, version, environment, notes, manifest; SHA dihitung server dan dibandingkan | Source tersedia pada OTA; version dibaca dari manifest, bukan input terpisah | Uji BIN/manifest valid dan mismatch; tampilkan versi hasil pembacaan manifest dengan jelas |
| Daftar size/hash/uploader/status/deployment count | Sebagian: size/hash/status ada; uploader dan count belum ada | Lengkapi metadata dengan query dan tampilan |
| Dialog current/target, owner/outlet, online/FSM, checksum, downgrade warning | Form meminta konfirmasi dengan konteks perangkat, versi target/current, hash dan opsi downgrade | Pembatalan browser teruji tanpa request; verifikasi freshness konteks sebelum deploy masih perlu |
| Konfirmasi pengguna dan actor backend | Konfirmasi UI tersedia; `initiated_by` ada pada API | Jalur deploy nyata, actor, dan HTTPS download belum diuji |
| Progress dari deployment projection | Sebagian: tabel server membaca projection; JS belum memperbarui tabel progress | Uji SSE/status API dan reconnect |
| Offline default 409, tidak publish tanpa keputusan queue | Source guard DEVICE_OFFLINE ada di command service | Uji endpoint deploy lengkap; runtime lokal HTTP juga terhalang syarat URL download HTTPS sehingga OTA belum siap |
| Success setelah terminal post-boot, bukan download 100% | Source INBOUND membedakan downloaded dan completed | Uji lifecycle firmware fisik, termasuk gagal/rollback; belum dinyatakan lulus |

## 28.7 Akun/password

| Persyaratan | Kondisi dan bukti | Tindak lanjut / bukti yang dibutuhkan |
|---|---|---|
| Create akun/password awal dan wajib ganti | API dan form tersedia; login/ganti password berhasil menurut pengguna | Test create dan autentikasi lengkap; TEST memeriksa penghalang password-change pada Access |
| Reset password, disable | API tersedia, tombol/form dashboard belum ada | Tambah UI dan test efek pada sesi/akses berikutnya |
| Pilih owner/device scope, role, permission | Sebagian: form hanya satu owner, satu role owner, opsional satu device; API lebih luas | UI multi-scope dan role, cegah eskalasi, uji multi-owner |
| Password hash saja, tidak dapat ditampilkan kembali | Source User memakai cast hashed dan hidden password | Test DB hash dan tidak bocor melalui API/view/audit |

## Perbaikan dan verifikasi pada checkpoint ini

`DashboardController::access()` sekarang mengeksekusi query owner setelah batas scope diterapkan. Tidak mengubah permission, seeder, data akun, atau layout. Test regresi mereproduksi HTTP 500 sebelum perbaikan pada superadmin dan owner manager.

`DashboardPagesTest` mencakup render Access beserta pilihan owner/outlet, pilihan scope pengelola owner (owner lain yang hanya boleh dilihat tidak menjadi pilihan pengelolaan), viewer 403, guest redirect login, password-change-required 409, dan render tujuh halaman lain termasuk detail perangkat tanpa command/job baru. Nama owner pada daftar scope akun sendiri berbeda dari opsi owner yang boleh dikelola; assertion memeriksa opsi form secara khusus.

Test dijalankan di WSL dengan SQLite `:memory:`, cache/session array, queue sync dan Vite dinonaktifkan dalam test. Database dashboard persisten, broker, dan hardware tidak dipakai. Gabungan Unit, Contract, Feature setelah perbaikan: **16 test, 379 assertions, exit 0**, PHP 8.4.26 / PHPUnit 12.5.35, dijalankan agen pada 3 Oktober 2026. Pengujian ini tidak membuktikan visual, JavaScript, seluruh RBAC, atau seluruh Bab 28 lulus.

## Urutan tindak lanjut

1. Verifikasi manual Access setelah perbaikan; pertahankan test regresi.
2. Kerangka sidebar kiri, heading, form, tabel, checkbox, feedback dan tampilan responsif. Tetap memakai Blade/Vite yang ada. Kelulusan visual memerlukan browser desktop/mobile, bukan PHPUnit saja.
3. Lengkapi owner/outlet, registrasi/assignment perangkat, live/safety dan measurement sebelum pengujian aksi hardware lewat UI. Uji kontrol dan isolasi akses terlebih dahulu.
4. Lengkapi identity/RBAC/POS, termasuk pemisahan permission POS dari role manusia. Tidak cukup menyembunyikan menu.
5. Lengkapi firmware/OTA, monitoring, dan skenario gagal. Rencanakan HTTPS/download perangkat sebelum OTA fisik.

Setiap tahap memperbarui bukti source, test, dan browser secara terpisah. Tidak ada persetujuan perubahan aturan V2.4 melalui matriks ini.
