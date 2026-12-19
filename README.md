# Nitrogen Purity V1

Monorepo implementasi Nitrogen Purity Analyzer berdasarkan **Role Project V2.4**. Repository ini memisahkan build firmware, backend, dan simulator, tetapi menjaga kontrak MQTT/HTTP dalam satu riwayat perubahan.

## Komponen

| Folder | Fungsi | Runtime utama |
|---|---|---|
| `contracts/` | JSON Schema, fixture, dan OpenAPI sebagai kontrak lintas tim | Node.js contract test |
| `firmware/` | Firmware ESP32 DevKit V1, 4 MB flash, 520 KB SRAM | PlatformIO + Arduino ESP32 |
| `backend/` | API, dashboard, MQTT Worker, database, scheduler, OTA | PHP/Laravel, MySQL, Redis |
| `simulator/` | Simulator device MQTT dan skenario fault/load | Node.js |
| `infra/` | Development stack dan contoh konfigurasi deployment | Docker Compose |
| `docs/` | Instalasi, operasi, arsitektur, pengujian, dan release | Markdown |

## Kontrak yang tidak boleh berubah diam-diam

- Topik hanya `nitropurity/{hardware_id}/command`, `/response`, dan `/event`.
- `hardware_id` adalah Base MAC eFuse dalam 12 hexadecimal lowercase.
- Response memakai `message_id` command; operation ID memakai ID command pemulai.
- Event baru memakai UUID sendiri; retry mempertahankan UUID dan `sequence`.
- Tidak ada publish aplikasi periodik saat idle.
- Hanya satu operasi mutating/asynchronous aktif; safe-stop tetap boleh mem-preempt.
- Measurement timeout selalu `failed`; tidak ada hasil estimated.
- Solenoid ditutup sebelum pekerjaan lambat, error handling, persist, atau publish.
- Pressure LuminOx adalah interlock sekunder; proteksi pneumatik independen tetap wajib.

## Quick start

### 1. Contract test

```bash
cd contracts
npm ci
npm test
```

### 2. Firmware

```bash
cd firmware
cp include/factory_credentials.example.h include/factory_credentials.h
pio run
pio run --target upload
pio device monitor
```

Isi broker dan factory Wi-Fi melalui file secret yang tidak di-commit. Lihat `docs/firmware-installation.md`.

### 3. Backend lokal

```bash
cp backend/.env.example backend/.env
docker compose -f infra/docker-compose.yml up -d mysql redis mqtt
cd backend
composer install
php artisan key:generate
php artisan migrate --seed
npm ci && npm run build
php artisan serve
```

Pada terminal lain:

```bash
php artisan queue:work
php artisan mqtt:consume
php artisan schedule:work
```

### 4. Simulator

```bash
cd simulator
cp .env.example .env
npm ci
npm run start -- --scenario scenarios/normal-measurement.json
```

## Urutan validasi sebelum hardware

1. `npm test` di `contracts/`.
2. `pio test -e native` untuk logic murni firmware.
3. `pio run` untuk build target ESP32.
4. `php artisan test` untuk backend.
5. Jalankan integration test simulator + broker + backend.
6. Jalankan HIL sesuai `docs/test-plan.md`; jangan menyatakan production-ready hanya dari unit test.

## Status build

Source code ini merupakan baseline implementasi V1. Contract test, simulator test, firmware native/host test, dan build asset dashboard telah diverifikasi; build target ESP32 tetap wajib dijalankan ulang pada workstation PlatformIO karena unduhan framework pada environment penyusunan terakhir gagal verifikasi checksum mirror. Credential, host broker production, certificate authority, dan hasil tuning HIL tidak disimpan dalam Git. Default pressure/stability mengikuti V2.4 sampai perubahan disahkan dan diuji.
