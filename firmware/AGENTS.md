# Panduan khusus firmware

Panduan ini melengkapi [AGENTS.md root](../AGENTS.md) untuk seluruh `firmware/`. Rujuk [Role Project V2.4](../docs/role-project-v2.4.md), terutama Bab 13–23, 32–35, serta [panduan instalasi](../docs/firmware-installation.md) dan [panduan HIL](../docs/testing/hil/Panduan_HIL_Command_MQTT_Role_Project_V2.4.md).

## Struktur dan toolchain

- `platformio.ini` menentukan environment `native` dan `nitropurity_esp32`, Arduino ESP32, C++17, library, serta build filter. Ikuti versi yang dipin; jangan mengganti toolchain sebagai efek samping tugas lain.
- `include/board_config.h`, `include/task_config.h`, `include/config_types.h`, dan `partitions_ota.csv` merupakan titik pemeriksaan konfigurasi hardware, task, default, dan flash.
- `src/drivers` menangani hardware; `src/control` menangani FSM dan algoritma; `src/tasks` mengintegrasikan task; `src/network`, `src/protocol`, dan `src/storage` menangani konektivitas, pesan, dan persistensi. `src/ui` serta `src/diagnostics` mendukung tampilan dan observasi.

## Hardware dan keselamatan

- Target adalah ESP32 DevKit V1/ESP32-WROOM-32, flash 4 MB, SRAM 520 KB, tanpa PSRAM dan tanpa DS3231.
- Pertahankan mapping GPIO25 solenoid, GPIO26 active buzzer digital, UART2 RX16/TX17 untuk LuminOx, serta I2C GPIO21/22 untuk LCD. Buzzer tidak menggunakan PWM/LEDC/`tone()`.
- Hardware mempunyai satu solenoid sampling. Jangan menambah asumsi purge aktif, solenoid kedua, atau state menunggu recovery ambient sebelum measurement berikutnya.
- Kendali aktuator saat runtime berada pada ControlTask Core 1; pertahankan inisialisasi output aman sebelum pekerjaan boot lainnya. Jangan menambahkan jalur kontrol valve dari callback MQTT atau task network.
- Periksa pressure absolute sebelum stability; trip, sample invalid/stale saat flow, dan fault latched harus menutup atau mencegah pembukaan valve. Clear fault mengikuti clear window dan reset manual, tanpa membuka valve.
- Core 0 menangani sensor UART, network, dan OTA; Core 1 menangani kontrol, aplikasi/JSON, buzzer, dan LCD. Pertahankan queue typed dan operasi bounded; callback MQTT tidak melakukan parsing JSON.
- Jangan mengecilkan stack, queue, buffer, atau reserve storage tanpa analisis dampak dan bukti uji yang sesuai. Network reconnect dan failover tidak boleh memblokir kontrol atau sensor.
- LCD bersifat maintenance/debug; ketidakhadirannya tidak boleh mengganggu fungsi utama atau keselamatan.

## Pengukuran, konfigurasi, dan persistensi

- Hitung hasil dari sampel terkalibrasi pada stability window sesuai V2.4. Pertahankan timeout monotonic dan perilaku wrap-around.
- Auto-calibration tidak membuka solenoid dan memerlukan asumsi ambient serta precondition resmi. Rentang `calibration.min_idle_hours` pada source resmi adalah `10–720`; default mengikuti konfigurasi resmi.
- Override `min_idle_hours=0` yang dijelaskan panduan HIL hanya prosedur uji sementara, bukan aturan produk atau release. Jangan menerapkannya otomatis; source dan konfigurasi perangkat harus dipulihkan sesuai prosedur setelah pemakaian yang diizinkan.
- Pertahankan exact command hash, terminal replay, tombstone, CRC, dan reserve/prioritas outbox. Duplicate tidak boleh mengeksekusi ulang aksi fisik; storage failure tidak boleh membuka valve atau menghapus pesan mandatory secara sembarang.
- Ikuti pembedaan clock kalender/NTP dan timeout monotonic. Perubahan waktu tidak boleh memperpanjang operasi yang sudah diterima.

## OTA dan artefak

- OTA hanya pada kondisi yang diizinkan V2.4 dengan valve closed; download melalui HTTPS terverifikasi, pemeriksaan ukuran/SHA-256/identitas image, validasi boot, dan rollback.
- App slot pada `partitions_ota.csv` masing-masing `0x1D0000` byte. Pertahankan kesesuaian partition table, validasi image, dan batas post-build.
- `post_extra_script.py` menghasilkan BIN, SHA-256, dan manifest di `artifacts/firmware/`. Hasil build dan keberadaan kode OTA tidak membuktikan transfer atau rollback OTA sudah diuji.
- Ikuti release process untuk perubahan `FIRMWARE_VERSION`; jangan menaikkan versi akibat perubahan panduan saja.

## Perintah verifikasi

Semua perintah berikut dijalankan dari `firmware/`, hanya ketika pengujian/build termasuk cakupan tugas:

| Pemeriksaan | Perintah | Prasyarat/dampak |
|---|---|---|
| Native | `pio test -e native` | PlatformIO/native toolchain; menghasilkan artefak test |
| Host | `bash test/host/run.sh` | Bash, `g++`, header/library OpenSSL; executable dibuat di direktori sementara |
| ESP32 | `pio run -e nitropurity_esp32` | Toolchain dan konfigurasi lokal sesuai instalasi firmware; menghasilkan artefak build |

- Pada Windows, pastikan lingkungan Bash/compiler host memang tersedia; jangan mengasumsikan pilihan WSL atau shell lain.
- Upload firmware dan skenario HIL memengaruhi perangkat. Pisahkan dari build dan jalankan hanya pada perangkat/rig yang ditetapkan dalam tugas.
- Pilih HIL menurut dampak perubahan: timing/task, GPIO, pressure, storage/reboot, reconnect, kalibrasi, dan OTA memerlukan bukti yang sesuai. Jangan menurunkan acceptance criteria hanya karena native/host test berhasil.
