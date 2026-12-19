# Deployment

1. Build/test commit yang sama pada CI.
2. Backup MySQL dan private firmware storage.
3. Deploy source backend dan jalankan `composer install --no-dev --classmap-authoritative`.
4. Jalankan migration satu kali.
5. Build asset frontend.
6. Restart PHP-FPM, queue worker, MQTT consumer, scheduler, dan realtime process.
7. Periksa `/up`, `/health/ready`, worker heartbeat, queue depth, dan broker session.
8. Deploy BIN hanya melalui dashboard setelah checksum dan owner/device scope benar.

Rollback backend harus mempertimbangkan migration. OTA mempunyai dua partition dan baru sukses setelah firmware baru boot, self-test, serta mengirim response terminal.
