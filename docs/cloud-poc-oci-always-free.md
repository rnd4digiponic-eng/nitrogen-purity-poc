# Panduan Deployment 24/7 Gratis — Oracle Cloud (OCI) Always Free + TiDB Cloud

Panduan ini memanfaatkan **Oracle Cloud Infrastructure (OCI) Always Free** (aktif **24/7 penuh tanpa tidur**, **0 tagihan otomatis** selama tetap Free Tier) dipadukan dengan database **TiDB Cloud Starter** (`nitropurity-poc`) dan repository GitHub kerja (`rnd4digiponic-eng/nitrogen-purity-poc`) yang sudah Anda buat.

---

## Arsitektur yang Berjalan di VM Oracle Cloud

- **Container `app`** ([`Dockerfile.render`](../infra/cloud/Dockerfile.render) — mendukung `arm64` & `amd64`): menjalankan `nginx`, `php-fpm`, `queue:work`, `mqtt:consume`, dan `schedule:work` 24 jam penuh. Folder firmware OTA (`storage/app/private/firmware`) disimpan pada volume Docker persisten sehingga **tidak hilang saat restart/redeploy**.
- **Container `caddy`** ([`Caddyfile`](../infra/cloud/Caddyfile)): reverse proxy **HTTPS otomatis (Let's Encrypt)** dengan `flush_interval -1` (SSE real-time tanpa buffering) dan volume sertifikat `/data` persisten. **Tidak perlu membeli domain** — cukup pakai `<IP-dengan-strip>.sslip.io` atau subdomain gratis **DuckDNS**.
- **Database:** **TiDB Cloud Starter** (`nitropurity-poc`, Singapore, MySQL 8 TLS) -> konsumsi RAM VM sangat ringan (~300–350 MB total), sehingga berjalan mulus baik di **Ampere ARM (1 OCPU + 2–4 GB RAM)** maupun **AMD `VM.Standard.E2.1.Micro` (1 GB RAM + 2 GB swap)**.

---

## Langkah 1 — Daftar Akun Oracle Cloud Always Free

1. Buka https://signup.cloud.oracle.com dan daftar akun baru.
2. **Home Region:** Pilih **Singapore** *(atau **Indonesia - Jakarta** bila tersedia)*. Catatan: *Home Region* tidak bisa diganti setelah akun aktif.
3. **Verifikasi Kartu:** Masukkan kartu debit/kredit fisik yang mendukung transaksi internasional *(di Indonesia umumnya kartu kredit fisik atau debit Visa Bank Jago berhasil; OCI melakukan hold verifikasi kecil sementara lalu mengembalikannya)*.
4. **Penting:** Biarkan akun tetap pada mode **Free Tier** (jangan klik *Upgrade to Pay As You Go*) agar **0% risiko tagihan otomatis**.

---

## Langkah 2 — Buat VM Linux Always Free

1. Di OCI Console, buka **Compute -> Instances -> Create Instance**.
2. **Name:** `nitropurity-poc`.
3. **Image:** Klik **Change Image** -> pilih **Canonical Ubuntu 24.04** (atau 22.04) bertanda **Always Free-eligible**.
4. **Shape:**
   - **Pilihan utama:** Klik **Change Shape -> Ampere -> `VM.Standard.A1.Flex`** -> atur **1 OCPU** dan **2 GB atau 4 GB RAM** *(jangan langsung 12 GB agar pemakaian memori nyata tetap sehat di atas ambang kebijakan idle 20%)*.
   - **Cadangan bila muncul error *"Out of host capacity"* pada ARM:** Klik **Change Shape -> Specialty and previous generation / AMD -> `VM.Standard.E2.1.Micro`** (1/8 OCPU, 1 GB RAM, Always Free). Karena database sudah di TiDB Cloud, VM ini tetap kuat menjalankan seluruh layanan + swap 2 GB otomatis dari skrip setup.
5. **Networking:** Pastikan **Assign a public IPv4 address** aktif.
6. **Add SSH keys:** Pilih **Generate a key pair for me** -> klik **Save Private Key** (simpan file `.key` di komputer Anda dengan aman) dan **Save Public Key**.
7. Klik **Create**, tunggu sampai status **Running**, lalu catat **Public IP Address** VM (misalnya `129.150.55.12`).

---

## Langkah 3 — Buka Port HTTP (80) & HTTPS (443) di OCI Console

1. Pada halaman detail instance `nitropurity-poc`, klik tautan **Subnet** -> lalu klik **Default Security List**.
2. Klik **Add Ingress Rules** dan tambahkan 2 aturan:
   - **Rule 1:** Source CIDR `0.0.0.0/0`, IP Protocol `TCP`, Destination Port Range **`80`**.
   - **Rule 2:** Source CIDR `0.0.0.0/0`, IP Protocol `TCP`, Destination Port Range **`443`**.
3. Pastikan juga di **TiDB Cloud** (`nitropurity-poc` -> **Settings -> Networking / IP Access List**), **`0.0.0.0/0`** (*Allow access from anywhere*) diizinkan (atau tambahkan Public IP VM OCI Anda).

---

## Langkah 4 — Pasang Docker & Jalankan Website di VM (1 Kali Setup)

Masuk ke VM lewat PowerShell di laptop Anda (ganti path key `.key` dan `<PUBLIC_IP>`):

```powershell
ssh -i "C:\path\ke\ssh-key.key" ubuntu@<PUBLIC_IP>
```

Setelah masuk ke terminal Ubuntu VM, jalankan perintah berikut:

```bash
# 1. Clone repository Private (buat Personal Access Token read-only sementara di GitHub rnd4digiponic-eng,
#    atau gunakan SSH Deploy Key read-only di repo Settings -> Deploy keys)
git clone -b exp/render-tidb-poc https://github.com/rnd4digiponic-eng/nitrogen-purity-poc.git
cd nitrogen-purity-poc

# 2. Jalankan skrip setup otomatis (pasang Docker, swap 2 GB bila RAM < 2 GB, buka port 80/443 di iptables Ubuntu)
sudo bash infra/cloud/setup-oci-vm.sh
newgrp docker

# 3. Buat file environment lokal di VM (salin dari file lokal laptop infra/cloud/.env.cloud)
nano infra/cloud/.env.cloud
```

Di dalam `nano infra/cloud/.env.cloud`:
- Tempel isi `infra/cloud/.env.cloud` dari laptop Anda.
- Tambahkan/isi **`APP_DOMAIN`** dengan IP publik VM memakai tanda strip + `.sslip.io` (contoh bila IP `129.150.55.12`, tulis **`APP_DOMAIN=129-150-55-12.sslip.io`**) — atau subdomain gratis DuckDNS Anda (`nitropurity-dmj.duckdns.org`).
- Biarkan `APP_URL=` kosong (otomatis menjadi `https://<APP_DOMAIN>`).
- Isi **`CLOUD_SUPERADMIN_EMAIL`** dan **`CLOUD_SUPERADMIN_PASSWORD`** *(minimal 12 karakter)*.
- Ubah **`MQTT_CONSUMER_CLIENT_ID=nitropurity-worker-oci-poc`** dan **`MQTT_PUBLISHER_CLIENT_PREFIX=nitropurity-api-oci-poc`**.
- Simpan (`Ctrl+O`, `Enter`, `Ctrl+X`).

Lalu nyalakan stack 24/7:

```bash
docker compose -f infra/cloud/docker-compose.oci.yml --env-file infra/cloud/.env.cloud up -d --build
docker compose -f infra/cloud/docker-compose.oci.yml ps
```

---

## Langkah 5 — Verifikasi dari HP & Pengamanan

1. Tunggu ±1 menit hingga status container `app` menjadi `healthy` dan Caddy selesai menerbitkan sertifikat HTTPS Let's Encrypt.
2. Buka dari HP atau browser mana saja:
   - `https://<APP_DOMAIN>/up` -> `200 OK`
   - `https://<APP_DOMAIN>/health/ready` -> `{"ready":true,...}`
   - `https://<APP_DOMAIN>/login` -> masuk dengan akun superadmin awal -> **ganti password** -> lalu hapus baris `CLOUD_SUPERADMIN_PASSWORD` dari `infra/cloud/.env.cloud` di VM dan jalankan `docker compose -f infra/cloud/docker-compose.oci.yml --env-file infra/cloud/.env.cloud up -d`.
3. **Keselamatan perangkat fisik `489d312fa224`:** Selama VM OCI aktif terhubung ke perangkat fisik, **matikan Terminal 4 (`MQTT Consumer`) dan Terminal 5 (`Laravel Scheduler`)** di laptop lokal agar tidak ada dua server yang mengirim perintah ke ESP32 yang sama.

---

## Langkah 6 (Opsional) — Aktifkan Auto-Deploy Otomatis dari GitHub

Workflow [`.github/workflows/deploy-oci.yml`](../.github/workflows/deploy-oci.yml) sudah tersedia. Agar setiap `git push` ke `exp/render-tidb-poc` otomatis memperbarui VM OCI:
1. Di GitHub repo `rnd4digiponic-eng/nitrogen-purity-poc` -> **Settings -> Secrets and variables -> Actions -> New repository secret**, tambahkan 3 secret:
   - `OCI_HOST`: Public IP VM OCI Anda
   - `OCI_USER`: `ubuntu`
   - `OCI_SSH_KEY`: isi file private key SSH (`.key`) untuk login ke VM
2. Untuk melihat log live kapan saja di VM:
   ```bash
   docker compose -f infra/cloud/docker-compose.oci.yml logs -f --tail=100
   ```

