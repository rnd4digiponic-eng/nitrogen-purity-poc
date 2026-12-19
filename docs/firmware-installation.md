# Instalasi Firmware

## Prasyarat

- VS Code + PlatformIO.
- ESP32 DevKit V1 30-pin, flash 4 MB.
- Kabel USB data dan supply sensor/aktuator sesuai schematic.

## Credential

Salin `include/factory_credentials.example.h` menjadi `include/factory_credentials.h`, lalu isi factory Wi-Fi, broker, user, password, dan root CA. File tujuan diabaikan Git. Jangan menggunakan credential production pada unit development.

## Build dan flash

```bash
pio run
pio run --target upload
pio device monitor -b 115200
```

Post-build menghasilkan BIN, SHA-256, dan manifest pada `artifacts/firmware`. Build ditolak jika BIN melebihi slot OTA 1.900.544 byte.

## Validasi awal

1. Pastikan GPIO25 LOW selama boot/reset dan relay tidak mendapat pulse.
2. Pastikan GPIO26 LOW dan active buzzer tidak bunyi liar.
3. Periksa UART2 RX16/TX17 pada 9600 8N1.
4. Periksa pressure absolute sebelum membuka valve.
5. Lakukan boundary test 1099/1100/1149/1150 mbar pada rig aman.
