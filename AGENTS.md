# Panduan kerja repository

## Cakupan dan acuan

Repository ini membangun Nitrogen Purity V1 sebagai monorepo firmware ESP32, backend Laravel, kontrak MQTT/HTTP, simulator, dan infrastruktur.

- [Role Project V2.4](docs/role-project-v2.4.md) adalah source of truth normatif produk. Versi dokumen V2.4 berbeda dari versi implementasi produk V1.
- Baca [PROJECT_STATUS.md](PROJECT_STATUS.md) untuk posisi pekerjaan, sumber hasil pengujian, dan keputusan tertunda. Dokumen status tidak mengubah spesifikasi produk.
- Gunakan [arsitektur](docs/architecture.md), [kontrak MQTT](docs/mqtt-contract.md), [test plan](docs/test-plan.md), dan [release process](docs/release-process.md) sesuai pekerjaan.
- Sebelum bekerja dalam `firmware/`, baca [firmware/AGENTS.md](firmware/AGENTS.md). Sebelum bekerja dalam `backend/`, baca [backend/AGENTS.md](backend/AGENTS.md), termasuk ketika sesi dimulai dari root.
- Panduan komponen menambahkan aturan dalam cakupannya. Jangan menerapkan aturan khusus firmware pada backend atau sebaliknya.
- Jika kode, schema, contoh, atau dokumentasi pendukung berbeda dari V2.4, laporkan ketidaksesuaian. Jangan menganggap implementasi saat ini sebagai revisi spesifikasi yang otomatis sah.

## Peta repository

| Direktori | Tanggung jawab |
|---|---|
| `firmware/` | Sensor, FSM, aktuator, keselamatan, konektivitas, persistensi perangkat, dan OTA |
| `backend/` | API/dashboard, tenancy, command orchestration, worker, histori, jadwal, dan pengelolaan firmware |
| `contracts/` | JSON Schema, fixture MQTT, OpenAPI, dan validator kontrak |
| `simulator/` | Simulasi perangkat MQTT dan skenario pengujian |
| `infra/` | Konfigurasi service dan deployment |
| `docs/` | Spesifikasi, panduan, operasi, dan pengujian |

## Invariant lintas komponen

- Topik aplikasi hanya `nitropurity/{hardware_id}/command`, `response`, dan `event`. `hardware_id` berasal dari Base MAC eFuse, tepat 12 hexadecimal lowercase tanpa pemisah.
- Backend membuat `message_id` command. Response memakai ID dan nama command yang sama; ID operasi memakai ID command pemulai. Event baru mempunyai UUID sendiri; retry mempertahankan identitas dan sequence.
- Response menjadi sumber lifecycle command. Jangan menambah event yang menduplikasi terminal response. Cancel/stop harus menutup lifecycle dirinya dan command pemulai sesuai V2.4.
- Tidak ada publish aplikasi periodik saat idle. Streaming harus diminta dan dibatasi; sample measurement mengikuti `emit_samples`.
- Hanya satu operasi mutating/asynchronous aktif; safe-stop tetap dapat mem-preempt. Measurement timeout menghasilkan `failed`, tanpa hasil estimated.
- Masa penerimaan command memakai `issued_at` dan `expires_at`, tanpa `ttl_ms` pada payload. Timeout operasi setelah acceptance menggunakan waktu monotonic.
- `sequence` dan `connection_seq` memiliki fungsi berbeda. LWT menggunakan `sequence=0`; jangan menyamakannya dengan urutan event biasa.
- Firmware adalah otoritas keselamatan, FSM, dan aktuator. Backend adalah otoritas identitas bisnis, permission, owner/outlet, histori, jadwal, dan orchestration.
- Solenoid ditutup sebelum pekerjaan lambat pada jalur keselamatan. Network/backend tidak boleh menjadi syarat untuk menutup valve. Pressure LuminOx adalah interlock sekunder.
- Dashboard dan POS menggunakan API backend. Pergantian hardware tidak boleh memutus histori owner/outlet.
- Perubahan kontrak harus ditelusuri ke schema/fixture, firmware, backend, simulator, dokumentasi, dan test yang terdampak. Perubahan aturan produk memerlukan revisi yang disahkan sesuai V2.4.

## Batas pekerjaan dan Git

- Ikuti cakupan dan tahap yang diminta pengguna. Pada tahap analisis saja, jangan menulis file atau menjalankan perintah yang menghasilkan perubahan pada repository, perangkat, atau data.
- Periksa kondisi Git sebelum mengedit; pertahankan perubahan pengguna. Hindari refactor, format massal, upgrade dependency, dan perubahan lain di luar tugas.
- Jangan melakukan staging, commit, pemasangan remote, atau push kecuali termasuk instruksi pengguna. Untuk koneksi GitHub proyek ini gunakan akun kerja `rnddigiponic`, bukan akun pribadi; jangan menebak URL remote.
- Bedakan pemeriksaan source dari operasi instalasi, generator, migration, service, simulator, upload firmware, dan command perangkat. Jalankan operasi tersebut hanya dalam cakupan pekerjaan yang diizinkan dengan target yang jelas.
- Jangan menambahkan secret, credential, token, password, URL sensitif, log HIL mentah, atau data operasional sensitif ke Git maupun keluaran laporan. Log HIL mentah disimpan di luar repository.
- Hormati `.gitignore`; dependency, cache, artefak build, BIN, dan data runtime bukan source untuk di-commit. Gunakan path relatif dalam dokumen repository.
- Gunakan UTF-8, LF, dan newline akhir sesuai `.editorconfig`.

## Validasi dan pelaporan

- Tentukan pemeriksaan dari file konfigurasi dan script repository. Nyatakan direktori kerja, shell, dependency, serta dampak perintah; jangan menganggap semua contoh Bash berlaku di PowerShell.
- Untuk kontrak, jalankan `npm test` dari `contracts/` ketika pengujian diizinkan dan dependency tersedia. `npm run generate` menulis file dan bukan pemeriksaan read-only.
- Untuk simulator, `npm test` dijalankan dari `simulator/`. Eksekusi `npm start` terhubung ke broker dan harus dipisahkan dari unit test. Source memilih skenario melalui environment variable `SIM_SCENARIO`; jangan mengasumsikan pemuatan `.env` atau opsi CLI yang tidak diimplementasikan.
- Untuk pemeriksaan Compose, gunakan `docker compose -f infra/docker-compose.yml config --quiet` dari root ketika konfigurasi lokal yang diperlukan tersedia; hindari mencetak konfigurasi terurai yang mungkin memuat secret.
- Pilih test berdasarkan dampak perubahan. Perubahan dokumentasi saja cukup diperiksa isinya, link/path, cakupan diff, whitespace, dan encoding; tidak otomatis memerlukan build atau HIL.
- Bedakan inspeksi source, hasil test otomatis, integrasi, HIL, dan gate production. Keberadaan kode, script, atau workflow tidak membuktikan kelulusan.
- Laporkan apa yang berubah, alasan, pemeriksaan yang benar-benar dijalankan, hasilnya, dan batas bukti. Labeli laporan pengguna, catatan historis, dan informasi yang belum dikonfirmasi secara terpisah.
