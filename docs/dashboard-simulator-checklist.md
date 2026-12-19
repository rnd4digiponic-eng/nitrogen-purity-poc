# Pengujian dashboard dengan simulator lokal

Checkpoint: 6 Oktober 2026. Acuan produk tetap [Role Project V2.4](role-project-v2.4.md); bukti dan gap mengikuti [status proyek](../PROJECT_STATUS.md).
Panduan startup dashboard dan monitor MQTT dilengkapi pada 7 Oktober 2026.

Pembaruan navigasi 10 Oktober 2026: setelah memilih perangkat, gunakan menu perangkat di sidebar untuk berpindah antara kondisi langsung, pengukuran, riwayat, konfigurasi, Wi-Fi, kalibrasi, keselamatan, dan OTA sesuai izin akun. Tombol lama **Refresh live**, **Read sensor**, **Refresh config**, dan **Refresh Wi-Fi** kini berlabel **Perbarui kondisi**, **Baca sensor**, **Baca konfigurasi**, dan **Baca profil Wi-Fi**. Pembaruan tampilan berkala membaca data backend; pembacaan perangkat tetap diminta melalui tombol atau stream terbatas. Ikuti [panduan review dashboard operasional](dashboard-operator-ux.md) untuk pemeriksaan tampilan dan alur terbaru setelah startup di bawah.

Panduan ini memakai repository WSL `~/projects/nitrogen-purity`, konfigurasi backend lokal yang sudah tersedia, serta perangkat sintetis `020000000104` pada owner `SIM-LAB` / outlet `SIM-01`. Pilih perangkat **SIMULASI - Nitrogen Purity 01** di browser. Hasil simulator bukan hasil hardware.

## Terminal dan urutan startup

Siapkan lima terminal terpisah melalui menu **Terminal → New Terminal** di VS Code. Gunakan dropdown di sebelah tombol `+` pada panel terminal untuk memilih profil **PowerShell** jika diperlukan. Beri nama terminal melalui menu klik kanan tab terminal → **Rename**, agar mudah dibedakan:

| Terminal | Shell | Fungsi |
|---|---|---|
| 0 — Dashboard | Bash WSL | Web server pada port 8080 |
| 1 — Consumer | Bash WSL | Menerima response/event simulator |
| 2 — Queue worker | Bash WSL | Memproses antrean command dashboard |
| 3 — Simulator | Bash WSL | Menjalankan perangkat sintetis |
| 4 — Monitor MQTT | PowerShell Windows | Menampilkan command, response, dan event broker |

Pada terminal 0–3, jika prompt masih `PS C:\...>`, masuk WSL:

```powershell
wsl -d Ubuntu-24.04
```

Prompt kemudian berbentuk `lenovo_nitromax@...:...$`. Terminal 4 tetap di PowerShell; jangan menjalankan `wsl` pada terminal monitor tersebut. Jangan menjalankan dua consumer dengan client ID sama atau dua simulator dengan hardware ID sama.

### Terminal 0 — membuka dashboard

Jalankan dari Bash WSL. Konfigurasi `.env`, database `nitropuritylocal`, akun dashboard, dependency, dan asset build sudah disiapkan pada checkpoint sebelumnya. Tidak perlu membuat ulang database, migration, seed, atau application key.

```bash
systemctl is-active mysql redis-server
```

Harapan: dua baris `active`. Jika service belum aktif, jalankan lalu periksa kembali:

```bash
sudo systemctl start mysql redis-server
systemctl is-active mysql redis-server
```

Masuk ke backend dan periksa apakah port dashboard sudah dipakai:

```bash
cd ~/projects/nitrogen-purity/backend
ss -ltn '( sport = :8080 )'
```

Jika belum ada listener, jalankan web server:

```bash
php artisan serve --host=127.0.0.1 --port=8080
```

Biarkan terminal ini berjalan. Jika port 8080 sudah dipakai oleh dashboard yang masih aktif, gunakan proses tersebut; jangan menjalankan server kedua. Jika pemilik port belum diketahui, periksa terminal/proses yang sudah berjalan terlebih dahulu.

Buka browser Windows pada **http://127.0.0.1:8080**. Login dengan akun dashboard yang sudah dibuat, lalu pilih **Ringkasan & perangkat → SIMULASI - Nitrogen Purity 01 → Lihat perangkat**. Setelah pembaruan asset, gunakan **Ctrl+Shift+R**.

Dashboard sudah dapat menampilkan histori meskipun consumer/worker/simulator belum berjalan. Untuk mengirim aksi baru, lanjutkan terminal 1–3. Buka juga terminal 4 sebelum memulai simulator atau mengklik tombol agar pesan sejak awal dapat diamati. Jangan menutup terminal web selama memakai dashboard. Server ini untuk pengujian lokal.

### Terminal 1 — consumer simulator

Consumer menerima hanya response/event simulator. Endpoint dan credential diambil dari konfigurasi backend; jangan menyalin credential ke source atau mengirimkannya dalam laporan.

```bash
cd ~/projects/nitrogen-purity/backend
php <<'PHP'
<?php
require 'vendor/autoload.php';
$app = require 'bootstrap/app.php';
$kernel = $app->make(\Illuminate\Contracts\Console\Kernel::class);
$kernel->bootstrap();
if (!$app->environment('local') || $app->configurationIsCached()
    || config('database.default') !== 'mysql'
    || config('database.connections.mysql.database') !== 'nitropuritylocal') {
    fwrite(STDERR, "Berhenti: environment atau database tidak sesuai.\n");
    exit(1);
}
$hardwareId = '020000000104';
config([
    'mqtt.consume_topics' => ["nitropurity/$hardwareId/response", "nitropurity/$hardwareId/event"],
    'mqtt.consumer_client_id' => 'np-dashboard-sim-'.$hardwareId,
]);
echo "Consumer khusus simulator $hardwareId\n";
$input = new \Symfony\Component\Console\Input\ArgvInput(['artisan', 'mqtt:consume']);
$status = $kernel->handle($input, new \Symfony\Component\Console\Output\ConsoleOutput());
$kernel->terminate($input, $status);
exit($status);
PHP
```

Terminal tetap berjalan. Tulisan `MQTT consumer started` saja belum membuktikan koneksi; periksa halaman **Alarm & pemantauan** untuk heartbeat connected yang baru.

### Terminal 2 — queue worker

Antrean dashboard telah diaudit dan dikosongkan melalui pemrosesan expiry pada checkpoint 6 Oktober. Worker ini memproses seluruh antrean `dashboard`, sehingga selama skenario ini buat command hanya dari perangkat SIMULASI. Jika ada pekerjaan lain yang ditambahkan setelah checkpoint, periksa targetnya terlebih dahulu.

```bash
cd ~/projects/nitrogen-purity/backend
php artisan queue:work redis --queue=dashboard --sleep=1 --timeout=30 --verbose
```

Terminal tetap berjalan. Antrean kosong tidak menghasilkan baris job baru. Worker harus tetap hidup ketika tombol dashboard diklik; consumer tidak menggantikan queue worker.

Jika layanan `nitropurity-dashboard-queue.service` sudah aktif, tidak perlu menjalankan worker manual ini. Gunakan [panduan pemulihan worker](backend-worker-recovery.md) untuk status/restart dan aturan timeout; jangan menjalankan dua pengelola worker untuk antrean yang sama tanpa sengaja.

### Terminal 3 — simulator

Gunakan broker pengujian anonymous yang sama dengan konfigurasi backend. Perintah berikut memakai endpoint pengujian yang diberikan pengguna. Dependency sudah terpasang; tidak perlu mengulang instalasi.

```bash
cd ~/projects/nitrogen-purity/simulator
source ~/.nvm/nvm.sh
nvm use 22.23.3

env -u MQTT_USERNAME -u MQTT_PASSWORD \
  MQTT_URL='mqtt://broker.example.invalid:1884' \
  HARDWARE_ID='020000000104' \
  SIM_SCENARIO='scenarios/normal-measurement.json' \
  npm start
```

Harapan: `Simulator 020000000104 online ... scenario=normal stable measurement`, tanpa error. Konfigurasi TLS/authenticated broker membutuhkan panduan terpisah; command ini sesuai broker anonymous yang dipakai checkpoint.

### Terminal 4 — monitor MQTT di PowerShell Windows

Di VS Code, buka **Terminal → New Terminal**, kemudian pilih profil **PowerShell** melalui dropdown terminal. Pastikan prompt dimulai dengan `PS`, bukan prompt Ubuntu. Terminal ini terpisah dari consumer backend.

Periksa lokasi client Mosquitto yang sudah terpasang:

```powershell
Test-Path "C:\Program Files\mosquitto\mosquitto_sub.exe"
```

Harapan: `True`. Jika `False`, gunakan lokasi instalasi `mosquitto_sub.exe` yang sebenarnya. Jalankan perintah berikut sebagai satu baris di PowerShell:

```powershell
& "C:\Program Files\mosquitto\mosquitto_sub.exe" -h broker.example.invalid -p 1884 -V mqttv311 -t "nitropurity/+/command" -t "nitropurity/+/response" -t "nitropurity/+/event" -q 1 -v -d
```

Perintah ini terhubung langsung ke broker pengujian; service broker Mosquitto lokal Windows tidak perlu dijalankan. Ini hanya berlangganan pesan dan tidak mengirim command perangkat.

- `+` mencakup satu segmen hardware ID, sehingga ketiga subscription menampilkan topik aplikasi **semua perangkat** pada broker. Saat menguji simulator, perhatikan hardware ID `020000000104`.
- `-q 1` meminta subscription QoS 1; `-v` menampilkan nama topik beserta payload; `-d` menampilkan komunikasi debug.
- Koneksi berhasil ditandai `CONNACK (0)` lalu `SUBACK`. `PINGREQ`/`PINGRESP` saat idle adalah lalu lintas protokol, bukan pengukuran perangkat.
- Pesan retained dapat langsung muncul saat subscribe, termasuk status offline dari sesi sebelumnya. Pesan tersebut bukan bukti aksi baru; cocokkan topik dan `message_id` dengan command yang baru dibuat.
- Payload command/response tertentu dapat memuat password Wi-Fi atau data sensitif. Jangan menyalin keluaran mentah ke Git atau laporan; sensor bagian sensitif jika perlu membagikan hasil.

Biarkan terminal monitor berjalan saat menjalankan skenario browser. Gunakan **Ctrl+C** untuk berhenti. Monitor MQTT tidak menggantikan consumer, queue worker, atau simulator.

## Skenario browser pertama

1. Muat ulang **Alarm & pemantauan**. Pastikan consumer connected dengan waktu baru; worker tidak keluar karena exception. Angka failed jobs dapat berisi histori expiry yang sengaja dipertahankan.
2. Buka detail perangkat SIMULASI. Tunggu handshake/snapshot, lalu muat ulang. Pastikan waktu penerimaan baru, online, FSM idle. Badge online sebelum consumer aktif hanyalah projection terakhir, bukan bukti koneksi saat ini. Tidak ada heartbeat aplikasi periodik saat idle.
3. Klik **Refresh live** sekali. Setelah command completed, klik **Refresh config** sekali. Periksa status masing-masing di Riwayat perintah; antrean kembali kosong. Jangan mengklik berulang ketika status belum jelas.
4. Klik **Read sensor** sekali. Verifikasi command completed dan panel sensor menampilkan waktu/ID baru dengan sumber `sensor.read`. Angka simulator boleh tetap sama karena skenario menggunakan nilai deterministik; jangan menilai freshness dari perubahan angka saja.
5. Pada **Mulai pengukuran**, gunakan batas waktu `120` detik dan nonaktifkan **Kirim live sample** untuk skenario pertama. Klik sekali. Harapan: terminal completed, quality stable, FSM kembali idle, operasi aktif kosong. Intermediate accepted dapat sangat singkat karena simulator memakai timing dipercepat.
6. Muat ulang **Pengukuran terakhir** dan **Riwayat pengukuran**. Skenario fixture normal menghasilkan N2 99.948%, O2 0.052%, pressure 1013.2 mbar absolute. Pastikan record baru milik SIMULASI dan bukan hanya membaca hasil checkpoint lama.
7. Measurement lama yang kedaluwarsa seharusnya tampil expired tanpa tombol Cancel, sementara hasil completed/stable sebelumnya tetap tersedia. Expired berarti hasil perangkat belum diketahui; terminal terlambat tetap dapat merekonsiliasinya.

Laporkan status command terbaru, apakah record baru muncul, serta error terminal bila ada. Jangan kirim `.env`, password, token POS, atau hasil reveal Wi-Fi. Jangan menganggap skenario pertama menutup seluruh acceptance criteria.

## Review UX setelah pembaruan 6 Oktober

Source dan asset perubahan tahap ini sudah diselaraskan ke WSL oleh agen. Restart consumer/queue worker yang masih memakai source lama: hentikan masing-masing dengan Ctrl+C, lalu jalankan kembali perintah terminal 1 dan 2 di atas. Jangan membuat proses duplikat. Muat ulang browser dengan Ctrl+Shift+R. Tidak perlu `npm ci`, migration, atau seed ulang.

1. **Refresh live:** klik sekali; tombol langsung menunjukkan pengiriman. Setelah completed, periksa waktu snapshot baru dan buka “Hasil Refresh live”. Kondisi/riwayat harus berubah tanpa reload manual.
2. **Read sensor dua kali:** lakukan satu per satu setelah completed. Periksa sumber, waktu, dan ID berbeda. Angka boleh identik. “Usia sampel saat respons” bukan umur data terhadap waktu sekarang.
3. **Refresh config:** periksa seluruh kelompok yang dikirim perangkat, revisi, dan waktu. Buka “Ubah konfigurasi” dan satu kelompok. Pastikan input berupa angka/checkbox dengan batas nilai. Ubah input tanpa submit, lalu Refresh live; input yang sedang diedit harus tetap utuh.
4. **Simpan config pada simulator:** mulai dari satu nilai nonsafety, misalnya interval sampel pengukuran. Catat nilai awal, masukkan alasan, tinjau perubahan, lalu kirim. Tunggu completed dan Refresh config untuk memeriksa revisi/nilai yang dikonfirmasi perangkat. Gunakan “Muat nilai terakhir” sebelum perubahan berikut; kembalikan nilai awal melalui alur yang sama. Jangan mengubah threshold tekanan sebagai tes awal.
5. **Refresh Wi-Fi:** profil primary/backup/factory tampil dengan password tersembunyi. Pilih primary atau backup pada editor; expected revision berasal dari data tersimpan. Jangan menggunakan password nyata untuk simulator. Pengujian verifikasi/rollback jaringan sebenarnya tetap memerlukan hardware; simulator tidak membuktikan perpindahan jaringan fisik.
6. **Mulai pengukuran:** gunakan 120 detik dan aktifkan Kirim live sample untuk skenario kedua. Amati feedback form, panel sensor, ringkasan hasil stabil, dan riwayat otomatis. Simulator normal dapat selesai terlalu cepat untuk mengamati semua tahap; itu bukan bukti seluruh progress lifecycle teruji.
7. **Jeda tombol:** catat apakah teks pengiriman muncul segera, waktu respons server pada feedback awal, dan berapa lama command menuju completed. Bedakan waktu HTTP, antrean/publish, respons perangkat, dan pembaruan tampilan. Laporkan jika tetap macet; jangan langsung menyimpulkan laptop lambat.
8. **Ukuran layar:** periksa desktop dan layar sempit, termasuk buka/tutup sidebar, form konfigurasi, dan tabel. Browser visual tahap ini belum diperiksa langsung oleh agen.

Tahap sesudah review ini: streaming/stop dan countdown, cancel/timeout, skenario gagal, izin lintas owner, serta gap matriks lainnya. Sebelum hardware asli, ganti scope consumer secara sengaja ke target hardware yang benar dan mulai dari koneksi/snapshot/sensor read-only. Launcher simulator di atas hanya menerima topik simulator; jangan menganggapnya sudah menguji perangkat fisik. Pengujian measurement, safety, kalibrasi, perubahan Wi-Fi, dan OTA fisik dicatat terpisah.

## Pemulihan consumer setelah error datetime live sample

Perbaikan 8 Oktober menangani MySQL 1292 pada `measurement_samples.occurred_at`. Timestamp MQTT kini dikonversi ke binding UTC untuk SQL; live sample tetap didukung. Source perbaikan sudah disalin ke repo WSL. Tidak perlu migration, seed, build asset, atau menghapus data pengukuran.

1. Jika consumer sudah keluar dengan error, jalankan kembali **seluruh blok Terminal 1** pada terminal WSL yang sama. Jangan membuat consumer kedua bila proses lama masih berjalan.
2. Pertahankan client ID `np-dashboard-sim-020000000104` dan topik yang sama. Jangan mengganti client ID atau menghapus sesi broker untuk mencoba memperbaiki error ini. Pesan yang belum di-ACK dapat dikirim ulang apabila sesi persistent broker masih tersedia.
3. Biarkan simulator dan queue worker yang masih berjalan tetap hidup. Jangan klik Mulai pengukuran lagi selama status pengukuran sebelumnya belum jelas.
4. Periksa consumer tidak kembali keluar, heartbeat connected, status command/measurement lama, dan apakah hasil terminal akhirnya muncul. Refresh halaman untuk melihat histori. Jika masih accepted/active atau muncul error baru, laporkan status dan error yang telah disensor; jangan mengubah status database secara manual.
5. Setelah operasi lama terminal dan perangkat kembali idle, uji measurement baru pada SIMULASI dengan batas 120 detik dan Kirim live sample aktif. Harapan: sampel tersimpan tanpa consumer mati; hasil resmi hanya muncul pada completed/stable.

## Mengakhiri sesi

Tekan Ctrl+C pada simulator lebih dahulu. Biarkan consumer menerima offline, kemudian periksa dashboard. Setelah itu hentikan worker dan consumer dengan Ctrl+C. Ini menghindari meninggalkan projection online hanya karena consumer dihentikan sebelum simulator mengirim offline. Hentikan monitor MQTT di PowerShell dengan Ctrl+C. Web boleh tetap hidup untuk melihat histori; jika selesai memakai dashboard, hentikan juga terminal web dengan Ctrl+C.

## Verifikasi waktu lokal dashboard (8 Oktober 2026)

Setelah source terbaru tersalin dan asset dibangun, buka dashboard lalu tekan Ctrl+Shift+R. Perubahan ini tidak memerlukan restart consumer, queue worker, atau simulator.

1. Pada Ringkasan & perangkat, waktu terakhir diterima memakai WIB dan angka pengukuran stabil hari ini mengikuti hari WIB.
2. Periksa waktu pembacaan/snapshot, konfigurasi, riwayat perintah, dan pengukuran pada detail perangkat. Setelah panel diperbarui, label WIB harus tetap tampil.
3. Periksa Riwayat pengukuran, Alarm & pemantauan (heartbeat, alarm, audit), waktu unggah Firmware, serta kedaluwarsa/terakhir dipakai token POS. Semua waktu tampilan tersebut memakai WIB.
4. Pada Jadwal pengukuran, kolom jadwal berikutnya mengikuti zona jadwal yang tercantum, misalnya Asia/Jayapura tampil WIT. Aturan cron dan waktu eksekusi scheduler tidak diubah.
5. Contoh pembanding: timestamp UTC `2026-10-08T17:19:00Z` tampil `09-10-2026 00:19:00 WIB`. Waktu null tidak boleh menjadi waktu sekarang.
6. Detail teknis JSON tetap memakai timestamp API asli dan dilabeli UTC. Database, MQTT/API, serta ekspor CSV tetap UTC. Form kedaluwarsa POS memakai zona waktu browser dan mengirim ISO UTC ke API.

Pengujian otomatis timezone/render sudah lulus; langkah ini memverifikasi tampilan browser. Tidak perlu mengirim command perangkat hanya untuk memeriksa konversi waktu pada data yang sudah tersimpan.

## Beralih ke perangkat fisik

Gunakan [panduan pengujian hardware](dashboard-hardware-checklist.md). Hentikan simulator dan consumer simulator, audit antrean bersama dengan script preflight, lalu jalankan consumer khusus target fisik. Jangan hanya mengganti ID simulator menjadi ID hardware. Mulai dari koneksi dan pembacaan; measurement menunggu pemeriksaan rig oleh operator. Kelulusan simulator tetap dicatat terpisah dari hardware.
