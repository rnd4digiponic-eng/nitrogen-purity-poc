# Checkpoint implementasi — Role Project V2.4

Tanggal: 2026-09-23. Status: **baseline codebase V1 selesai disusun; belum boleh dinyatakan production-ready sebelum build target, integration test, dan HIL selesai**.

## Acuan yang dikunci

- Requirement utama tetap `docs/role-project-v2.4.md`.
- Topik MQTT final hanya `nitropurity/{hardware_id}/command`, `response`, dan `event`.
- Response dan operation ID memakai `message_id` command pemulai; event baru memakai UUID event sendiri.
- Tidak ada event yang menduplikasi response terminal.
- Timeout measurement selalu menghasilkan `failed`.
- Hanya satu operasi mutating/asynchronous aktif; cancel/stop tetap menjadi safe-stop yang menutup lifecycle command pemulai.
- Outbox melindungi terminal/safety, membuang noncritical ketika perlu, lalu menolak operasi baru bila reserve tidak tersedia.
- Stream terpisah hanya saat idle; sample measurement memakai `emit_samples`.

## Implementasi yang sudah tersedia

- Firmware PlatformIO: dual-core FreeRTOS, Wi-Fi tiga profil/failover, MQTT QoS/LWT, NTP dan monotonic timeout, command parser/schema, dedup SHA-256, persistent outbox, FSM, LuminOx parser, stability window, calibration, pressure fail-safe, NVS+CRC, buzzer digital, LCD debug 20×4, OTA HTTPS, rollback recovery, post-build BIN/SHA-256/manifest.
- Snapshot/config read menghormati `sections` bitmask; snapshot memuat SSID aktif, last stable measurement, lima pressure setting, calibration metadata, memory, dan fault detail.
- Runtime NVS hanya memperbarui ringkasan last measurement pada terminal stable/completed.
- Backend modular monolith Laravel: HTTP API v1, MQTT worker, queue, scheduler, MySQL migrations, Redis, POS endpoint outlet-in-URL, RBAC owner/device, dashboard, firmware CRUD/deployment, audit, alarm, timeout reconciliation, dan realtime stream.
- Contract package: 51 JSON Schema, fixture, dan OpenAPI.
- Simulator Node.js: lifecycle command, LWT/sequence/connection sequence, duplicate replay, normal measurement, dan overpressure scenario.
- Infra: multi-stage backend/nginx image serta Compose untuk MySQL, Redis, MQTT, web, queue, MQTT worker, dan scheduler.

## Hardening terakhir

- Normal event tidak boleh memperoleh `sequence=0`; angka nol khusus LWT.
- Recovery terminal diproses sinkron oleh ApplicationTask sehingga tidak hilang karena queue ke task sendiri penuh.
- Akses backend memakai permission spesifik; global permission lain tidak menjadi bypass tenant scope.
- Password Wi-Fi projection lama dipertahankan jika response baru memang tidak memuat password.
- LCD memiliki layout eksplisit untuk boot, koneksi Wi-Fi/MQTT, idle, measurement, calibration, OTA, restart, sensor fault, pressure warning, dan overpressure latch; carousel berganti tiap dua detik.
- `device.snapshot.read` dan `config.read` hanya mengirim section yang diminta; hilang/kosong mengikuti aturan semua section.

## Validasi yang benar-benar dijalankan

| Validasi | Hasil |
|---|---|
| `pio test -e native` | **PASS**, 7 suite / 19 test. |
| `firmware/test/host/run.sh` | **PASS**, command time 20 assertion, measurement mean 11 assertion, dedup dan outbox recovery/corruption/reserve. |
| Compile host `schema_validator.cpp` dan `message_id.cpp` dengan ArduinoJson 7 | **PASS**; hanya warning deprecation/style yang tidak memblokir. |
| `contracts/npm test` | **PASS**, 51 schema dan OpenAPI valid. |
| `simulator/npm test` | **PASS**, 8 test. |
| `backend/npm test` | **PASS**, tidak ada test JavaScript yang terdaftar. |
| `backend/npm run build` | **PASS**, Vite menghasilkan asset production. |
| Parse `infra/docker-compose.yml` | **PASS** sebagai YAML. |

## Validasi yang masih wajib dilakukan pada workstation/rig

1. `pio run -e nitropurity_esp32`. Percobaan pada environment penyusunan berhenti karena archive framework Arduino ESP32 dari mirror PlatformIO gagal verifikasi checksum berulang. Jangan melewati pemeriksaan checksum. Artifact BIN yang mungkin ada dari build lama tidak membuktikan source terakhir berhasil dibuild.
2. `composer install`, `php artisan test`, `php artisan route:list`, migration fresh/seed, dan Laravel Pint. PHP/Composer tidak tersedia di environment penyusunan terakhir.
3. `docker compose -f infra/docker-compose.yml config` dan integration stack. Docker tidak tersedia di environment penyusunan terakhir.
4. Integration test broker + MQTT worker + simulator, termasuk reconnect, duplicate, out-of-order, timeout, outbox, dan OTA URL.
5. HIL pada PCB final: GPIO/ULN2003A/relay/solenoid, LuminOx UART, Wi-Fi failover, buzzer pattern, LCD opsional, pressure trip, brownout/power loss, serta OTA rollback.
6. Soak test minimal 72 jam dan validasi mekanik proteksi tekanan independen.

## Aturan keamanan artefak

- Jangan memasukkan `firmware/include/factory_credentials.h` atau `backend/.env` ke arsip/commit.
- Jangan memasukkan `node_modules`, `vendor`, `.pio`, cache build, firmware BIN lama, log, atau database runtime.
- Source ini adalah baseline implementasi, bukan sertifikasi keselamatan. LuminOx pressure tetap interlock sekunder; proteksi pneumatik independen wajib.
