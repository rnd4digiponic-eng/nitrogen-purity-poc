# Panduan khusus backend

Panduan ini melengkapi [AGENTS.md root](../AGENTS.md) untuk seluruh `backend/`. Rujuk [Role Project V2.4](../docs/role-project-v2.4.md), terutama lifecycle Bab 13, OTA Bab 23, backend/API Bab 24–29, dan pengujian Bab 32–33. Kontrak executable berada di [contracts/](../contracts/).

## Struktur dan runtime

- `composer.json` dan `composer.lock` menentukan PHP, Laravel, serta dependency PHP. `package.json` dan lockfile npm menentukan tooling dashboard. Gunakan dependency terkunci untuk reproduksi; jangan melakukan upgrade tanpa kebutuhan tugas.
- `app/Application` berisi service aplikasi dan validasi command; `app/Domain` memisahkan messaging, fleet, identity, tenancy, measurement, firmware, monitoring, dan scheduling.
- Controller/middleware menangani HTTP dan akses; jobs menangani antrean; console commands menangani worker/scheduler. Model domain tidak harus berada pada `app/Models`.
- Web/API, queue worker, MQTT consumer, dan scheduler adalah process berbeda dari codebase yang sama. `composer dev` tidak menjalankan seluruh process tersebut; MQTT consumer dan scheduler perlu diperlakukan terpisah.
- Realtime dashboard berasal dari backend, bukan koneksi browser langsung ke broker.

## Command dan inbound MQTT

- Pertahankan validasi parameter pada `CommandDataValidator`, authorization/scope, idempotency, dan pemeriksaan admission di service command.
- Simpan wire payload dan hash yang konsisten; retry harus memakai byte payload yang sama. Jangan mengganti `{}` menjadi `[]` untuk object data kosong.
- Pertahankan transaksi dan dispatch setelah commit. Respons perangkat yang datang cepat tidak boleh ditimpa regresi status oleh publisher.
- Consumer hanya menerima topic inbound yang diizinkan, memvalidasi schema, serta menangani unknown device/payload konflik melalui quarantine sesuai kontrak.
- Pertahankan dedup per tahap pesan, terminal pertama, dan penanganan terminal terlambat. Jangan menyamakan `expired` sebelum acceptance dengan `terminal_timeout` setelah acceptance.
- Pisahkan urutan event, physical boot, dan MQTT connection attempt agar pesan lama tidak menimpa projection terbaru.
- Perhatikan `CommitFirstMqttClient` dan transaksi processor: acknowledgement pesan durable tidak boleh mendahului keberhasilan pemrosesan database.
- Hasil operasi resmi berasal dari terminal response; sample/progress event tidak boleh membentuk hasil measurement yang sah.

## Tenancy, POS, dan data sensitif

- Permission harus disertai owner/device/outlet scope yang tepat. Permission global lain bukan bypass tenant scope.
- Pertahankan histori assignment perangkat dan konteks owner/outlet pada measurement; pergantian board tidak mengubah identitas hardware record lama.
- POS adalah API service client dengan token dan outlet scope, terpisah dari akun dashboard. Endpoint latest measurement membaca hasil stable dan tidak membuat MQTT command.
- Ikuti aturan no-data, stale, status HTTP, dan freshness V2.4; jangan menyamakan hasil gagal dengan hasil stable yang sudah lama.
- Raw token hanya ditampilkan pada saat yang diizinkan; penyimpanan dan audit mengikuti aturan hash/redaksi. Password Wi-Fi dan URL download sensitif tidak boleh bocor ke raw log, broadcast, atau endpoint tanpa izin.
- BIN disimpan di private storage; database menyimpan metadata. Pertahankan pemeriksaan file, download token, dan deployment lifecycle OTA.

## Pengujian dan operasi

Perintah berikut dijalankan dari `backend/` ketika sesuai cakupan tugas dan dependency tersedia:

| Pemeriksaan | Perintah | Catatan |
|---|---|---|
| PHP test | `php artisan test` | Mengikuti `phpunit.xml`; dapat menulis cache/log dan mengelola database test |
| Script PHP test | `composer test` | Menjalankan config clear lalu Artisan test |
| Format check | `composer lint` | Menggunakan `pint --test`; jangan menggantinya dengan formatter yang menulis source saat hanya memeriksa |
| Asset build | `npm run build` | Menghasilkan asset dashboard |
| Route | `php artisan route:list` | Pemeriksaan route melalui boot aplikasi |

- `composer install` dan `npm ci` adalah instalasi yang menulis file, bukan pemeriksaan read-only. Jalankan hanya ketika diperlukan dan diizinkan tugas.
- `phpunit.xml` menggunakan SQLite in-memory serta cache/session array dan queue sync secara default. Pastikan driver database efektif; kelulusan ini tidak menggantikan integrasi MySQL/Redis/MQTT.
- Test kontrak PHP membaca fixture dari `../contracts/`; jalankan pada struktur monorepo lengkap.
- Periksa keberadaan test yang dirujuk script/suite. Jangan menganggap deklarasi suite atau script `npm test` sebagai bukti cakupan pengujian.
- Tentukan lingkungan runtime dan alamat service lokal sebelum menjalankan integrasi. Hostname service Compose tidak otomatis berlaku untuk backend yang dijalankan di host.
- `php artisan mqtt:consume` adalah consumer berkelanjutan; jangan mengasumsikan opsi `--once`. Worker, scheduler, dan simulator dapat memproses command/data nyata.
- Migration, seed, dan test dengan `RefreshDatabase` harus memakai database test yang jelas. Jangan menjalankan `migrate:fresh` pada database yang tidak dipastikan disposable.
- Verifikasi integrasi meliputi RBAC/cross-owner, POS, idempotency, lifecycle, duplicate/out-of-order, reconnect/worker restart, redaksi, serta OTA sesuai acceptance criteria.
