# Eksperimen TBD Stability -> Google Spreadsheet (Terisolasi Penuh)

Modul ini adalah jembatan eksperimen **zero-dependency** (Node.js ESM murni) + **Google Apps Script** untuk menganalisis dan menentukan 5 variabel konfigurasi `stability.*` (`TBD`) pada **Nitrogen Purity V1** secara otomatis saat proses pengukuran berlangsung.

## Jaminan Isolasi & Kepatuhan Arsitektur

- **0% menyentuh `firmware/` dan `backend/`**: tidak ada satu baris pun kode ESP32 atau backend Laravel yang diubah, sehingga perilaku keselamatan (`ControlTask` Core 1, solenoid `GPIO25`, interlock tekanan, SRAM 520 KB, maupun kontrak topik MQTT) tetap 100% utuh.
- **Aktif hanya saat `measurement`**: Collector hanya merespons `measurement.start` (`accepted`/`completed`/`failed`) dan event `measurement.sample`. Event saat `idle` atau state lain diabaikan sepenuhnya.
- **Workflow Git aman**: simpan pekerjaan eksperimen ini pada branch Git terpisah (setelah commit baseline utama dibuat):
  ```powershell
  git checkout -b exp/tbd-sheets-collector
  ```
- **Rahasia & output lokal ter-ignore**: `.env`, `.env.*`, dan `output/` dikecualikan di `.gitignore`. Jangan pernah menuliskan URL Web App deployment asli, token rahasia, atau password broker ke file yang di-track Git.

---

## 1. Struktur Folder

```text
experiments/tbd-sheets-collector/
├── .env.example                       # Template konfigurasi lokal
├── package.json                       # Script npm (tanpa dependency eksternal)
├── README.md                          # Panduan pasang & uji
├── apps-script/
│   └── Code.gs                        # Google Apps Script lengkap (_TEMPLATE_TBD, Matriks_TBD, 4 Kurva, Web App)
├── fixtures/
│   └── sample-measurement-purge.json  # Rekaman simulasi purge 42 sampel untuk dry-run / live replay
├── src/
│   ├── collector.mjs                  # Listener MQTT Broker -> Google Apps Script
│   ├── measurement-session.mjs        # Manajer sesi measurement, micro-batch & rekonstruksi sampel penutup
│   ├── stability-engine.mjs           # Mesin hitung double 64-bit identik stability_window.cpp
│   ├── device-config-reader.mjs       # Pembaca pasif config MQTT + read-only SQLite backend
│   ├── mqtt-client.mjs                # Klien MQTT 3.1.1 murni Node.js (TCP/TLS)
│   ├── apps-script-client.mjs         # Pengirim HTTP POST berurutan dengan retry & proteksi error
│   ├── env-loader.mjs                 # Pemuat .env dengan redaksi log rahasia
│   └── replay.mjs                     # Alat uji dry-run lokal & live replay ke Google Sheets
└── test/
    ├── stability-engine.test.mjs      # Uji paritas rumus C++ firmware, wrap-around, STDEVP, reset timer
    ├── mqtt-client.test.mjs           # Uji framing MQTT, fragmentasi TCP, QoS 1 PUBACK
    ├── measurement-session.test.mjs   # Uji siklus hidup sesi, isolasi idle, micro-batch, sampel penutup
    └── apps-script-parity.test.mjs    # Uji Code.gs di Node VM (formula STDEVP/OFFSET, doPost, Matriks_TBD)
```

---

## 2. Langkah Pasang & Deploy Google Apps Script (`Code.gs`)

1. Buat Google Spreadsheet baru di browser Anda (misalnya beri nama `Nitrogen Purity - Eksperimen TBD`).
2. Buka menu **Extensions -> Apps Script**.
3. Hapus seluruh isi default pada `Code.gs`, lalu salin-tempel seluruh isi berkas `apps-script/Code.gs` dan klik **Save** (`Ctrl+S`).
4. Pilih fungsi **`setupWorkbook`** pada toolbar atas lalu klik **Run**:
   - Berikan izin (*Review permissions -> Allow*) pada prompt Google pertama kali.
   - Script otomatis membuat tab tersembunyi **`_TEMPLATE_TBD`** (lengkap dengan Blok Konfigurasi `B1:B6`, Ringkasan `F1:G6`, Pembanding ESP32 `H1:I6`, Noise Floor `K1:N4`, Tabel 13 Kolom Fokus `A–M`, 5 Seri Bantu `N–R`, *Freeze Rows* 1–9, *Conditional Formatting*, serta 4 grafik monitoring) dan tab **`Matriks_TBD`** (preset `P0` s.d. `P6`).
5. Deploy sebagai Web App:
   - Klik **Deploy -> New deployment**.
   - Pilih ikon gear -> **Web app**.
   - **Execute as**: **Me** (akun Google Anda).
   - **Who has access**: **Anyone** *(agar script collector lokal dapat memanggil endpoint tanpa sesi login browser)*.
   - Klik **Deploy**, lalu salin **Web app URL** (`https://script.google.com/macros/s/.../exec`).
6. *(Opsional namun disarankan)* Untuk proteksi tambahan: di Apps Script buka **Project Settings -> Script Properties**, tambahkan properti `COLLECTOR_SECRET` berisi string acak buatan Anda sendiri, lalu samakan nilainya pada `APPS_SCRIPT_SECRET` di file `.env` lokal.

---

## 3. Uji Coba Offline & Replay Sebelum Menghubungkan Mesin

Jalankan dari PowerShell di direktori `experiments/tbd-sheets-collector`:

```powershell
cd "c:\Users\LP DIGIPONIC 2\Downloads\Purity\nitrogen-purity-develop-clone\experiments\tbd-sheets-collector"

# 1. Jalankan seluruh unit & parity test (offline, 0 network)
npm test

# 2. Jalankan simulasi dry-run offline lengkap (menghasilkan tabel Matriks_TBD & laporan gitignored)
npm run dry-run
```

Setelah mengisi `APPS_SCRIPT_WEBAPP_URL` di `.env` lokal Anda:

```powershell
# Salin template .env terlebih dahulu (file .env otomatis di-ignore Git)
Copy-Item .env.example .env
# Edit .env dan isi APPS_SCRIPT_WEBAPP_URL=...

# 3. Uji kirim langsung rekaman dummy realistis ke Google Spreadsheet Anda
npm run replay
```

Periksa Google Spreadsheet Anda: tab baru `Uji_...` akan langsung muncul berisi 29 sampel (termasuk sampel penutup ke-29 hasil rekonstruksi), kotak Pembanding ESP32 terisi `COCOK`, dan **4 kurva monitoring** langsung tergambar di kolom `T`.

---

## 4. Uji Langsung dari Tombol "Mulai pengukuran" di Dashboard

1. Pastikan stack website utama (`Ctrl+Shift+B`) sudah aktif dan perangkat ESP32 terhubung ke broker MQTT.
2. Buka terminal terpisah untuk collector:
   ```powershell
   cd "c:\Users\LP DIGIPONIC 2\Downloads\Purity\nitrogen-purity-develop-clone\experiments\tbd-sheets-collector"
   npm start
   ```
   *(Secara default collector mewarisi `MQTT_HOST`, `MQTT_PORT`, `MQTT_NAMESPACE`, dan `LOCAL_DEVICE_HARDWARE_ID` dari `backend/.env` secara read-only serta membaca config terbaru dari SQLite lokal.)*
3. Di halaman Dashboard **Pengukuran**, pastikan opsi:
   - `Interval sampel (detik)` = `1`
   - **`☑ Tampilkan sampel selama pengukuran`** (`emit_samples = true`) dicentang.
4. Klik **Mulai pengukuran**:
   - Dalam `< 1 detik` setelah `accepted`, tab baru otomatis terbuat di Google Spreadsheet.
   - Setiap `3,5 detik` (micro-batch), baris `idx = 1, 2, 3, ...` masuk berurutan dan rumus kolom `D–R` + ringkasan atas langsung hidup.
   - Saat pengukuran selesai (`completed` atau `failed`), sampel penutup dipastikan lengkap, kotak pembanding hasil resmi ESP32 terisi, dan 4 kurva di-refresh penuh.
5. Setelah terkumpul beberapa tab rekaman uji, buka tab **`Matriks_TBD`** lalu klik menu **`🔬 Analisis TBD Purity -> 🧪 Jalankan Simulasi Matriks_TBD (P0–P6)`** untuk membandingkan semua preset dan melihat nilai **Noise Floor P95**.

