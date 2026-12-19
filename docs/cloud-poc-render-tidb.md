# Panduan Trial Deployment Cloud Gratis (Render Free + TiDB Cloud Starter)

Panduan ini menyiapkan percobaan (**Proof of Concept**) agar dashboard **Nitrogen Purity V1** dapat diakses dari HP dan browser mana saja melalui **HTTPS publik gratis tanpa kartu kredit/debit**, sambil tetap menjaga alur pengembangan lokal (`Ctrl+Shift+B`) utuh 100%.

---

## Ringkasan Arsitektur & Batasan Jujur

- **Web + Worker + Scheduler ([`render.yaml`](../render.yaml)):** Berjalan dalam 1 container Docker di **Render Free** (512 MB RAM, 0,1 vCPU, 750 jam/bulan, **0 kartu**) menggunakan `nginx` + `php-fpm` + `queue:work` + `mqtt:consume` + `schedule:work` di bawah `supervisord`.
- **Database ([TiDB Cloud Starter](https://tidbcloud.com/)):** MySQL 8 kompatibel dengan koneksi TLS (`MYSQL_ATTR_SSL_CA=/etc/ssl/cert.pem`), gratis hingga 5 GiB & 50 juta RU/bulan per instance, **0 kartu**.
- **Batasan nyata yang perlu dipahami:**
  1. **Tidur otomatis setelah 15 menit idle:** Bila tidak ada browser/HP yang membuka website selama 15 menit berturut-turut, Render menidurkan container (termasuk `mqtt:consume`, `queue:work`, dan `schedule:work`). Saat dibuka lagi dari HP, container bangun otomatis dalam **±30–60 detik**. Selama halaman dashboard terbuka (koneksi SSE aktif), container tetap menyala.
  2. **Disk container bersifat ephemeral:** File firmware `.bin` yang diunggah lewat menu Firmware ke disk lokal (`FIRMWARE_DISK=local`) akan hilang jika container restart/tidur. Data akun, device, riwayat pengukuran, dan konfigurasi tetap aman tersimpan di TiDB Cloud.
  3. **Batas hardware fisik:** Jangan menyalakan proses consumer/scheduler lokal (`Ctrl+Shift+B`) bersamaan dengan cloud terhadap perangkat ESP32 yang sama.

---

## Langkah 1 — Siapkan Branch Git & Repo Kerja (`rnddigiponic`)

Sesuai aturan proyek pada `AGENTS.md`, gunakan akun GitHub kerja **`rnddigiponic`** dan simpan pekerjaan deployment ini pada branch terpisah yang aman (repository **Private**).

```powershell
# Jalankan dari root repository
git checkout -b exp/render-tidb-poc
git status --short
```

Pastikan **tidak** ada file `.env`, database `*.sqlite*`, folder `output/`, atau file rahasia di daftar yang akan di-commit, lalu commit dan push ke remote resmi tim (`rnddigiponic`).

---

## Langkah 2 — Buat Database Gratis TiDB Cloud Starter

1. Daftar / login ke **TiDB Cloud** (bisa memakai *Continue with GitHub/Google*, **tanpa kartu kredit**).
2. Buat cluster baru tipe **Starter** (*Serverless*, Free), pilih region **Singapore (`ap-southeast-1`)**.
3. Setelah cluster siap, klik **Connect**:
   - Buat password root/user cluster Anda, simpan baik-baik.
   - Jalankan SQL sederhana di **SQL Editor** TiDB Cloud:
     ```sql
     CREATE DATABASE IF NOT EXISTS nitropurity CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
     ```
   - Catat nilai koneksi berikut (nanti dimasukkan ke Render):
     - `DB_HOST` (contoh: `gateway01.ap-southeast-1.prod.aws.tidbcloud.com`)
     - `DB_PORT` (`4000`)
     - `DB_DATABASE` (`nitropurity`)
     - `DB_USERNAME` (biasanya berawalan prefix ID cluster)
     - `DB_PASSWORD`

---

## Langkah 3 — Generate `APP_KEY` Baru (Jangan Pakai Kunci Lokal)

Jalankan sekali di komputer lokal Anda (dari folder `backend/`):

```powershell
cd backend
php artisan key:generate --show
```

Salin hasil `base64:...` tersebut untuk diisi pada Render (`APP_KEY`). **Jangan tulis kunci ini ke file Git mana pun.**

---

## Langkah 4 — Deploy Otomatis di Render (1 Klik via Blueprint)

1. Daftar / login ke **Render** memakai akun GitHub kerja (**tanpa kartu kredit**).
2. Klik **New + -> Blueprint**.
3. Pilih repository GitHub **Private** Anda dan pilih branch **`exp/render-tidb-poc`**.
4. Render otomatis membaca [`render.yaml`](../render.yaml) (`region: singapore`, `plan: free`, `Dockerfile.render`) dan meminta Anda mengisi variabel bertanda **`sync: false`**:

| Variabel Environment | Nilai yang Diisi |
|---|---|
| `APP_KEY` | Hasil `php artisan key:generate --show` (diawali `base64:...`) |
| `DB_HOST` | Host gateway TiDB Cloud Anda |
| `DB_USERNAME` | Username TiDB Cloud Anda |
| `DB_PASSWORD` | Password TiDB Cloud Anda |
| `MQTT_HOST` | Alamat IP/host broker MQTT eksternal Anda |
| `MQTT_PORT` | Port broker MQTT eksternal (misal `1884` atau `8883` jika TLS) |
| `MQTT_USERNAME` | Kosongkan jika broker anonim, atau isi user broker |
| `MQTT_PASSWORD` | Kosongkan jika broker anonim, atau isi password broker |
| `CLOUD_SUPERADMIN_EMAIL` | Email akun login superadmin cloud pertama |
| `CLOUD_SUPERADMIN_PASSWORD` | Password awal superadmin (**minimal 12 karakter**, unik) |
| `CLOUD_OWNER_CODE` | Kode owner (misal kode organisasi/owner Anda) |
| `CLOUD_OWNER_NAME` | Nama organisasi/perusahaan |
| `CLOUD_OUTLET_CODE` | Kode outlet |
| `CLOUD_OUTLET_NAME` | Nama outlet |
| `CLOUD_OUTLET_ADDRESS` | Alamat singkat / kota |
| `CLOUD_DEVICE_HARDWARE_ID` | ID hardware 12 hex lowercase (`489d312fa224`) |
| `CLOUD_DEVICE_NAME` | Nama tampilan perangkat di dashboard |

> **Penting:** Variabel `MQTT_CONSUMER_CLIENT_ID` (`nitropurity-worker-render-poc`) dan `MQTT_PUBLISHER_CLIENT_PREFIX` (`nitropurity-api-render-poc`) sudah dibuat unik terpisah dari laptop lokal agar broker MQTT tidak saling memutus koneksi. Jika broker Anda memakai TLS, ubah juga `MQTT_TLS` menjadi `true`.

5. Klik **Apply** dan tunggu proses build Docker selesai (±5–10 menit pada build pertama).

---

## Langkah 5 — Verifikasi & Pengamanan Pasca-Deploy

1. Setelah status service **Live** di Render, buka URL bawaan HTTPS dari HP/browser Anda:
   - Health ringkas: `https://<nama-service>.onrender.com/up` -> harus tampil halaman status Laravel (`200 OK`).
   - Kesiapan DB & Cache: `https://<nama-service>.onrender.com/health/ready` -> harus mengembalikan `{"ready":true,...}`.
   - Halaman Login: `https://<nama-service>.onrender.com/login`
2. Masuk memakai `CLOUD_SUPERADMIN_EMAIL` dan `CLOUD_SUPERADMIN_PASSWORD`, lalu **langsung ganti password** sesuai paksaan `must_change_password`.
3. Buka dashboard Render -> **Environment**, lalu **hapus variabel `CLOUD_SUPERADMIN_PASSWORD`** (klik *Save Changes* / *Clear*, tidak perlu menyimpan password mentah di env lagi karena akun admin sudah tersimpan di TiDB).

---

## Aturan Keselamatan Saat Terhubung ke ESP32 Fisik (`489d312fa224`)

1. **Selama menguji kontrol perangkat lewat URL cloud dari HP**, pastikan di laptop lokal Anda **Terminal 4 (`MQTT Consumer`) dan Terminal 5 (`Laravel Scheduler`) sudah dimatikan** (`Kill Terminal` / `Ctrl+C`) agar tidak ada dua server yang merespons/mengatur command perangkat atau jadwal secara bersamaan.
2. Untuk mengaktifkan kembali workflow lokal seperti biasa (`Ctrl+Shift+B`), cukup suspend service Render sementara (di Render Settings -> *Suspend Web Service*) lalu nyalakan lagi `Ctrl+Shift+B` di laptop. Alur lokal `.vscode/tasks.json` tidak tersentuh dan tetap berjalan persis seperti sebelumnya.

