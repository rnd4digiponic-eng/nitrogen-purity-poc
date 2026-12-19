# Publisher MQTT dan pemulihan worker

Pembaruan: 28 Oktober 2026. Ini pengaturan backend, bukan perubahan batas penerimaan command atau timeout kalibrasi perangkat.

## Batas waktu dan retry

- Satu percobaan publisher memakai deadline monotonic 15 detik bersama untuk pembacaan handshake, TLS, publish, dan PUBACK; koneksi TCP dibatasi maksimal 5 detik atau sisa deadline. DNS/resolver sistem tetap berada di bawah pengawasan timeout proses worker.
- Socket publisher non-blocking; handshake kosong atau terpotong tidak mengulang pembacaan tanpa deadline. TLS tetap memverifikasi sertifikat dan nama peer. Consumer memakai transport persistent-session sebelumnya.
- Worker/job publisher dibatasi 30 detik. Lock publish bertahan 45 detik dengan waktu tunggu lock 5 detik; `retry_after` Redis harus lebih besar dari timeout worker (default 90 detik).
- PUBACK broker bukan hasil kalibrasi. Response perangkat tetap menentukan accepted/completed/failed. Retry mempertahankan ID dan byte wire; command accepted atau terminal tidak dikirim lagi. Command kedaluwarsa tidak dihidupkan ulang.
- Socket ditutup langsung setelah keberhasilan atau kegagalan. Kegagalan DISCONNECT tidak boleh menutupi PUBACK yang sudah diterima.
- Log `mqtt_publish_attempt_failed` hanya berisi `phase`, `elapsed_ms`, dan kelas exception. Tahapnya connect, tls, handshake, publish, atau puback; log tidak menyertakan payload, topik, host, credential, atau pesan exception.

## Worker otomatis WSL

Template [unit systemd pengguna](../infra/systemd/nitropurity-dashboard-queue.service) menargetkan checkout `~/projects/nitrogen-purity/backend`, PHP `/usr/bin/php`, dan antrean Redis `dashboard`. Pastikan lokasi dan queue sesuai sebelum memasang pada mesin lain.

```bash
mkdir -p ~/.config/systemd/user
cp infra/systemd/nitropurity-dashboard-queue.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now nitropurity-dashboard-queue.service
```

Pemasangan menjalankan worker dan dapat memproses job yang masih menunggu. Audit target antrean terlebih dahulu; hentikan worker manual yang memakai antrean sama sebelum menjalankan layanan. Jangan menjalankan `queue:retry all` untuk memulihkan kalibrasi kedaluwarsa.

```bash
systemctl --user status nitropurity-dashboard-queue.service
journalctl --user -u nitropurity-dashboard-queue.service -n 30
systemctl --user restart nitropurity-dashboard-queue.service
systemctl --user stop nitropurity-dashboard-queue.service
```

`Restart=always` memulihkan proses yang keluar; `systemctl stop` adalah penghentian sengaja dan tidak memulai ulang layanan. Worker juga didaur ulang setelah satu jam agar proses tidak hidup tanpa batas. Setelah perubahan source/config, restart layanan secara terkendali agar kode baru dimuat. Unit ini mengikuti lifecycle systemd pengguna dalam WSL; tidak menyalakan distro WSL yang sedang mati. Consumer MQTT adalah proses terpisah untuk menerima response/event, bukan pengganti queue worker.

Template Supervisor dan service Compose queue memakai timeout 30 detik, pemulihan proses, dan tenggang penghentian 40 detik. Keduanya tidak dipasang otomatis pada instalasi WSL ini.

## Pengujian terisolasi

Scheduler mempunyai layanan terpisah dari publisher. Lihat [scheduler WSL dan uji timeout](backend-scheduler.md) untuk heartbeat, aktivasi otomatis, penanganan jadwal lama, dan langkah uji ping offline/pengukuran terjadwal. Worker publisher yang aktif tidak menggantikan `commands:reconcile-timeouts` maupun `schedules:dispatch-due`.

Jalankan dari `backend/` di Linux/WSL dengan dependency terkunci tersedia:

```bash
php artisan test --compact --filter='BoundedPublishMqttClientTest|MqttPublisherDeadlineTest|MqttConsumerReconnectTest|MqttCredentialsTest|CommitFirstMqttClientTest|PublishCommandExpiryTest|CommandWirePayloadTest|CommandTimeoutReconcilerTest'
python3 tests/Fixtures/publisher_socket_probe.py
```

Suite PHP memakai SQLite in-memory dan socket pair. Probe Python memerlukan PHP CLI dan OpenSSL, membuat sertifikat sementara dan server loopback, lalu menguji tujuh kondisi: handshake diam/terpotong, PUBACK hilang, publish normal, TLS diam, sertifikat tidak tepercaya, serta TLS tepercaya. Probe tidak memuat Laravel/.env dan tidak terhubung ke broker/perangkat operasional. Ini bukan bukti HIL atau validasi ketersediaan broker nyata.
