# SOP Pengujian Eksperimental 4 Media Gas — Penentuan 5 Parameter TBD Stability Window (Workshop)

Dokumen ini adalah **panduan praktis lapangan** untuk menjalankan eksperimen penentuan nilai final (menggantikan status `TBD`) bagi **5 parameter Stability Window** pada Nitrogen Purity V1 (`ESP32 + LuminOx LOX-O2-F`) menggunakan **4 media gas referensi di workshop** (`Nitrogen 0`, `Nitrogen 2`, `Nitrogen 13`, dan `Oksigen 21`), sesuai acuan normatif [docs/role-project-v2.4.md](../../docs/role-project-v2.4.md) (Bab 11.9, 16.4, 18.3, 19.2, 32.3 #5, dan 34).

> **Prinsip Keamanan:** Seluruh eksperimen berjalan menggunakan konfigurasi standar protokol V2.4 **tanpa mengubah 1 baris pun firmware utama maupun backend**. Seluruh interlock tekanan absolut tetap aktif 100%.

---

## 1. Tujuan & Daftar 5 Parameter yang Ditentukan

| Parameter (Path JSON)                   |                     Default Awal V2.4 | Rentang Valid V2.4 | Target Keputusan dari Eksperimen Ini                                                 |
| --------------------------------------- | ------------------------------------: | ------------------ | ------------------------------------------------------------------------------------ |
| `stability.window_samples` (`N`)        |    `10` _(non-TBD, tetap dievaluasi)_ | `5 – 60` sampel    | Menentukan jumlah sampel rolling window yang optimal meredam noise tanpa boros gas.  |
| `stability.min_stable_duration_ms`      | `10000` _(non-TBD, tetap dievaluasi)_ | `5000 – 120000` ms | Menentukan lama ketenangan minimum agar tidak terjadi _premature lock_.              |
| `stability.max_range_percent`           |                      **`0.05` (TBD)** | `0.001 – 5.0` %    | Menentukan batas lebar guncangan maksimum (`max - min` O2 calibrated).               |
| `stability.max_stddev_percent`          |                      **`0.02` (TBD)** | `0.001 – 2.0` %    | Menentukan batas simpangan baku populasi (`STDEVP`, selaras rasio `R/SD = 2.2–3.0`). |
| `stability.max_abs_slope_percent_per_s` |                     **`0.005` (TBD)** | `0.0001 – 1.0` %/s | Menentukan batas kemiringan laju naik/turun O2 (`abs(slope)`).                       |

---

## 2. Checklist Pra-Uji & Keselamatan Tekanan (Wajib Sebelum Gas Dibuka)

1. **Sinkronkan `Code.gs` terbaru di Google Spreadsheet:**
    - Salin seluruh isi `experiments/tbd-sheets-collector/apps-script/Code.gs` ke Apps Script, simpan (`Ctrl+S`), lalu lakukan **Deploy -> New deployment** (Web App).
    - Di Google Sheets, jalankan menu **`🔬 Analisis TBD Purity` -> `🔧 Perbaiki Rumus & Lebar Kolom Semua Tab (Locale ID/US)`** atau **`🛠️ Setup / Rebuild Template, Matriks_TBD & Rekap`**.
2. **Jalankan Sistem Utama & Collector:**
    - Jalankan stack backend + MQTT (`Ctrl+Shift+B`), pastikan target perangkat **`489d312fa224`** berstatus **ONLINE** di Dashboard.
    - Di terminal PowerShell terpisah, jalankan collector eksperimen:
        ```powershell
        cd "c:\Users\LP DIGIPONIC 2\Downloads\Purity\nitrogen-purity-develop-clone\experiments\tbd-sheets-collector"
        npm start
        ```
3. **Catat Nilai Kalibrasi & Tekanan Atmosfer Dasar ($P_{\text{atm}}$):**
    - Buka Dashboard -> **Konfigurasi** -> klik **Baca konfigurasi** dan catat nilai aktif `calibration.factor` ($k$) serta `other_gases_percent`.
    - Buka Dashboard -> **Pemantauan** -> klik **Baca sensor** (saat solenoid tertutup). Catat **`pressure_mbar`** diam sebagai **$P_{\text{atm}}$ lokal** (biasanya sekitar `950–1015 mbar abs`) dan **`temperature_celsius`** awal.
4. **Atur Regulator & Flowmeter:**
    - Setel laju aliran nominal pada **`0.75 – 0.80 L/min`** (rentang aman LuminOx adalah `0.5 – 1.0 L/min`).
    - **Batas Keselamatan Tekanan Absolut:** Saat gas mengalir, pantau terus nilai `Tekanan chamber` (`mbar abs`, **bukan** angka gauge regulator!). Pastikan $P_{\text{flow}}$ berada pada kisaran **`P_atm + 5` s.d. `+50 mbar abs`** dan **WAJIB tetap di bawah `1100 mbar abs`** (`warning_mbar`; batas trip = `1150 mbar abs`). Jika mendekati `1070 mbar abs`, segera kecilkan tekanan keluar regulator.

---

## 3. Cara Mengaktifkan "Mode Rekam Ekor Panjang" (Capture Mode) di Dashboard

Jika ESP32 dibiarkan memakai threshold default (`0.05 / 0.02 / 0.005`, `10 detik`), alat akan **langsung lock & menutup valve di detik ke ~20–30** sehingga ekor datar (_steady state_) panjang untuk mengukur _ground truth_ & Noise Floor tidak ikut terekam.

Lakukan setelan sementara ini **langsung lewat UI Dashboard -> Konfigurasi** (tanpa mengubah firmware):

| Parameter (`stability.*`)                                  | Nilai **Mode Rekam Panjang (Capture Mode)** | Keterangan                                 |
| ---------------------------------------------------------- | ------------------------------------------: | ------------------------------------------ |
| `stability.window_samples`                                 |                                        `10` | Tetap                                      |
| `stability.min_stable_duration_ms` _(di UI = `120` detik)_ |                                 `120000` ms | Memaksa stopwatch stabil minimum 120 detik |
| `stability.max_range_percent`                              |                                   `0.001` % | Batas minimum skema V2.4                   |
| `stability.max_stddev_percent`                             |                                   `0.001` % | Batas minimum skema V2.4                   |
| `stability.max_abs_slope_percent_per_s`                    |                                `0.0001` %/s | Batas minimum skema V2.4                   |

> **Setelan pada kartu "Kontrol pengukuran" saat mengambil data:**
>
> - **Batas waktu (detik):** sesuai durasi kolom tabel matriks di Bagian 5 (`60`, `90`, `100`, `110`, `120`, atau `150` detik).
> - **Interval sampel (detik):** **`1`** (wajib 1 detik!).
> - **`☑ Tampilkan sampel selama pengukuran` (`emit_samples`):** **WAJIB DICENTANG**.
> - Catatan: Anda tidak perlu mengkhawatirkan status `MEASUREMENT_STABILITY_TIMEOUT` saat Mode Rekam Panjang — itu memang disengaja agar solenoid tetap mengalirkan gas sampai ekor datar 30–50 detik terakhir terekam utuh sebelum valve ditutup aman di akhir durasi!

_(Jika suatu siklus sudah tampak datar sangat panjang ≥ 45 detik sebelum timer habis, Anda juga boleh menekan **Batalkan pengukuran**; seluruh data sampel yang sudah masuk ke Google Sheet tetap utuh tersimpan untuk dianalisis ulang.)_

---

## 4. Cara Mengondisikan Titik Start Secara Cepat (Tanpa Tunggu Recovery Berjam-jam)

Manfaatkan 4 gas yang ada di workshop untuk menyiapkan kondisi awal chamber dalam **20–30 detik**:

1. **Start `COLD` (~21% O2 — Penurunan Penuh / Pagi Hari):**
    - Alirkan **`O2_21` (udara kompresor)** atau buka jalur ke udara ruangan ±20–30 detik → klik **Baca sensor** hingga O2 terbaca `~20.5–21.0%` → pindahkan katup/selang ke gas target (`N2_2`, `N2_0`, atau `N2_13`) → langsung klik **Mulai pengukuran**.
2. **Start `PART` (~13% O2 — Penurunan Menengah) & `LOW` (~2% O2 → 0%):**
    - **`PART`:** Alirkan **`N2_13`** ±20 detik sampai O2 di `~12.5–13.5%` → pindahkan ke gas target (`N2_2` atau `N2_0`) → langsung klik **Mulai pengukuran**.
    - **`LOW` (`N2_2` → `N2_0`):** Alirkan **`N2_2`** ±20 detik sampai O2 stabil di `~2%` → pindahkan ke **`N2_0`** → langsung klik **Mulai pengukuran**.
3. **Start `B2B` (_Back-to-Back_ / Ulang Cepat Jeda 10 Detik):**
    - Berlaku untuk **`N2_2`**, **`N2_0`**, maupun **`N2_13`**: setelah 1 siklus pengukuran selesai, **tunggu 10 detik** (jangan aliri udara) → langsung klik **Mulai pengukuran** ulang pada gas yang sama.
4. **Start `RISE` (Transisi NAIK — dari O2 Rendah ke Tinggi):**
    - Kondisikan chamber di **`N2_0` (~0%)**, **`N2_2` (~2%)**, atau **`N2_13` (~13%)** ±20 detik → pindahkan ke gas target yang O2-nya lebih tinggi (**`N2_2`**, **`N2_13`**, atau **`O2_21`**) → langsung klik **Mulai pengukuran** untuk menguji kemiringan positif (`+slope`).
5. **Uji `POS_AMB` (Udara Ruangan / Oksigen Diam Ambien, Jeda 10 Detik):**
    - Pastikan chamber berisi udara ruangan (`~20.8–21.0%`), **seluruh katup gas/kompresor MATI** (laju aliran `0` / diam). Jalankan pengukuran selama **60 detik**, lalu beri **jeda 10 detik** sebelum mengulang siklus berikutnya hingga **5× pengujian** (`POS_O2-21_AMB_F00_R01..05`).
6. **Kontrol Negatif (`NEG_*`) — Wajib Dilakukan dengan Aman (`P < 1080 mbar abs`):**
    - **`NEG_FLUCT`:** Start di `N2_2` dengan flow `0.8 L/min` sampai detik ke-40, lalu setiap 5–8 detik ubah flow naik-turun antara `0.3` dan `0.9 L/min` sambil memantau `Tekanan chamber < 1080 mbar abs` hingga detik ke-90.
    - **`NEG_SWITCH`:** Mulai dengan `N2_2` selama 25 detik, langsung pindah selang ke `N2_13` selama 15 detik (detik 25–40), lalu kembali ke `N2_2` di detik ke-40 dan biarkan mengalir datar hingga detik ke-110.

---

## 5. Matriks & Checklist Eksekusi Pengujian (4 Media Gas)

- Total matriks eksperimen: **90 siklus (18 skenario × 5× pengujian)**, terdiri atas **80 siklus Kelompok Positif (`5.1`, 16 skenario × 5×)** dan **10 siklus Kelompok Kontrol Negatif (`5.2`, 2 skenario × 5×)** — dapat dibagi menjadi **Sesi Pagi** & **Sesi Siang**.
- Isi kolom **Tag Skenario** pada sel **`B7`** di setiap tab `Uji_*` Google Sheets persis sesuai kode di tabel (contoh: `POS_N2-2_COLD_F08_R01`).

### 5.1 Kelompok Positif & Multi-Start (`POS_*`)

|  No | Centang | Tag Skenario (`B7`)            | Gas Target      |                  Start Chamber |    Durasi | Jumlah Uji | Catatan `T_sensor` / `P_flow` / Nama Tab                                                 |
| --: | ------- | ------------------------------ | --------------- | -----------------------------: | --------: | ---------: | ---------------------------------------------------------------------------------------- |
|   1 | `[x]`   | `POS_N2-2_COLD_F08_R01..05`    | **Nitrogen 2**  |                 `O2_21` (~21%) | **120 s** |     **5×** | _(Bagi Pagi & Siang; 1 siklus boleh `F05` / `F10`)_                                      |
|   2 | `[x]`   | `POS_N2-2_PART_F08_R01..05`    | **Nitrogen 2**  |                 `N2_13` (~13%) |  **90 s** |     **5×** | _(Transisi turun menengah dari `N2_13` ke `N2_2`)_                                       |
|   3 | `[x]`   | `POS_N2-2_B2B_F08_R01..05`     | **Nitrogen 2**  |              `N2_2` (jeda 10s) |  **60 s** |     **5×** | _(Ulang cepat / back-to-back jeda 10 detik)_                                             |
|   4 | `[x]`   | `POS_N2-2_RISE_F08_R01..05`    | **Nitrogen 2**  |                   `N2_0` (~0%) |  **90 s** |     **5×** | _(Transisi naik dari `N2_0` ke `N2_2`; uji `+slope`)_                                    |
|   5 | `[x]`   | `POS_N2-0_COLD_F08_R01..05`    | **Nitrogen 0**  |                 `O2_21` (~21%) | **150 s** |     **5×** | _(Ekor Datar 0% — Valid POS; dipisah otomatis dari Noise Floor P95)_                     |
|   6 | `[x]`   | `POS_N2-0_PART_F08_R01..05`    | **Nitrogen 0**  |                 `N2_13` (~13%) | **120 s** |     **5×** | _(Ekor Datar 0% — Valid POS; dipisah otomatis dari Noise Floor P95)_                     |
|   7 | `[x]`   | `POS_N2-0_LOW_F08_R01..05`     | **Nitrogen 0**  |                   `N2_2` (~2%) |  **90 s** |     **5×** | _(Transisi turun pendek dari `N2_2` ke `N2_0`; Ekor Datar 0% — Valid POS)_               |
|   8 | `[x]`   | `POS_N2-0_B2B_F08_R01..05`     | **Nitrogen 0**  |              `N2_0` (jeda 10s) |  **60 s** |     **5×** | _(Ulang cepat jeda 10 detik; Ekor Datar 0% — Valid POS)_                                 |
|   9 | `[x]`   | `POS_N2-13_COLD_F08_R01..05`   | **Nitrogen 13** |                 `O2_21` (~21%) | **100 s** |     **5×** | _(Transisi turun dari udara ke `N2_13`)_                                                 |
|  10 | `[x]`   | `POS_N2-13_RISE0_F08_R01..05`  | **Nitrogen 13** |                   `N2_0` (~0%) | **120 s** |     **5×** | _(Transisi naik dari `N2_0` ke `N2_13`; uji `+slope`)_                                   |
|  11 | `[x]`   | `POS_N2-13_RISE2_F08_R01..05`  | **Nitrogen 13** |                   `N2_2` (~2%) | **120 s** |     **5×** | _(Transisi naik dari `N2_2` ke `N2_13`; uji `+slope`)_                                   |
|  12 | `[x]`   | `POS_N2-13_B2B_F08_R01..05`    | **Nitrogen 13** |             `N2_13` (jeda 10s) |  **60 s** |     **5×** | _(Ulang cepat / back-to-back jeda 10 detik di `N2_13`)_                                  |
|  13 | `[x]`   | `POS_O2-21_RISE0_F08_R01..05`  | **Oksigen 21**  |                   `N2_0` (~0%) | **120 s** |     **5×** | _(Transisi naik dari `N2_0` ke udara kompresor; catat ON/OFF kompresor)_                 |
|  14 | `[x]`   | `POS_O2-21_RISE2_F08_R01..05`  | **Oksigen 21**  |                   `N2_2` (~2%) | **120 s** |     **5×** | _(Transisi naik dari `N2_2` ke udara kompresor; catat ON/OFF kompresor)_                 |
|  15 | `[x]`   | `POS_O2-21_RISE13_F08_R01..05` | **Oksigen 21**  |                 `N2_13` (~13%) | **100 s** |     **5×** | _(Transisi naik dari `N2_13` ke udara kompresor; uji `+slope`, catat ON/OFF kompresor)_  |
|  16 | `[x]`   | `POS_O2-21_AMB_F00_R01..05`    | **Oksigen 21**  | `O2_21` ambien diam (jeda 10s) |  **60 s** |     **5×** | _(Udara ruangan diam tanpa aliran/kompresor mati, jeda 10 detik; masuk Noise Floor P95)_ |

### 5.2 Kelompok Kontrol Negatif (`NEG_*`)

|  No | Centang | Tag Skenario (`B7`)           | Kondisi                        |    Durasi | Jumlah Uji | Ekspektasi Hasil                                                                   |
| --: | ------- | ----------------------------- | ------------------------------ | --------: | ---------: | ---------------------------------------------------------------------------------- |
|   1 | `[x]`   | `NEG_N2-2_FLUCT_F05_R01..05`  | Goyangan flow berkala          |  **90 s** |     **5×** | **Wajib TIDAK LOCK** saat goyang _(aliran digoyang berkala, jaga `P < 1080 mbar`)_ |
|   2 | `[x]`   | `NEG_N2-2_SWITCH_F08_R01..05` | Pindah `N2_2 -> N2_13 -> N2_2` | **110 s** |     **5×** | **Tidak lock** di tengah; lock hanya di `N2_2` akhir                               |

---

## 6. Menandai Tab & Menjalankan Evaluasi Otomatis di Google Sheets

1. Setiap tab `Uji_*` baru yang dibuat otomatis oleh collector memiliki **Baris 7**:
    - **`B7` (`Tag Skenario (POS/CAL/NEG)`):** tempel kode tag skenario dari tabel Bagian 5, misal `POS_N2-2_COLD_F08_R01`, `POS_O2-21_AMB_F00_R01`, `NEG_N2-2_FLUCT_F05_R01`, atau `NEG_N2-2_SWITCH_F08_R01`.
    - **`D7` (`Catatan Lingkungan`):** isi ringkas, misal `Flow=0.8 L/m, T=29.5C, P_flow=978 mbar, Kompresor ON, Sesi Pagi`.
2. Setelah semua tab terkumpul, jalankan menu:
   **`🔬 Analisis TBD Purity` -> `Simulasi Matriks_TBD`**.
3. Periksa 4 bagian hasil di workbook:
    - **`Rekap_Pengujian` (Kolom A–O, data mulai Baris 18):** pastikan kolom **N (`Kelas / Tag Skenario`)** dan **O (`Kelayakan Noise Floor`)** sudah memilah:
        - `N2_0` bertanda `Ekor Datar 0% (Valid POS)` _(sah untuk uji normal `POS`, dipisah dari Noise Floor P95)_,
        - `NEG_*` bertanda `Kontrol Negatif (Uji Tolak)` atau `Kontrol Negatif (Uji Switch)`,
        - `N2_2`, `N2_13`, dan `O2_21` bertanda `MASUK NF` _(termasuk catatan `Ekor Pendek <30s` atau `Ekor Belum Datar` yang tetap masuk hitungan)_.
    - **`Matriks_TBD` Baris 17 (`ACUAN` Batas Wajar 95%, kolom `E17:G17`):** pastikan `N2_0` clamped dan kontrol negatif sudah terpisah dari hitungan P95 getaran diam.
    - **`Matriks_TBD` Bagian 1 (Baris `8–13`, kolom `D8:D13`):** baca 5 angka rekomendasi final + rekomendasi `measurement.default_timeout_ms` (`D13`) dan pastikan rasio `max_range_percent / max_stddev_percent` sehat (`2.2 – 3.0`).
    - **`Matriks_TBD` Baris `25` (`REKOM`) di Bagian 2:** kandidat final **WAJIB menunjukkan `⭐ LAYAK DIPAKAI (Cepat & Akurat)`**:
        - `Lulus Uji Normal (%) = 100,0%` dan rata-rata `|N2 Lock − Tunak| (%) <= 0,03%`
        - `Lulus Sensor Tua k=1,25 (%) = 100,0%`
        - Bebas salah kunci saat gangguan (`NEG_FLUCT` tidak mengunci, `NEG_SWITCH` hanya mengunci di `N2_2` akhir)
        - Untuk tab yang bertag sumber gas sama secara eksplisit, selisih hasil uji ulang `<= 0,05%`
4. **Buat Salinan Rekap Terurut Sesuai SOP & Link Navigasi 2 Arah (`Rekap_Urut_SOP`, Opsional / Untuk Review Lead):**
    - Jika ingin melihat seluruh riwayat pengujian tersusun persis mengikuti urutan skenario tabel Bagian 5 (`5.1 #01..16` lalu `5.2 #01..02`) tanpa mengubah urutan kronologis `Rekap_Pengujian` asli, klik menu **`🔬 Analisis TBD Purity` -> `🗂️ Buat / Refresh Rekap_Urut_SOP (Urut SOP 4 Gas)`**.
    - Kolom **`Nama Tab`** pada `Rekap_Pengujian` maupun `Rekap_Urut_SOP` otomatis menjadi **link internal** (klik 1× untuk langsung membuka tab `Uji_*` terkait). Untuk memasang tombol-link kembali (`⬅ Rekap` / `⬅ Urut SOP` / `⬅ Matriks` di **`K7:M7`**) pada seluruh tab lama sekaligus, jalankan sekali menu **`🔗 Pasang / Refresh Link Navigasi Semua Tab (Rekap ↔ Uji)`** (tab baru dari collector langsung terhubung otomatis saat selesai).
    - Fitur ini tetap menjaga `Rekap_Pengujian` asli, seluruh tab `Uji_*`, maupun hasil `Matriks_TBD` utuh 100%.

---

## 7. Unduh Spreadsheet ke Antigravity & Uji Konfirmasi Akhir di ESP32

1. **Analisis Tambahan (Jika Diperlukan):**
    - Setelah menjalankan `Simulasi Matriks_TBD`, Anda dapat mengunduh Google Spreadsheet sebagai `.xlsx` (**File -> Download -> Microsoft Excel (.xlsx)**) atau `.csv` dan menyerahkannya ke Antigravity untuk audit lanjutan maupun penyusunan laporan _Release Gate_.
2. **Wajib Uji Konfirmasi Langsung di ESP32 (`Post-Tuning Confirmation`):**
    - Terapkan 5 angka final terpilih (`D8:D12` di `Matriks_TBD`) beserta rekomendasi `measurement.default_timeout_ms` (`D13`) ke perangkat `489d312fa224` melalui **Dashboard -> Konfigurasi** (menggantikan setelan Capture Mode).
    - Jalankan **6 siklus konfirmasi langsung** (`2× N2_2` (`COLD` + `B2B`), `1× N2_0` (`COLD`), `1× N2_13` (`RISE`), `1× O2_21` (`RISE`), serta `1× calibration.auto.start` sesuai prosedur HIL).
    - Pastikan seluruh siklus langsung **LOCK otomatis (`completed`)**, selisih `N2 ESP32 vs N2 Sheet = 0.0000%` (`COCOK`), dan tidak ada timeout maupun alarm palsu.
3. **Arsip Bukti untuk Penutupan Status TBD (`Bab 34 V2.4`):**
    - Simpan salinan workbook final + ekspor `.xlsx` + catatan hasil 6 siklus konfirmasi ESP32 ke folder bukti pengujian eksternal (di luar Git), lalu mintakan persetujuan PM/Lead sebelum mengunci 5 nilai tersebut ke `firmware/include/config_types.h`, backend, simulator, dan [docs/role-project-v2.4.md](../../docs/role-project-v2.4.md).
