# Troubleshooting

| Gejala | Pemeriksaan | Tindakan aman |
|---|---|---|
| Valve tidak menutup | GPIO25, ULN2003A, relay NO, solenoid NC, flyback | Putus sumber gas dan daya solenoid; jangan mengandalkan firmware |
| Sensor timeout | Supply 5 V, UART 3,3 V, RX16/TX17, frame 9600 8N1 | Valve harus closed; perbaiki koneksi lalu reset fault |
| MQTT reconnect loop | DNS, broker ACL, credential, client ID, keepalive | FSM tetap lokal; jangan reset measurement |
| Command tidak berjalan | `time_valid`, expiry, state, active operation, outbox reserve | Buat command baru hanya setelah penyebab terminal diketahui |
| OTA ditolak | heap, largest block, URL HTTPS, size/hash/version | Perbaiki prasyarat; jangan memaksa boot partition |
| LCD kosong | alamat 0x27/0x3F, SDA21/SCL22 | LCD optional; fungsi utama harus tetap berjalan |
