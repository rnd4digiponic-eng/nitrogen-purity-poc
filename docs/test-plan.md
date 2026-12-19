# Test Plan

Gunakan acceptance criteria lengkap Bab 32 Role Project V2.4. Gate minimum:

1. Contract: seluruh schema/fixture, topic parser, enum sinkron.
2. Firmware native: parser LuminOx, stability, pressure boundary, FSM, calibration, time wrap-around.
3. Backend: migration, RBAC/cross-owner, idempotency, lifecycle, POS, OTA, redaction.
4. Integration: simulator 100–500 device, broker/worker restart, duplicate/out-of-order.
5. HIL: boot/brownout/watchdog, UART/Wi-Fi/MQTT loss, pressure trip, outbox, OTA rollback.
6. Soak 72 jam: heap, queue, stack watermark, reconnect, filesystem.

Tidak ada release production sebelum validasi mekanik pressure dan proteksi independen ditandatangani.

## Perintah gate otomatis

```bash
cd contracts && npm ci && npm test
cd ../simulator && npm ci && npm test
cd ../firmware && pio test -e native && bash test/host/run.sh && pio run -e nitropurity_esp32
cd ../backend && composer install && php artisan test && npm ci && npm run build
cd .. && docker compose -f infra/docker-compose.yml config
```

Jika instalasi framework/toolchain gagal checksum, gate build dinyatakan **belum dijalankan**, bukan dipaksa dengan menonaktifkan verifikasi. PHPUnit, migration, Compose, integration, dan HIL juga tidak boleh dianggap lulus hanya karena source atau konfigurasi tersedia.
