# Nitrogen Purity V1 — Role Project Tim Backend & Dokumentasi API MQTT

**Referensi Kontrak:** [Role Project V2.4](role-project-v2.4.md), dokumen produk yang disahkan; versi V2.4 adalah versi spesifikasi, bukan versi firmware.
**Target Pembaca:** Backend Engineer, Database Engineer, pengelola broker/server, integrator dashboard/POS, dan QA backend.
**Format Referensi:** *Rangkuman publish-subscribe.md* yang diberikan pengguna: sub-kategori fitur, 📤 Publish, 📥 Subscribe, tabel field, dan contoh JSON lengkap.
**Tanggal Penyusunan:** 18 November 2026.
**Batas Payload:** Maksimum **4.096 byte** UTF-8 JSON per pesan; objek `data` maksimum **3.072 byte**, tetap tunduk pada batas total.
**Status Dokumen:** Turunan teknis berorientasi backend; tidak mengubah V2.4, tidak menyatakan seluruh implementasi atau HIL telah lulus.

Dokumen ini menjadi pedoman kerja tim backend untuk menerima kebutuhan bisnis, mengirim command MQTT, mengolah response/event, menyimpan histori, menjaga tenancy, dan menyediakan API. Detail hardware hanya dipertahankan bila memengaruhi arti payload, prasyarat operasi, atau penanganan hasil. Backend tidak mengambil alih FSM, interlock tekanan, atau kontrol solenoid milik firmware.

Jika terdapat perbedaan antara dokumen ini, reference format, schema, dan source code, **V2.4 tetap menjadi acuan normatif**. Bagian 14 mencatat ketidakjelasan yang tidak boleh diselesaikan dengan asumsi diam-diam. Struktur database di bagian 9 adalah target pemetaan normatif, bukan klaim bahwa semua nama kolom sudah identik dengan migration existing.

## Daftar isi

1. [Arsitektur 3 Topik & Pola Request–Response](#1-arsitektur-3-topik--pola-requestresponse)
2. [System Lifecycle & Safety](#2-sub-kategori-1-system-lifecycle--safety)
3. [Diagnostics & Snapshot](#3-sub-kategori-2-diagnostics--snapshot)
4. [Measurement & Streaming](#4-sub-kategori-3-measurement--streaming)
5. [Calibration](#5-sub-kategori-4-calibration)
6. [Configuration & Wi-Fi](#6-sub-kategori-5-configuration--wi-fi)
7. [Unsolicited Events](#7-sub-kategori-6-unsolicited-events)
8. [Lifecycle, Worker, dan Error](#8-lifecycle-worker-dan-error)
9. [Mapping Database](#9-mapping-database)
10. [HTTP API & POS](#10-http-api--pos)
11. [RBAC, Tenancy, dan Security](#11-rbac-tenancy-dan-security)
12. [Server, Scheduler, dan Operasional](#12-server-scheduler-dan-operasional)
13. [Pengujian & Kriteria Penerimaan](#13-pengujian--kriteria-penerimaan)
14. [Ketidaksesuaian, Batas Kontrak, dan Referensi](#14-ketidaksesuaian-batas-kontrak-dan-referensi)

---

## 1. Arsitektur 3 Topik & Pola Request–Response

### 1.1 Mandat tim backend

Bangun API Laravel, database MySQL, integrasi broker MQTT, worker publish/subscribe, scheduler, audit, dan proyeksi dashboard sebagai satu alur konsisten. Dashboard dan POS menggunakan API backend; keduanya tidak mengakses broker perangkat langsung. Identitas bisnis, permission, histori owner/outlet, dan orchestration ditentukan backend. Firmware tetap memutuskan apakah sebuah command aman diterima dan kapan operasi benar-benar selesai.

Setiap aksi mengikuti alur: **authorize → validasi → simpan command dan pekerjaan publish → broker → response/event → transaksi ingest → domain/projection → realtime/API**. Keberhasilan langkah sebelumnya tidak otomatis berarti langkah berikutnya berhasil. UI yang menampilkan “Dikirim” belum membuktikan perangkat merespons.

### 1.2 Matriks topik dan subscription

| Topic | Arah dari backend | QoS | Retained | Kegunaan |
|---|---|---|---|---|
| `nitropurity/{hardware_id}/command` | Publish ke perangkat | 1 | false | Permintaan bisnis/operasi dengan masa penerimaan eksplisit. |
| `nitropurity/{hardware_id}/response` | Subscribe dari perangkat | 1 | false | Satu lifecycle command; accepted bila async, lalu terminal. |
| `nitropurity/{hardware_id}/event` | Subscribe dari perangkat | 1 penting; 0 sample/progress | true hanya device.connection | Konektivitas, telemetry diminta, alarm, dan progres. |

Worker subscribe pada `nitropurity/+/response` dan `nitropurity/+/event`. Parser harus menemukan tepat tiga segmen. Namespace exact `nitropurity`; tidak ada `/v1/` pada topik. Tolak ID uppercase, separator MAC, segmen kosong/tambahan, leading/trailing slash, atau kind selain response/event.

`hardware_id` adalah Base MAC eFuse yang dinormalisasi menjadi **12 hexadecimal lowercase** (`^[0-9a-f]{12}$`), misalnya `a4cf12345678`. Cari record `devices.hardware_id` secara exact. Hardware tak dikenal masuk quarantine/metric; jangan otomatis membuat perangkat bisnis. Hardware ID bukan password, token, owner ID, atau outlet ID.

Retained `device.connection` adalah keadaan koneksi terakhir yang diketahui broker. Nilai online bukan jaminan permanen perangkat masih hidup karena deteksi LWT mengikuti keepalive. Ping membuktikan respons aplikasi pada waktu permintaan; keberhasilannya tidak mengubah arti histori menjadi status koneksi abadi.

### 1.3 Konvensi tabel, tipe, ukuran, dan waktu

Nama kolom **Lenght Type** dipertahankan mengikuti referensi. Isinya menjelaskan batas nilai JSON/wire, bukan ukuran struktur RAM firmware. UUID pada JSON panjangnya 36 karakter; `char[37]` di firmware mencakup terminator dan tidak berarti database menyimpan 37 karakter.

- `Mandatory=Ya`: key harus hadir. Tipe `string / null` berarti key tetap hadir tetapi boleh bernilai JSON `null` pada kondisi yang dinyatakan.
- `Tidak`: key boleh dihilangkan; jangan mengganti hilang dengan null jika schema tidak mengizinkan null.
- `Kondisional`: hanya berlaku pada tahap/section/kondisi yang dijelaskan. Tabel response mengacu pada tahap yang sedang dibahas.
- `integer`: angka JSON tanpa fraksi; `number`: angka finite. Jangan mengirim angka sebagai string, NaN, Infinity, atau separator ribuan.
- U16 berarti rentang 0–65535 dan U32 0–4294967295 ketika tidak dipersempit oleh field. Bool JSON adalah true/false, bukan 0/1.
- Batas karakter/array dari schema berbeda dari batas **byte UTF-8 pesan**. Ukur byte setelah serialisasi; teks multibyte tetap harus muat. String berikat kapasitas firmware juga harus muat dalam kapasitas UTF-8-nya.
- Semua waktu wire UTC ISO 8601 dengan milidetik dan akhiran Z. Database menyimpan UTC; WIB/timezone outlet hanya untuk presentasi dan evaluasi jadwal.
- `time_valid=false` mensyaratkan `occurred_at=null`. Jangan memalsukan waktu perangkat dengan `received_at` backend. Simpan keduanya terpisah.
- Uptime adalah monotonic per boot dan U32 dapat wrap; jangan mengurutkan histori lintas boot berdasarkan uptime. Tidak ada field `ttl_ms` pada command.
- Unknown field ditolak sesuai kontrak yang diketahui. Unknown **nama event** dengan envelope valid ditangani sebagai unknown event tanpa side effect; berbeda dari field tambahan pada event yang sudah dikenal.

Seluruh contoh JSON di bawah adalah contoh kontrak, bukan data runtime atau credential operasional. Contoh tanggal mengikuti sumber V2.4 dan bukan command untuk langsung dikirim hari ini. Timestamp/ID request nyata dibuat layanan backend; contoh credential/token hanya untuk dokumentasi.

### 1.4 Envelope command — 📤 Publish (Request Backend)

- **Topic:** `nitropurity/{hardware_id}/command` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | maks. 39 karakter; nama exact | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `issued_at` | Ya | string | UTC ISO 8601; milidetik; Z | Waktu penerbitan backend dalam UTC; simpan bersama payload immutable. |
| `expires_at` | Ya | string | UTC ISO 8601; milidetik; Z | Akhir masa penerimaan command; bukan timeout operasi setelah accepted. |
| `data` | Ya | object | ≤3072 byte; total payload ≤4096 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |

Backend menghasilkan UUID v4 sekali, menserialisasi payload exact sekali, lalu menggunakan ID dan byte yang sama pada retry transport. Default acceptance window 60 detik. Mutating command memakai 30–600 detik; read-only/safe-stop memakai window positif sampai 600 detik. `expires_at` harus sesudah `issued_at`. Timeout operasi berada dalam `data` bila command memilikinya, dan dihitung perangkat setelah acceptance.

### 1.5 Envelope response — 📥 Subscribe (Response Mesin)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | nama command yang sama | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | accepted / completed / rejected / failed | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |

Quick command langsung `completed`, atau `rejected`/`failed` sesuai kondisi. Async command menggunakan `accepted`, lalu `completed` atau `failed`; penolakan sebelum mulai menggunakan `rejected`. Response wajib mengacu pada perangkat, `message_id`, dan `name` command yang sama. Terminal pertama menjadi hasil final; late accepted tidak menurunkan status terminal. Terminal valid yang tiba tanpa accepted tetap harus diproses.

### 1.6 Objek error standar

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `error.code` | Ya jika error | string | 1–39 karakter | Kode mesin yang stabil untuk diagnosis, filter, dan mapping error/alarm. |
| `error.message` | Ya jika error | string | 1–159 karakter | Keterangan manusia; simpan tanpa menggunakannya sebagai primary key logika. |
| `error.details` | Ya jika error | object | maks. 512 byte; {} bila kosong | Konteks terstruktur terbatas, bebas credential; batas khusus error/alarm dijelaskan terpisah. |
| `error.retryable` | Ya jika error | boolean | true / false | Petunjuk apakah percobaan baru mungkin berguna; bukan izin retry otomatis aksi fisik. |

### 1.7 Envelope event — 📥 Subscribe (Event Mesin)

- **Topic:** `nitropurity/{hardware_id}/event` | **QoS/Retained:** mengikuti jenis event di bagian 7.

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID event; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | maks. 39 karakter; nama exact | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `sequence` | Ya | integer | 0–4294967295; event normal mulai 1 | Urutan event per boot; retry mempertahankan nilai. LWT khusus 0. |
| `connection_seq` | Ya | integer | 0–4294967295; per boot | Nomor percobaan CONNECT pada boot; melindungi projection dari LWT lama. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |

Event baru menggunakan UUID sendiri. Retry mempertahankan message_id, payload, boot_id, sequence, dan connection_seq. Sequence event normal mulai 1 per boot; LWT memakai sequence=0. connection_seq meningkat pada tiap percobaan CONNECT, bukan tiap event. Backend tidak boleh menyamakan dua counter ini atau membuat event baru sebagai duplikasi terminal response.

### 1.8 Katalog command dan admission

Tabel berikut memakai V2.4 §8.3. Guard backend mengurangi permintaan yang jelas tidak sesuai, tetapi keputusan final prasyarat tetap berada pada perangkat. Read-only/safe-stop dapat mengikuti pengecualian clock invalid; mutating memerlukan waktu valid. Snapshot boleh pada semua state, termasuk restarting, selama komunikasi dan pemrosesan command masih tersedia. Permission, scope, perangkat aktif, dan projection online tetap diperiksa sebelum backend membuat command baru.

| No. | `name` | Jenis | State yang diizinkan | Boleh saat `time_valid=false` | Fungsi |
|---:|---|---|---|---|---|
| 1 | `device.ping` | read-only cepat | selain `restarting` | Ya | Round trip aplikasi. |
| 2 | `device.snapshot.read` | read-only cepat | semua | Ya | Keadaan lengkap saat ini. |
| 3 | `device.restart` | mutating async | `idle`, `error` | Tidak | Restart terkontrol. |
| 4 | `measurement.start` | mutating async | `idle` | Tidak | Mulai measurement. |
| 5 | `measurement.cancel` | safe-stop cepat | measurement aktif | **Ya** | Tutup solenoid dan batalkan measurement target. |
| 6 | `sensor.read` | read-only cepat | selain OTA/restarting | Ya | Snapshot sensor fresh terakhir. |
| 7 | `sensor.stream.start` | mutating async | **hanya `idle`** | Tidak | Separate stream sementara; tidak boleh bersamaan dengan measurement. |
| 8 | `sensor.stream.stop` | safe-stop cepat | stream aktif | **Ya** | Hentikan separate stream target. |
| 9 | `config.read` | read-only cepat | selain restarting | Ya | Baca config umum. |
| 10 | `config.update` | mutating cepat | `idle` tanpa operasi aktif | Tidak | Update config umum. |
| 11 | `wifi.config.read` | read-only cepat | selain restarting | Ya | Baca tiga profil termasuk password. |
| 12 | `wifi.config.update` | mutating async | `idle` | Tidak | Stage, verify, commit/rollback Wi-Fi. |
| 13 | `calibration.auto.start` | mutating async | `idle` | Tidak | Hitung multiplier dari ambient natural. |
| 14 | `calibration.manual.apply` | mutating cepat | `idle` tanpa operasi aktif | Tidak | Tulis multiplier langsung. |
| 15 | `fault.reset` | mutating cepat | `error`/`idle` tanpa operasi aktif | Tidak | Reset fault yang penyebabnya aman. |
| 16 | `firmware.update` | mutating async | `idle` | Tidak | Download/install BIN HTTPS. |

State FSM yang dipetakan backend: `booting`, `idle`, `measurement_precheck`, `measurement_sampling`, `measurement_finalizing`, `calibration_precheck`, `calibration_sampling`, `calibration_finalizing`, `ota_precheck`, `ota_downloading`, `ota_verifying`, `restarting`, `error`. Jangan menambah state `purging`/`recovery` tanpa revisi kontrak. Satu operasi mutating/asynchronous aktif; safe-stop dapat mem-preempt. Detail keselamatan perangkat dijelaskan sebagai prasyarat dan hasil, bukan job aktuator pada server.

### 1.9 Pembacaan dan hasil numerik

`pressure_mbar` adalah tekanan absolut chamber, bukan gauge. Simpan nama dan satuannya; label dashboard “Tekanan chamber” tidak mengubah kontrak. `pp_o2_mbar` berbeda: tekanan parsial O2. Jika UI memberi perkiraan gauge, nyatakan asumsi atmosfer dan jangan menulis hasil perkiraan kembali sebagai tekanan perangkat.

Hasil measurement menyimpan raw O2, faktor yang dipakai, O2 terkalibrasi, konfigurasi other gas yang dipakai, dan N2 calculated dari terminal response. Relasi produk adalah O2 calibrated = raw × factor dan N2 calculated = 100 − O2 calibrated − other gases. Jangan merekonstruksi hasil lama dengan config sekarang atau mengarang other gases saat config belum tersedia. Nilai raw/audit dipertahankan; clamp hanya pada presentasi jika diperlukan produk, tidak mengubah histori sah.

---

## 2. Sub-Kategori 1: System Lifecycle & Safety

### 2.1 `device.restart`

**Acuan:** V2.4 §11.3. **Permission backend:** `devices.restart`.

**Kegunaan:** Meminta restart terkontrol pada idle/error.

**Validasi dan perilaku:** Validasi delay_ms dan reason. Putus MQTT selama reboot bukan hasil akhir. Perangkat menutup valve sebelum restart dan memulihkan terminal response setelah boot; jangan menyatakan completed hanya karena muncul event online.

#### 📤 Publish (Request Backend)

- **Topic:** `nitropurity/{hardware_id}/command` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `device.restart` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `issued_at` | Ya | string | UTC ISO 8601; milidetik; Z | Waktu penerbitan backend dalam UTC; simpan bersama payload immutable. |
| `expires_at` | Ya | string | UTC ISO 8601; milidetik; Z | Akhir masa penerimaan command; bukan timeout operasi setelah accepted. |
| `data` | Ya | object | ≤3072 byte; total payload ≤4096 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.delay_ms` | Ya | integer | 500 s.d. 10000 | Jeda sebelum restart terkontrol, dalam milidetik. |
| `data.reason` | Ya | string | 1–79 karakter | Alasan tindakan/kejadian; simpan untuk audit tanpa secret. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000003",
  "name": "device.restart",
  "issued_at": "2026-08-31T10:02:00.000Z",
  "expires_at": "2026-08-31T10:03:00.000Z",
  "data": {
    "delay_ms": 1500,
    "reason": "maintenance_remote"
  }
}
```

#### 📥 Subscribe (Response Mesin — accepted)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `device.restart` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `accepted` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.restart_in_ms` | Ya | integer | 500 s.d. 10000 | Jeda restart yang diterima perangkat. |
| `data.solenoid_open` | Ya | boolean | sesuai tipe JSON | State output valve yang dilaporkan; bukan bukti feedback mekanis valve. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000003",
  "name": "device.restart",
  "status": "accepted",
  "occurred_at": "2026-08-31T10:02:00.050Z",
  "time_valid": true,
  "uptime_ms": 165050,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "restart_in_ms": 1500,
    "solenoid_open": false
  },
  "error": null
}
```

#### 📥 Subscribe (Response Mesin — completed setelah reboot)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `device.restart` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `completed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.restart_reason` | Ya | string | 0–79 karakter | Alasan restart yang dikonfirmasi setelah boot. |
| `data.firmware_version` | Ya | string | 0–23 karakter | Versi firmware yang dilaporkan perangkat. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000003",
  "name": "device.restart",
  "status": "completed",
  "occurred_at": "2026-08-31T10:02:04.000Z",
  "time_valid": true,
  "uptime_ms": 2300,
  "boot_id": "ccce8c2f-2222-4d93-9000-123456789abc",
  "data": {
    "restart_reason": "maintenance_remote",
    "firmware_version": "1.0.0"
  },
  "error": null
}
```

#### Mapping dan tindak lanjut backend

Simpan request pada device_commands. accepted hanya mengubah lifecycle. completed menyimpan hasil restart dan versi terlapor; failed/interrupted disimpan sebagai hasil kegagalan, bukan dicoba ulang otomatis.

Semua response memakai receipt terdeduplikasi pada `device_messages`; perubahan lifecycle/domain dilakukan dalam transaksi sebelum broadcast. Rejection/failure lain memakai envelope error bagian 1.6 dan katalog bagian 8.4. Jangan memakai pesan UI, progres event, atau ACK broker sebagai pengganti status response.

---

### 2.2 `fault.reset`

**Acuan:** V2.4 §11.15. **Permission backend:** `faults.reset`.

**Kegunaan:** Meminta perangkat mengevaluasi dan mereset fault yang sudah aman.

**Validasi dan perilaku:** fault_codes=[] meminta seluruh fault yang resettable. Tidak boleh menghapus fault hanya karena command terpublikasi. Tekanan harus valid, fresh, dan terus berada pada/bawah clear_mbar selama clear_duration_ms; perangkat memutuskan kelayakan. Reset tidak membuka valve atau melanjutkan pengukuran. Pengecualian ACTIVE_OPERATION_RECORD_CORRUPT hanya mengikuti prosedur pemulihan record V2.4.

#### 📤 Publish (Request Backend)

- **Topic:** `nitropurity/{hardware_id}/command` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `fault.reset` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `issued_at` | Ya | string | UTC ISO 8601; milidetik; Z | Waktu penerbitan backend dalam UTC; simpan bersama payload immutable. |
| `expires_at` | Ya | string | UTC ISO 8601; milidetik; Z | Akhir masa penerimaan command; bukan timeout operasi setelah accepted. |
| `data` | Ya | object | ≤3072 byte; total payload ≤4096 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.fault_codes` | Ya | array | 0–10 item; item unik | Daftar fault yang diminta reset; [] berarti seluruh fault yang eligible. |
| `data.fault_codes[]` | Jika array berisi | string | 1–39 karakter | Daftar fault yang diminta reset; [] berarti seluruh fault yang eligible. |
| `data.reason` | Ya | string | 1–79 karakter | Alasan tindakan/kejadian; simpan untuk audit tanpa secret. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000015",
  "name": "fault.reset",
  "issued_at": "2026-08-31T10:14:00.000Z",
  "expires_at": "2026-08-31T10:15:00.000Z",
  "data": {
    "fault_codes": [
      "SENSOR_FRAME_TIMEOUT"
    ],
    "reason": "sensor_connection_repaired"
  }
}
```

#### 📥 Subscribe (Response Mesin — completed)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `fault.reset` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `completed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.cleared` | Ya | array | 0–10 item | Kode fault yang berhasil di-reset; perbarui hanya yang dikonfirmasi. |
| `data.cleared[]` | Jika array berisi | string | 0–39 karakter | Kode fault yang berhasil di-reset; perbarui hanya yang dikonfirmasi. |
| `data.remaining` | Ya | array | 0–10 item | Kode fault yang masih aktif setelah reset. |
| `data.remaining[]` | Jika array berisi | string | 0–39 karakter | Kode fault yang masih aktif setelah reset. |
| `data.fsm` | Ya | string | 0–39 karakter | State operasi yang dilaporkan; tidak menggantikan response terminal. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000015",
  "name": "fault.reset",
  "status": "completed",
  "occurred_at": "2026-08-31T10:14:00.070Z",
  "time_valid": true,
  "uptime_ms": 885070,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "cleared": [
      "SENSOR_FRAME_TIMEOUT"
    ],
    "remaining": [],
    "fsm": "idle"
  },
  "error": null
}
```

#### 📤 Publish (Request Backend — varian 2)

- **Topic:** `nitropurity/{hardware_id}/command` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `fault.reset` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `issued_at` | Ya | string | UTC ISO 8601; milidetik; Z | Waktu penerbitan backend dalam UTC; simpan bersama payload immutable. |
| `expires_at` | Ya | string | UTC ISO 8601; milidetik; Z | Akhir masa penerimaan command; bukan timeout operasi setelah accepted. |
| `data` | Ya | object | ≤3072 byte; total payload ≤4096 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.fault_codes` | Ya | array | 0–10 item; item unik | Daftar fault yang diminta reset; [] berarti seluruh fault yang eligible. |
| `data.fault_codes[]` | Jika array berisi | string | 1–39 karakter | Daftar fault yang diminta reset; [] berarti seluruh fault yang eligible. |
| `data.reason` | Ya | string | 1–79 karakter | Alasan tindakan/kejadian; simpan untuk audit tanpa secret. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000017",
  "name": "fault.reset",
  "issued_at": "2026-08-31T10:24:00.000Z",
  "expires_at": "2026-08-31T10:25:00.000Z",
  "data": {
    "fault_codes": [
      "PRESSURE_OVER_LIMIT"
    ],
    "reason": "regulator_diperiksa_dan_pressure_sudah_aman"
  }
}
```

#### 📥 Subscribe (Response Mesin — completed)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `fault.reset` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `completed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.cleared` | Ya | array | 0–10 item | Kode fault yang berhasil di-reset; perbarui hanya yang dikonfirmasi. |
| `data.cleared[]` | Jika array berisi | string | 0–39 karakter | Kode fault yang berhasil di-reset; perbarui hanya yang dikonfirmasi. |
| `data.remaining` | Ya | array | 0–10 item | Kode fault yang masih aktif setelah reset. |
| `data.remaining[]` | Jika array berisi | string | 0–39 karakter | Kode fault yang masih aktif setelah reset. |
| `data.fsm` | Ya | string | 0–39 karakter | State operasi yang dilaporkan; tidak menggantikan response terminal. |
| `data.pressure_mbar` | Kondisional | number | finite; bukan NaN/Infinity | Tekanan total absolut chamber, mbar absolute; label dashboard Tekanan chamber. |
| `data.clear_mbar` | Kondisional | integer | 500 s.d. 1197 | Ambang clear tekanan absolut. |
| `data.clear_duration_ms` | Kondisional | integer | 1000 s.d. 60000 | Durasi kontinu yang disyaratkan/dipenuhi sesuai konteks. |
| `data.solenoid_open` | Kondisional | boolean | sesuai tipe JSON | State output valve yang dilaporkan; bukan bukti feedback mekanis valve. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000017",
  "name": "fault.reset",
  "status": "completed",
  "occurred_at": "2026-08-31T10:24:00.070Z",
  "time_valid": true,
  "uptime_ms": 1485070,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "cleared": [
      "PRESSURE_OVER_LIMIT"
    ],
    "remaining": [],
    "fsm": "idle",
    "pressure_mbar": 1038.0,
    "clear_mbar": 1050,
    "clear_duration_ms": 10000,
    "solenoid_open": false
  },
  "error": null
}
```

#### 📥 Subscribe (Response Mesin — rejected — PRESSURE_NOT_SAFE_TO_RESET)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `fault.reset` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `rejected` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.solenoid_open` | Ya untuk varian ini | boolean | sesuai tipe JSON | State output valve yang dilaporkan; bukan bukti feedback mekanis valve. |
| `error.details.pressure_mbar` | Untuk kode error ini | number | bagian error.details ≤512 byte | Tekanan total absolut chamber, mbar absolute; label dashboard Tekanan chamber. |
| `error.details.clear_mbar` | Untuk kode error ini | integer | bagian error.details ≤512 byte | Ambang clear tekanan absolut. |
| `error.details.safe_duration_ms` | Untuk kode error ini | integer | bagian error.details ≤512 byte | Durasi kontinu tekanan telah aman saat evaluasi reset; belum tentu mencapai syarat. |
| `error.details.required_duration_ms` | Untuk kode error ini | integer | bagian error.details ≤512 byte | Durasi aman kontinu yang harus dipenuhi sebelum reset diizinkan. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000019",
  "name": "fault.reset",
  "status": "rejected",
  "occurred_at": "2026-08-31T10:23:30.000Z",
  "time_valid": true,
  "uptime_ms": 1465000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "solenoid_open": false
  },
  "error": {
    "code": "PRESSURE_NOT_SAFE_TO_RESET",
    "message": "Pressure belum berada pada clear threshold selama durasi yang diwajibkan.",
    "details": {
      "pressure_mbar": 1042.0,
      "clear_mbar": 1050,
      "safe_duration_ms": 3200,
      "required_duration_ms": 10000
    },
    "retryable": true
  }
}
```

#### Mapping dan tindak lanjut backend

Hubungkan cleared/remaining ke projection fault dan histori command. Record alarm tetap dikorelasikan dengan alarm_id dari raised/cleared; jangan menghapus histori alarm yang lama. Simpan pressure/reset-window context untuk diagnosis.

Semua response memakai receipt terdeduplikasi pada `device_messages`; perubahan lifecycle/domain dilakukan dalam transaksi sebelum broadcast. Rejection/failure lain memakai envelope error bagian 1.6 dan katalog bagian 8.4. Jangan memakai pesan UI, progres event, atau ACK broker sebagai pengganti status response.

---

### 2.3 `firmware.update`

**Acuan:** V2.4 §11.16. **Permission backend:** `firmware.deploy` untuk upgrade maupun downgrade, dengan scope perangkat yang sesuai.

**Kegunaan:** Memulai deployment firmware BIN melalui HTTPS.

**Kebijakan downgrade:** Tidak memerlukan permission tambahan khusus. `allow_downgrade=true` menyatakan persetujuan eksplisit memasang versi lebih rendah, bukan pemberian permission baru. Jika target lebih rendah dan flag false, backend menolak dengan `FIRMWARE_DOWNGRADE_NOT_ALLOWED`; firmware juga memeriksa flag dan dapat menolak dengan `OTA_VERSION_DOWNGRADE_DENIED`. Pemeriksaan OTA lainnya tetap berlaku.

**Validasi dan perilaku:** Pilih metadata firmware yang sah/released, validasi versi, SHA-256, ukuran image maksimum 1900544 byte, URL HTTPS, akses unduhan, masa berlaku token, serta target perangkat. Environment staging/production adalah metadata administratif sesuai keputusan V2.4 terbaru; bukan pemisahan izin berdasarkan kelompok hardware. Permission actor tetap wajib. Progress 100% dan downloaded bukan completed.

#### 📤 Publish (Request Backend)

- **Topic:** `nitropurity/{hardware_id}/command` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `firmware.update` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `issued_at` | Ya | string | UTC ISO 8601; milidetik; Z | Waktu penerbitan backend dalam UTC; simpan bersama payload immutable. |
| `expires_at` | Ya | string | UTC ISO 8601; milidetik; Z | Akhir masa penerimaan command; bukan timeout operasi setelah accepted. |
| `data` | Ya | object | ≤3072 byte; total payload ≤4096 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.firmware_id` | Ya | string | UUID v4 lowercase; 36 karakter | ID record pustaka firmware backend; cocokkan terhadap deployment. |
| `data.version` | Ya | string | 0–23 karakter; `^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?$` | Versi firmware target/aktif sesuai payload. |
| `data.url` | Ya | string | 0–511 karakter; `^https://` | URL HTTPS unduhan BIN yang dibatasi masa berlaku dan akses; redact token dari log. |
| `data.sha256` | Ya | string | `^[0-9a-f]{64}$` | SHA-256 lowercase 64 hexadecimal dari BIN; verifikasi byte exact. |
| `data.size_bytes` | Ya | integer | 1 s.d. 1900544 | Ukuran BIN exact, bukan ukuran file manifest. |
| `data.allow_downgrade` | Ya | boolean | true / false; default false | true menyatakan persetujuan eksplisit downgrade. Permission tetap firmware.deploy dan scope perangkat yang sesuai; tanpa permission tambahan khusus. |
| `data.reboot_delay_ms` | Ya | integer | 1000 s.d. 30000 | Jeda reboot setelah image tervalidasi. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000016",
  "name": "firmware.update",
  "issued_at": "2026-08-31T10:15:00.000Z",
  "expires_at": "2026-08-31T10:16:00.000Z",
  "data": {
    "firmware_id": "f0000000-0000-4000-8000-000000000001",
    "version": "1.1.0",
    "url": "https://api.example.com/firmware/download/signed-token",
    "sha256": "4f4c92f83bba8a5a8df6a2eb2f2eb079f4196c508a690b8b8baafcbf10bc0011",
    "size_bytes": 1089536,
    "allow_downgrade": false,
    "reboot_delay_ms": 3000
  }
}
```

#### 📥 Subscribe (Response Mesin — accepted)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `firmware.update` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `accepted` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.firmware_id` | Ya | string | UUID v4 lowercase; 36 karakter | ID record pustaka firmware backend; cocokkan terhadap deployment. |
| `data.from_version` | Ya | string | 0–23 karakter | Versi sebelum pembaruan. |
| `data.target_version` | Ya | string | 0–23 karakter | Versi yang dituju deployment. |
| `data.ota_state` | Ya | string | 0–39 karakter | Tahap OTA yang dilaporkan, bukan pengganti hasil terminal. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000016",
  "name": "firmware.update",
  "status": "accepted",
  "occurred_at": "2026-08-31T10:15:00.080Z",
  "time_valid": true,
  "uptime_ms": 945080,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "firmware_id": "f0000000-0000-4000-8000-000000000001",
    "from_version": "1.0.0",
    "target_version": "1.1.0",
    "ota_state": "ota_precheck"
  },
  "error": null
}
```

#### 📥 Subscribe (Response Mesin — completed setelah reboot)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `firmware.update` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `completed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.firmware_id` | Ya | string | UUID v4 lowercase; 36 karakter | ID record pustaka firmware backend; cocokkan terhadap deployment. |
| `data.from_version` | Ya | string | 0–23 karakter | Versi sebelum pembaruan. |
| `data.version` | Ya | string | 0–23 karakter | Versi firmware target/aktif sesuai payload. |
| `data.sha256_verified` | Ya | boolean | sesuai tipe JSON | Konfirmasi checksum image oleh perangkat. |
| `data.boot_validated` | Ya | boolean | sesuai tipe JSON | Konfirmasi image baru lulus validasi setelah reboot. |
| `data.rollback` | Ya | boolean | sesuai tipe JSON | Indikator rollback pada hasil pembaruan. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000016",
  "name": "firmware.update",
  "status": "completed",
  "occurred_at": "2026-08-31T10:16:25.000Z",
  "time_valid": true,
  "uptime_ms": 8200,
  "boot_id": "ddce8c2f-3333-4d93-9000-123456789abc",
  "data": {
    "firmware_id": "f0000000-0000-4000-8000-000000000001",
    "from_version": "1.0.0",
    "version": "1.1.0",
    "sha256_verified": true,
    "boot_validated": true,
    "rollback": false
  },
  "error": null
}
```

#### Mapping dan tindak lanjut backend

Buat firmware_deployments yang mengacu pada firmware_id/device_id/command_id; bekukan from_version, target_version, dan release_environment untuk histori. accepted memulai projection proses, event memperbarui progres, terminal pascaboot menentukan sukses/gagal. Simpan rollback/error secara eksplisit. Bagian ini mendokumentasikan kontrak; tidak menjalankan OTA.

Semua response memakai receipt terdeduplikasi pada `device_messages`; perubahan lifecycle/domain dilakukan dalam transaksi sebelum broadcast. Rejection/failure lain memakai envelope error bagian 1.6 dan katalog bagian 8.4. Jangan memakai pesan UI, progres event, atau ACK broker sebagai pengganti status response.

---

## 3. Sub-Kategori 2: Diagnostics & Snapshot

### 3.1 `device.ping`

**Acuan:** V2.4 §11.1. **Permission backend:** `devices.control`.

**Kegunaan:** Memvalidasi apakah aplikasi perangkat benar-benar merespons.

**Validasi dan perilaku:** data harus {}. Tidak membaca sensor ulang dan tidak memulai operasi. Tidak ada tahap accepted. Korelasikan message_id sebelum menampilkan sukses. Backend dapat menghitung round-trip dari waktu kirim/penerimaan; processing_ms hanya waktu proses perangkat. Jika belum merespons hingga deadline, tampilkan hasil timeout sesuai status backend; jangan mengarang response failed dari perangkat.

#### 📤 Publish (Request Backend)

- **Topic:** `nitropurity/{hardware_id}/command` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `device.ping` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `issued_at` | Ya | string | UTC ISO 8601; milidetik; Z | Waktu penerbitan backend dalam UTC; simpan bersama payload immutable. |
| `expires_at` | Ya | string | UTC ISO 8601; milidetik; Z | Akhir masa penerimaan command; bukan timeout operasi setelah accepted. |
| `data` | Ya | object | ≤3072 byte; total payload ≤4096 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000001",
  "name": "device.ping",
  "issued_at": "2026-08-31T10:00:00.000Z",
  "expires_at": "2026-08-31T10:01:00.000Z",
  "data": {}
}
```

#### 📥 Subscribe (Response Mesin — completed)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `device.ping` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `completed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.pong` | Ya | boolean | sesuai tipe JSON | Konfirmasi respons aplikasi perangkat; publish ACK broker saja tidak cukup. |
| `data.processing_ms` | Ya | integer | 0 s.d. 4294967295 | Lama pemrosesan ping di perangkat; berbeda dari round-trip yang diukur backend. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000001",
  "name": "device.ping",
  "status": "completed",
  "occurred_at": "2026-08-31T10:00:00.025Z",
  "time_valid": true,
  "uptime_ms": 45025,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "pong": true,
    "processing_ms": 2
  },
  "error": null
}
```

#### Mapping dan tindak lanjut backend

Simpan lifecycle/result pada device_commands dan receipt pada device_messages. Hasil validasi adalah histori aksi; badge koneksi tetap mengikuti projection koneksi. LWT/keepalive dan ping mempunyai fungsi berbeda.

Semua response memakai receipt terdeduplikasi pada `device_messages`; perubahan lifecycle/domain dilakukan dalam transaksi sebelum broadcast. Rejection/failure lain memakai envelope error bagian 1.6 dan katalog bagian 8.4. Jangan memakai pesan UI, progres event, atau ACK broker sebagai pengganti status response.

---

### 3.2 `device.snapshot.read`

**Acuan:** V2.4 §11.2. **Permission backend:** `devices.view_live`.

**Kegunaan:** Membaca keadaan perangkat untuk projection dashboard tanpa membuat operasi pengukuran.

**Admission state:** `device.snapshot.read` boleh pada semua state, termasuk `restarting`; tidak ada penolakan khusus berdasarkan state tersebut. Backend tetap memeriksa permission `devices.view_live`, scope, perangkat aktif, projection online, dan input. Firmware tetap memvalidasi pesan, deduplikasi, serta aturan waktu read-only. Respons mungkin tidak diterima jika reboot memutus komunikasi; backend mengikuti lifecycle/timeout existing tanpa membuat hasil sukses atau response perangkat palsu.

**Validasi dan perilaku:** sections hilang atau [] berarti semua; selain itu hanya section allowlist, unik, maksimum 10. Merge section yang diterima saja. Jangan mengubah kolom section lain menjadi null hanya karena tidak diminta. fault snapshot menggambarkan kondisi saat laporan, bukan pengganti histori seluruh alarm.

#### 📤 Publish (Request Backend)

- **Topic:** `nitropurity/{hardware_id}/command` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `device.snapshot.read` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `issued_at` | Ya | string | UTC ISO 8601; milidetik; Z | Waktu penerbitan backend dalam UTC; simpan bersama payload immutable. |
| `expires_at` | Ya | string | UTC ISO 8601; milidetik; Z | Akhir masa penerimaan command; bukan timeout operasi setelah accepted. |
| `data` | Ya | object | ≤3072 byte; total payload ≤4096 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.sections` | Tidak | array | 0–10 item; item unik | Pilihan section yang diminta; merge response parsial, jangan kosongkan section lain. |
| `data.sections[]` | Jika array berisi | string | `identity`, `connectivity`, `fsm`, `sensor`, `last_measurement`, `calibration`, `config`, `firmware`, `memory`, `faults` | Pilihan section yang diminta; merge response parsial, jangan kosongkan section lain. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000002",
  "name": "device.snapshot.read",
  "issued_at": "2026-08-31T10:01:00.000Z",
  "expires_at": "2026-08-31T10:02:00.000Z",
  "data": {
    "sections": [
      "identity",
      "connectivity",
      "fsm",
      "sensor",
      "last_measurement",
      "calibration",
      "firmware"
    ]
  }
}
```

#### 📥 Subscribe (Response Mesin — completed)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `device.snapshot.read` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `completed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.identity` | Kondisional | object | lihat field turunan; total data ≤3072 byte | Section identitas hardware yang dilaporkan; cocokkan dengan perangkat dari topic. |
| `data.connectivity` | Kondisional | object | lihat field turunan; total data ≤3072 byte | Section status jaringan saat laporan; merge per field dengan konteks boot/koneksi. |
| `data.fsm` | Kondisional | object | lihat field turunan; total data ≤3072 byte | State operasi yang dilaporkan; tidak menggantikan response terminal. |
| `data.sensor` | Kondisional | object | lihat field turunan; total data ≤3072 byte | Section sample sensor terakhir beserta usia/status; bukan hasil measurement final. |
| `data.last_measurement` | Kondisional | object / null | lihat field turunan; total data ≤3072 byte; JSON null | Ringkasan hasil terakhir atau null; jangan menganggap metric lengkap tersedia. |
| `data.calibration` | Kondisional | object | lihat field turunan; total data ≤3072 byte | Section faktor/metode/parameter kalibrasi sesuai konteks snapshot atau config. |
| `data.firmware` | Kondisional | object | lihat field turunan; total data ≤3072 byte | Section versi firmware aktif dan tahap OTA yang dilaporkan. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000002",
  "name": "device.snapshot.read",
  "status": "completed",
  "occurred_at": "2026-08-31T10:01:00.050Z",
  "time_valid": true,
  "uptime_ms": 105050,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "identity": {
      "hardware_id": "a4cf12345678"
    },
    "connectivity": {
      "wifi_status": "connected",
      "active_profile": "primary",
      "ssid": "Nitromax-Office",
      "rssi_dbm": -58,
      "mqtt_status": "connected",
      "connection_seq": 1
    },
    "fsm": {
      "state": "idle",
      "solenoid_open": false,
      "active_operation_type": null,
      "active_operation_id": null
    },
    "sensor": {
      "oxygen_raw_percent": 20.12,
      "oxygen_calibrated_percent": 20.95,
      "pp_o2_mbar": 203.1,
      "pressure_mbar": 970,
      "temperature_celsius": 29.4,
      "sensor_status": "0000",
      "age_ms": 420
    },
    "last_measurement": {
      "measurement_id": "10000000-0000-4000-8000-000000000004",
      "completed_at": "2026-08-31T09:30:00.000Z",
      "nitrogen_percent_calculated": 99.72,
      "quality": "stable"
    },
    "calibration": {
      "factor": 1.041252,
      "method": "auto",
      "updated_at": "2026-08-28T08:00:00.000Z"
    },
    "firmware": {
      "version": "1.0.0",
      "ota_state": "idle"
    }
  },
  "error": null
}
```

#### Mapping dan tindak lanjut backend

Merge identity/connectivity/FSM/sensor/config/firmware yang valid ke device_state_projections atau mirror terkait. Jangan menulis last_measurement ringkas menjadi hasil lengkap baru jika terminal measurement belum diterima. Simpan sumber command dan waktu laporan/received_at untuk freshness.

Semua response memakai receipt terdeduplikasi pada `device_messages`; perubahan lifecycle/domain dilakukan dalam transaksi sebelum broadcast. Rejection/failure lain memakai envelope error bagian 1.6 dan katalog bagian 8.4. Jangan memakai pesan UI, progres event, atau ACK broker sebagai pengganti status response.

#### Rincian section snapshot

Field berikut bersumber dari tabel dan contoh V2.4 §11.2; berlaku saat section bersangkutan dikembalikan. Contoh request di dokumen ini menyertakan identity karena contoh response memuat identity. Ini merapikan pasangan contoh, bukan menetapkan identity selalu implicit.

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `data.identity` | Jika section dikembalikan | object | field turunan di bawah | Section identitas hardware yang dilaporkan; cocokkan dengan perangkat dari topic. |
| `data.identity.hardware_id` | Jika section dikembalikan | string | 12 hexadecimal lowercase | Base MAC eFuse normalized; harus cocok dengan hardware_id pada topic. |
| `data.connectivity` | Jika section dikembalikan | object | field turunan di bawah | Section status jaringan saat laporan; merge per field dengan konteks boot/koneksi. |
| `data.connectivity.wifi_status` | Jika section dikembalikan | string | connected / disconnected / connecting | Status Wi-Fi connected/disconnected/connecting; berbeda dari kesiapan command MQTT. |
| `data.connectivity.active_profile` | Jika section dikembalikan | string | primary / backup / factory / none | Profil Wi-Fi aktif: primary/backup/factory/none. |
| `data.connectivity.ssid` | Jika section dikembalikan | string | maks. 32 karakter; kapasitas UTF-8 juga dibatasi | Nama jaringan; perlakukan sebagai informasi sensitif di log umum. |
| `data.connectivity.rssi_dbm` | Jika section dikembalikan | integer | sesuai satuan/range section | Kekuatan sinyal Wi-Fi dalam dBm. |
| `data.connectivity.mqtt_status` | Jika section dikembalikan | string | sesuai field V2.4 | Status MQTT yang dilaporkan; online readiness tetap mengikuti subscribe command. |
| `data.connectivity.connection_seq` | Jika section dikembalikan | integer | 0–4294967295 | Nomor percobaan CONNECT pada boot; melindungi projection dari LWT lama. |
| `data.fsm` | Jika section dikembalikan | object | field turunan di bawah | State operasi yang dilaporkan; tidak menggantikan response terminal. |
| `data.fsm.state` | Jika section dikembalikan | string | 13 state pada bagian 1.8 | State FSM dari katalog bagian 1.8; bukan status lifecycle command. |
| `data.fsm.solenoid_open` | Jika section dikembalikan | boolean | true / false | State output valve yang dilaporkan; bukan bukti feedback mekanis valve. |
| `data.fsm.active_operation_type` | Jika section dikembalikan | string / null | nullable; konteks di V2.4 | Jenis operasi aktif atau null; jangan menyimpulkan jenis dari tombol UI. |
| `data.fsm.active_operation_id` | Jika section dikembalikan | string / null | UUID v4 lowercase 36 karakter / null | UUID command pemulai operasi aktif, atau null bila tidak ada. |
| `data.sensor` | Jika section dikembalikan | object | field turunan di bawah | Section sample sensor terakhir beserta usia/status; bukan hasil measurement final. |
| `data.sensor.oxygen_raw_percent` | Jika section dikembalikan | number | finite | Konsentrasi O2 mentah (%); pertahankan nilai asli untuk audit/kalibrasi. |
| `data.sensor.oxygen_calibrated_percent` | Jika section dikembalikan | number | finite | O2 sesudah multiplier kalibrasi (%). |
| `data.sensor.pp_o2_mbar` | Jika section dikembalikan | number | finite | Tekanan parsial O2 dalam mbar; berbeda dari tekanan total chamber. |
| `data.sensor.pressure_mbar` | Jika section dikembalikan | integer | sesuai satuan/range section | Tekanan total absolut chamber, mbar absolute; label dashboard Tekanan chamber. |
| `data.sensor.temperature_celsius` | Jika section dikembalikan | number | finite | Suhu pembacaan sensor, °C. |
| `data.sensor.sensor_status` | Jika section dikembalikan | string | 4 karakter; simpan nol awal | Kode status sensor sebagai string agar nol awal tidak hilang. |
| `data.sensor.age_ms` | Jika section dikembalikan | integer | 0–4294967295 | Usia sample saat laporan berdasarkan monotonic; bukan hitungan realtime yang terus naik dari payload. |
| `data.last_measurement` | Jika section dikembalikan | object / null | field turunan di bawah; null bila belum ada | Ringkasan hasil terakhir atau null; jangan menganggap metric lengkap tersedia. |
| `data.last_measurement.measurement_id` | Jika section dikembalikan | string | UUID v4 lowercase; 36 karakter | Sama dengan message_id measurement.start; FK ke command pemulai dan measurement. |
| `data.last_measurement.completed_at` | Jika section dikembalikan | string / null | UTC ISO 8601 atau null bila tidak valid | Waktu akhir hasil perangkat; tidak diganti waktu ingest jika null. |
| `data.last_measurement.nitrogen_percent_calculated` | Jika section dikembalikan | number | finite | N2 calculated (%) pada hasil terminal; jangan membuat ulang dengan konfigurasi terbaru. |
| `data.last_measurement.quality` | Jika ringkasan tidak null | string | stable | Hanya stable merupakan hasil pengukuran sah; tidak ada estimated. |
| `data.calibration` | Jika section dikembalikan | object | field turunan di bawah | Section faktor/metode/parameter kalibrasi sesuai konteks snapshot atau config. |
| `data.calibration.factor` | Jika section dikembalikan | number | 0.5–1.5 | Faktor kalibrasi; hanya diubah lewat command calibration. |
| `data.calibration.method` | Jika section dikembalikan | string | sesuai field V2.4 | Metode factory/auto/manual sesuai konteks. |
| `data.calibration.updated_at` | Jika section dikembalikan | string / null | UTC ISO 8601 atau null bila tidak valid | Waktu pembaruan kalibrasi yang dilaporkan; simpan provenance waktu perangkat. |
| `data.firmware` | Jika section dikembalikan | object | field turunan di bawah | Section versi firmware aktif dan tahap OTA yang dilaporkan. |
| `data.firmware.version` | Jika section dikembalikan | string | maks. 23 karakter | Versi firmware target/aktif sesuai payload. |
| `data.firmware.ota_state` | Jika section dikembalikan | string | sesuai field V2.4 | Tahap OTA yang dilaporkan, bukan pengganti hasil terminal. |

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `data.fsm.active_operation_type` | Jika section fsm | string / null | measurement, stream, calibration_auto, wifi_update, ota, restart, atau null | Jenis operasi; active_operation_id adalah command pemulai. |
| `data.config.pressure` | Jika section config | object | lima field pressure pada bagian 6.1 | Mirror konfigurasi keselamatan, bukan setpoint yang diubah dari dashboard sendiri. |
| `data.faults.active` | Jika section faults | array | maks. 10 item; section bounded 1024 byte | Daftar fault aktif saat laporan. |
| `data.faults.active[].code` | Ya per item | string | maks. 39 karakter | Kode fault, bukan UUID occurrence alarm. |
| `data.faults.active[].severity` | Ya per item | string | warning / error / critical | Tingkat dari perangkat. |
| `data.faults.active[].latched` | Ya per item | boolean | true / false | Memerlukan reset eksplisit setelah aman. |
| `data.faults.active[].reset_eligible` | Ya per item | boolean | true / false | Kelayakan pada waktu laporan, dapat berubah sebelum reset diterima. |
| `data.faults.active[].raised_uptime_ms` | Ya per item | integer | U32 | Waktu monotonic fault timbul pada boot terkait. |
| `data.faults.active[].details` | Ya per item | object | maks. 256 byte | Untuk tekanan: pressure_mbar, warning_mbar, trip_mbar, clear_mbar (number/integer sesuai konfigurasi), safe_duration_ms dan required_duration_ms (U32), solenoid_open (boolean). |
| `data.last_measurement` | Jika section diminta | object / null | ringkasan, bukan hasil lengkap | Null bila belum tersedia. Field contoh di atas tidak berarti seluruh metric measurement selalu hadir. |
| `data.memory` | Jika section diminta | object | struktur internal belum dirinci V2.4 | Simpan opaque terbatas bila diterima; jangan membuat kolom/field normatif dari asumsi. |

---

### 3.3 `sensor.read`

**Acuan:** V2.4 §11.6. **Permission backend:** `devices.view_live`.

**Kegunaan:** Meminta satu pembacaan sensor dengan batas usia sample.

**Validasi dan perilaku:** max_age_ms membatasi usia sample. Jika belum cukup fresh, perangkat menunggu frame baru secara bounded oleh sensor.read_timeout_ms; bukan operasi yang dibiarkan menunggu tanpa batas. age_ms dihitung monotonic. Nilai sampled_at null bila waktu tidak valid tidak boleh diganti timestamp palsu.

#### 📤 Publish (Request Backend)

- **Topic:** `nitropurity/{hardware_id}/command` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `sensor.read` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `issued_at` | Ya | string | UTC ISO 8601; milidetik; Z | Waktu penerbitan backend dalam UTC; simpan bersama payload immutable. |
| `expires_at` | Ya | string | UTC ISO 8601; milidetik; Z | Akhir masa penerimaan command; bukan timeout operasi setelah accepted. |
| `data` | Ya | object | ≤3072 byte; total payload ≤4096 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.max_age_ms` | Ya | integer | 1000 s.d. 10000 | Umur maksimum sample yang boleh dikembalikan; perangkat dapat menunggu sample fresh. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000006",
  "name": "sensor.read",
  "issued_at": "2026-08-31T10:05:00.000Z",
  "expires_at": "2026-08-31T10:06:00.000Z",
  "data": {
    "max_age_ms": 2000
  }
}
```

#### 📥 Subscribe (Response Mesin — completed)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `sensor.read` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `completed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.sampled_at` | Ya | string / null | date-time; UTC, akhiran Z; JSON null | Waktu sample; nullable bila wall clock tidak valid. |
| `data.age_ms` | Ya | integer | 0 s.d. 4294967295 | Usia sample saat laporan berdasarkan monotonic; bukan hitungan realtime yang terus naik dari payload. |
| `data.oxygen_raw_percent` | Ya | number | finite; bukan NaN/Infinity | Konsentrasi O2 mentah (%); pertahankan nilai asli untuk audit/kalibrasi. |
| `data.calibration_factor` | Ya | number | finite; bukan NaN/Infinity | Multiplier kalibrasi yang dipakai untuk hasil ini. |
| `data.oxygen_calibrated_percent` | Ya | number | finite; bukan NaN/Infinity | O2 sesudah multiplier kalibrasi (%). |
| `data.pp_o2_mbar` | Ya | number | finite; bukan NaN/Infinity | Tekanan parsial O2 dalam mbar; berbeda dari tekanan total chamber. |
| `data.pressure_mbar` | Ya | number | finite; bukan NaN/Infinity | Tekanan total absolut chamber, mbar absolute; label dashboard Tekanan chamber. |
| `data.temperature_celsius` | Ya | number | finite; bukan NaN/Infinity | Suhu pembacaan sensor, °C. |
| `data.sensor_status` | Ya | string | 0–4 karakter | Kode status sensor sebagai string agar nol awal tidak hilang. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000006",
  "name": "sensor.read",
  "status": "completed",
  "occurred_at": "2026-08-31T10:05:00.050Z",
  "time_valid": true,
  "uptime_ms": 345050,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "sampled_at": "2026-08-31T10:05:00.010Z",
    "age_ms": 40,
    "oxygen_raw_percent": 20.12,
    "calibration_factor": 1.041252,
    "oxygen_calibrated_percent": 20.95,
    "pp_o2_mbar": 203.1,
    "pressure_mbar": 970.0,
    "temperature_celsius": 29.4,
    "sensor_status": "0000"
  },
  "error": null
}
```

#### Mapping dan tindak lanjut backend

Simpan receipt dan perbarui sensor projection dari hasil yang relevan. Pembacaan tunggal bukan measurements stable dan tidak boleh menggantikan hasil POS terakhir.

Semua response memakai receipt terdeduplikasi pada `device_messages`; perubahan lifecycle/domain dilakukan dalam transaksi sebelum broadcast. Rejection/failure lain memakai envelope error bagian 1.6 dan katalog bagian 8.4. Jangan memakai pesan UI, progres event, atau ACK broker sebagai pengganti status response.

#### 📥 Subscribe (Response Mesin — alternatif ketika wall clock tidak valid)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

Ini alternatif response sensor.read, bukan response kedua untuk command yang sudah terminal. Clock invalid tidak otomatis membuat sample sensor invalid: age_ms tetap monotonic. Field occurred_at dan sampled_at tetap hadir dengan null; received_at ditambahkan backend pada receipt, tidak disisipkan sebagai field MQTT baru.

```json
{
  "message_id": "10000000-0000-4000-8000-000000000006",
  "name": "sensor.read",
  "status": "completed",
  "occurred_at": null,
  "time_valid": false,
  "uptime_ms": 345050,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "sampled_at": null,
    "age_ms": 40,
    "oxygen_raw_percent": 20.12,
    "calibration_factor": 1.041252,
    "oxygen_calibrated_percent": 20.95,
    "pp_o2_mbar": 203.1,
    "pressure_mbar": 970.0,
    "temperature_celsius": 29.4,
    "sensor_status": "0000"
  },
  "error": null
}
```

---

## 4. Sub-Kategori 3: Measurement & Streaming

### 4.1 `measurement.start`

**Acuan:** V2.4 §11.4. **Permission backend:** `measurements.start`.

**Kegunaan:** Memulai measurement dan menerima hasil terminal stable atau failed.

**Validasi dan perilaku:** State harus idle, guard operasi aktif, sensor/config/tekanan/time harus memenuhi prasyarat perangkat. timeout_ms 10000–600000. emit_samples=true mewajibkan sample_interval_ms; false melarang field tersebut. Event sample opsional mengikuti permintaan, bukan syarat agar hasil akhir diterima. Timeout stabilitas menghasilkan failed tanpa quality estimated.

#### 📤 Publish (Request Backend)

- **Topic:** `nitropurity/{hardware_id}/command` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `measurement.start` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `issued_at` | Ya | string | UTC ISO 8601; milidetik; Z | Waktu penerbitan backend dalam UTC; simpan bersama payload immutable. |
| `expires_at` | Ya | string | UTC ISO 8601; milidetik; Z | Akhir masa penerimaan command; bukan timeout operasi setelah accepted. |
| `data` | Ya | object | ≤3072 byte; total payload ≤4096 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.trigger` | Ya | string | `dashboard`, `schedule`, `api`, `maintenance` | Asal permintaan pengukuran; tetap audit actor dari backend. |
| `data.timeout_ms` | Ya | integer | 10000 s.d. 600000 | Batas durasi operasi setelah diterima, memakai clock monotonic perangkat. |
| `data.emit_samples` | Ya | boolean | sesuai tipe JSON | Mengaktifkan event sample selama measurement; false berarti tidak meminta streaming sample. |
| `data.sample_interval_ms` | Jika emit_samples=true | integer | 1000 s.d. 10000 | Jeda event sample; wajib jika emit_samples=true, dilarang jika false. |
| `data.request_context` | Tidak | string | 0–64 karakter | Konteks bisnis ringkas opsional; bukan owner/outlet authority dan bukan tempat secret. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000004",
  "name": "measurement.start",
  "issued_at": "2026-08-31T10:03:00.000Z",
  "expires_at": "2026-08-31T10:04:00.000Z",
  "data": {
    "trigger": "dashboard",
    "timeout_ms": 120000,
    "emit_samples": true,
    "sample_interval_ms": 1000,
    "request_context": "dashboard-user-42"
  }
}
```

#### 📥 Subscribe (Response Mesin — accepted)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `measurement.start` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `accepted` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.measurement_id` | Ya | string | UUID v4 lowercase; 36 karakter | Sama dengan message_id measurement.start; FK ke command pemulai dan measurement. |
| `data.fsm` | Ya | string | 0–39 karakter | State operasi yang dilaporkan; tidak menggantikan response terminal. |
| `data.timeout_ms` | Ya | integer | 10000 s.d. 600000 | Batas durasi operasi setelah diterima, memakai clock monotonic perangkat. |
| `data.started_uptime_ms` | Ya | integer | 0 s.d. 4294967295 | Waktu mulai operasi dalam clock monotonic boot terkait. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000004",
  "name": "measurement.start",
  "status": "accepted",
  "occurred_at": "2026-08-31T10:03:00.060Z",
  "time_valid": true,
  "uptime_ms": 225060,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "measurement_id": "10000000-0000-4000-8000-000000000004",
    "fsm": "measurement_precheck",
    "timeout_ms": 120000,
    "started_uptime_ms": 225060
  },
  "error": null
}
```

#### 📥 Subscribe (Response Mesin — completed)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `measurement.start` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `completed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.measurement_id` | Ya | string | UUID v4 lowercase; 36 karakter | Sama dengan message_id measurement.start; FK ke command pemulai dan measurement. |
| `data.started_at` | Ya | string / null | date-time; UTC, akhiran Z; JSON null | Waktu mulai operasi perangkat; nullable sesuai validitas wall clock. |
| `data.completed_at` | Ya | string / null | date-time; UTC, akhiran Z; JSON null | Waktu akhir hasil perangkat; tidak diganti waktu ingest jika null. |
| `data.duration_ms` | Ya | integer | 0 s.d. 4294967295 | Durasi operasi yang dilaporkan perangkat, milidetik. |
| `data.oxygen_raw_percent` | Ya | number | finite; bukan NaN/Infinity | Konsentrasi O2 mentah (%); pertahankan nilai asli untuk audit/kalibrasi. |
| `data.calibration_factor` | Ya | number | finite; bukan NaN/Infinity | Multiplier kalibrasi yang dipakai untuk hasil ini. |
| `data.oxygen_calibrated_percent` | Ya | number | finite; bukan NaN/Infinity | O2 sesudah multiplier kalibrasi (%). |
| `data.other_gases_percent` | Ya | number | finite; bukan NaN/Infinity | Konfigurasi gas lain yang benar-benar dipakai pada hasil ini (%). |
| `data.nitrogen_percent_calculated` | Ya | number | finite; bukan NaN/Infinity | N2 calculated (%) pada hasil terminal; jangan membuat ulang dengan konfigurasi terbaru. |
| `data.pp_o2_mbar` | Ya | number | finite; bukan NaN/Infinity | Tekanan parsial O2 dalam mbar; berbeda dari tekanan total chamber. |
| `data.pressure_mbar` | Ya | number | finite; bukan NaN/Infinity | Tekanan total absolut chamber, mbar absolute; label dashboard Tekanan chamber. |
| `data.temperature_celsius` | Ya | number | finite; bukan NaN/Infinity | Suhu pembacaan sensor, °C. |
| `data.sample_count` | Ya | integer | 0 s.d. 65535 | Jumlah sample yang dipakai/dilaporkan operasi. |
| `data.window_range_percent` | Ya | number | finite; bukan NaN/Infinity | Range max−min O2 terkalibrasi pada window final. |
| `data.window_stddev_percent` | Ya | number | finite; bukan NaN/Infinity | Simpangan baku window final (%). |
| `data.window_slope_percent_per_s` | Ya | number | finite; bukan NaN/Infinity | Slope regresi window final (%/detik). |
| `data.quality` | Ya | string | harus `"stable"` | Hanya stable merupakan hasil pengukuran sah; tidak ada estimated. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000004",
  "name": "measurement.start",
  "status": "completed",
  "occurred_at": "2026-08-31T10:03:42.000Z",
  "time_valid": true,
  "uptime_ms": 267000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "measurement_id": "10000000-0000-4000-8000-000000000004",
    "started_at": "2026-08-31T10:03:00.060Z",
    "completed_at": "2026-08-31T10:03:42.000Z",
    "duration_ms": 41940,
    "oxygen_raw_percent": 0.268,
    "calibration_factor": 1.041252,
    "oxygen_calibrated_percent": 0.279,
    "other_gases_percent": 0.0,
    "nitrogen_percent_calculated": 99.721,
    "pp_o2_mbar": 2.71,
    "pressure_mbar": 971.0,
    "temperature_celsius": 29.6,
    "sample_count": 38,
    "window_range_percent": 0.018,
    "window_stddev_percent": 0.006,
    "window_slope_percent_per_s": -0.0004,
    "quality": "stable"
  },
  "error": null
}
```

#### 📥 Subscribe (Response Mesin — rejected — COMMAND_EXPIRED)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `measurement.start` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `rejected` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `error.details.issued_at` | Untuk kode error ini | string | bagian error.details ≤512 byte | Waktu penerbitan backend dalam UTC; simpan bersama payload immutable. |
| `error.details.expires_at` | Untuk kode error ini | string | bagian error.details ≤512 byte | Akhir masa penerimaan command; bukan timeout operasi setelah accepted. |
| `error.details.device_now` | Untuk kode error ini | string | bagian error.details ≤512 byte | Waktu perangkat saat evaluasi penolakan clock; bandingkan untuk diagnosis, bukan mengganti waktu server. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000025",
  "name": "measurement.start",
  "status": "rejected",
  "occurred_at": "2026-08-31T10:20:00.000Z",
  "time_valid": true,
  "uptime_ms": 1245000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {},
  "error": {
    "code": "COMMAND_EXPIRED",
    "message": "Command diterima pada atau setelah expires_at dan tidak dieksekusi.",
    "details": {
      "issued_at": "2026-08-31T10:03:00.000Z",
      "expires_at": "2026-08-31T10:04:00.000Z",
      "device_now": "2026-08-31T10:20:00.000Z"
    },
    "retryable": true
  }
}
```

#### 📥 Subscribe (Response Mesin — rejected — TIME_NOT_VALID)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `measurement.start` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `rejected` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `error.details.urgent_ntp_sync_requested` | Untuk kode error ini | boolean | bagian error.details ≤512 byte | Perangkat meminta sinkronisasi waktu segera; bukan bukti waktu sudah pulih. |
| `error.details.command_reprocess` | Untuk kode error ini | boolean | bagian error.details ≤512 byte | Menjelaskan apakah command ini diproses ulang; kontrak tidak otomatis menjalankan command lama setelah clock pulih. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000021",
  "name": "measurement.start",
  "status": "rejected",
  "occurred_at": null,
  "time_valid": false,
  "uptime_ms": 1247000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {},
  "error": {
    "code": "TIME_NOT_VALID",
    "message": "Wall clock belum dapat memverifikasi masa berlaku command.",
    "details": {
      "urgent_ntp_sync_requested": true,
      "command_reprocess": false
    },
    "retryable": true
  }
}
```

#### 📥 Subscribe (Response Mesin — failed — MEASUREMENT_STABILITY_TIMEOUT)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `measurement.start` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `failed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.measurement_id` | Ya untuk varian ini | string | UUID v4 lowercase; 36 karakter | Sama dengan message_id measurement.start; FK ke command pemulai dan measurement. |
| `data.sample_count` | Ya untuk varian ini | integer | 0 s.d. 65535 | Jumlah sample yang dipakai/dilaporkan operasi. |
| `data.solenoid_open` | Ya untuk varian ini | boolean | sesuai tipe JSON | State output valve yang dilaporkan; bukan bukti feedback mekanis valve. |
| `data.last_window_range_percent` | Ya untuk varian ini | number | finite; bukan NaN/Infinity | Metric diagnosis window terakhir ketika operasi gagal; bukan hasil purity sah. |
| `error.details.timeout_ms` | Untuk kode error ini | integer | bagian error.details ≤512 byte | Batas durasi operasi setelah diterima, memakai clock monotonic perangkat. |
| `error.details.result_persisted` | Untuk kode error ini | boolean | bagian error.details ≤512 byte | Indikator persistensi hasil pada konteks kegagalan; bukan quality stable. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000027",
  "name": "measurement.start",
  "status": "failed",
  "occurred_at": "2026-08-31T10:22:00.000Z",
  "time_valid": true,
  "uptime_ms": 1375000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "measurement_id": "10000000-0000-4000-8000-000000000027",
    "solenoid_open": false,
    "sample_count": 101,
    "last_window_range_percent": 0.41
  },
  "error": {
    "code": "MEASUREMENT_STABILITY_TIMEOUT",
    "message": "Data belum memenuhi stability window sebelum timeout.",
    "details": {
      "timeout_ms": 120000,
      "result_persisted": false
    },
    "retryable": true
  }
}
```

#### 📥 Subscribe (Response Mesin — failed — PRESSURE_OVER_LIMIT)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `measurement.start` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `failed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.measurement_id` | Ya untuk varian ini | string | UUID v4 lowercase; 36 karakter | Sama dengan message_id measurement.start; FK ke command pemulai dan measurement. |
| `data.sample_count` | Ya untuk varian ini | integer | 0 s.d. 65535 | Jumlah sample yang dipakai/dilaporkan operasi. |
| `data.solenoid_open` | Ya untuk varian ini | boolean | sesuai tipe JSON | State output valve yang dilaporkan; bukan bukti feedback mekanis valve. |
| `data.last_pressure_mbar` | Ya untuk varian ini | number | finite; bukan NaN/Infinity | Tekanan absolut terakhir saat kegagalan tekanan. |
| `data.trip_pressure_mbar` | Ya untuk varian ini | integer | 0 s.d. 65535 | Ambang trip yang berlaku ketika kegagalan terjadi. |
| `error.details.pressure_mbar` | Untuk kode error ini | number | bagian error.details ≤512 byte | Tekanan total absolut chamber, mbar absolute; label dashboard Tekanan chamber. |
| `error.details.warning_mbar` | Untuk kode error ini | integer | bagian error.details ≤512 byte | Ambang peringatan tekanan absolut yang berlaku pada kejadian. |
| `error.details.trip_mbar` | Untuk kode error ini | integer | bagian error.details ≤512 byte | Ambang trip tekanan absolut yang berlaku pada kejadian. |
| `error.details.trip_consecutive_samples` | Untuk kode error ini | integer | bagian error.details ≤512 byte | Jumlah sample valid berturut-turut yang memicu trip sesuai konfigurasi. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000028",
  "name": "measurement.start",
  "status": "failed",
  "occurred_at": "2026-08-31T10:22:31.000Z",
  "time_valid": true,
  "uptime_ms": 1406000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "measurement_id": "10000000-0000-4000-8000-000000000028",
    "solenoid_open": false,
    "sample_count": 22,
    "last_pressure_mbar": 1156.0,
    "trip_pressure_mbar": 1150
  },
  "error": {
    "code": "PRESSURE_OVER_LIMIT",
    "message": "Tekanan absolut mencapai batas trip; solenoid telah ditutup dan fault dilatch.",
    "details": {
      "pressure_mbar": 1156.0,
      "warning_mbar": 1100,
      "trip_mbar": 1150,
      "trip_consecutive_samples": 1
    },
    "retryable": false
  }
}
```

#### 📥 Subscribe (Response Mesin — rejected — PRESSURE_NOT_SAFE_TO_START)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `measurement.start` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `rejected` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.solenoid_open` | Ya untuk varian ini | boolean | sesuai tipe JSON | State output valve yang dilaporkan; bukan bukti feedback mekanis valve. |
| `error.details.pressure_mbar` | Untuk kode error ini | number | bagian error.details ≤512 byte | Tekanan total absolut chamber, mbar absolute; label dashboard Tekanan chamber. |
| `error.details.warning_mbar` | Untuk kode error ini | integer | bagian error.details ≤512 byte | Ambang peringatan tekanan absolut yang berlaku pada kejadian. |
| `error.details.unit` | Untuk kode error ini | string | bagian error.details ≤512 byte | Satuan konteks pressure yang dinyatakan perangkat; jangan tertukar gauge atau ppO2. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000018",
  "name": "measurement.start",
  "status": "rejected",
  "occurred_at": "2026-08-31T10:23:00.000Z",
  "time_valid": true,
  "uptime_ms": 1435000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "solenoid_open": false
  },
  "error": {
    "code": "PRESSURE_NOT_SAFE_TO_START",
    "message": "Pressure absolute harus di bawah warning threshold sebelum valve dibuka.",
    "details": {
      "pressure_mbar": 1104.0,
      "warning_mbar": 1100,
      "unit": "mbar_absolute"
    },
    "retryable": true
  }
}
```

#### Mapping dan tindak lanjut backend

measurements.id sama dengan message_id command pemulai; simpan snapshot owner/outlet, trigger, actor, firmware/config context. accepted menandai operasi berjalan. completed mengisi seluruh hasil immutable beserta quality=stable; failed hanya diagnosis/error dan tidak menjadi hasil POS. Event sample disimpan opsional dengan retensi pendek.

Semua response memakai receipt terdeduplikasi pada `device_messages`; perubahan lifecycle/domain dilakukan dalam transaksi sebelum broadcast. Rejection/failure lain memakai envelope error bagian 1.6 dan katalog bagian 8.4. Jangan memakai pesan UI, progres event, atau ACK broker sebagai pengganti status response.

---

### 4.2 `measurement.cancel`

**Acuan:** V2.4 §11.5. **Permission backend:** `measurements.cancel`.

**Kegunaan:** Safe-stop measurement target, termasuk ketika wall clock perangkat tidak valid.

**Validasi dan perilaku:** measurement_id harus sesuai operasi aktif; target berbeda ditolak OPERATION_ID_MISMATCH, tidak aktif ditolak OPERATION_NOT_ACTIVE. Ada dua lifecycle: response cancel atas ID cancel dan terminal failed MEASUREMENT_CANCELLED atas ID start. Keduanya dapat diterima dalam urutan berbeda.

#### 📤 Publish (Request Backend)

- **Topic:** `nitropurity/{hardware_id}/command` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `measurement.cancel` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `issued_at` | Ya | string | UTC ISO 8601; milidetik; Z | Waktu penerbitan backend dalam UTC; simpan bersama payload immutable. |
| `expires_at` | Ya | string | UTC ISO 8601; milidetik; Z | Akhir masa penerimaan command; bukan timeout operasi setelah accepted. |
| `data` | Ya | object | ≤3072 byte; total payload ≤4096 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.measurement_id` | Ya | string | UUID v4 lowercase; 36 karakter | Sama dengan message_id measurement.start; FK ke command pemulai dan measurement. |
| `data.reason` | Ya | string | 1–79 karakter | Alasan tindakan/kejadian; simpan untuk audit tanpa secret. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000005",
  "name": "measurement.cancel",
  "issued_at": "2026-08-31T10:04:00.000Z",
  "expires_at": "2026-08-31T10:05:00.000Z",
  "data": {
    "measurement_id": "10000000-0000-4000-8000-000000000023",
    "reason": "operator_cancelled"
  }
}
```

#### 📥 Subscribe (Response Mesin — completed)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `measurement.cancel` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `completed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.measurement_id` | Ya | string | UUID v4 lowercase; 36 karakter | Sama dengan message_id measurement.start; FK ke command pemulai dan measurement. |
| `data.cancelled` | Ya | boolean | sesuai tipe JSON | Konfirmasi pembatalan target oleh command cancel. |
| `data.solenoid_open` | Ya | boolean | sesuai tipe JSON | State output valve yang dilaporkan; bukan bukti feedback mekanis valve. |
| `data.fsm` | Ya | string | 0–39 karakter | State operasi yang dilaporkan; tidak menggantikan response terminal. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000005",
  "name": "measurement.cancel",
  "status": "completed",
  "occurred_at": "2026-08-31T10:04:00.032Z",
  "time_valid": true,
  "uptime_ms": 285032,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "measurement_id": "10000000-0000-4000-8000-000000000023",
    "cancelled": true,
    "solenoid_open": false,
    "fsm": "idle"
  },
  "error": null
}
```

#### 📥 Subscribe (Response Mesin — failed pada command pemulai `measurement.start`)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `measurement.start` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `failed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.measurement_id` | Ya untuk varian ini | string | UUID v4 lowercase; 36 karakter | Sama dengan message_id measurement.start; FK ke command pemulai dan measurement. |
| `data.sample_count` | Ya untuk varian ini | integer | 0 s.d. 65535 | Jumlah sample yang dipakai/dilaporkan operasi. |
| `data.solenoid_open` | Ya untuk varian ini | boolean | sesuai tipe JSON | State output valve yang dilaporkan; bukan bukti feedback mekanis valve. |
| `data.cancelled_by_message_id` | Ya untuk varian ini | string | UUID v4 lowercase; 36 karakter | FK ke command cancel; tidak mengganti ID command pemulai. |
| `data.reason` | Ya untuk varian ini | string | 0–79 karakter | Alasan tindakan/kejadian; simpan untuk audit tanpa secret. |
| `error.details.cancelled_by_message_id` | Untuk kode error ini | string | bagian error.details ≤512 byte | FK ke command cancel; tidak mengganti ID command pemulai. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000023",
  "name": "measurement.start",
  "status": "failed",
  "occurred_at": "2026-08-31T10:04:00.031Z",
  "time_valid": true,
  "uptime_ms": 285031,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "measurement_id": "10000000-0000-4000-8000-000000000023",
    "cancelled_by_message_id": "10000000-0000-4000-8000-000000000005",
    "solenoid_open": false,
    "sample_count": 15,
    "reason": "operator_cancelled"
  },
  "error": {
    "code": "MEASUREMENT_CANCELLED",
    "message": "Measurement dihentikan oleh command cancel yang valid.",
    "details": {
      "cancelled_by_message_id": "10000000-0000-4000-8000-000000000005"
    },
    "retryable": true
  }
}
```

#### Mapping dan tindak lanjut backend

Update masing-masing device_commands menurut ID sendiri. Measurement pemulai menjadi failed/cancelled-context sesuai terminal start; hasil cancel sendiri tidak boleh menimpa hasil measurement atau mengganti measurement_id.

Semua response memakai receipt terdeduplikasi pada `device_messages`; perubahan lifecycle/domain dilakukan dalam transaksi sebelum broadcast. Rejection/failure lain memakai envelope error bagian 1.6 dan katalog bagian 8.4. Jangan memakai pesan UI, progres event, atau ACK broker sebagai pengganti status response.

---

### 4.3 `sensor.stream.start`

**Acuan:** V2.4 §11.7. **Permission backend:** `devices.stream`.

**Kegunaan:** Meminta streaming sensor sementara dengan interval, durasi, dan batas sample.

**Validasi dan perilaku:** Hanya idle dan tidak bersamaan dengan measurement. interval_ms 1000–10000, duration_ms 1000–600000, max_samples 1–600. Stream harus berhenti saat batas tercapai/stop; bukan publish periodik saat idle. Backend menerima celah sample QoS 0.

#### 📤 Publish (Request Backend)

- **Topic:** `nitropurity/{hardware_id}/command` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `sensor.stream.start` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `issued_at` | Ya | string | UTC ISO 8601; milidetik; Z | Waktu penerbitan backend dalam UTC; simpan bersama payload immutable. |
| `expires_at` | Ya | string | UTC ISO 8601; milidetik; Z | Akhir masa penerimaan command; bukan timeout operasi setelah accepted. |
| `data` | Ya | object | ≤3072 byte; total payload ≤4096 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.interval_ms` | Ya | integer | 1000 s.d. 10000 | Interval sample stream yang diminta/diterima, milidetik. |
| `data.duration_ms` | Ya | integer | 1000 s.d. 600000 | Durasi operasi yang dilaporkan perangkat, milidetik. |
| `data.max_samples` | Ya | integer | 1 s.d. 600 | Batas jumlah sample stream; menjamin pemantauan berakhir. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000007",
  "name": "sensor.stream.start",
  "issued_at": "2026-08-31T10:06:00.000Z",
  "expires_at": "2026-08-31T10:07:00.000Z",
  "data": {
    "interval_ms": 1000,
    "duration_ms": 30000,
    "max_samples": 30
  }
}
```

#### 📥 Subscribe (Response Mesin — accepted)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `sensor.stream.start` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `accepted` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.stream_id` | Ya | string | UUID v4 lowercase; 36 karakter | Sama dengan message_id sensor.stream.start; korelasi stream, bukan measurement final. |
| `data.interval_ms` | Ya | integer | 1000 s.d. 10000 | Interval sample stream yang diminta/diterima, milidetik. |
| `data.duration_ms` | Ya | integer | 1000 s.d. 600000 | Durasi operasi yang dilaporkan perangkat, milidetik. |
| `data.started_uptime_ms` | Ya | integer | 0 s.d. 4294967295 | Waktu mulai operasi dalam clock monotonic boot terkait. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000007",
  "name": "sensor.stream.start",
  "status": "accepted",
  "occurred_at": "2026-08-31T10:06:00.020Z",
  "time_valid": true,
  "uptime_ms": 405020,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "stream_id": "10000000-0000-4000-8000-000000000007",
    "interval_ms": 1000,
    "duration_ms": 30000,
    "started_uptime_ms": 405020
  },
  "error": null
}
```

#### 📥 Subscribe (Response Mesin — completed)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `sensor.stream.start` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `completed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.stream_id` | Ya | string | UUID v4 lowercase; 36 karakter | Sama dengan message_id sensor.stream.start; korelasi stream, bukan measurement final. |
| `data.sent_samples` | Ya | integer | 0 s.d. 65535 | Jumlah sample yang perangkat laporkan terkirim; bukan jumlah yang pasti diterima backend. |
| `data.stop_reason` | Ya | string | 0–39 karakter | Penyebab stream berhenti, sesuai enum kontrak. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000007",
  "name": "sensor.stream.start",
  "status": "completed",
  "occurred_at": "2026-08-31T10:06:30.020Z",
  "time_valid": true,
  "uptime_ms": 435020,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "stream_id": "10000000-0000-4000-8000-000000000007",
    "sent_samples": 30,
    "stop_reason": "duration_reached"
  },
  "error": null
}
```

#### Mapping dan tindak lanjut backend

Stream diidentifikasi oleh command pemulai; simpan lifecycle command dan projection stream. Sample stream bukan measurement final. completed mencatat sent_samples dan stop_reason; failed dicatat sebagai kegagalan operasi tanpa hasil purity.

Semua response memakai receipt terdeduplikasi pada `device_messages`; perubahan lifecycle/domain dilakukan dalam transaksi sebelum broadcast. Rejection/failure lain memakai envelope error bagian 1.6 dan katalog bagian 8.4. Jangan memakai pesan UI, progres event, atau ACK broker sebagai pengganti status response.

---

### 4.4 `sensor.stream.stop`

**Acuan:** V2.4 §11.8. **Permission backend:** `devices.stream`.

**Kegunaan:** Safe-stop stream target.

**Validasi dan perilaku:** Target stream_id harus cocok operasi aktif. Response stop memakai ID stop; terminal stream.start memakai ID start dan menambahkan stopped_by_message_id. Berbeda dari measurement.cancel, penghentian stream yang normal menutup start dengan completed.

#### 📤 Publish (Request Backend)

- **Topic:** `nitropurity/{hardware_id}/command` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `sensor.stream.stop` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `issued_at` | Ya | string | UTC ISO 8601; milidetik; Z | Waktu penerbitan backend dalam UTC; simpan bersama payload immutable. |
| `expires_at` | Ya | string | UTC ISO 8601; milidetik; Z | Akhir masa penerimaan command; bukan timeout operasi setelah accepted. |
| `data` | Ya | object | ≤3072 byte; total payload ≤4096 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.stream_id` | Ya | string | UUID v4 lowercase; 36 karakter | Sama dengan message_id sensor.stream.start; korelasi stream, bukan measurement final. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000008",
  "name": "sensor.stream.stop",
  "issued_at": "2026-08-31T10:07:00.000Z",
  "expires_at": "2026-08-31T10:08:00.000Z",
  "data": {
    "stream_id": "10000000-0000-4000-8000-000000000024"
  }
}
```

#### 📥 Subscribe (Response Mesin — completed)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `sensor.stream.stop` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `completed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.stream_id` | Ya | string | UUID v4 lowercase; 36 karakter | Sama dengan message_id sensor.stream.start; korelasi stream, bukan measurement final. |
| `data.sent_samples` | Ya | integer | 0 s.d. 65535 | Jumlah sample yang perangkat laporkan terkirim; bukan jumlah yang pasti diterima backend. |
| `data.stop_reason` | Ya | string | harus `"command"` | Penyebab stream berhenti, sesuai enum kontrak. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000008",
  "name": "sensor.stream.stop",
  "status": "completed",
  "occurred_at": "2026-08-31T10:07:00.032Z",
  "time_valid": true,
  "uptime_ms": 465032,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "stream_id": "10000000-0000-4000-8000-000000000024",
    "sent_samples": 18,
    "stop_reason": "command"
  },
  "error": null
}
```

#### 📥 Subscribe (Response Mesin — completed pada command pemulai `sensor.stream.start`)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `sensor.stream.start` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `completed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.stream_id` | Ya | string | UUID v4 lowercase; 36 karakter | Sama dengan message_id sensor.stream.start; korelasi stream, bukan measurement final. |
| `data.sent_samples` | Ya | integer | 0 s.d. 65535 | Jumlah sample yang perangkat laporkan terkirim; bukan jumlah yang pasti diterima backend. |
| `data.stop_reason` | Ya | string | 0–39 karakter | Penyebab stream berhenti, sesuai enum kontrak. |
| `data.stopped_by_message_id` | Kondisional | string | UUID v4 lowercase; 36 karakter | ID command sensor.stream.stop yang menghentikan command pemulai. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000024",
  "name": "sensor.stream.start",
  "status": "completed",
  "occurred_at": "2026-08-31T10:07:00.031Z",
  "time_valid": true,
  "uptime_ms": 465031,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "stream_id": "10000000-0000-4000-8000-000000000024",
    "sent_samples": 18,
    "stop_reason": "command",
    "stopped_by_message_id": "10000000-0000-4000-8000-000000000008"
  },
  "error": null
}
```

#### Mapping dan tindak lanjut backend

Tutup dua lifecycle secara idempotent berdasarkan message_id masing-masing. Hentikan tampilan stream aktif setelah bukti yang sesuai; jangan membuat measurement hasil dari sample terakhir.

Semua response memakai receipt terdeduplikasi pada `device_messages`; perubahan lifecycle/domain dilakukan dalam transaksi sebelum broadcast. Rejection/failure lain memakai envelope error bagian 1.6 dan katalog bagian 8.4. Jangan memakai pesan UI, progres event, atau ACK broker sebagai pengganti status response.

---

## 5. Sub-Kategori 4: Calibration

### 5.1 `calibration.auto.start`

**Acuan:** V2.4 §11.13. **Permission backend:** `calibration.auto`.

**Kegunaan:** Meminta perangkat menghitung faktor dari udara ambient natural yang telah dikonfirmasi operator.

**Validasi dan perilaku:** target_oxygen_percent=20.95 dan acknowledge_ambient_assumption=true. Periksa minimum idle dan range ambient sesuai config; valve tetap tertutup. Backend tidak menyediakan langkah membuka valve/purge untuk kalibrasi. Firmware menentukan stabilitas, formula, faktor, dan persistensi; pelanggaran prasyarat menghasilkan rejection/failure.

#### 📤 Publish (Request Backend)

- **Topic:** `nitropurity/{hardware_id}/command` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `calibration.auto.start` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `issued_at` | Ya | string | UTC ISO 8601; milidetik; Z | Waktu penerbitan backend dalam UTC; simpan bersama payload immutable. |
| `expires_at` | Ya | string | UTC ISO 8601; milidetik; Z | Akhir masa penerimaan command; bukan timeout operasi setelah accepted. |
| `data` | Ya | object | ≤3072 byte; total payload ≤4096 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.target_oxygen_percent` | Ya | number | harus `20.95` | Referensi O2 ambient otomatis; V1 tetap 20.95%. |
| `data.timeout_ms` | Ya | integer | 10000 s.d. 600000 | Batas durasi operasi setelah diterima, memakai clock monotonic perangkat. |
| `data.acknowledge_ambient_assumption` | Ya | boolean | harus `true` | Operator mengakui chamber diasumsikan sudah ambient secara alami; wajib true. |
| `data.reason` | Ya | string | 1–79 karakter | Alasan tindakan/kejadian; simpan untuk audit tanpa secret. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000013",
  "name": "calibration.auto.start",
  "issued_at": "2026-08-31T10:12:00.000Z",
  "expires_at": "2026-08-31T10:13:00.000Z",
  "data": {
    "target_oxygen_percent": 20.95,
    "timeout_ms": 120000,
    "acknowledge_ambient_assumption": true,
    "reason": "idle_lebih_dari_72_jam"
  }
}
```

#### 📥 Subscribe (Response Mesin — accepted)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `calibration.auto.start` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `accepted` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.calibration_id` | Ya | string | UUID v4 lowercase; 36 karakter | Sama dengan message_id command kalibrasi; identitas record calibration. |
| `data.fsm` | Ya | string | 0–39 karakter | State operasi yang dilaporkan; tidak menggantikan response terminal. |
| `data.last_measurement_age_hours` | Ya | number | finite; bukan NaN/Infinity | Usia measurement terakhir untuk prasyarat kalibrasi otomatis. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000013",
  "name": "calibration.auto.start",
  "status": "accepted",
  "occurred_at": "2026-08-31T10:12:00.050Z",
  "time_valid": true,
  "uptime_ms": 765050,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "calibration_id": "10000000-0000-4000-8000-000000000013",
    "fsm": "calibration_sampling",
    "last_measurement_age_hours": 96.5
  },
  "error": null
}
```

#### 📥 Subscribe (Response Mesin — completed)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `calibration.auto.start` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `completed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.calibration_id` | Ya | string | UUID v4 lowercase; 36 karakter | Sama dengan message_id command kalibrasi; identitas record calibration. |
| `data.method` | Ya | string | harus `"auto"` | Metode factory/auto/manual sesuai konteks. |
| `data.target_oxygen_percent` | Ya | number | finite; bukan NaN/Infinity | Referensi O2 ambient otomatis; V1 tetap 20.95%. |
| `data.stable_raw_oxygen_percent` | Ya | number | finite; bukan NaN/Infinity | O2 mentah stabil yang dipakai perangkat menghitung faktor otomatis. |
| `data.previous_factor` | Ya | number | finite; bukan NaN/Infinity | Faktor sebelum kalibrasi. |
| `data.new_factor` | Ya | number | finite; bukan NaN/Infinity | Faktor hasil yang dikonfirmasi perangkat. |
| `data.formula` | Ya | string | 0–39 karakter | Penjelasan formula hasil dari perangkat, bukan ekspresi untuk dieksekusi server. |
| `data.persisted_to_nvs` | Ya | boolean | sesuai tipe JSON | Perangkat mengonfirmasi persistensi; backend tidak menulis NVS langsung. |
| `data.config_revision` | Ya | integer | 0 s.d. 4294967295 | Revisi konfigurasi yang dikonfirmasi perangkat; untuk optimistic concurrency. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000013",
  "name": "calibration.auto.start",
  "status": "completed",
  "occurred_at": "2026-08-31T10:12:18.000Z",
  "time_valid": true,
  "uptime_ms": 783000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "calibration_id": "10000000-0000-4000-8000-000000000013",
    "method": "auto",
    "target_oxygen_percent": 20.95,
    "stable_raw_oxygen_percent": 19.62,
    "previous_factor": 1.0,
    "new_factor": 1.067788,
    "formula": "20.95 / 19.62",
    "persisted_to_nvs": true,
    "config_revision": 9
  },
  "error": null
}
```

#### 📥 Subscribe (Response Mesin — rejected — DEVICE_BUSY)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `calibration.auto.start` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `rejected` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `error.details.current_fsm` | Untuk kode error ini | string | bagian error.details ≤512 byte | State yang menyebabkan permintaan ditolak; diagnosis waktu kejadian, bukan state UI yang dipaksakan. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000026",
  "name": "calibration.auto.start",
  "status": "rejected",
  "occurred_at": "2026-08-31T10:20:05.000Z",
  "time_valid": true,
  "uptime_ms": 1250000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {},
  "error": {
    "code": "DEVICE_BUSY",
    "message": "Calibration hanya boleh dimulai dari state idle.",
    "details": {
      "current_fsm": "measurement_sampling"
    },
    "retryable": true
  }
}
```

#### Mapping dan tindak lanjut backend

calibrations.id adalah message_id command. Simpan actor/reason/target/previous_factor/new_factor/raw_reference/method/revision serta waktu perangkat dan penerimaan. Mirror config/factor diperbarui setelah sukses, bukan saat request dibuat.

Semua response memakai receipt terdeduplikasi pada `device_messages`; perubahan lifecycle/domain dilakukan dalam transaksi sebelum broadcast. Rejection/failure lain memakai envelope error bagian 1.6 dan katalog bagian 8.4. Jangan memakai pesan UI, progres event, atau ACK broker sebagai pengganti status response.

---

### 5.2 `calibration.manual.apply`

**Acuan:** V2.4 §11.14. **Permission backend:** `calibration.manual`.

**Kegunaan:** Menerapkan faktor kalibrasi eksplisit setelah authorization.

**Validasi dan perilaku:** factor finite 0.5–1.5, reason wajib 1–119 karakter; idle tanpa operasi aktif. Perubahan faktor harus melalui command ini atau auto calibration, tidak lewat config.update.

#### 📤 Publish (Request Backend)

- **Topic:** `nitropurity/{hardware_id}/command` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `calibration.manual.apply` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `issued_at` | Ya | string | UTC ISO 8601; milidetik; Z | Waktu penerbitan backend dalam UTC; simpan bersama payload immutable. |
| `expires_at` | Ya | string | UTC ISO 8601; milidetik; Z | Akhir masa penerimaan command; bukan timeout operasi setelah accepted. |
| `data` | Ya | object | ≤3072 byte; total payload ≤4096 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.factor` | Ya | number | 0.5 s.d. 1.5 | Faktor kalibrasi; hanya diubah lewat command calibration. |
| `data.reason` | Ya | string | 1–119 karakter | Alasan tindakan/kejadian; simpan untuk audit tanpa secret. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000014",
  "name": "calibration.manual.apply",
  "issued_at": "2026-08-31T10:13:00.000Z",
  "expires_at": "2026-08-31T10:14:00.000Z",
  "data": {
    "factor": 1.0525,
    "reason": "hasil_perbandingan_dengan_reference_analyzer"
  }
}
```

#### 📥 Subscribe (Response Mesin — completed)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `calibration.manual.apply` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `completed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.calibration_id` | Ya | string | UUID v4 lowercase; 36 karakter | Sama dengan message_id command kalibrasi; identitas record calibration. |
| `data.method` | Ya | string | harus `"manual"` | Metode factory/auto/manual sesuai konteks. |
| `data.previous_factor` | Ya | number | finite; bukan NaN/Infinity | Faktor sebelum kalibrasi. |
| `data.new_factor` | Ya | number | finite; bukan NaN/Infinity | Faktor hasil yang dikonfirmasi perangkat. |
| `data.persisted_to_nvs` | Ya | boolean | sesuai tipe JSON | Perangkat mengonfirmasi persistensi; backend tidak menulis NVS langsung. |
| `data.config_revision` | Ya | integer | 0 s.d. 4294967295 | Revisi konfigurasi yang dikonfirmasi perangkat; untuk optimistic concurrency. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000014",
  "name": "calibration.manual.apply",
  "status": "completed",
  "occurred_at": "2026-08-31T10:13:00.060Z",
  "time_valid": true,
  "uptime_ms": 825060,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "calibration_id": "10000000-0000-4000-8000-000000000014",
    "method": "manual",
    "previous_factor": 1.067788,
    "new_factor": 1.0525,
    "persisted_to_nvs": true,
    "config_revision": 10
  },
  "error": null
}
```

#### Mapping dan tindak lanjut backend

Simpan calibration dengan ID command, faktor sebelum/sesudah, alasan dan actor. completed mengonfirmasi persistensi dan revisi; rejected/failed tidak boleh membuat mirror seolah faktor baru sudah aktif.

Semua response memakai receipt terdeduplikasi pada `device_messages`; perubahan lifecycle/domain dilakukan dalam transaksi sebelum broadcast. Rejection/failure lain memakai envelope error bagian 1.6 dan katalog bagian 8.4. Jangan memakai pesan UI, progres event, atau ACK broker sebagai pengganti status response.

---

## 6. Sub-Kategori 5: Configuration & Wi-Fi

### 6.1 `config.read`

**Acuan:** V2.4 §11.9. **Permission backend:** `config.view`.

**Kegunaan:** Membaca konfigurasi non-secret yang berlaku pada perangkat.

**Validasi dan perilaku:** sections hilang berarti all. Jika all dikirim, ia satu-satunya item. Section duplikat ditolak; Wi-Fi tidak berada pada command ini. Tabel konfigurasi di bawah adalah allowlist tipe/range; faktor dapat dibaca tetapi tidak ditulis melalui config.update.

#### 📤 Publish (Request Backend)

- **Topic:** `nitropurity/{hardware_id}/command` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `config.read` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `issued_at` | Ya | string | UTC ISO 8601; milidetik; Z | Waktu penerbitan backend dalam UTC; simpan bersama payload immutable. |
| `expires_at` | Ya | string | UTC ISO 8601; milidetik; Z | Akhir masa penerimaan command; bukan timeout operasi setelah accepted. |
| `data` | Ya | object | ≤3072 byte; total payload ≤4096 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.sections` | Tidak | array | 1–8 item; item unik | Pilihan section yang diminta; merge response parsial, jangan kosongkan section lain. |
| `data.sections[]` | Jika array berisi | string | `measurement`, `stability`, `calibration`, `sensor`, `pressure`, `buzzer`, `time`, `mqtt`, `all` | Pilihan section yang diminta; merge response parsial, jangan kosongkan section lain. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000009",
  "name": "config.read",
  "issued_at": "2026-08-31T10:08:00.000Z",
  "expires_at": "2026-08-31T10:09:00.000Z",
  "data": {
    "sections": [
      "measurement",
      "stability",
      "calibration",
      "pressure",
      "buzzer"
    ]
  }
}
```

#### 📥 Subscribe (Response Mesin — completed)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `config.read` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `completed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.config_revision` | Ya | integer | 0 s.d. 4294967295 | Revisi konfigurasi yang dikonfirmasi perangkat; untuk optimistic concurrency. |
| `data.measurement` | Kondisional | object | lihat field turunan; total data ≤3072 byte | Section konfigurasi pengukuran; bukan object hasil pengukuran. |
| `data.stability` | Kondisional | object | lihat field turunan; total data ≤3072 byte | Section parameter window dan kriteria stabilitas yang aktif. |
| `data.calibration` | Kondisional | object | lihat field turunan; total data ≤3072 byte | Section faktor/metode/parameter kalibrasi sesuai konteks snapshot atau config. |
| `data.pressure` | Kondisional | object | lihat field turunan; total data ≤3072 byte | Section konfigurasi keselamatan tekanan absolut; write membutuhkan safety.configure. |
| `data.buzzer` | Kondisional | object | lihat field turunan; total data ≤3072 byte | Section konfigurasi buzzer yang boleh diubah melalui config; proteksi critical tetap milik firmware. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000009",
  "name": "config.read",
  "status": "completed",
  "occurred_at": "2026-08-31T10:08:00.040Z",
  "time_valid": true,
  "uptime_ms": 525040,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "config_revision": 7,
    "measurement": {
      "default_timeout_ms": 120000,
      "other_gases_percent": 0.0,
      "sample_event_interval_ms": 1000
    },
    "stability": {
      "window_samples": 10,
      "min_stable_duration_ms": 10000,
      "max_range_percent": 0.05,
      "max_stddev_percent": 0.02,
      "max_abs_slope_percent_per_s": 0.005
    },
    "calibration": {
      "factor": 1.041252,
      "method": "auto",
      "min_idle_hours": 72,
      "ambient_min_percent": 19.0,
      "ambient_max_percent": 21.5,
      "auto_timeout_ms": 120000
    },
    "pressure": {
      "warning_mbar": 1100,
      "trip_mbar": 1150,
      "clear_mbar": 1050,
      "trip_consecutive_samples": 1,
      "clear_duration_ms": 10000
    },
    "buzzer": {
      "enabled": true
    }
  },
  "error": null
}
```

#### Mapping dan tindak lanjut backend

Simpan revision dan merge config section pada device_configs. Jangan menghapus section yang tidak diminta. Simpan synced_at/hash untuk provenance; hindari menjadikan default firmware sebagai pengganti nilai yang belum diterima.

Semua response memakai receipt terdeduplikasi pada `device_messages`; perubahan lifecycle/domain dilakukan dalam transaksi sebelum broadcast. Rejection/failure lain memakai envelope error bagian 1.6 dan katalog bagian 8.4. Jangan memakai pesan UI, progres event, atau ACK broker sebagai pengganti status response.

#### Allowlist konfigurasi non-secret — 29 field

Path MQTT response diawali data dan disusun nested. Untuk config.update, changes[].path memakai path yang sama **tanpa awalan data.** Batas dan default berasal dari V2.4; angka desimal JSON memakai titik. Default bertanda TBD belum menjadi bukti tuning HIL. Nilai default adalah informasi spesifikasi, bukan data aktual perangkat.

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `data.measurement.default_timeout_ms` | Jika section dikembalikan | integer | 10.000–600.000; 120.000 | Default UI; command tetap wajib mengirim timeout. Writable melalui config.update dengan izin yang sesuai. |
| `data.measurement.other_gases_percent` | Jika section dikembalikan | number | 0,0–20,0; 0,0 | Pengurang selain O2 pada kalkulasi N2. Writable melalui config.update dengan izin yang sesuai. |
| `data.measurement.sample_event_interval_ms` | Jika section dikembalikan | integer | 1.000–10.000; 1.000 | Default event sample. Writable melalui config.update dengan izin yang sesuai. |
| `data.stability.window_samples` | Jika section dikembalikan | integer | 5–60; 10 | Jumlah sample rolling window. Writable melalui config.update dengan izin yang sesuai. |
| `data.stability.min_stable_duration_ms` | Jika section dikembalikan | integer | 5.000–120.000; 10.000 | Durasi seluruh syarat stabil harus terus terpenuhi. Writable melalui config.update dengan izin yang sesuai. |
| `data.stability.max_range_percent` | Jika section dikembalikan | number | 0,001–5,0; 0,05 TBD | Maks `max-min` O2 calibrated. Writable melalui config.update dengan izin yang sesuai. |
| `data.stability.max_stddev_percent` | Jika section dikembalikan | number | 0,001–2,0; 0,02 TBD | Maks standard deviation. Writable melalui config.update dengan izin yang sesuai. |
| `data.stability.max_abs_slope_percent_per_s` | Jika section dikembalikan | number | 0,0001–1,0; 0,005 TBD | Maks nilai absolut slope regresi linear. Writable melalui config.update dengan izin yang sesuai. |
| `data.calibration.factor` | Jika section dikembalikan | number | 0,5–1,5; 1,0 | Multiplier aktif. Hanya command calibration yang boleh mengubah. Read-only; gunakan calibration command. |
| `data.calibration.min_idle_hours` | Jika section dikembalikan | integer | 10–720; 72 | Minimum sejak measurement selesai sebelum auto. Writable melalui config.update dengan izin yang sesuai. |
| `data.calibration.ambient_min_percent` | Jika section dikembalikan | number | 15–20,95; 19,0 | Batas plausible ambient natural. Writable melalui config.update dengan izin yang sesuai. |
| `data.calibration.ambient_max_percent` | Jika section dikembalikan | number | 20,0–23,0; 21,5 | Batas plausible ambient natural. Writable melalui config.update dengan izin yang sesuai. |
| `data.calibration.auto_timeout_ms` | Jika section dikembalikan | integer | 10.000–600.000; 120.000 | Batas mencari stable raw untuk auto-calibration. Writable melalui config.update dengan izin yang sesuai. |
| `data.sensor.max_frame_age_ms` | Jika section dikembalikan | integer | 1.000–10.000; 2.500 | Frame lebih tua dianggap stale. Writable melalui config.update dengan izin yang sesuai. |
| `data.sensor.frame_timeout_ms` | Jika section dikembalikan | integer | 1.000–10.000; 2.500 | Alarm lost jika frame tidak tiba. Writable melalui config.update dengan izin yang sesuai. |
| `data.sensor.read_timeout_ms` | Jika section dikembalikan | integer | 1.000–10.000; 5.000 | Batas monotonic menunggu frame baru untuk `sensor.read`, termasuk ketika wall clock invalid. Writable melalui config.update dengan izin yang sesuai. |
| `data.pressure.warning_mbar` | Jika section dikembalikan | integer | 501–1198; **1100** | Ambang peringatan pressure absolute. Pada atau di atas nilai ini measurement baru tidak boleh dimulai. Default adalah engineering baseline, bukan nilai datasheet SST. Writable melalui config.update dengan izin yang sesuai. |
| `data.pressure.trip_mbar` | Jika section dikembalikan | integer | 502–1199; **1150** | Ambang trip pressure absolute. Pada atau di atas nilai ini valve ditutup dan fault `PRESSURE_OVER_LIMIT` dilatch. Writable melalui config.update dengan izin yang sesuai. |
| `data.pressure.clear_mbar` | Jika section dikembalikan | integer | 500–1197; **1050** | Pressure harus berada pada atau di bawah nilai ini secara kontinu sebelum fault boleh di-reset. Writable melalui config.update dengan izin yang sesuai. |
| `data.pressure.trip_consecutive_samples` | Jika section dikembalikan | integer | 1–3; **1** | Jumlah sample valid berturut-turut `>= trip_mbar` yang memicu trip. Default satu dipilih fail-safe; satu sample valid cukup menutup valve. Writable melalui config.update dengan izin yang sesuai. |
| `data.pressure.clear_duration_ms` | Jika section dikembalikan | integer | 1.000–60.000; **10.000** | Durasi pressure valid `<= clear_mbar` tanpa terputus sebelum reset diizinkan. Writable melalui config.update dengan izin yang sesuai. |
| `data.buzzer.enabled` | Jika section dikembalikan | boolean | true | Master buzzer; critical safety pattern tidak boleh dimute permanen tanpa keputusan hardware. Writable melalui config.update dengan izin yang sesuai. |
| `data.time.ntp_resync_hours` | Jika section dikembalikan | integer | 1–24; **1** | Interval sinkronisasi berkala saat online. Writable melalui config.update dengan izin yang sesuai. |
| `data.time.ntp_sync_timeout_ms` | Jika section dikembalikan | integer | 3.000–60.000; 10.000 | Batas satu percobaan sinkronisasi NTP. Writable melalui config.update dengan izin yang sesuai. |
| `data.time.ntp_max_valid_age_hours` | Jika section dikembalikan | integer | 1–168; **24** | Umur maksimum sinkronisasi sukses terakhir sebelum wall clock menjadi invalid. Writable melalui config.update dengan izin yang sesuai. |
| `data.time.ntp_urgent_cooldown_ms` | Jika section dikembalikan | integer | 10.000–600.000; **60.000** | Jarak minimum urgent sync agar command anomali tidak membuat NTP storm. Writable melalui config.update dengan izin yang sesuai. |
| `data.time.ntp_recent_sync_guard_ms` | Jika section dikembalikan | integer | 60.000–3.600.000; **300.000** | Jika sinkronisasi baru sukses dalam rentang ini, anomali command tidak memaksa sync lagi. Writable melalui config.update dengan izin yang sesuai. |
| `data.time.command_clock_skew_tolerance_ms` | Jika section dikembalikan | integer | 1.000–30.000; **5.000** | Toleransi `issued_at` sedikit di masa depan akibat perbedaan clock/network. Writable melalui config.update dengan izin yang sesuai. |
| `data.mqtt.keepalive_seconds` | Jika section dikembalikan | integer | 15–120; 30 | Keepalive protokol. Writable melalui config.update dengan izin yang sesuai. |

Contoh response V2.4 juga memuat `data.calibration.method` sebagai string `factory`/`auto`/`manual`. Ini metadata read-only hasil kalibrasi, bukan path tambahan yang boleh ditulis. Validasi lintas field termasuk `ambient_min_percent < ambient_max_percent` dan relasi tekanan; pembaruan faktor hanya lewat calibration command.

#### 📤 Publish (Request Backend — seluruh section konfigurasi)

- **Topic:** `nitropurity/{hardware_id}/command` | **QoS:** `1` | **Retained:** `false`

Contoh tambahan memakai `sections=["all"]`. Tipe setiap field mengikuti tabel request dan allowlist 29 field; nilai adalah ilustrasi konfigurasi, bukan pembacaan runtime.

```json
{
  "message_id": "10000000-0000-4000-8000-000000000109",
  "name": "config.read",
  "issued_at": "2026-08-31T10:08:00.000Z",
  "expires_at": "2026-08-31T10:09:00.000Z",
  "data": {
    "sections": [
      "all"
    ]
  }
}
```

#### 📥 Subscribe (Response Mesin — seluruh section konfigurasi)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

```json
{
  "message_id": "10000000-0000-4000-8000-000000000109",
  "name": "config.read",
  "status": "completed",
  "occurred_at": "2026-08-31T10:08:00.040Z",
  "time_valid": true,
  "uptime_ms": 525040,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "config_revision": 7,
    "measurement": {
      "default_timeout_ms": 120000,
      "other_gases_percent": 0.0,
      "sample_event_interval_ms": 1000
    },
    "stability": {
      "window_samples": 10,
      "min_stable_duration_ms": 10000,
      "max_range_percent": 0.05,
      "max_stddev_percent": 0.02,
      "max_abs_slope_percent_per_s": 0.005
    },
    "calibration": {
      "factor": 1.041252,
      "method": "auto",
      "min_idle_hours": 72,
      "ambient_min_percent": 19.0,
      "ambient_max_percent": 21.5,
      "auto_timeout_ms": 120000
    },
    "pressure": {
      "warning_mbar": 1100,
      "trip_mbar": 1150,
      "clear_mbar": 1050,
      "trip_consecutive_samples": 1,
      "clear_duration_ms": 10000
    },
    "buzzer": {
      "enabled": true
    },
    "sensor": {
      "max_frame_age_ms": 2500,
      "frame_timeout_ms": 2500,
      "read_timeout_ms": 5000
    },
    "time": {
      "ntp_resync_hours": 1,
      "ntp_sync_timeout_ms": 10000,
      "ntp_max_valid_age_hours": 24,
      "ntp_urgent_cooldown_ms": 60000,
      "ntp_recent_sync_guard_ms": 300000,
      "command_clock_skew_tolerance_ms": 5000
    },
    "mqtt": {
      "keepalive_seconds": 30
    }
  },
  "error": null
}
```

---

### 6.2 `config.update`

**Acuan:** V2.4 §11.10. **Permission backend:** `config.update; tambahan safety.configure untuk pressure.*`.

**Kegunaan:** Mengubah konfigurasi non-secret secara atomik dengan pemeriksaan revisi.

**Validasi dan perilaku:** expected_revision harus cocok, changes 1–20 path unik dalam allowlist. Validasi tipe value per path, bukan sekadar schema {}. calibration.factor dan profil Wi-Fi dilarang di sini. Semua perubahan diterapkan bersama atau ditolak. Relasi tekanan 500 ≤ clear < warning < trip < 1200; perlu idle, valve tertutup, tidak ada pressure latch, serta pembacaan fresh di bawah warning baru.

#### 📤 Publish (Request Backend)

- **Topic:** `nitropurity/{hardware_id}/command` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `config.update` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `issued_at` | Ya | string | UTC ISO 8601; milidetik; Z | Waktu penerbitan backend dalam UTC; simpan bersama payload immutable. |
| `expires_at` | Ya | string | UTC ISO 8601; milidetik; Z | Akhir masa penerimaan command; bukan timeout operasi setelah accepted. |
| `data` | Ya | object | ≤3072 byte; total payload ≤4096 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.expected_revision` | Ya | integer | 0 s.d. 4294967295 | Revisi yang dibaca pengguna sebelum perubahan; cegah lost update. |
| `data.changes` | Ya | array | 1–20 item | Daftar perubahan atomik; validasi tiap path, tipe, range, serta relasi. |
| `data.changes[]` | Jika array berisi | object | lihat field turunan; total data ≤3072 byte | Daftar perubahan atomik; validasi tiap path, tipe, range, serta relasi. |
| `data.changes[].path` | Ya | string | 1–47 karakter | Key konfigurasi yang diizinkan; bukan path JSON bebas. |
| `data.changes[].value` | Ya | sesuai path konfigurasi | sesuai tipe JSON | Nilai sesuai allowlist path di tabel konfigurasi; {} pada schema bukan izin tipe bebas. |
| `data.reason` | Ya | string | 1–79 karakter | Alasan tindakan/kejadian; simpan untuk audit tanpa secret. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000010",
  "name": "config.update",
  "issued_at": "2026-08-31T10:09:00.000Z",
  "expires_at": "2026-08-31T10:10:00.000Z",
  "data": {
    "expected_revision": 7,
    "changes": [
      {
        "path": "stability.window_samples",
        "value": 12
      },
      {
        "path": "stability.max_range_percent",
        "value": 0.04
      }
    ],
    "reason": "hasil_uji_luminox_batch_03"
  }
}
```

#### 📥 Subscribe (Response Mesin — completed)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `config.update` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `completed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.previous_revision` | Ya | integer | 0 s.d. 4294967295 | Revisi sebelum perubahan/staging. |
| `data.config_revision` | Ya | integer | 0 s.d. 4294967295 | Revisi konfigurasi yang dikonfirmasi perangkat; untuk optimistic concurrency. |
| `data.applied_paths` | Ya | array | 0–20 item | Path yang dikonfirmasi diterapkan; cocokkan dengan permintaan. |
| `data.applied_paths[]` | Jika array berisi | string | 0–47 karakter | Path yang dikonfirmasi diterapkan; cocokkan dengan permintaan. |
| `data.persisted_to_nvs` | Ya | boolean | sesuai tipe JSON | Perangkat mengonfirmasi persistensi; backend tidak menulis NVS langsung. |
| `data.restart_required` | Ya | boolean | sesuai tipe JSON | Indikasi kebutuhan restart setelah perubahan. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000010",
  "name": "config.update",
  "status": "completed",
  "occurred_at": "2026-08-31T10:09:00.080Z",
  "time_valid": true,
  "uptime_ms": 585080,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "previous_revision": 7,
    "config_revision": 8,
    "applied_paths": [
      "stability.window_samples",
      "stability.max_range_percent"
    ],
    "persisted_to_nvs": true,
    "restart_required": false
  },
  "error": null
}
```

#### 📤 Publish (Request Backend — varian 2)

- **Topic:** `nitropurity/{hardware_id}/command` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `config.update` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `issued_at` | Ya | string | UTC ISO 8601; milidetik; Z | Waktu penerbitan backend dalam UTC; simpan bersama payload immutable. |
| `expires_at` | Ya | string | UTC ISO 8601; milidetik; Z | Akhir masa penerimaan command; bukan timeout operasi setelah accepted. |
| `data` | Ya | object | ≤3072 byte; total payload ≤4096 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.expected_revision` | Ya | integer | 0 s.d. 4294967295 | Revisi yang dibaca pengguna sebelum perubahan; cegah lost update. |
| `data.changes` | Ya | array | 1–20 item | Daftar perubahan atomik; validasi tiap path, tipe, range, serta relasi. |
| `data.changes[]` | Jika array berisi | object | lihat field turunan; total data ≤3072 byte | Daftar perubahan atomik; validasi tiap path, tipe, range, serta relasi. |
| `data.changes[].path` | Ya | string | 1–47 karakter | Key konfigurasi yang diizinkan; bukan path JSON bebas. |
| `data.changes[].value` | Ya | sesuai path konfigurasi | sesuai tipe JSON | Nilai sesuai allowlist path di tabel konfigurasi; {} pada schema bukan izin tipe bebas. |
| `data.reason` | Ya | string | 1–79 karakter | Alasan tindakan/kejadian; simpan untuk audit tanpa secret. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000020",
  "name": "config.update",
  "issued_at": "2026-08-31T10:09:30.000Z",
  "expires_at": "2026-08-31T10:10:30.000Z",
  "data": {
    "expected_revision": 8,
    "changes": [
      {
        "path": "pressure.warning_mbar",
        "value": 1100
      },
      {
        "path": "pressure.trip_mbar",
        "value": 1150
      },
      {
        "path": "pressure.clear_mbar",
        "value": 1050
      },
      {
        "path": "pressure.trip_consecutive_samples",
        "value": 1
      },
      {
        "path": "pressure.clear_duration_ms",
        "value": 10000
      }
    ],
    "reason": "baseline_pressure_v1_disetujui_untuk_HIL"
  }
}
```

#### 📥 Subscribe (Response Mesin — completed)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `config.update` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `completed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.previous_revision` | Ya | integer | 0 s.d. 4294967295 | Revisi sebelum perubahan/staging. |
| `data.config_revision` | Ya | integer | 0 s.d. 4294967295 | Revisi konfigurasi yang dikonfirmasi perangkat; untuk optimistic concurrency. |
| `data.applied_paths` | Ya | array | 0–20 item | Path yang dikonfirmasi diterapkan; cocokkan dengan permintaan. |
| `data.applied_paths[]` | Jika array berisi | string | 0–47 karakter | Path yang dikonfirmasi diterapkan; cocokkan dengan permintaan. |
| `data.persisted_to_nvs` | Ya | boolean | sesuai tipe JSON | Perangkat mengonfirmasi persistensi; backend tidak menulis NVS langsung. |
| `data.restart_required` | Ya | boolean | sesuai tipe JSON | Indikasi kebutuhan restart setelah perubahan. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000020",
  "name": "config.update",
  "status": "completed",
  "occurred_at": "2026-08-31T10:09:30.080Z",
  "time_valid": true,
  "uptime_ms": 615080,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "previous_revision": 8,
    "config_revision": 9,
    "applied_paths": [
      "pressure.warning_mbar",
      "pressure.trip_mbar",
      "pressure.clear_mbar",
      "pressure.trip_consecutive_samples",
      "pressure.clear_duration_ms"
    ],
    "persisted_to_nvs": true,
    "restart_required": false
  },
  "error": null
}
```

#### 📥 Subscribe (Response Mesin — rejected — COMMAND_ISSUED_IN_FUTURE)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `config.update` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `rejected` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `error.details.issued_at` | Untuk kode error ini | string | bagian error.details ≤512 byte | Waktu penerbitan backend dalam UTC; simpan bersama payload immutable. |
| `error.details.device_now` | Untuk kode error ini | string | bagian error.details ≤512 byte | Waktu perangkat saat evaluasi penolakan clock; bandingkan untuk diagnosis, bukan mengganti waktu server. |
| `error.details.clock_skew_tolerance_ms` | Untuk kode error ini | integer | bagian error.details ≤512 byte | Toleransi issued_at di masa depan yang dipakai perangkat. |
| `error.details.urgent_ntp_sync_requested` | Untuk kode error ini | boolean | bagian error.details ≤512 byte | Perangkat meminta sinkronisasi waktu segera; bukan bukti waktu sudah pulih. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000022",
  "name": "config.update",
  "status": "rejected",
  "occurred_at": "2026-08-31T10:20:00.000Z",
  "time_valid": true,
  "uptime_ms": 1248000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {},
  "error": {
    "code": "COMMAND_ISSUED_IN_FUTURE",
    "message": "issued_at melewati toleransi clock device.",
    "details": {
      "issued_at": "2026-08-31T10:21:00.000Z",
      "device_now": "2026-08-31T10:20:00.000Z",
      "clock_skew_tolerance_ms": 5000,
      "urgent_ntp_sync_requested": true
    },
    "retryable": true
  }
}
```

#### Mapping dan tindak lanjut backend

Simpan requested changes dan actor, lalu konfirmasi applied_paths/config_revision/persisted_to_nvs. Update mirror berdasarkan hasil dan request yang cocok atau baca ulang config; jangan menandai desired config sebagai aktual sebelum sukses. Konflik revisi meminta pembacaan ulang, bukan overwrite otomatis.

Semua response memakai receipt terdeduplikasi pada `device_messages`; perubahan lifecycle/domain dilakukan dalam transaksi sebelum broadcast. Rejection/failure lain memakai envelope error bagian 1.6 dan katalog bagian 8.4. Jangan memakai pesan UI, progres event, atau ACK broker sebagai pengganti status response.

---

### 6.3 `wifi.config.read`

**Acuan:** V2.4 §11.11. **Permission backend:** `wifi.view_secret`.

**Kegunaan:** Membaca tiga profil Wi-Fi termasuk credential melalui akses berizin.

**Validasi dan perilaku:** include_passwords wajib true pada kontrak ini. Profil factory tetap immutable. Endpoint ini mempunyai audit akses secret; jangan broadcast response plaintext ke channel dashboard umum atau menyimpan password di raw log.

#### 📤 Publish (Request Backend)

- **Topic:** `nitropurity/{hardware_id}/command` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `wifi.config.read` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `issued_at` | Ya | string | UTC ISO 8601; milidetik; Z | Waktu penerbitan backend dalam UTC; simpan bersama payload immutable. |
| `expires_at` | Ya | string | UTC ISO 8601; milidetik; Z | Akhir masa penerimaan command; bukan timeout operasi setelah accepted. |
| `data` | Ya | object | ≤3072 byte; total payload ≤4096 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.include_passwords` | Ya | boolean | harus `true` | Kontrak V1 meminta password secara eksplisit; permission dan audit secret wajib. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000011",
  "name": "wifi.config.read",
  "issued_at": "2026-08-31T10:10:00.000Z",
  "expires_at": "2026-08-31T10:11:00.000Z",
  "data": {
    "include_passwords": true
  }
}
```

#### 📥 Subscribe (Response Mesin — completed)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `wifi.config.read` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `completed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.wifi_revision` | Ya | integer | 0 s.d. 4294967295 | Revisi profil Wi-Fi yang dikonfirmasi. |
| `data.active_slot` | Ya | string | `primary`, `backup`, `factory`, `none` | Slot aktif saat laporan; bukan selalu slot yang sedang diubah. |
| `data.profiles` | Ya | array | 3–3 item | Tiga profil Wi-Fi; simpan credential terenkripsi pada store khusus. |
| `data.profiles[]` | Jika array berisi | object | lihat field turunan; total data ≤3072 byte | Tiga profil Wi-Fi; simpan credential terenkripsi pada store khusus. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000011",
  "name": "wifi.config.read",
  "status": "completed",
  "occurred_at": "2026-08-31T10:10:00.040Z",
  "time_valid": true,
  "uptime_ms": 645040,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "wifi_revision": 3,
    "active_slot": "primary",
    "profiles": [
      {
        "slot": "primary",
        "enabled": true,
        "ssid": "Contoh-primary",
        "password": "ContohSaja123",
        "priority": 1,
        "immutable": false
      },
      {
        "slot": "backup",
        "enabled": true,
        "ssid": "Contoh-backup",
        "password": "ContohSaja123",
        "priority": 2,
        "immutable": false
      },
      {
        "slot": "factory",
        "enabled": true,
        "ssid": "Contoh-factory",
        "password": "ContohSaja123",
        "priority": 3,
        "immutable": true
      }
    ]
  },
  "error": null
}
```

#### Mapping dan tindak lanjut backend

Parse di memori, simpan SSID/password encrypted pada device_wifi_profiles, revision/active_slot pada projection terkait, dan catat wifi_secret_access_audits. Receipt/audit/realtime memakai redaction. Authorized response hanya dikirim ke actor berhak sesuai flow backend.

Semua response memakai receipt terdeduplikasi pada `device_messages`; perubahan lifecycle/domain dilakukan dalam transaksi sebelum broadcast. Rejection/failure lain memakai envelope error bagian 1.6 dan katalog bagian 8.4. Jangan memakai pesan UI, progres event, atau ACK broker sebagai pengganti status response.

#### Struktur setiap profil Wi-Fi

Response memuat tepat tiga profil. Field ini mengikuti V2.4 §11.11/11.18; schema item object saja tidak cukup untuk memvalidasi kontrak.

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `data.profiles[].slot` | Ya | string | primary / backup / factory | Slot primary/backup/factory; factory hanya baca. |
| `data.profiles[].enabled` | Ya | boolean | true / false | Status aktivasi profil; bukan bukti profil saat ini terhubung. |
| `data.profiles[].ssid` | Ya | string | maks. 32 karakter | Nama jaringan; perlakukan sebagai informasi sensitif di log umum. |
| `data.profiles[].password` | Ya | string | maks. 64 karakter | Credential Wi-Fi; contoh dummy, jangan log atau broadcast plaintext. |
| `data.profiles[].priority` | Ya | integer | 1 / 2 / 3 | Urutan prioritas profil: primary 1, backup 2, factory 3. |
| `data.profiles[].immutable` | Ya | boolean | factory=true | true untuk factory; backend dilarang menyediakan perubahan factory. |

---

### 6.4 `wifi.config.update`

**Acuan:** V2.4 §11.12. **Permission backend:** `wifi.update`.

**Kegunaan:** Stage profil primary/backup, verifikasi koneksi, lalu commit atau rollback.

**Validasi dan perilaku:** expected_revision wajib. slot hanya primary/backup; factory dilarang. enabled=true memerlukan SSID dan password; false melarang field credential. Kedua slot primary/backup tidak boleh sama-sama disabled. Masa koneksi putus selama verifikasi tidak otomatis dianggap gagal sebelum hasil/timeout operasi.

#### 📤 Publish (Request Backend)

- **Topic:** `nitropurity/{hardware_id}/command` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `wifi.config.update` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `issued_at` | Ya | string | UTC ISO 8601; milidetik; Z | Waktu penerbitan backend dalam UTC; simpan bersama payload immutable. |
| `expires_at` | Ya | string | UTC ISO 8601; milidetik; Z | Akhir masa penerimaan command; bukan timeout operasi setelah accepted. |
| `data` | Ya | object | ≤3072 byte; total payload ≤4096 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.expected_revision` | Ya | integer | 0 s.d. 4294967295 | Revisi yang dibaca pengguna sebelum perubahan; cegah lost update. |
| `data.slot` | Ya | string | `primary`, `backup` | Slot primary/backup/factory; factory hanya baca. |
| `data.enabled` | Ya | boolean | sesuai tipe JSON | Status aktivasi profil; bukan bukti profil saat ini terhubung. |
| `data.ssid` | Jika enabled=true | string | 1–32 karakter | Nama jaringan; perlakukan sebagai informasi sensitif di log umum. |
| `data.password` | Jika enabled=true | string | 8–64 karakter | Credential Wi-Fi; contoh dummy, jangan log atau broadcast plaintext. |
| `data.verify_timeout_ms` | Ya | integer | 10000 s.d. 120000 | Batas percobaan verifikasi profil sebelum commit/rollback. |
| `data.reason` | Ya | string | 1–79 karakter | Alasan tindakan/kejadian; simpan untuk audit tanpa secret. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000012",
  "name": "wifi.config.update",
  "issued_at": "2026-08-31T10:11:00.000Z",
  "expires_at": "2026-08-31T10:12:00.000Z",
  "data": {
    "expected_revision": 3,
    "slot": "backup",
    "enabled": true,
    "ssid": "Outlet-Backup-New",
    "password": "backup-password-new",
    "verify_timeout_ms": 45000,
    "reason": "router_outlet_diganti"
  }
}
```

#### 📥 Subscribe (Response Mesin — accepted)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `wifi.config.update` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `accepted` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.slot` | Ya | string | `primary`, `backup` | Slot primary/backup/factory; factory hanya baca. |
| `data.phase` | Ya | string | 0–31 karakter | Tahap staging yang dilaporkan, belum berarti commit sukses. |
| `data.previous_revision` | Ya | integer | 0 s.d. 4294967295 | Revisi sebelum perubahan/staging. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000012",
  "name": "wifi.config.update",
  "status": "accepted",
  "occurred_at": "2026-08-31T10:11:00.050Z",
  "time_valid": true,
  "uptime_ms": 705050,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "slot": "backup",
    "phase": "staged",
    "previous_revision": 3
  },
  "error": null
}
```

#### 📥 Subscribe (Response Mesin — completed)

- **Topic:** `nitropurity/{hardware_id}/response` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID command; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `wifi.config.update` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `status` | Ya | string | harus `completed` | Tahap lifecycle response; tidak memuat status transport seperti published. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `error` | Ya | object / null | lihat error umum; details ≤512 byte | Null untuk accepted/completed; objek error wajib untuk rejected/failed. |
| `data.slot` | Ya | string | `primary`, `backup` | Slot primary/backup/factory; factory hanya baca. |
| `data.verified` | Ya | boolean | sesuai tipe JSON | Hasil verifikasi koneksi profil oleh perangkat. |
| `data.committed` | Ya | boolean | sesuai tipe JSON | Profil berhasil menjadi konfigurasi persisten. |
| `data.wifi_revision` | Ya | integer | 0 s.d. 4294967295 | Revisi profil Wi-Fi yang dikonfirmasi. |
| `data.active_slot` | Ya | string | `primary`, `backup`, `factory`, `none` | Slot aktif saat laporan; bukan selalu slot yang sedang diubah. |

```json
{
  "message_id": "10000000-0000-4000-8000-000000000012",
  "name": "wifi.config.update",
  "status": "completed",
  "occurred_at": "2026-08-31T10:11:04.200Z",
  "time_valid": true,
  "uptime_ms": 709200,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {
    "slot": "backup",
    "verified": true,
    "committed": true,
    "wifi_revision": 4,
    "active_slot": "primary"
  },
  "error": null
}
```

#### Mapping dan tindak lanjut backend

Simpan desired profile dengan proteksi secret dan lifecycle command. accepted phase staged bukan commit. completed verified/committed memperbarui mirror dan revision. failed mempertahankan profil sebelumnya, menyimpan diagnosis rollback, dan tidak memulai ulang tindakan fisik otomatis.

Semua response memakai receipt terdeduplikasi pada `device_messages`; perubahan lifecycle/domain dilakukan dalam transaksi sebelum broadcast. Rejection/failure lain memakai envelope error bagian 1.6 dan katalog bagian 8.4. Jangan memakai pesan UI, progres event, atau ACK broker sebagai pengganti status response.

---

## 7. Sub-Kategori 6: Unsolicited Events

**Acuan:** V2.4 §10, §12, §13 dan §27. Event tidak memerlukan command baru untuk setiap publikasinya, tetapi sample/progress tetap terikat operasi yang diminta. Tidak ada publish aplikasi periodik saat idle. Seluruh jenis event V1 dicantumkan di bawah.

| No. | Event | QoS | Retained | Korelasi utama |
|---|---|---|---|---|
| 1 | device.connection | 1 | true | device + boot_id + sequence/connection_seq |
| 2 | device.booted | 1 | false | device + boot_id + sequence/connection_seq |
| 3 | wifi.connected | 1 | false | device + boot_id + sequence/connection_seq |
| 4 | wifi.disconnected | 1 | false | device + boot_id + sequence/connection_seq |
| 5 | mqtt.connected | 1 | false | device + boot_id + sequence/connection_seq |
| 6 | mqtt.disconnected | 1 | false | device + boot_id + sequence/connection_seq |
| 7 | fsm.changed | 1 | false | device + boot_id + sequence/connection_seq |
| 8 | measurement.sample | 0 | false | measurement_id |
| 9 | sensor.stream.sample | 0 | false | stream_id |
| 10 | sensor.connection_lost | 1 | false | device + boot_id + sequence/connection_seq |
| 11 | sensor.connection_restored | 1 | false | device + boot_id + sequence/connection_seq |
| 12 | sensor.error | 1 | false | device + boot_id + sequence/connection_seq |
| 13 | alarm.raised | 1 | false | alarm_id |
| 14 | alarm.cleared | 1 | false | alarm_id |
| 15 | firmware.update.progress | 0 | false | command_id + firmware_id |
| 16 | firmware.update.downloaded | 1 | false | command_id + firmware_id |

### 7.1 `device.connection`

#### 📥 Subscribe (Event Mesin)

- **Topic:** `nitropurity/{hardware_id}/event` | **QoS:** `1` | **Retained:** `true`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID event; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `device.connection` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `sequence` | Ya | integer | 0–4294967295; event normal mulai 1 | Urutan event per boot; retry mempertahankan nilai. LWT khusus 0. |
| `connection_seq` | Ya | integer | 0–4294967295; per boot | Nomor percobaan CONNECT pada boot; melindungi projection dari LWT lama. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.status` | Ya | string | `online`, `offline` | Keadaan koneksi aplikasi; online setelah subscribe command sukses, offline dari graceful disconnect atau LWT. |
| `data.reason` | Ya | string | 1–39 karakter | Alasan tindakan/kejadian; simpan untuk audit tanpa secret. |

**Contoh 1 — online:**

```json
{
  "message_id": "20000000-0000-4000-8000-000000000001",
  "name": "device.connection",
  "occurred_at": "2026-08-31T11:00:00.000Z",
  "time_valid": true,
  "uptime_ms": 5000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 3,
  "connection_seq": 1,
  "data": {
    "status": "online",
    "reason": "mqtt_connected"
  }
}
```

**Contoh 2 — LWT offline:**

```json
{
  "message_id": "20000000-0000-4000-8000-000000000002",
  "name": "device.connection",
  "occurred_at": null,
  "time_valid": false,
  "uptime_ms": 4800,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 0,
  "connection_seq": 1,
  "data": {
    "status": "offline",
    "reason": "mqtt_lwt"
  }
}
```

#### Mapping dan tindak lanjut backend

Update connectivity projection hanya bila boot/koneksi relevan. online berarti subscribe command selesai. LWT sequence=0, occurred_at=null, time_valid=false; uptime adalah saat LWT didaftarkan, bukan waktu putus. Graceful offline memakai sequence event normal. LWT lama tidak menimpa online koneksi baru; simpan received_at sebagai waktu observasi broker/backend, bukan waktu kejadian perangkat.

Simpan receipt terdeduplikasi sebelum side effect. Waktu server received_at tetap disimpan terpisah. Untuk event boot lama, lindungi projection terkini tanpa menghapus histori domain yang masih relevan.

---

### 7.2 `device.booted`

#### 📥 Subscribe (Event Mesin)

- **Topic:** `nitropurity/{hardware_id}/event` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID event; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `device.booted` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `sequence` | Ya | integer | 0–4294967295; event normal mulai 1 | Urutan event per boot; retry mempertahankan nilai. LWT khusus 0. |
| `connection_seq` | Ya | integer | 0–4294967295; per boot | Nomor percobaan CONNECT pada boot; melindungi projection dari LWT lama. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.reset_reason` | Ya | string | 1–31 karakter | Penyebab boot/reset yang dilaporkan. |
| `data.firmware_version` | Ya | string | 1–23 karakter | Versi firmware yang dilaporkan perangkat. |
| `data.previous_firmware_version` | Ya | string / null | 1–23 karakter; JSON null | Versi sebelum boot; dapat null sesuai kontrak. |
| `data.self_test_passed` | Ya | boolean | sesuai tipe JSON | Hasil self-test perangkat; bukan bukti sukses deployment tanpa terminal response. |
| `data.pending_ota_command_id` | Ya | string / null | UUID v4 lowercase; 36 karakter; JSON null | Korelasi OTA yang dipulihkan setelah boot, atau null. |

**Contoh 1:**

```json
{
  "message_id": "20000000-0000-4000-8000-000000000003",
  "name": "device.booted",
  "occurred_at": "2026-08-31T11:00:01.000Z",
  "time_valid": true,
  "uptime_ms": 6000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 4,
  "connection_seq": 1,
  "data": {
    "reset_reason": "power_on",
    "firmware_version": "1.0.0",
    "previous_firmware_version": null,
    "self_test_passed": true,
    "pending_ota_command_id": null
  }
}
```

#### Mapping dan tindak lanjut backend

Simpan histori boot/reset dan versi terlapor. Event dibuat sekali per boot fisik; retry mempertahankan identitas/sequence/connection_seq. Terminal recovery yang dipersist harus mendapat PUBACK sebelum boot event. Boot event atau self_test_passed saja tidak membuat firmware_deployments sukses. UUID boot tidak boleh dibandingkan secara leksikografis atau dipilih semata-mata karena pesan terakhir diterima.

Simpan receipt terdeduplikasi sebelum side effect. Waktu server received_at tetap disimpan terpisah. Untuk event boot lama, lindungi projection terkini tanpa menghapus histori domain yang masih relevan.

---

### 7.3 `wifi.connected`

#### 📥 Subscribe (Event Mesin)

- **Topic:** `nitropurity/{hardware_id}/event` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID event; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `wifi.connected` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `sequence` | Ya | integer | 0–4294967295; event normal mulai 1 | Urutan event per boot; retry mempertahankan nilai. LWT khusus 0. |
| `connection_seq` | Ya | integer | 0–4294967295; per boot | Nomor percobaan CONNECT pada boot; melindungi projection dari LWT lama. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.slot` | Ya | string | `primary`, `backup`, `factory` | Slot primary/backup/factory; factory hanya baca. |
| `data.ssid` | Jika enabled=true | string | 1–32 karakter | Nama jaringan; perlakukan sebagai informasi sensitif di log umum. |
| `data.rssi_dbm` | Ya | integer | -127 s.d. 0 | Kekuatan sinyal Wi-Fi dalam dBm. |
| `data.ip_address` | Ya | string | 0–15 karakter | Alamat IPv4 diagnostik perangkat, bukan endpoint API publik. |

**Contoh 1:**

```json
{
  "message_id": "20000000-0000-4000-8000-000000000004",
  "name": "wifi.connected",
  "occurred_at": "2026-08-31T10:59:58.000Z",
  "time_valid": true,
  "uptime_ms": 3000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 1,
  "connection_seq": 1,
  "data": {
    "slot": "primary",
    "ssid": "Nitromax-Office",
    "rssi_dbm": -58,
    "ip_address": "192.168.1.70"
  }
}
```

#### Mapping dan tindak lanjut backend

Simpan histori Wi-Fi dan perbarui projection slot/SSID/RSSI hanya untuk boot aktif dengan urutan relevan. Wi-Fi tersambung belum berarti broker terhubung atau command subscription siap; jangan menetapkan online dari event ini saja.

Simpan receipt terdeduplikasi sebelum side effect. Waktu server received_at tetap disimpan terpisah. Untuk event boot lama, lindungi projection terkini tanpa menghapus histori domain yang masih relevan.

---

### 7.4 `wifi.disconnected`

#### 📥 Subscribe (Event Mesin)

- **Topic:** `nitropurity/{hardware_id}/event` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID event; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `wifi.disconnected` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `sequence` | Ya | integer | 0–4294967295; event normal mulai 1 | Urutan event per boot; retry mempertahankan nilai. LWT khusus 0. |
| `connection_seq` | Ya | integer | 0–4294967295; per boot | Nomor percobaan CONNECT pada boot; melindungi projection dari LWT lama. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.slot` | Ya | string | `primary`, `backup`, `factory`, `none` | Slot primary/backup/factory; factory hanya baca. |
| `data.reason` | Ya | string | 1–39 karakter | Alasan tindakan/kejadian; simpan untuk audit tanpa secret. |
| `data.retry_in_ms` | Ya | integer | 0 s.d. 4294967295 | Jeda retry koneksi perangkat; tidak memicu retry command backend. |

**Contoh 1:**

```json
{
  "message_id": "20000000-0000-4000-8000-000000000005",
  "name": "wifi.disconnected",
  "occurred_at": "2026-08-31T11:40:00.000Z",
  "time_valid": true,
  "uptime_ms": 2407000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 34,
  "connection_seq": 1,
  "data": {
    "slot": "primary",
    "reason": "beacon_timeout",
    "retry_in_ms": 1000
  }
}
```

#### Mapping dan tindak lanjut backend

Simpan reason/retry_in_ms untuk diagnosis. Event tertunda tidak boleh menimpa koneksi yang lebih baru. retry_in_ms adalah rencana perangkat, bukan permintaan backend mengulang command.

Simpan receipt terdeduplikasi sebelum side effect. Waktu server received_at tetap disimpan terpisah. Untuk event boot lama, lindungi projection terkini tanpa menghapus histori domain yang masih relevan.

---

### 7.5 `mqtt.connected`

#### 📥 Subscribe (Event Mesin)

- **Topic:** `nitropurity/{hardware_id}/event` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID event; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `mqtt.connected` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `sequence` | Ya | integer | 0–4294967295; event normal mulai 1 | Urutan event per boot; retry mempertahankan nilai. LWT khusus 0. |
| `connection_seq` | Ya | integer | 0–4294967295; per boot | Nomor percobaan CONNECT pada boot; melindungi projection dari LWT lama. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.session_present` | Ya | boolean | sesuai tipe JSON | Informasi sesi broker pada koneksi MQTT. |
| `data.active_wifi_slot` | Ya | string | `primary`, `backup`, `factory` | Slot jaringan yang dipakai koneksi MQTT. |

**Contoh 1:**

```json
{
  "message_id": "20000000-0000-4000-8000-000000000006",
  "name": "mqtt.connected",
  "occurred_at": "2026-08-31T10:59:59.000Z",
  "time_valid": true,
  "uptime_ms": 4000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 2,
  "connection_seq": 1,
  "data": {
    "session_present": false,
    "active_wifi_slot": "primary"
  }
}
```

#### Mapping dan tindak lanjut backend

Simpan session_present dan active_wifi_slot sebagai histori broker. Kesiapan menerima command tetap mengikuti device.connection online setelah subscribe; MQTT connect saja belum cukup.

Simpan receipt terdeduplikasi sebelum side effect. Waktu server received_at tetap disimpan terpisah. Untuk event boot lama, lindungi projection terkini tanpa menghapus histori domain yang masih relevan.

---

### 7.6 `mqtt.disconnected`

#### 📥 Subscribe (Event Mesin)

- **Topic:** `nitropurity/{hardware_id}/event` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID event; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `mqtt.disconnected` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `sequence` | Ya | integer | 0–4294967295; event normal mulai 1 | Urutan event per boot; retry mempertahankan nilai. LWT khusus 0. |
| `connection_seq` | Ya | integer | 0–4294967295; per boot | Nomor percobaan CONNECT pada boot; melindungi projection dari LWT lama. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.reason` | Ya | string | 1–39 karakter | Alasan tindakan/kejadian; simpan untuk audit tanpa secret. |
| `data.offline_duration_ms` | Ya | integer | 0 s.d. 4294967295 | Durasi putus yang diketahui perangkat; laporan dapat tiba setelah reconnect. |

**Contoh 1:**

```json
{
  "message_id": "20000000-0000-4000-8000-000000000007",
  "name": "mqtt.disconnected",
  "occurred_at": "2026-08-31T11:40:01.000Z",
  "time_valid": true,
  "uptime_ms": 2408000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 35,
  "connection_seq": 1,
  "data": {
    "reason": "tcp_connection_lost",
    "offline_duration_ms": 4200
  }
}
```

#### Mapping dan tindak lanjut backend

Dapat baru terkirim setelah reconnect dengan waktu kejadian dan connection_seq koneksi lama; dapat hilang. Simpan untuk histori, jangan mematikan projection online baru hanya karena pesan ini tiba belakangan.

Simpan receipt terdeduplikasi sebelum side effect. Waktu server received_at tetap disimpan terpisah. Untuk event boot lama, lindungi projection terkini tanpa menghapus histori domain yang masih relevan.

---

### 7.7 `fsm.changed`

#### 📥 Subscribe (Event Mesin)

- **Topic:** `nitropurity/{hardware_id}/event` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID event; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `fsm.changed` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `sequence` | Ya | integer | 0–4294967295; event normal mulai 1 | Urutan event per boot; retry mempertahankan nilai. LWT khusus 0. |
| `connection_seq` | Ya | integer | 0–4294967295; per boot | Nomor percobaan CONNECT pada boot; melindungi projection dari LWT lama. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.from` | Ya | string | 1–39 karakter | State FSM sebelum transisi. |
| `data.to` | Ya | string | 1–39 karakter | State FSM sesudah transisi. |
| `data.reason` | Ya | string | 1–63 karakter | Alasan tindakan/kejadian; simpan untuk audit tanpa secret. |
| `data.command_id` | Ya | string / null | UUID v4 lowercase; 36 karakter; JSON null | ID command terkait; event hanya memberikan korelasi, bukan lifecycle terminal. |

**Contoh 1:**

```json
{
  "message_id": "20000000-0000-4000-8000-000000000008",
  "name": "fsm.changed",
  "occurred_at": "2026-08-31T11:15:00.010Z",
  "time_valid": true,
  "uptime_ms": 908010,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 7,
  "connection_seq": 1,
  "data": {
    "from": "idle",
    "to": "measurement_precheck",
    "reason": "command_accepted",
    "command_id": "10000000-0000-4000-8000-000000000004"
  }
}
```

#### Mapping dan tindak lanjut backend

Simpan transisi dan command_id nullable. Update projection FSM hanya dari boot aktif/urutan relevan. FSM bukan sumber completed/failed command; jangan membuat terminal dari transisi idle/error.

Simpan receipt terdeduplikasi sebelum side effect. Waktu server received_at tetap disimpan terpisah. Untuk event boot lama, lindungi projection terkini tanpa menghapus histori domain yang masih relevan.

---

### 7.8 `measurement.sample`

#### 📥 Subscribe (Event Mesin)

- **Topic:** `nitropurity/{hardware_id}/event` | **QoS:** `0` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID event; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `measurement.sample` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `sequence` | Ya | integer | 0–4294967295; event normal mulai 1 | Urutan event per boot; retry mempertahankan nilai. LWT khusus 0. |
| `connection_seq` | Ya | integer | 0–4294967295; per boot | Nomor percobaan CONNECT pada boot; melindungi projection dari LWT lama. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.measurement_id` | Ya | string | UUID v4 lowercase; 36 karakter | Sama dengan message_id measurement.start; FK ke command pemulai dan measurement. |
| `data.sample_index` | Ya | integer | 0 s.d. 65535 | Urutan sample dalam operasi; QoS 0 dapat menimbulkan celah. |
| `data.oxygen_raw_percent` | Ya | number | finite; bukan NaN/Infinity | Konsentrasi O2 mentah (%); pertahankan nilai asli untuk audit/kalibrasi. |
| `data.oxygen_calibrated_percent` | Ya | number | finite; bukan NaN/Infinity | O2 sesudah multiplier kalibrasi (%). |
| `data.pp_o2_mbar` | Ya | number | finite; bukan NaN/Infinity | Tekanan parsial O2 dalam mbar; berbeda dari tekanan total chamber. |
| `data.pressure_mbar` | Ya | number | finite; bukan NaN/Infinity | Tekanan total absolut chamber, mbar absolute; label dashboard Tekanan chamber. |
| `data.temperature_celsius` | Ya | number | finite; bukan NaN/Infinity | Suhu pembacaan sensor, °C. |
| `data.stable_now` | Ya | boolean | sesuai tipe JSON | Indikasi sample/window saat itu; bukan hasil measurement final. |

**Contoh 1:**

```json
{
  "message_id": "20000000-0000-4000-8000-000000000010",
  "name": "measurement.sample",
  "occurred_at": "2026-08-31T11:15:12.100Z",
  "time_valid": true,
  "uptime_ms": 920100,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 9,
  "connection_seq": 1,
  "data": {
    "measurement_id": "10000000-0000-4000-8000-000000000004",
    "sample_index": 12,
    "oxygen_raw_percent": 1.42,
    "oxygen_calibrated_percent": 1.48,
    "pp_o2_mbar": 14.1,
    "pressure_mbar": 969.0,
    "temperature_celsius": 29.6,
    "stable_now": false
  }
}
```

#### Mapping dan tindak lanjut backend

Korelasikan measurement_id dengan command pemulai. Update tampilan proses; measurement_samples opsional dengan retensi pendek dan unique measurement_id+sample_index. QoS 0 dapat hilang dan stable_now bukan hasil final. Jangan menulis latest POS dari sample.

Simpan receipt terdeduplikasi sebelum side effect. Waktu server received_at tetap disimpan terpisah. Untuk event boot lama, lindungi projection terkini tanpa menghapus histori domain yang masih relevan.

---

### 7.9 `sensor.stream.sample`

#### 📥 Subscribe (Event Mesin)

- **Topic:** `nitropurity/{hardware_id}/event` | **QoS:** `0` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID event; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `sensor.stream.sample` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `sequence` | Ya | integer | 0–4294967295; event normal mulai 1 | Urutan event per boot; retry mempertahankan nilai. LWT khusus 0. |
| `connection_seq` | Ya | integer | 0–4294967295; per boot | Nomor percobaan CONNECT pada boot; melindungi projection dari LWT lama. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.stream_id` | Ya | string | UUID v4 lowercase; 36 karakter | Sama dengan message_id sensor.stream.start; korelasi stream, bukan measurement final. |
| `data.sample_index` | Ya | integer | 0 s.d. 65535 | Urutan sample dalam operasi; QoS 0 dapat menimbulkan celah. |
| `data.oxygen_raw_percent` | Ya | number | finite; bukan NaN/Infinity | Konsentrasi O2 mentah (%); pertahankan nilai asli untuk audit/kalibrasi. |
| `data.oxygen_calibrated_percent` | Ya | number | finite; bukan NaN/Infinity | O2 sesudah multiplier kalibrasi (%). |
| `data.pp_o2_mbar` | Ya | number | finite; bukan NaN/Infinity | Tekanan parsial O2 dalam mbar; berbeda dari tekanan total chamber. |
| `data.pressure_mbar` | Ya | number | finite; bukan NaN/Infinity | Tekanan total absolut chamber, mbar absolute; label dashboard Tekanan chamber. |
| `data.temperature_celsius` | Ya | number | finite; bukan NaN/Infinity | Suhu pembacaan sensor, °C. |
| `data.sensor_status` | Ya | string | 0–4 karakter | Kode status sensor sebagai string agar nol awal tidak hilang. |

**Contoh 1:**

```json
{
  "message_id": "20000000-0000-4000-8000-000000000015",
  "name": "sensor.stream.sample",
  "occurred_at": "2026-08-31T11:20:01.000Z",
  "time_valid": true,
  "uptime_ms": 1209000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 14,
  "connection_seq": 1,
  "data": {
    "stream_id": "10000000-0000-4000-8000-000000000007",
    "sample_index": 1,
    "oxygen_raw_percent": 20.12,
    "oxygen_calibrated_percent": 20.95,
    "pp_o2_mbar": 203.1,
    "pressure_mbar": 970.0,
    "temperature_celsius": 29.4,
    "sensor_status": "0000"
  }
}
```

#### Mapping dan tindak lanjut backend

Korelasikan stream_id dengan command pemulai. Update pemantauan langsung dengan pemeriksaan urutan; celah QoS 0 diterima. Pisahkan sample stream dari measurements stable. Tidak perlu menyimpan semua sample sebagai histori permanen.

Simpan receipt terdeduplikasi sebelum side effect. Waktu server received_at tetap disimpan terpisah. Untuk event boot lama, lindungi projection terkini tanpa menghapus histori domain yang masih relevan.

---

### 7.10 `sensor.connection_lost`

#### 📥 Subscribe (Event Mesin)

- **Topic:** `nitropurity/{hardware_id}/event` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID event; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `sensor.connection_lost` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `sequence` | Ya | integer | 0–4294967295; event normal mulai 1 | Urutan event per boot; retry mempertahankan nilai. LWT khusus 0. |
| `connection_seq` | Ya | integer | 0–4294967295; per boot | Nomor percobaan CONNECT pada boot; melindungi projection dari LWT lama. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.last_frame_age_ms` | Ya | integer | 0 s.d. 4294967295 | Umur frame terakhir saat sensor dianggap kehilangan koneksi. |
| `data.frame_timeout_ms` | Ya | integer | 1000 s.d. 10000 | Batas kehilangan frame yang aktif saat kejadian. |

**Contoh 1:**

```json
{
  "message_id": "20000000-0000-4000-8000-000000000017",
  "name": "sensor.connection_lost",
  "occurred_at": "2026-08-31T11:21:00.000Z",
  "time_valid": true,
  "uptime_ms": 1268000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 16,
  "connection_seq": 1,
  "data": {
    "last_frame_age_ms": 2600,
    "frame_timeout_ms": 2500
  }
}
```

#### Mapping dan tindak lanjut backend

Catat last_frame_age_ms/frame_timeout_ms; update kesehatan sensor dari boot aktif. Jangan membuat alarm occurrence baru sendiri: device_alarms mengikuti alarm.raised yang memiliki alarm_id.

Simpan receipt terdeduplikasi sebelum side effect. Waktu server received_at tetap disimpan terpisah. Untuk event boot lama, lindungi projection terkini tanpa menghapus histori domain yang masih relevan.

---

### 7.11 `sensor.connection_restored`

#### 📥 Subscribe (Event Mesin)

- **Topic:** `nitropurity/{hardware_id}/event` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID event; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `sensor.connection_restored` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `sequence` | Ya | integer | 0–4294967295; event normal mulai 1 | Urutan event per boot; retry mempertahankan nilai. LWT khusus 0. |
| `connection_seq` | Ya | integer | 0–4294967295; per boot | Nomor percobaan CONNECT pada boot; melindungi projection dari LWT lama. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.downtime_ms` | Ya | integer | 0 s.d. 4294967295 | Durasi gangguan sensor. |
| `data.sensor_status` | Ya | string | 0–4 karakter | Kode status sensor sebagai string agar nol awal tidak hilang. |

**Contoh 1:**

```json
{
  "message_id": "20000000-0000-4000-8000-000000000018",
  "name": "sensor.connection_restored",
  "occurred_at": "2026-08-31T11:21:05.000Z",
  "time_valid": true,
  "uptime_ms": 1273000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 17,
  "connection_seq": 1,
  "data": {
    "downtime_ms": 5000,
    "sensor_status": "0000"
  }
}
```

#### Mapping dan tindak lanjut backend

Catat downtime dan sensor_status. Sensor pulih tidak otomatis menutup seluruh alarm atau membalikkan command failed; penutupan alarm mengikuti alarm.cleared untuk ID yang sama.

Simpan receipt terdeduplikasi sebelum side effect. Waktu server received_at tetap disimpan terpisah. Untuk event boot lama, lindungi projection terkini tanpa menghapus histori domain yang masih relevan.

---

### 7.12 `sensor.error`

#### 📥 Subscribe (Event Mesin)

- **Topic:** `nitropurity/{hardware_id}/event` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID event; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `sensor.error` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `sequence` | Ya | integer | 0–4294967295; event normal mulai 1 | Urutan event per boot; retry mempertahankan nilai. LWT khusus 0. |
| `connection_seq` | Ya | integer | 0–4294967295; per boot | Nomor percobaan CONNECT pada boot; melindungi projection dari LWT lama. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.code` | Ya | string | 1–39 karakter | Kode mesin yang stabil untuk diagnosis, filter, dan mapping error/alarm. |
| `data.raw_frame` | Ya | string | 0–127 karakter | Potongan frame sensor untuk diagnosis, dibatasi panjang dan tidak dieksekusi. |
| `data.consecutive_count` | Ya | integer | 1 s.d. 65535 | Jumlah kesalahan beruntun yang dilaporkan; retry pesan tidak menambah hitungan. |

**Contoh 1:**

```json
{
  "message_id": "20000000-0000-4000-8000-000000000019",
  "name": "sensor.error",
  "occurred_at": "2026-08-31T11:22:00.000Z",
  "time_valid": true,
  "uptime_ms": 1328000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 18,
  "connection_seq": 1,
  "data": {
    "code": "LUMINOX_INVALID_FRAME",
    "raw_frame": "E 02",
    "consecutive_count": 3
  }
}
```

#### Mapping dan tindak lanjut backend

Catat diagnosis raw_frame bounded dan consecutive_count terlapor. Retry tidak menambah consecutive_count di backend. Jangan menafsirkan raw_frame sebagai perintah/kode atau membuat hasil measurement baru.

Simpan receipt terdeduplikasi sebelum side effect. Waktu server received_at tetap disimpan terpisah. Untuk event boot lama, lindungi projection terkini tanpa menghapus histori domain yang masih relevan.

---

### 7.13 `alarm.raised`

#### 📥 Subscribe (Event Mesin)

- **Topic:** `nitropurity/{hardware_id}/event` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID event; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `alarm.raised` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `sequence` | Ya | integer | 0–4294967295; event normal mulai 1 | Urutan event per boot; retry mempertahankan nilai. LWT khusus 0. |
| `connection_seq` | Ya | integer | 0–4294967295; per boot | Nomor percobaan CONNECT pada boot; melindungi projection dari LWT lama. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.alarm_id` | Ya | string | UUID v4 lowercase; 36 karakter | ID occurrence alarm; pasangan raised/cleared memakai ID yang sama. |
| `data.code` | Ya | string | 1–39 karakter | Kode mesin yang stabil untuk diagnosis, filter, dan mapping error/alarm. |
| `data.severity` | Ya | string | `warning`, `error`, `critical` | Tingkat warning/error/critical, disimpan sesuai nilai perangkat. |
| `data.message` | Ya | string | 1–159 karakter | Keterangan manusia; simpan tanpa menggunakannya sebagai primary key logika. |
| `data.latched` | Ya | boolean | sesuai tipe JSON | Fault memerlukan reset eksplisit setelah penyebab aman. |
| `data.details` | Ya | object | lihat field turunan; total data ≤3072 byte | Konteks terstruktur terbatas, bebas credential; batas khusus error/alarm dijelaskan terpisah. |

**Contoh 1 — SENSOR_FRAME_TIMEOUT:**

```json
{
  "message_id": "20000000-0000-4000-8000-000000000020",
  "name": "alarm.raised",
  "occurred_at": "2026-08-31T11:22:01.000Z",
  "time_valid": true,
  "uptime_ms": 1329000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 19,
  "connection_seq": 1,
  "data": {
    "alarm_id": "a0000000-0000-4000-8000-000000000001",
    "code": "SENSOR_FRAME_TIMEOUT",
    "severity": "error",
    "message": "Frame LuminOx tidak diterima melewati timeout.",
    "latched": true,
    "details": {
      "last_frame_age_ms": 2600,
      "frame_timeout_ms": 2500
    }
  }
}
```

**Contoh 2 — PRESSURE_WARNING:**

```json
{
  "message_id": "20100000-0000-4000-8000-000000000004",
  "name": "alarm.raised",
  "occurred_at": "2026-08-31T11:29:45.000Z",
  "time_valid": true,
  "uptime_ms": 1794000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 29,
  "connection_seq": 1,
  "data": {
    "alarm_id": "a0000000-0000-4000-8000-000000000003",
    "code": "PRESSURE_WARNING",
    "severity": "warning",
    "message": "Pressure absolute mencapai warning threshold.",
    "latched": false,
    "details": {
      "pressure_mbar": 1110.0,
      "warning_mbar": 1100,
      "trip_mbar": 1150,
      "solenoid_open": true,
      "source": "luminox_p"
    }
  }
}
```

**Contoh 3 — PRESSURE_OVER_LIMIT:**

```json
{
  "message_id": "20100000-0000-4000-8000-000000000002",
  "name": "alarm.raised",
  "occurred_at": "2026-08-31T11:30:01.010Z",
  "time_valid": true,
  "uptime_ms": 1810010,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 32,
  "connection_seq": 1,
  "data": {
    "alarm_id": "a0000000-0000-4000-8000-000000000002",
    "code": "PRESSURE_OVER_LIMIT",
    "severity": "critical",
    "message": "Pressure absolute mencapai trip; solenoid telah ditutup.",
    "latched": true,
    "details": {
      "pressure_mbar": 1156.0,
      "warning_mbar": 1100,
      "trip_mbar": 1150,
      "solenoid_open": false,
      "source": "luminox_p"
    }
  }
}
```

**Details alarm:** Objek `data.details` wajib, maksimum 256 byte, tanpa credential. Field konteks mengikuti kode alarm. Batas ini berbeda dari `error.details` response (512 byte).

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `data.details.last_frame_age_ms` | Sesuai kode alarm pada contoh | integer | sesuai satuan/range section | Umur frame terakhir saat sensor dianggap kehilangan koneksi. |
| `data.details.frame_timeout_ms` | Sesuai kode alarm pada contoh | integer | sesuai satuan/range section | Batas kehilangan frame yang aktif saat kejadian. |
| `data.details.pressure_mbar` | Sesuai kode alarm pada contoh | number | finite | Tekanan total absolut chamber, mbar absolute; label dashboard Tekanan chamber. |
| `data.details.warning_mbar` | Sesuai kode alarm pada contoh | integer | sesuai satuan/range section | Ambang peringatan tekanan absolut yang berlaku pada kejadian. |
| `data.details.trip_mbar` | Sesuai kode alarm pada contoh | integer | sesuai satuan/range section | Ambang trip tekanan absolut yang berlaku pada kejadian. |
| `data.details.solenoid_open` | Sesuai kode alarm pada contoh | boolean | true / false | State output valve yang dilaporkan; bukan bukti feedback mekanis valve. |
| `data.details.source` | Sesuai kode alarm pada contoh | string | sesuai field V2.4 | Sumber observasi/penyebab alarm sesuai kode; disimpan sebagai konteks diagnosis. |

#### Mapping dan tindak lanjut backend

Upsert device_alarms dengan unique device_id+alarm_id. Simpan code, severity, message, latched, details, occurred_at/received_at. Retry tidak menggandakan occurrence; kemunculan setelah clear menggunakan alarm_id baru. Alarm historis dari boot/koneksi lama tetap diproses, terpisah dari projection live.

Simpan receipt terdeduplikasi sebelum side effect. Waktu server received_at tetap disimpan terpisah. Untuk event boot lama, lindungi projection terkini tanpa menghapus histori domain yang masih relevan.

---

### 7.14 `alarm.cleared`

#### 📥 Subscribe (Event Mesin)

- **Topic:** `nitropurity/{hardware_id}/event` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID event; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `alarm.cleared` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `sequence` | Ya | integer | 0–4294967295; event normal mulai 1 | Urutan event per boot; retry mempertahankan nilai. LWT khusus 0. |
| `connection_seq` | Ya | integer | 0–4294967295; per boot | Nomor percobaan CONNECT pada boot; melindungi projection dari LWT lama. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.alarm_id` | Ya | string | UUID v4 lowercase; 36 karakter | ID occurrence alarm; pasangan raised/cleared memakai ID yang sama. |
| `data.code` | Ya | string | 1–39 karakter | Kode mesin yang stabil untuk diagnosis, filter, dan mapping error/alarm. |
| `data.clear_reason` | Ya | string | 1–79 karakter | Alasan kejadian alarm ditutup. |
| `data.details` | Ya | object | lihat field turunan; total data ≤3072 byte | Konteks terstruktur terbatas, bebas credential; batas khusus error/alarm dijelaskan terpisah. |

**Contoh 1 — SENSOR_FRAME_TIMEOUT:**

```json
{
  "message_id": "20000000-0000-4000-8000-000000000021",
  "name": "alarm.cleared",
  "occurred_at": "2026-08-31T11:23:00.000Z",
  "time_valid": true,
  "uptime_ms": 1388000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 20,
  "connection_seq": 1,
  "data": {
    "alarm_id": "a0000000-0000-4000-8000-000000000001",
    "code": "SENSOR_FRAME_TIMEOUT",
    "clear_reason": "valid_frames_restored",
    "details": {
      "valid_consecutive_frames": 3
    }
  }
}
```

**Contoh 2 — PRESSURE_WARNING:**

```json
{
  "message_id": "20100000-0000-4000-8000-000000000005",
  "name": "alarm.cleared",
  "occurred_at": "2026-08-31T11:29:58.000Z",
  "time_valid": true,
  "uptime_ms": 1807000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 30,
  "connection_seq": 1,
  "data": {
    "alarm_id": "a0000000-0000-4000-8000-000000000003",
    "code": "PRESSURE_WARNING",
    "clear_reason": "pressure_below_clear_threshold",
    "details": {
      "pressure_mbar": 1044.0,
      "clear_mbar": 1050,
      "continuous_safe_duration_ms": 10000,
      "solenoid_open": true
    }
  }
}
```

**Contoh 3 — PRESSURE_OVER_LIMIT:**

```json
{
  "message_id": "20100000-0000-4000-8000-000000000003",
  "name": "alarm.cleared",
  "occurred_at": "2026-08-31T11:32:30.000Z",
  "time_valid": true,
  "uptime_ms": 1959000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 33,
  "connection_seq": 1,
  "data": {
    "alarm_id": "a0000000-0000-4000-8000-000000000002",
    "code": "PRESSURE_OVER_LIMIT",
    "clear_reason": "manual_fault_reset_after_safe_clear_window",
    "details": {
      "pressure_mbar": 1038.0,
      "clear_mbar": 1050,
      "continuous_safe_duration_ms": 10000,
      "solenoid_open": false
    }
  }
}
```

**Details alarm:** Objek `data.details` wajib, maksimum 256 byte, tanpa credential. Field konteks mengikuti kode alarm. Batas ini berbeda dari `error.details` response (512 byte).

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `data.details.valid_consecutive_frames` | Sesuai kode alarm pada contoh | integer | sesuai satuan/range section | Jumlah frame valid berturut-turut yang mendukung pemulihan sensor. |
| `data.details.pressure_mbar` | Sesuai kode alarm pada contoh | number | finite | Tekanan total absolut chamber, mbar absolute; label dashboard Tekanan chamber. |
| `data.details.clear_mbar` | Sesuai kode alarm pada contoh | integer | sesuai satuan/range section | Ambang clear tekanan absolut. |
| `data.details.continuous_safe_duration_ms` | Sesuai kode alarm pada contoh | integer | sesuai satuan/range section | Durasi kontinu tekanan aman yang dilaporkan pada clear alarm. |
| `data.details.solenoid_open` | Sesuai kode alarm pada contoh | boolean | true / false | State output valve yang dilaporkan; bukan bukti feedback mekanis valve. |

#### Mapping dan tindak lanjut backend

Tutup occurrence berdasarkan device_id+alarm_id, bukan berdasarkan code/pesan saja. Simpan clear_reason/details dan timestamp. Event historis tetap relevan. Rekomendasi ingest: tahan informasi clear yang tiba sebelum raised agar pesan terlambat tidak menghidupkan kembali occurrence yang sudah ditutup; ini strategi persistence, bukan event baru.

Simpan receipt terdeduplikasi sebelum side effect. Waktu server received_at tetap disimpan terpisah. Untuk event boot lama, lindungi projection terkini tanpa menghapus histori domain yang masih relevan.

---

### 7.15 `firmware.update.progress`

#### 📥 Subscribe (Event Mesin)

- **Topic:** `nitropurity/{hardware_id}/event` | **QoS:** `0` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID event; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `firmware.update.progress` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `sequence` | Ya | integer | 0–4294967295; event normal mulai 1 | Urutan event per boot; retry mempertahankan nilai. LWT khusus 0. |
| `connection_seq` | Ya | integer | 0–4294967295; per boot | Nomor percobaan CONNECT pada boot; melindungi projection dari LWT lama. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.command_id` | Ya | string | UUID v4 lowercase; 36 karakter | ID command terkait; event hanya memberikan korelasi, bukan lifecycle terminal. |
| `data.firmware_id` | Ya | string | UUID v4 lowercase; 36 karakter | ID record pustaka firmware backend; cocokkan terhadap deployment. |
| `data.downloaded_bytes` | Ya | integer | 0 s.d. 4294967295 | Byte BIN yang telah diunduh; hanya progres. |
| `data.total_bytes` | Ya | integer | 1 s.d. 4294967295 | Ukuran total unduhan BIN; satuannya byte, bukan jumlah paket. |
| `data.percent` | Ya | integer | 0 s.d. 100 | Persentase download 0–100; 100 bukan sukses setelah reboot. |

**Contoh 1:**

```json
{
  "message_id": "20000000-0000-4000-8000-000000000028",
  "name": "firmware.update.progress",
  "occurred_at": "2026-08-31T11:29:20.000Z",
  "time_valid": true,
  "uptime_ms": 1768000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 27,
  "connection_seq": 1,
  "data": {
    "command_id": "10000000-0000-4000-8000-000000000016",
    "firmware_id": "f0000000-0000-4000-8000-000000000001",
    "downloaded_bytes": 544768,
    "total_bytes": 1089536,
    "percent": 50
  }
}
```

#### Mapping dan tindak lanjut backend

Update satu deployment berdasarkan command_id+firmware_id; jangan membuat row deployment setiap progress. QoS 0 dan penerbitan maksimal sesuai perubahan 5% atau interval 5 detik berarti persentase dapat melompat. Jangan menurunkan progres terbaru dari pesan lama; 100% bukan sukses OTA.

Simpan receipt terdeduplikasi sebelum side effect. Waktu server received_at tetap disimpan terpisah. Untuk event boot lama, lindungi projection terkini tanpa menghapus histori domain yang masih relevan.

---

### 7.16 `firmware.update.downloaded`

#### 📥 Subscribe (Event Mesin)

- **Topic:** `nitropurity/{hardware_id}/event` | **QoS:** `1` | **Retained:** `false`

| Field | Mandatory | Data Type | Lenght Type | Description |
|---|---|---|---|---|
| `message_id` | Ya | string | UUID event; 36 karakter | Identitas korelasi/deduplikasi; command dibuat backend, response menyalin ID command, event memakai UUID tersendiri. |
| `name` | Ya | string | harus `firmware.update.downloaded` | Nama command/event exact; dipakai untuk dispatch handler, bukan label UI. |
| `occurred_at` | Ya | string / null | UTC ISO 8601 atau null | Waktu kejadian pada perangkat; null bila waktu perangkat tidak valid. Simpan received_at terpisah. |
| `time_valid` | Ya | boolean | true / false | Menentukan apakah wall clock perangkat dapat dipakai; tidak mengukur kualitas sensor. |
| `uptime_ms` | Ya | integer | 0–4294967295 | Waktu monotonic sejak boot; tidak boleh diubah menjadi timestamp kalender. |
| `boot_id` | Ya | string | UUID v4 lowercase; 36 karakter | Identitas boot; UUID tidak mempunyai urutan kronologis. |
| `sequence` | Ya | integer | 0–4294967295; event normal mulai 1 | Urutan event per boot; retry mempertahankan nilai. LWT khusus 0. |
| `connection_seq` | Ya | integer | 0–4294967295; per boot | Nomor percobaan CONNECT pada boot; melindungi projection dari LWT lama. |
| `data` | Ya | object | ≤3072 byte | Objek data spesifik; harus {}, bukan [], bila kosong. |
| `data.command_id` | Ya | string | UUID v4 lowercase; 36 karakter | ID command terkait; event hanya memberikan korelasi, bukan lifecycle terminal. |
| `data.firmware_id` | Ya | string | UUID v4 lowercase; 36 karakter | ID record pustaka firmware backend; cocokkan terhadap deployment. |
| `data.sha256_verified` | Ya | boolean | harus `true` | Konfirmasi checksum image oleh perangkat. |
| `data.reboot_in_ms` | Ya | integer | 1000 s.d. 30000 | Jeda reboot yang direncanakan perangkat setelah download. |

**Contoh 1:**

```json
{
  "message_id": "20000000-0000-4000-8000-000000000029",
  "name": "firmware.update.downloaded",
  "occurred_at": "2026-08-31T11:29:45.000Z",
  "time_valid": true,
  "uptime_ms": 1793000,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 28,
  "connection_seq": 1,
  "data": {
    "command_id": "10000000-0000-4000-8000-000000000016",
    "firmware_id": "f0000000-0000-4000-8000-000000000001",
    "sha256_verified": true,
    "reboot_in_ms": 3000
  }
}
```

#### Mapping dan tindak lanjut backend

Catat download/checksum selesai dan tampilkan menunggu reboot/hasil pascaboot. sha256_verified wajib true. Event tidak terminal dan tidak menggantikan firmware.update completed/failed; event terlambat tidak boleh mengubah deployment yang sudah terminal.

Simpan receipt terdeduplikasi sebelum side effect. Waktu server received_at tetap disimpan terpisah. Untuk event boot lama, lindungi projection terkini tanpa menghapus histori domain yang masih relevan.

---

## 8. Lifecycle, Worker, dan Error

### 8.1 Status command backend versus response MQTT

**Acuan:** V2.4 §13 dan §27. Status database lebih banyak daripada empat status response. Jangan memublikasikan status internal seperti queued/expired sebagai response seolah dikirim perangkat.

| Status backend | Sumber/arti | Tindakan backend |
|---|---|---|
| created | Permintaan baru dibuat; tahap persiapan. | Selesaikan transaksi authorization/idempotency/persistensi; implementasi dapat segera masuk queued. |
| queued | Job publish menunggu eksekusi. | Pantau umur queue dan expires_at; perangkat belum tentu tahu command. |
| published | Transport mengakui publikasi. | Tunggu respons perangkat; belum berarti accepted atau selesai. |
| accepted | Response accepted valid diterima. | Aktifkan deadline terminal berdasarkan operasi; tidak boleh berubah menjadi expired. |
| completed | Terminal sukses dari response valid. | Terapkan hasil domain satu kali. |
| rejected | Perangkat menolak sebelum mulai. | Simpan error/details; tidak ada hasil pengukuran sah. |
| failed | Perangkat melaporkan operasi gagal. | Simpan diagnosis; jangan menghasilkan estimated. |
| expired | Masa penerimaan habis tanpa bukti acceptance/terminal. | Kesimpulan backend, bukan bukti pasti tidak dieksekusi; terminal valid terlambat dapat direkonsiliasi. |
| publish_failed | Publikasi gagal setelah retry terbatas. | Simpan kegagalan transport; tidak membuat result perangkat palsu. |
| terminal_timeout | Sudah accepted tetapi terminal belum diterima hingga deadline+grace. | Hasil belum terkonfirmasi, bukan failed buatan perangkat; terminal valid terlambat dapat merekonsiliasi. |

Pemisahan waktu wajib: **acceptance expiry** berasal dari issued_at/expires_at; **operation timeout** berasal dari parameter operasi dan clock monotonic perangkat; **deadline tunggu backend** menambahkan toleransi jaringan/reconnect/recovery. Nilai grace harus ditetapkan konfigurasi yang dapat diaudit, bukan disimpulkan dari keepalive. Jadwal pemeriksaan timeout backend tidak mengubah expires_at wire.

Retry terminal identik tidak mengubah hasil. Terminal berbeda pada stage sama adalah konflik protokol. Late accepted setelah terminal boleh tercatat sebagai receipt tanpa regresi status. Tidak menerima accepted bukan alasan menolak completed yang valid. Rekonsiliasi expired/terminal_timeout memerlukan response sah, bukan dugaan dari online badge atau snapshot.

### 8.2 Pipeline publisher

1. API memeriksa actor, permission, owner/device scope, input, idempotency, state projection, dan kebijakan offline. V1 default command yang ditolak karena offline menggunakan HTTP 409 DEVICE_OFFLINE; ini bukan response MQTT.
2. Buat command, ID operasi/domain bila relevan, actor/context, issued_at/expires_at, dan job publish dengan jaminan tidak ada publish sebelum transaksi tersimpan. Idempotency-Key sama dengan body sama mengembalikan command lama; body berbeda 409.
3. Publisher mengambil distributed lock `publish-command:{message_id}`. Periksa ulang command belum terminal/expired.
4. Serialize payload **sekali**, simpan exact bytes/hash, validasi total 4096 byte dan data 3072 byte. QoS 1, retained false, target hardware exact.
5. Sesudah ACK transport, catat published_at tanpa menurunkan command yang sudah menerima response lebih dahulu. Retry jaringan memakai bounded exponential backoff, ID/bytes sama, hanya sampai expiry.
6. Percobaan bisnis baru setelah rejection/expiry menggunakan ID baru dan authorization baru. error.retryable=true tidak mengizinkan loop otomatis measurement, restart, kalibrasi, reset, atau OTA.

### 8.3 Pipeline subscriber, transaksi, dan urutan pesan

1. TLS, credential service, stable client ID per environment; MQTT 3.1.1 cleanSession=false. Broker mengaktifkan persistence/queue. Jangan menjalankan dua worker bersamaan dengan client ID sama.
2. Parse topic exact, resolve device, cek byte, JSON object, envelope, name, data schema, serta semantik. Unknown hardware masuk quarantine; unknown response name ditolak; unknown event name ber-envelope valid dicatat tanpa side effect.
3. Hitung canonical payload hash untuk membedakan retry semantik dan konflik. Ini berbeda tujuan dengan exact-byte hash publisher. Credential dapat diproses sementara untuk verifikasi/hash, tetapi receipt/log/broadcast harus disanitasi sebelum persistence umum.
4. Tentukan message_stage: response accepted → accepted; completed/rejected/failed → terminal; event → event. Unique receipt: `(device_id, topic_kind, message_id, message_stage)`.
5. Dalam transaksi, insert receipt atau bandingkan hash. Duplikat sama sukses tanpa side effect ulang. Name/status/hash berbeda pada key sama adalah konflik dan tidak diterapkan; jangan overwrite payload pertama.
6. Lock lifecycle/domain terkait. Response cocok device, ID, dan name command. Terapkan transition valid, simpan hasil domain sesuai handler. Response tidak memiliki sequence event.
7. Event memerlukan pemeriksaan boot/sequence/connection per projection. Jangan membandingkan sequence lintas boot atau urutan string UUID boot. LWT lama tidak menimpa koneksi baru. Satu scalar last_event_sequence tidak boleh membuat sample/FSM terlambat menyebabkan alarm penting dibuang.
8. Histori domain tetap diproses menurut ID walau boot/koneksi lama. Projection terkini dilindungi terpisah. Bukti boot/koneksi direkonsiliasi dengan state/pesan valid; pesan terakhir diterima tidak otomatis dianggap keadaan terbaru.
9. Commit database, kemudian broadcast ke channel terotorisasi dengan payload redacted. Jangan broadcast sebelum transaksi yang mungkin rollback.

Durability berbeda dari QoS: terminal response dan alarm mempunyai jalur persisten sesuai V2.4; sample/progress tidak wajib persisten. QoS 1 sendiri tidak menjamin pesan yang belum dipersist perangkat selamat dari power loss. Persistent session broker melindungi pesan QoS 1 yang sudah diterima broker ketika worker terputus, dengan batas queue/retensi yang diuji.

### 8.4 Katalog kode error dan respons backend

**Acuan:** V2.4 §30. Kode stabil; teks manusia boleh berubah. Efek keselamatan berikut merupakan perilaku **perangkat** yang dipahami backend, bukan instruksi backend mengendalikan GPIO/valve. Alarm severity dari payload alarm, tidak disimpulkan dari nama error.

Simpan error.details terstruktur. Kode tanpa respons tidak membenarkan backend membuat message_id/status MQTT palsu. Istilah penyimpanan/peripheral internal pada tabel hanya konteks diagnosis hasil perangkat; implementasinya menjadi tugas firmware.

#### 8.4.1 Command/protocol

| Code | Terminal | Retryable | Arti/tindakan |
|---|---|---|---|
| `PAYLOAD_TOO_LARGE` | tidak ada response | false | >4096 byte; payload dibuang dan dicatat lokal karena correlation field tidak boleh dipercaya dari payload yang melanggar batas. |
| `INVALID_JSON` | tidak ada response | false | JSON rusak; payload dibuang dan dicatat lokal. Backend akan melihat terminal timeout/publish diagnosis, bukan fabricated response ID. |
| `SCHEMA_VALIDATION_FAILED` | rejected jika correlation field valid | false | Key/type/range salah; details berisi field tanpa secret. Missing/invalid `message_id` atau `name` tidak memperoleh response. |
| `UNKNOWN_COMMAND` | rejected | false | `name` tidak dikenal. |
| `COMMAND_EXPIRED` | rejected | true | `device_now >= expires_at`; urgent NTP sync boleh dipicu, tetapi command lama tetap terminal dan backend harus membuat ID baru. |
| `COMMAND_ISSUED_IN_FUTURE` | rejected | true | `issued_at` melebihi `device_now +` toleransi 5 detik; request urgent NTP sync dan buat command baru setelah waktu pulih. |
| `MESSAGE_ID_CONFLICT` | rejected | false | ID sama, name/hash berbeda; bug/security event. |
| `DEVICE_BUSY` | rejected | true | Operasi mutating/asynchronous lain aktif atau FSM tidak mengizinkan. |
| `OPERATION_ID_MISMATCH` | rejected | false | ID target cancel/stop berbeda dari active operation; tidak ada state yang diubah. |
| `OPERATION_NOT_ACTIVE` | rejected | true | Tidak ada measurement/stream aktif yang dapat dihentikan. |
| `TIME_NOT_VALID` | rejected untuk mutating/start | true | Read-only/safe-stop tetap boleh; request urgent NTP sync dan kirim command baru setelah waktu valid. |
| `INBOUND_BUFFER_EXHAUSTED` | tidak ada response untuk payload yang tidak berhasil disalin; diagnostic lokal dan `alarm.raised` bila outbound tersedia | true | Pool penuh; callback tidak boleh memakai correlation field dari payload parsial. Backend memantau diagnostic/alarm dan memeriksa burst/kapasitas; jangan menebak correlation payload parsial. |

#### 8.4.2 Sensor/measurement

| Code | Makna perilaku perangkat untuk backend |
|---|---|
| `LUMINOX_FRAME_OVERFLOW` | Buang frame, jangan masuk window. |
| `LUMINOX_INVALID_FRAME` | Buang frame; alarm setelah threshold. |
| `LUMINOX_STATUS_ERROR` | Measurement tidak dimulai/aktif gagal; close valve. |
| `LUMINOX_VALUE_OUT_OF_RANGE` | Buang sample; alarm setelah threshold. |
| `SENSOR_FRAME_TIMEOUT` | Sensor lost; close valve jika aktif. |
| `SENSOR_SAMPLE_STALE` | Read/precheck gagal. |
| `MEASUREMENT_PRECHECK_FAILED` | Valve tidak dibuka. |
| `MEASUREMENT_STABILITY_TIMEOUT` | Close valve; terminal `failed`; sample terakhir hanya diagnosis dan bukan hasil purity. |
| `MEASUREMENT_CANCELLED` | Close valve; originating `measurement.start` terminal `failed`; tidak ada event cancelled. |
| `MEASUREMENT_INSUFFICIENT_SAMPLES` | Close valve; failed. |
| `SOLENOID_CONTROL_ERROR` | Close/fail-safe; critical latched error. |
| `PRESSURE_WARNING` | Non-terminal warning saat pressure absolute `>= warning_mbar` dan `< trip_mbar`; jangan publish berulang setiap sample. |
| `PRESSURE_NOT_SAFE_TO_START` | Reject `measurement.start`; current pressure tidak strictly di bawah warning threshold. Valve tetap closed. |
| `PRESSURE_OVER_LIMIT` | Close valve sebagai aksi pertama; measurement aktif failed; critical fault latched; manual reset wajib. |
| `PRESSURE_SENSOR_INVALID_DURING_FLOW` | Pressure hilang/invalid/stale/status error saat valve open; close valve, fail measurement, latch fault. |
| `PRESSURE_NOT_SAFE_TO_RESET` | Reject `fault.reset`; pressure belum `<= clear_mbar` kontinu sesuai clear duration atau sample belum valid/fresh. |

#### 8.4.3 Calibration/config/storage

| Code | Arti |
|---|---|
| `CALIBRATION_IDLE_TIME_NOT_MET` | Belum melewati minimum idle alami. |
| `CALIBRATION_AMBIENT_OUT_OF_RANGE` | Raw bukan plausible ambient. |
| `CALIBRATION_NOT_STABLE` | Timeout stability. |
| `CALIBRATION_FACTOR_OUT_OF_RANGE` | Candidate/manual factor invalid. |
| `CALIBRATION_NVS_WRITE_FAILED` | Factor lama tetap aktif. |
| `CONFIG_REVISION_CONFLICT` | Expected revision berbeda. |
| `CONFIG_VALUE_OUT_OF_RANGE` | Nilai config invalid. |
| `CONFIG_CORRUPT` | Slot config gagal CRC. |
| `NVS_WRITE_FAILED` | Update tidak committed. |
| `OUTBOX_STORAGE_ERROR` | Persist/replay outbox gagal. |
| `OUTBOX_FULL` | Reserve minimum 8 record/36 KiB tidak tersedia; operasi mutating baru tidak dimulai. |
| `ACTIVE_OPERATION_RECORD_CORRUPT` | Record recovery gagal CRC/schema; valve tetap closed, ID tidak ditebak, dan operasi mutating diblokir sampai maintenance. |
| `DEDUP_REPLAY_PAYLOAD_MISSING` | Fingerprint duplicate ditemukan tetapi exact terminal telah ter-evict/korup; command tidak dieksekusi ulang dan tidak dibuat terminal konflik. |

#### 8.4.4 Wi-Fi/MQTT

| Code | Arti |
|---|---|
| `WIFI_SLOT_IMMUTABLE` | Factory tidak dapat diubah. |
| `WIFI_REVISION_CONFLICT` | Expected revision salah. |
| `WIFI_INVALID_CREDENTIALS` | SSID/password schema invalid atau auth gagal. |
| `WIFI_VERIFY_TIMEOUT` | Candidate gagal; rollback. |
| `WIFI_ROLLBACK_FAILED` | Old profile gagal; mencoba slot lain/factory. |
| `MQTT_CONNECT_FAILED` | Reconnect backoff; FSM tetap jalan. |
| `MQTT_PUBLISH_FAILED` | Outbox/retry. |
| `MQTT_SUBSCRIBE_FAILED` | Jangan publish online sebelum subscription berhasil. |

#### 8.4.5 OTA/system

| Code | Arti |
|---|---|
| `OTA_DEVICE_BUSY` | FSM bukan idle. |
| `OTA_INSUFFICIENT_MEMORY` | Free heap <80 KB atau largest free block <32 KB; OTA tidak dimulai. |
| `OTA_URL_NOT_HTTPS` | URL ditolak. |
| `OTA_TLS_VERIFY_FAILED` | Sertifikat/hostname gagal. |
| `OTA_HTTP_STATUS` | HTTP bukan 200/range expected. |
| `OTA_SIZE_MISMATCH` | Header/download size berbeda. |
| `OTA_PARTITION_TOO_SMALL` | BIN > slot. |
| `OTA_WRITE_FAILED` | Flash write gagal. |
| `OTA_SHA256_MISMATCH` | Hash beda; image tidak diboot. |
| `OTA_IMAGE_INVALID` | Header/chip/project/version invalid. |
| `OTA_VERSION_DOWNGRADE_DENIED` | Version lebih rendah dan flag false. |
| `OTA_BOOT_VALIDATION_FAILED` | New app local health gagal. |
| `OTA_ROLLED_BACK` | Bootloader kembali ke image lama. |
| `HARDWARE_ID_READ_FAILED` | Base MAC tidak dapat dibaca/diformat; boot tetap fail-safe dan MQTT tidak dimulai. |
| `TASK_CREATE_FAILED` | Safe error saat boot. |
| `QUEUE_CREATE_FAILED` | Safe error saat boot. |
| `WATCHDOG_RESET_DETECTED` | Boot event/alarm; solenoid closed. |
| `BROWNOUT_RESET_DETECTED` | Boot event/alarm; cek supply. |
| `DEVICE_REBOOTED_DURING_OPERATION` | Operasi non-resumable ditemukan saat boot; valve closed dan lifecycle command asal ditutup `failed`. |
| `LCD_NOT_DETECTED` | Diagnostic noncritical; LCD optional dinonaktifkan untuk boot tersebut dan fungsi utama tetap berjalan. |

#### 8.4.6 HTTP/POS integration

| Code | HTTP | Arti/tindakan |
|---|---:|---|
| `API_TOKEN_INVALID_OR_EXPIRED` | 401 | Bearer token tidak ditemukan, disabled, revoked, atau expired. Response tidak membedakan penyebab rinci kepada client. |
| `API_PERMISSION_DENIED` | 403 | Token valid tetapi tidak memiliki permission endpoint. |
| `TOKEN_TRANSPORT_INVALID` | 422 | POS token dikirim melalui query/cookie/body, bukan bearer header; request ditolak dan raw token tidak di-log. |
| `DEVICE_OFFLINE` | 409 | Endpoint pembuat command menolak default ketika projection device offline; user harus menunggu online, bukan membuat command tertunda tanpa batas. |
| `OUTLET_NOT_FOUND` | 404 | Outlet tidak ada atau berada di luar token scope; response sengaja sama agar tenant lain tidak dapat dienumerasi. |
| `MEASUREMENT_NOT_FOUND` | 404 | Belum ada measurement `quality=stable` pada outlet tersebut. |

---

### 8.5 Penanganan gagal yang tidak boleh dicampur

- **HTTP ditolak:** belum tentu ada command/operasi perangkat; jangan membuat hasil measurement fiktif.
- **Publish gagal:** transport backend/broker, bukan otomatis sensor rusak.
- **Command rejected:** prasyarat/input ditolak sebelum mulai.
- **Command failed:** operasi perangkat gagal; simpan diagnosis tanpa purity stable.
- **Terminal belum datang:** hasil belum diketahui; timeout backend membantu keluar dari menunggu tetapi tidak mengubah fakta keselamatan lokal.
- **Alarm aktif:** occurrence dengan alarm_id/severity/latch; dapat tetap aktif setelah command lain selesai atau perangkat offline.

warning adalah kondisi perlu perhatian; error adalah gangguan fungsi/pembacaan; critical adalah gangguan kritis termasuk proteksi keselamatan. State aktif/pulih terpisah dari severity. Alarm ERROR yang pulih tetap severity ERROR pada histori.

---

## 9. Mapping Database

### 9.1 Prinsip model dan transaksi

**Acuan:** V2.4 §25. UUID bisnis, hardware ID, command ID, event ID, dan alarm ID berbeda fungsi. Jangan memakai nama outlet sebagai key MQTT atau mengubah owner/outlet histori saat hardware dipindah. received_at selalu dari server; occurred_at tetap nullable sesuai payload.

Tabel berikut merupakan **model normatif**. Sesuaikan nama fisik ORM/migration melalui mapping eksplisit; tidak berarti semua kolom sudah ada di runtime. Constraint unique dan transaksi melindungi retry/concurrency, bukan hanya pengecekan if sebelum insert.

### 9.2 Tabel identitas dan tenancy

| Tabel | Kolom penting | Constraint/index | Fungsi |
|---|---|---|---|
| `owners` | `id uuid`, `code varchar(32)`, `name varchar(120)`, `status`, timestamps | unique `code` | Pemilik bisnis. |
| `outlets` | `id`, `owner_id`, `code`, `name`, address/timezone, status | FK owner; unique owner+code | Lokasi mesin. |
| `users` | `id`, name, email, password_hash, status, timestamps | unique email | Akun manusia; superadmin boleh owner-null melalui scope. |
| `roles` | `id`, name, scope_type global/owner, description | unique name+scope | Kelompok permission. |
| `permissions` | `id`, key, description, menu_key | unique key | Izin granular. |
| `role_permissions` | role_id, permission_id | composite unique | Role ke permission. |
| `user_roles` | user_id, role_id, owner_id nullable | composite unique | Role global/di owner. |
| `user_owner_scopes` | user_id, owner_id | composite unique | Owner yang boleh diakses. |
| `user_device_scopes` | user_id, device_id | composite unique | Pembatas tambahan opsional untuk sebagian mesin. |
| `api_clients` | `id uuid`, `name varchar(120)`, `token_prefix varchar(20)`, `token_hash char(64)`, `status enum`, `expires_at nullable`, `last_used_at nullable`, `created_by`, timestamps | unique `token_hash`; index status+expiry | Identitas aplikasi mesin, termasuk POS. Raw bearer token tidak disimpan dan hanya ditampilkan sekali saat create/rotate. |
| `api_client_permissions` | `api_client_id`, `permission_id` | composite unique; FK cascade | Permission service client. POS V1 hanya memperoleh `pos.measurements.read`. |
| `api_client_outlet_scopes` | `api_client_id`, `owner_id`, `outlet_id` | composite unique; FK client/owner/outlet | Daftar outlet yang boleh dibaca token. Backend wajib memverifikasi bahwa outlet memang milik owner yang sama. |
| `audit_logs` | actor, action, entity, before/after JSON redacted, IP, user-agent, timestamp | actor/time, entity/time | Audit immutable aplikasi. |

### 9.3 Tabel device dan operasi

| Tabel | Kolom penting | Constraint/index | Fungsi |
|---|---|---|---|
| `devices` | `id uuid`, `hardware_id char(12)`, name, current_owner_id, current_outlet_id, status, firmware_version | unique hardware_id; owner/outlet indexes | Hardware dan assignment aktif. |
| `device_assignments` | device_id, owner_id, outlet_id, assigned_at, unassigned_at, assigned_by | device+unassigned index | Histori pemasangan. Hanya satu record aktif per device, ditegakkan transaction/service. |
| `device_state_projections` | device_id, boot_id, connection_seq, last_event_sequence, online_status, last_seen_at, fsm, solenoid, sensor JSON, active_wifi_slot, RSSI, config_revision | unique device_id | Snapshot cepat dashboard. `connection_seq` mencegah LWT lama menimpa koneksi baru. |
| `device_commands` | `message_id uuid`, device_id, name, canonical payload JSON/hash, status, issued_at, expires_at, published/accepted/terminal timestamps, actor, error | unique message_id; device/status/time | Lifecycle command. Status pasca-accepted tidak pernah menjadi `expired`; `terminal_timeout` dapat direkonsiliasi terminal terlambat. |
| `device_messages` | id, device_id, message_id, topic_kind, `message_stage`, name, status nullable, payload JSON redacted, `payload_hash`, occurred_at, received_at, boot_id, sequence nullable, connection_seq nullable | unique `(device_id,topic_kind,message_id,message_stage)`; retention index | Raw response/event. Stage adalah `accepted`, `terminal`, atau `event`; hash berbeda pada key sama adalah protocol conflict. |
| `device_alarms` | alarm_id, device_id, code, severity, message, details JSON, raised/cleared, latched | unique device+alarm_id | Alarm aktif/histori; overpressure menyimpan observed pressure, threshold, dan commanded valve state. |

### 9.4 Measurement dan calibration

| Tabel | Kolom penting | Tipe/constraint |
|---|---|---|
| `measurements` | `id uuid` yang sama dengan originating command `message_id`, device_id, owner_id, outlet_id, status, trigger, started/completed, raw O2, factor, calibrated O2, other gas, calculated N2, ppO2, pressure, temp, stability metrics, count, quality nullable, firmware, config revision, terminal error, pressure-trip snapshot JSON | `id` juga FK/unique ke command pemulai. Gunakan `DECIMAL(10,6)` dan index outlet+completed, device+completed, status/quality. Hanya completed stable menjadi hasil POS; failed menyimpan diagnosis tanpa purity result sah. |
| `measurement_samples` | measurement_id, sample_index, occurred_at, raw/calibrated O2, ppO2, pressure, temp, stable flag | Opsional/retensi pendek; unique measurement+index. Hanya simpan jika bisnis membutuhkan. |
| `calibrations` | `id uuid` yang sama dengan calibration command `message_id`, device_id, method, target, raw_reference, stability JSON, previous/new factor, reason, actor, occurred/received, firmware | Primary/unique ID sekaligus referensi command; index device+occurred. |

### 9.5 Config, Wi-Fi, schedule, dan OTA

| Tabel | Kolom penting | Rule |
|---|---|---|
| `device_configs` | device_id, revision, config JSON, synced_at, hash | unique device; mirror config non-secret. |
| `device_wifi_profiles` | device_id, slot, enabled, ssid encrypted, password encrypted, revision, verified_at | unique device+slot. Laravel encrypted cast; tidak masuk log/serialization biasa. |
| `wifi_secret_access_audits` | user, device, owner, purpose, IP, user-agent, accessed_at | Append-only. |
| `schedules` | owner, outlet/device, cron/rule, timezone, measurement options, enabled, next_run | Index enabled+next_run. |
| `schedule_runs` | schedule, scheduled_for, command_id, status | unique schedule+scheduled_for. |
| `firmware_files` | id, version, environment, filename, storage_disk/path, size, sha256, release_notes, status, uploaded_by | unique project+version+environment+sha256. |
| `firmware_deployments` | id, firmware_id, device_id, command_id, from/target version, release_environment nullable, status, progress, error, initiated_by, timestamps | unique command_id; indexes device/time,status. |

File BIN tidak disimpan sebagai BLOB MySQL. MySQL hanya menyimpan metadata/path; bytes berada pada private local storage V1 atau S3/MinIO production.

### 9.6 Owner scope yang tidak boleh bocor

1. Superadmin global boleh semua owner.
2. User biasa harus mempunyai `user_owner_scopes` untuk owner target.
3. Jika `user_device_scopes` terisi, akses dipersempit lagi ke device terdaftar.
4. Authorization dijalankan pada setiap API read/write, export, realtime channel, signed URL, dan command.
5. Frontend menu hiding bukan security control.
6. MQTT worker mengambil owner dari assignment database, bukan dari payload device.
7. Measurement menyimpan snapshot owner/outlet saat kejadian.
8. Scope POS berasal dari `api_client_outlet_scopes`, bukan dari outlet ID yang dipercaya begitu saja dari URL.

### 9.7 Migration dan backup

- Tidak boleh membuat tabel manual hanya melalui phpMyAdmin.
- Setiap perubahan schema mempunyai migration up/down yang aman.
- Production backup MySQL harian, retensi minimal sesuai policy bisnis, dan restore drill terjadwal.
- Firmware storage juga dibackup; database backup tanpa BIN tidak cukup.
- Migration production dijalankan satu kali oleh deployment job dengan backup dan health check.

---

### 9.8 Peta field lintas payload ke domain

| Sumber payload | Target normatif | Aturan pemetaan |
|---|---|---|
| Topic hardware_id | devices.hardware_id → devices.id | Lookup exact; owner/outlet dari assignment DB. |
| Command message_id/name/data | device_commands | Request exact/hash, actor, issued/expires, status; desired input terpisah aktual. |
| Response envelope | device_messages + device_commands | Korelasi ID/name/device; stage accepted/terminal; occurred/received terpisah. |
| Event envelope | device_messages | ID event sendiri; counter per boot; tidak menghasilkan terminal command. |
| measurement.start/completed data.* | measurements | ID=command; raw/factor/calibrated/other/N2/pressure/temp/window/count/quality, start/complete/duration. DECIMAL(10,6) untuk metric sesuai model. |
| measurement.start/failed data.* + error | measurements diagnosis + device_commands | Sample_count, last metric, pressure snapshot bila ada; bukan hasil POS. |
| measurement.sample | measurement_samples opsional | Unique measurement_id+sample_index; tidak mengubah terminal. |
| sensor.read/stream/snapshot.sensor | device_state_projections.sensor | Nilai live, sumber, boot, usia/waktu; bukan measurement final. |
| calibration.* completed | calibrations + device_configs | ID=command, faktor sebelum/sesudah, method/target/rawreference/revision, actor/reason. |
| config.read completed | device_configs | Merge section dan revision; section tak diminta bukan deletion. |
| config.update completed | device_configs + audit_logs | Cocokkan applied_paths dengan input; simpan revision dan before/after. |
| wifi.config.read/update | device_wifi_profiles + wifi_secret_access_audits | SSID/password encrypted; receipt/realtime/log umum redacted. |
| alarm.raised/cleared | device_alarms | Unique device+alarm_id; severity terpisah state aktif/pulih. |
| device.connection/FSM/connectivity | device_state_projections | Update per jenis/sumber/urutan; koneksi baru tidak ditimpa LWT lama. |
| firmware.update response/events | firmware_deployments | Unique command_id; FK firmware/device; progress bukan terminal. |
| Schedule occurrence | schedule_runs → command_id | Unique schedule+scheduled_for; run created bukan measurement sukses. |
| Assignment HTTP | device_assignments + devices | Satu assignment aktif; histori measurement memakai snapshot lama. |

### 9.9 Retensi, index, dan kinerja

Jangan menyimpan setiap refresh dashboard sebagai event baru. Projection per device untuk baca cepat; histori receipt/result/audit terpisah. Batasi/paginate histori menurut device/owner/outlet/time. Index status/waktu mendukung timeout, enabled/next_run mendukung scheduler tanpa scan seluruh histori.

Sample/progress dapat beretensi pendek; hasil final, alarm, command, dan audit mengikuti kebijakan bisnis disahkan. Tidak ada angka retensi universal tambahan pada dokumen ini. Cleanup batch terbatas menjaga FK/hasil final dan tidak menghambat ingest penting. BIN private storage, bukan BLOB MySQL. Backup DB, BIN, dan pengelolaan key enkripsi harus diuji restore bersama.

---

## 10. HTTP API & POS

**Acuan:** V2.4 §26/§28. Base path semua route berikut adalah `/api/v1`; `/devices/...` berarti `/api/v1/devices/...`. Backend menetapkan actor, owner, message_id, dan issued_at, bukan mempercayai seluruh envelope dari browser.

Bagian ini memuat katalog dan perilaku normatif. Rincian request/response HTTP yang tidak diuraikan V2.4 mengikuti [OpenAPI](../contracts/http/openapi.yaml) yang diselaraskan, bukan diasumsikan identik dengan MQTT. openapi.yaml adalah kontrak HTTP mesin-terbaca untuk route, body, response, dan authentication; bukan konfigurasi broker/database.

### 10.1 Auth, owner, user, dan role

| Method/path | Permission | Fungsi |
|---|---|---|
| `POST /auth/login`, `POST /auth/logout`, `GET /me` | authenticated | Session/token. |
| `GET/POST/PATCH /owners` | `owners.manage` | CRUD owner; superadmin. |
| `GET/POST/PATCH /owners/{owner}/outlets` | `outlets.manage` | CRUD outlet. |
| `GET/POST/PATCH /users` | `users.manage_global` atau `users.manage_owner` | Buat akun, assign scope/role, disable. |
| `POST /users/{user}/reset-password` | permission sesuai scope | Set password baru; password lama tidak dapat dibaca. |
| `GET/POST/PATCH /roles` | `roles.manage` | Role dan permission menu/action. |
| `GET/POST/PATCH /api-clients` | `api_clients.manage` | List/create/disable POS service client dan assign outlet scope. |
| `POST /api-clients/{client}/rotate-token` | `api_clients.manage` | Cabut token lama dan tampilkan raw token baru satu kali. |
| `DELETE /api-clients/{client}` | `api_clients.manage` | Revoke/disable service client; histori audit tetap disimpan. |

### 10.2 Device, measurement, config

| Method/path | Permission | Hasil |
|---|---|---|
| `GET /devices` | `devices.view` | List terfilter owner/device. |
| `GET /devices/{device}` | `devices.view` | Detail + projection. |
| `POST /devices/{device}/assign` | `devices.assign` | Pindah owner/outlet atomically. |
| `POST /devices/{device}/ping` | `devices.control` | `device.ping`. |
| `POST /devices/{device}/snapshot` | `devices.view_live` | `device.snapshot.read`. |
| `POST /devices/{device}/measurements` | `measurements.start` | `measurement.start`. |
| `POST /devices/{device}/measurements/{id}/cancel` | `measurements.cancel` | Cancel. |
| `GET /devices/{device}/measurements` | `measurements.view` | History paginated. |
| `POST /devices/{device}/sensor/read` | `devices.view_live` | One-shot sensor. |
| `POST/DELETE /devices/{device}/sensor-stream` | `devices.stream` | Start/stop bounded stream. |
| `GET/PATCH /devices/{device}/config` | `config.view`/`config.update`; perubahan `pressure.*` juga `safety.configure` | General config dan pressure safety config dengan audit before/after. |
| `GET /devices/{device}/wifi?include_passwords=1` | `wifi.view_secret` | SSID/password; audit. |
| `PATCH /devices/{device}/wifi/{slot}` | `wifi.update` | Wi-Fi staged update. |
| `POST /devices/{device}/calibrations/auto` | `calibration.auto` | Auto. |
| `POST /devices/{device}/calibrations/manual` | `calibration.manual` | Manual factor. |
| `POST /devices/{device}/faults/reset` | `faults.reset` | Reset fault. |
| `POST /devices/{device}/restart` | `devices.restart` | Controlled restart. |
| `GET /commands/{message_id}` | scope command | Poll lifecycle. |

### 10.3 Firmware

| Method/path | Permission | Fungsi |
|---|---|---|
| `GET /firmware` | `firmware.view` | List/filter. |
| `POST /firmware` | `firmware.manage` | Multipart upload BIN+manifest. |
| `GET/PATCH /firmware/{firmware}` | `firmware.view/manage` | Detail/release notes/status. |
| `DELETE /firmware/{firmware}` | `firmware.manage` | Delete draft unused; lainnya archive. |
| `GET /firmware/{firmware}/download` | `firmware.download` | Authorized human download. |
| `POST /devices/{device}/firmware-deployments` | `firmware.deploy` | Trigger OTA. |
| `GET /firmware-deployments/{deployment}` | `firmware.view` | Progress/status. |
| `GET /device-firmware-download/{token}` | signed device token | Stream BIN untuk ESP32; scope firmware+device+expiry. |

### 10.4 Schedule dan POS

| Method/path | Permission | Fungsi |
|---|---|---|
| `GET/POST/PATCH/DELETE /schedules` | `schedules.manage` | Jadwal measurement. |
| `GET /schedule-runs` | `schedules.view` | Histori run. |
| `GET /pos/outlets/{outlet}/nitrogen-purity/latest` | bearer token dengan `pos.measurements.read` dan outlet scope | Last stable measurement outlet. URL final: `GET /api/v1/pos/outlets/{outlet}/nitrogen-purity/latest`. |

Kontrak POS final memakai **pilihan A: outlet dikirim melalui URL**. Backend hanya membuat satu route/controller dinamis; backend tidak membuat file route atau endpoint berbeda untuk setiap outlet. Satu POS client yang diberi akses ke beberapa outlet memanggil route yang sama dengan nilai `{outlet}` berbeda.

`{outlet}` wajib berupa UUID/stable public identifier record `outlets`, bukan nama outlet, MAC, atau `hardware_id`. Contoh request final:

```http
GET /api/v1/pos/outlets/60000000-0000-4000-8000-000000000001/nitrogen-purity/latest HTTP/1.1
Host: api.example.com
Authorization: Bearer np_pos_live_raw_token_hanya_ditampilkan_sekali
Accept: application/json
```

Urutan authorization dan query wajib:

1. Ambil bearer token hanya dari header `Authorization`; token pada query string ditolak agar tidak bocor ke URL/log.
2. Hash token masuk lalu cari `api_clients.token_hash`. Token tidak ada, disabled, revoked, atau expired menghasilkan `401` tanpa query measurement.
3. Pastikan client memiliki tepat permission yang diperlukan, `pos.measurements.read`.
4. Resolve `{outlet}` lalu verifikasi pasangan owner/outlet terdapat pada `api_client_outlet_scopes`. Outlet di luar scope dikembalikan sebagai `404` agar keberadaan outlet tenant lain tidak bocor.
5. Ambil measurement dengan `quality=stable` dan `outlet_id` snapshot yang sama, diurutkan `completed_at DESC, id DESC`, satu record. Endpoint ini tidak mengirim MQTT, tidak memulai measurement, dan tidak bergantung pada status online device.
6. Hitung `age_seconds = max(0, server_time - measured_at)`. Default freshness V1 adalah environment/config server `POS_MEASUREMENT_FRESHNESS_SECONDS=86400` (24 jam); `is_stale=true` jika age melebihi batas.
7. Update `last_used_at` secara throttled dan tulis audit/security log tanpa raw token.

Contoh POS 200:

```json
{
  "data":{"outlet_id":"60000000-0000-4000-8000-000000000001","outlet_name":"Nitromax Surabaya 01","device_id":"d0000000-0000-4000-8000-000000000001","hardware_id":"a1b2c3d4e5f6","measurement_id":"10000000-0000-4000-8000-000000000004","measured_at":"2026-08-31T11:15:42.000Z","nitrogen_percent":99.721,"oxygen_percent":0.279,"quality":"stable","age_seconds":18,"is_stale":false},
  "meta":{"request_id":"7a000000-0000-4000-8000-000000000001","server_time":"2026-08-31T11:16:00.000Z","freshness_limit_seconds":86400}
}
```

Kontrak status tidak boleh dibuat berbeda antardeveloper:

- Belum pernah ada hasil stable untuk outlet: `404 MEASUREMENT_NOT_FOUND`.
- Hasil ada tetapi lebih tua dari freshness limit: tetap `200`, `is_stale=true`, dan `age_seconds` aktual. POS yang memutuskan apakah transaksi boleh dilanjutkan.
- Device sedang offline: tidak mengubah status HTTP selama record stable masih ada; response tetap berasal dari database.
- Token valid tetapi outlet di luar scope/tidak ada: `404 OUTLET_NOT_FOUND` tanpa menjelaskan apakah resource sebenarnya ada.
- Hanya measurement `failed` yang tersedia: diperlakukan belum ada hasil stable dan menghasilkan `404 MEASUREMENT_NOT_FOUND`.

### 10.5 HTTP behavior

- `202` untuk command dibuat; body berisi message ID/status URL.
- `200/201` untuk CRUD synchronous.
- `401` belum login, `403` permission/owner, `404` resource di luar scope juga boleh disamarkan, `409` conflict/revision/device busy, `422` validation, `429` rate limit.
- Header `Idempotency-Key` wajib untuk command creation; duplicate key+same body mengembalikan command lama, body berbeda menghasilkan 409.
- OpenAPI dan examples harus cocok dengan implementation test.

---

### 10.6 Binding HTTP ke MQTT dan DTO

Endpoint command mengubah request terotorisasi menjadi name/data pada bagian 2–6. Backend menetapkan message_id, issued_at/expires_at, hardware target, actor, dan owner/outlet context. HTTP 202 berarti permintaan dibuat, bukan measurement/restart/deployment sudah sukses. Consumer menyelesaikan lifecycle; request HTTP tidak menunggu broker tanpa batas.

GET /commands/{message_id} memeriksa scope command asal. UUID yang diketahui bukan jalan membaca tenant lain. Error/Wi-Fi detail tetap mengikuti redaction dan permission khusus. Realtime wajib mengikuti policy yang sama.

POS mengambil hasil final tersimpan. data.nitrogen_percent memetakan measurements.nitrogen_percent_calculated, data.oxygen_percent memetakan O2 terkalibrasi hasil tersebut; bukan sensor projection terbaru. measured_at bersumber waktu hasil; provenance clock invalid dipertahankan, bukan membuat waktu perangkat fiktif.

Freshness POS default 86400 detik; batas konfigurasi 60–2592000 detik menurut V2.4. Hasil stale tetap 200 dengan is_stale=true; keputusan transaksi ada pada POS. Route latest tidak memicu MQTT tersembunyi.

### 10.7 Metadata firmware administratif

V2.4 §23.7 menetapkan lingkungan rilis **staging** dan **production** sebagai metadata administrasi; tidak ada local atau pembatas perangkat tujuan berdasarkan environment. Satu dashboard melayani perangkat percobaan dan operasional. Status released, permission deploy, scope perangkat, dan admission keselamatan tetap wajib.

| Aspek | Ketentuan backend |
|---|---|
| Uniqueness upload | project + version + environment + sha256. Bukan unique version saja. BIN/manifest identik pada environment berbeda dapat menjadi record berbeda apabila tuple uniknya berbeda. |
| draft | Berkas tercatat, belum boleh dipilih untuk deployment baru. |
| released | Berkas diizinkan untuk deployment baru, tetap melalui pemeriksaan perangkat/permission. |
| archived | Dikeluarkan dari pilihan deployment baru; metadata, berkas, dan histori dipertahankan. |
| Promosi | Hanya staging/released → production/released, pada **record yang sama**; ID, versi, BIN, checksum, dan storage path tetap. Tidak perlu upload ulang. |
| Audit promosi | Catatan promosi wajib; actor, waktu, before/after disimpan atomik dengan perubahan. |
| Konflik promosi | Jika record lain project+version+production+sha256 sudah ada, tolak konflik. Jangan merge atau hapus record otomatis. |
| Pemulihan arsip | archived → draft dengan alasan wajib; lalu dapat dirilis kembali melalui aksi release. |
| Penghapusan | Hanya draft yang belum memiliki deployment. Draft hasil pemulihan yang pernah dipakai tetap tidak boleh dihapus. |
| Operasi belum selesai | Archive/delete ditolak selama command terkait queued/published/accepted atau terminal_timeout belum terselesaikan. |
| Snapshot histori | Deployment baru menyimpan release_environment saat dibuat. Histori yang tidak memiliki nilai tetap null; jangan diisi dari environment firmware sekarang. |

Endpoint/DTO promosi dan review deployment mengikuti OpenAPI existing yang diselaraskan §23.7, karena tabel ringkas §26.3 belum menguraikan semua aksi. Pembahasan dan pengujian OTA tetap ditunda; bagian ini melengkapi tanggung jawab backend tanpa menjalankan perubahan firmware perangkat.

---

## 11. RBAC, Tenancy, dan Security

### 11.1 Authorization end-to-end

**Acuan:** V2.4 §25.6/§28/§29. Backend memeriksa permission **dan** owner/device scope pada read/write, export, realtime, download, signed URL, dan command. Menu hiding hanya UX. Superadmin global mengakses lintas owner; role lain mengikuti scope. Perangkat tidak mengirim owner/outlet authority melalui MQTT.

Command: autentikasi actor → permission → owner/device relation → validasi business/state → persist command. Ingest: perangkat dari topic → assignment DB → domain/context. Memindahkan perangkat tidak memindahkan histori measurement lama ke outlet baru. Role custom adalah kumpulan permission, bukan bypass policy.

### 11.2 Role preset dan role custom

Role adalah kumpulan permission. Superadmin dapat membuat role baru dan memilih menu/aksi. Preset awal:

| Role | Scope | Akses ringkas |
|---|---|---|
| `superadmin` | Global | Semua owner/device, akun, role, secret, firmware, audit. |
| `platform_admin` | Global terbatas | Fleet/support tanpa mengubah superadmin. |
| `owner_admin` | Satu/beberapa owner | User owner, outlet, device owner, config sesuai permission. |
| `technician` | Owner/device tertentu | Live sensor, Wi-Fi, calibration, fault, OTA bila diberikan. |
| `operator` | Owner/device tertentu | View dan measurement start/cancel. |
| `viewer` | Owner/device tertentu | Read-only tanpa secret. |

Role pada tabel di atas hanya untuk **akun manusia** yang dapat login ke dashboard. `pos_client` tidak boleh dibuat sebagai user/password dashboard karena POS adalah aplikasi mesin dan memerlukan lifecycle credential yang berbeda.

### 11.3 POS API service client

POS Nitromax direpresentasikan sebagai record `api_clients`, bukan `users`. Satu service client mempunyai raw bearer token, permission minimal, dan satu atau beberapa outlet scope.

Aturan lifecycle:

1. `superadmin` atau user yang mempunyai `api_clients.manage` membuat client, memberi nama yang dapat diaudit, memilih expiry, lalu memilih owner/outlet yang boleh diakses.
2. Server membuat 32 random byte dari cryptographically secure random generator lalu mengodekannya base64url dengan prefix `np_pos_`. Contoh bentuk: `np_pos_{43-karakter-base64url}`. Raw token ditampilkan **satu kali**. Database menyimpan `token_prefix` untuk identifikasi UI dan `token_hash = SHA-256(raw_token)` sebagai 64 hexadecimal; lookup dan comparison tidak boleh mencatat raw token. Token lama tidak dapat dibaca kembali.
3. Raw token dipasang pada konfigurasi POS dan dikirim melalui header `Authorization: Bearer ...` ke route final bagian 10.4.
4. Rotate menghasilkan token baru dan langsung mencabut token lama secara transaction; disable/revoke menghentikan seluruh akses berikutnya. `expires_at` boleh null untuk integrasi legacy, tetapi UI harus menampilkan warning; bila diisi, request pada atau setelah expiry ditolak `401`.
5. Dashboard menampilkan status, prefix, scope, expiry, last used, creator, dan audit; dashboard tidak pernah menampilkan ulang raw token.
6. Service client POS V1 hanya mempunyai `pos.measurements.read`; ia tidak boleh login dashboard, melihat daftar device, memulai measurement, membaca Wi-Fi, menerima firmware URL, atau publish MQTT.
7. Scope boleh satu atau beberapa outlet milik owner yang sesuai. Menambahkan outlet tenant lain tanpa owner relation harus ditolak database/service validation.

Dengan desain ini, banyak outlet tidak menghasilkan banyak endpoint source-code. Yang bertambah hanya record scope di database; URL tetap satu pola dengan UUID outlet sebagai parameter.

Request create client menerima `name` 1–120 karakter, `outlet_ids` array 1–100 UUID unik, dan `expires_at` ISO 8601/null. Permission POS tidak dipilih bebas dari browser; service backend menetapkan allowlist `pos.measurements.read` untuk jenis client `pos`.

```json
{
  "name":"POS Nitromax Owner Surabaya",
  "outlet_ids":["60000000-0000-4000-8000-000000000001"],
  "expires_at":null
}
```

Response create `201` berikut adalah satu-satunya waktu field `token` ada. Response list/detail berikutnya wajib menghilangkan `token`:

```json
{
  "data":{"id":"70000000-0000-4000-8000-000000000001","type":"pos","name":"POS Nitromax Owner Surabaya","token":"np_pos_AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8","token_prefix":"np_pos_AAECAwQF","status":"active","permission_keys":["pos.measurements.read"],"outlet_ids":["60000000-0000-4000-8000-000000000001"],"expires_at":null},
  "meta":{"token_shown_once":true}
}
```

Token pada contoh adalah fixture dokumentasi yang dapat ditebak dan dilarang digunakan pada staging/production.

### 11.4 Permission minimum

`owners.manage`, `outlets.manage`, `users.manage_global`, `users.manage_owner`, `roles.manage`, `api_clients.manage`, `pos.measurements.read`, `devices.view`, `devices.view_live`, `devices.control`, `devices.assign`, `devices.restart`, `devices.stream`, `measurements.view`, `measurements.start`, `measurements.cancel`, `measurements.export`, `config.view`, `config.update`, `safety.configure`, `wifi.view_secret`, `wifi.update`, `calibration.auto`, `calibration.manual`, `faults.reset`, `firmware.view`, `firmware.manage`, `firmware.download`, `firmware.deploy`, `schedules.view`, `schedules.manage`, `alarms.view`, `audit.view`.

Permission action diperiksa backend. `menu_key` hanya membantu UI menyembunyikan menu yang tidak relevan. `pos.measurements.read` diberikan kepada service client POS, bukan otomatis kepada role user dashboard. `safety.configure` diperlukan selain `config.update` untuk mengubah `pressure.*`.

### 11.5 Secret, credential, dan permukaan integrasi

- Wi-Fi: SSID/password encrypted pada model khusus; plaintext hanya pada proses/endpoint actor berizin dengan audit. Jangan simpan plaintext pada device_messages, log, exception trace, queue monitoring, atau broadcast umum.
- Akun manusia: password hash satu arah, tidak dapat di-reveal. POS: raw token sekali; DB hash+prefix, rotate/revoke atomik. Credential broker dan key aplikasi di environment/secret manager, di luar Git.
- MQTT: TLS, credential service/device, dan ACL. Hardware ID bukan authentication. Worker menerima response/event; perangkat tidak boleh membaca command perangkat lain.
- Firmware: private storage, signed URL terbatas target/firmware/expiry. Redact token/query sensitif. Server menghitung hash/size sendiri, membandingkan manifest dengan BIN.
- HTTP: HTTPS, policy server-side, CSRF untuk flow session dashboard, rate limit, validasi upload, audit actor/IP/user-agent dengan redaction.
- Ingest: batas byte sebelum parse, jangan echo payload invalid sembarang ke log, batasi quarantine/raw_frame/retensi. Teks formula/reason/raw_frame/message tidak dieksekusi sebagai kode/query.

Permission firmware tidak disimpulkan dari environment administratif. Preset technician pada V2.4 menyebut OTA bila diberikan, bukan otomatis boleh. Penetapan akun/role khusus OTA merupakan keputusan administrasi terpisah; dokumen ini tidak memberikan akses baru.

---

## 12. Server, Scheduler, dan Operasional

### 12.1 Komponen yang harus berjalan

**Acuan:** V2.4 §24–29, [deployment](deployment.md), dan [operations runbook](operations-runbook.md). Gunakan process manager, health check, dan auto-restart. Web server aktif tidak membuktikan worker/scheduler aktif.

| Komponen | Tanggung jawab | Bukti sehat |
|---|---|---|
| HTTP/API/dashboard | Auth, projection/history, validasi dan enqueue. | HTTP health/error/latency; HTTP200 bukan bukti MQTT. |
| MySQL | Lifecycle/dedup/domain/scope/audit. | Koneksi/transaksi/lock/slow query/index/disk/backup. |
| Queue/cache/lock | Publish job, backoff, lock/invalidation. | Queue depth/age, failed jobs, koneksi, lock stale. |
| Broker | TLS/ACL, retained/LWT, QoS, persistent session. | Connection/session/queue persistence/storage. |
| Publisher | Exact command bytes dengan lock/retry sampai expiry. | created→published latency, ACK/failure, job age. |
| Subscriber | Validasi/dedup/transaksi/projection/broadcast. | Connected/subscribed, last receipt, ingest lag, quarantine. |
| Scheduler | Expiry/terminal reconciliation, schedule occurrence, cleanup. | Heartbeat dan eksekusi task terakhir; daftar task belum bukti berjalan. |
| Realtime jika dipakai | Broadcast setelah commit kepada subscriber berizin. | Auth channel, lag/reconnect, projection fallback. |
| Private storage | BIN dan backup. | Kapasitas, permission, checksum, download/restore. |

### 12.2 Scheduler measurement dan timeout

Scheduler measurement memakai layanan command yang sama dengan API: scope, parameter, guard operasi aktif, dan kebijakan offline konsisten. Simpan timezone; occurrence memakai waktu terdefinisi dan unique `(schedule_id, scheduled_for)` agar dua proses/restart tidak menggandakan pengukuran. Uji DST/timezone meskipun outlet utama WIB.

Run yang berhasil membuat command **bukan** measurement sukses. Telusuri run → command → terminal measurement; gagal sebelum command berbeda dari gagal setelah accepted. Offline/busy dicatat sesuai kebijakan disahkan, bukan diulang/ditunda selamanya. UI histori jadwal dan detail alasan run bukan keputusan baru dalam pekerjaan ini; jangan menyatakan fitur tambahannya sudah implemented.

Timeout task memeriksa nonterminal secara batch ber-index. Sebelum accepted gunakan expires_at; setelah accepted gunakan deadline terminal+grace, bukan expires_at. Gunakan transaksi/guard agar race scheduler dan response tidak menimpa terminal sah. Buktikan scheduler menjalankan task, bukan hanya terdaftar di source.

### 12.3 Skala ratusan outlet

V2.4 menyatakan satu subscriber stable persistent-session client ID dapat cukup untuk ratusan perangkat throughput rendah; bukan jaminan kapasitas tanpa uji. Dashboard membaca projection; tiap tab tidak boleh memicu polling perangkat tersembunyi. Stream eksplisit dan bounded; tidak ada publish aplikasi periodik saat idle.

Scale-out memerlukan strategi: shared subscription bila didukung atau satu subscriber mendistribusikan job internal. Jangan menjalankan wildcard consumer identik tanpa desain session/partition/dedup karena pesan terduplikasi atau client saling memutus. Unique constraint DB tetap wajib.

Prioritaskan alarm/terminal terhadap sample/progress. Ukur latency, queue age, ingest lag, conflict/duplicate, DB lock dan I/O. Uji 100–500 simulator sesuai test plan; 10/50/100 dashboard aktif dapat menjadi skenario kapasitas, bukan angka kelulusan terbukti. Jangan menyatakan gaya CSS/card membebani server tanpa bukti query/request/CPU.

### 12.4 Observability, backup, dan insiden

Metric minimum: koneksi/reconnect broker, last message, count per name/QoS, invalid/unknown/quarantine/duplicate/conflict, created→published→accepted→terminal latency, gap/out-of-order/stale connection_seq, queue depth/failure, online count, measurement failure, OTA failure/rollback. Korelasi log memakai request/command/device ID tanpa credential.

Runbook membedakan broker offline, subscriber mati, publisher tertahan, DB gagal, scheduler berhenti, dan perangkat tidak merespons. HTTP200 dengan published terus-menerus belum membuktikan perangkat aktif: periksa receipt, worker, timeout task dan koneksi.

Backup DB harian dan private firmware storage, lindungi key enkripsi, uji restore. Migration melalui job terkontrol sekali, bukan schema manual phpMyAdmin. Health sesudah deploy mencakup worker/scheduler. Dokumen ini tidak menjalankan operasi runtime tersebut.

---

### 12.5 Susunan deployment dan health endpoint

Production minimum V2.4: Nginx + PHP-FPM untuk web, queue worker, satu MQTT consumer terkoordinasi, scheduler singleton, Redis persisten sesuai kebutuhan queue, MySQL, private firmware storage, broker dengan retained/LWT dan persistent-session queue durable, serta process manager auto-restart/log rotation. Pertahankan versi dependency yang dikunci proyek; dokumen ini tidak meminta upgrade.

| Pemeriksaan | Arti | Batas bukti |
|---|---|---|
| GET /up | Proses web hidup. | Tidak membuktikan DB, broker, subscriber, atau scheduler sehat. |
| GET /health/ready | Database dan Redis tersedia. | Readiness web tidak harus bergantung broker bila API baca masih dapat bekerja. |
| Heartbeat worker internal | MQTT connected dan loop worker hidup. | Tetap ukur receipt/queue lag; koneksi saja belum menjamin handler berhasil commit. |
| Heartbeat scheduler/task terakhir | Tick dan task terkait benar-benar dieksekusi. | Task terdaftar di source bukan bukti runtime aktif. |

Action perangkat harus memberi error jelas bila publisher unavailable. Freshness POS dibaca dari POS_MEASUREMENT_FRESHNESS_SECONDS, integer 60–2592000 dengan default86400; nilai invalid membuat boot/deployment/readiness gagal, bukan menjadi nol diam-diam. Override production memerlukan change record dan regression test stale.

MQTT TLS merupakan target integrasi; jika broker existing belum mendukung, V2.4 mengharuskan risiko dicatat, jaringan dibatasi VPN/private LAN, dan rencana migrasi. Credential unik per device sangat direkomendasikan, ACL per hardware tetap berlaku. SHA-256 memverifikasi kesesuaian BIN tetapi tidak membuktikan publisher tepercaya jika server disusupi; signed firmware/Secure Boot merupakan hardening terpisah, bukan fitur yang diasumsikan sudah ada.

---

## 13. Pengujian & Kriteria Penerimaan

### 13.1 Matriks pengujian backend

**Acuan:** V2.4 §32–34 dan [test plan](test-plan.md). Inspeksi source, contract test, backend test, integrasi broker, load test, HIL, dan production gate adalah bukti berbeda. Test dokumentasi tidak menggantikan HIL.

| Area | Kasus minimum | Bukti |
|---|---|---|
| MQTT | 16 command/16 event, seluruh JSON, missing/unknown/type/range, payload4096/4097, data budget, ID operasi, tanpa ttl_ms/protocol_version/estimated. | Schema dan semantik lintas field/stage. |
| Topic parser | 3 segmen, hardware lowercase12, response/event; negative uppercase/separator/version/extra/empty/trailing slash. | Unit positive/negative. |
| HTTP | Auth/policy,202 belum sukses,idempotency same/different body,pagination/rate limit. | Feature test DB test. |
| Lifecycle | accepted+terminal, terminal tanpa accepted, late accepted, duplicate/conflict, expired/terminal_timeout kemudian late terminal. | Tidak ada regresi/side effect ganda. |
| Cancel/stop | Cancel completed+start failed; stop completed+stream completed; mismatch/not active; arrival terbalik. | Dua lifecycle dengan ID masing-masing. |
| Connection | LWT sequence0, stale boot/connection, delayed FSM, reconnect tanpa boot, retry, alarm koneksi lama. | Projection terlindungi, histori tersimpan. |
| Snapshot saat restart | Perangkat aktif/online dengan FSM restarting tetap dapat dimintai snapshot; permission/scope/input/offline tetap diperiksa. Uji integrasi mencakup komunikasi yang masih tersedia dan reboot yang memutus respons. | Tidak ada penolakan khusus karena restarting; respons diproses bila tersedia, jika tidak gunakan lifecycle/timeout existing tanpa sukses buatan. Kriteria uji, bukan klaim kelulusan. |
| Measurement | Stable, timeout failed, pressure rejection/trip, gap sample, config/assignment snapshot. | Hanya completed stable masuk POS. |
| Config/calibration | Revision/range/type/cross-field/atomicity, pressure permission, factor dedicated, persist failure. | Mirror tidak berubah karena request gagal. |
| Wi-Fi | Secret permission/audit/redaction/encryption, factory immutable, verify/commit/rollback. | Plaintext tidak bocor; authorized endpoint bekerja. |
| Tenancy | Cross-owner/device endpoint/export/realtime/secret/firmware/POS; superadmin. | 403/404 tanpa kebocoran resource. |
| POS | Stable/stale/no result/failed-only/offline,multi-outlet,rotate/expire token,wrong transport. | DB saja, tidak MQTT, satu route, hash/scope benar. |
| Scheduler | Occurrence unik restart/concurrency/timezone,offline/busy,heartbeat,race timeout-terminal. | Tidak duplikat atau menimpa terminal. |
| Broker/worker | Restart broker/DB/queue/worker; terminalQoS1 ketika subscriber offline. | Persistent session mengirim setelah pulih. |
| Load | 100–500 simulator,reconnect storm,burst sample,dashboard paralel. | Latency/queue/CPU/I/O terukur; alarm tidak terhambat. |
| Firmware metadata | Hash/size/manifest,uniqueness,status/delete/restore/promotion audit,signed URL. | Test backend bukan bukti OTA hardware lulus. |
| Integrasi perangkat | Pressure trip,reboot recovery,OTA postboot/rollback,network loss. | Bukti tim firmware/HIL pada sesi berizin. |

### 13.2 Definition of Done tim backend

- Instalasi dari README menghasilkan API/dashboard, publisher, subscriber, scheduler berjalan dan health dapat diperiksa.
- Migration/seeder/test relevan lulus pada DB test; RBAC dan scope lulus cross-tenant.
- Semua payload dikenal tervalidasi/terpetakan/terdeduplikasi. accepted dan terminal dengan ID sama hidup bersama; konflik tidak menimpa terminal pertama.
- Hasil domain mengikuti terminal response; event memperbarui histori/projection sesuai fungsinya.
- POS service client terpisah, bearer hash, rotate/revoke, outlet scope, route final dinamis.
- Secret redaction, backup/restore, process restart, scheduler, observability memiliki bukti uji.
- Schema, fixture, dokumentasi, OpenAPI, firmware, simulator, worker, UI selaras; perbedaan dicatat dan diselesaikan melalui pengesahan kontrak.
- Rilis melampirkan hasil test dan batas bukti. Keberadaan source tidak dianggap kelulusan integrasi/HIL/production.

### 13.3 Pemeriksaan dokumen

Perubahan dokumen diperiksa dengan parser blok JSON, schema MQTT existing, inventaris name, batas byte, korelasi ID, link lokal, whitespace dan UTF-8. npm test dari contracts menguji fixture/OpenAPI, tetapi tidak otomatis membaca contoh Markdown. Contoh dokumen perlu diekstrak lalu dipilih schema berdasarkan envelope/name/status. Lolos schema tidak menggantikan review semantik karena sebagian nested object belum dirinci.

---

## 14. Ketidaksesuaian, Batas Kontrak, dan Referensi

### 14.1 Register yang perlu diketahui tim backend

Register membedakan koreksi reference format, batas rincian V2.4, dan kelemahan schema. Pekerjaan ini tidak mengubah spesifikasi, schema, code, atau runtime.

| ID | Temuan | Perlakuan/tindak lanjut |
|---|---|---|
| G01 | Reference UUID37 dan beberapa batas string berbeda. | UUID wire36, name39, version23, error code39/message159; kapasitas buffer C bukan panjang nilai JSON. |
| G02 | Reference error.details opsional. | Wajib objek saat error, {} jika kosong, ≤512byte. |
| G03 | Schema nested snapshot/config/item Wi-Fi belum rinci. | Tabel mengikuti V2.4; test semantik tetap perlu. Pembaruan schema pekerjaan terpisah. |
| G04 | Snapshot memory belum mempunyai rincian field normatif. | Object opaque bounded; jangan mengarang field heap/RAM. Mapping terstruktur perlu keputusan kontrak. |
| G05 | Snapshot contoh meminta6 section tetapi response juga identity. | Contoh dokumen menambah identity pada request; tidak berarti identity selalu implicit. |
| G06 | Contoh envelope FSM melewatkan command_id yang diwajibkan nullable oleh katalog event. | Gunakan contoh §12 dengan key command_id; null berbeda dari hilang. |
| G07 | config.update value schema {} permisif. | Validasi tipe/range29field dan relasi; calibration.factor tidak boleh ditulis di sini. |
| G08 | Failure §11.17/11.18 lebih rinci daripada required schema. | Tabel per varian mengikuti V2.4; pressure failure/reset perlu validasi semantik. |
| G09 — selesai | Pengecualian restarting untuk snapshot pada §13.6 dikoreksi pada 19 November 2026 sesuai keputusan pengguna, selaras dengan §8.3 dan implementasi snapshot existing. | Snapshot boleh pada semua state, termasuk restarting, selama komunikasi/pemrosesan tersedia. Pemeriksaan permission, scope, perangkat aktif/online, validasi pesan, dan aturan waktu tetap berlaku; reboot dapat memutus respons. Penyelarasan dokumentasi V2.4, tanpa perubahan kode atau klaim kelulusan uji perangkat. |
| G10 — selesai | Ketentuan lama tentang izin tambahan downgrade diselaraskan dengan keputusan pengguna dan implementasi existing pada 19 November 2026. | Upgrade dan downgrade sama-sama memakai firmware.deploy dengan scope perangkat yang sesuai. allow_downgrade tetap menjadi persetujuan eksplisit untuk versi lebih rendah. Koreksi dokumentasi; Role Project tetap V2.4, tanpa perubahan kode/kontrak payload. |
| G11 | Tabel HTTP§26.3 tidak menguraikan semua promosi/restore/review §23.7. | Selaraskan ketentuan terbaru dan OpenAPI; jangan menebak route baru. |
| G12 | Model DB normatif belum tentu sama nama fisik ORM/migration. | Dokumen merupakan target mapping, bukan klaim seluruh kolom/constraint terpasang. |
| G13 | Reference hanya sebagian event. | Lengkapi16event V2.4 tanpa event terminal duplikat. |

### 14.2 Sumber dan pemeliharaan

- [Role Project V2.4](role-project-v2.4.md): normatif, terutama §6–13, §16.4, §18–23, §24–30, §32–35.
- [PROJECT_STATUS](../PROJECT_STATUS.md): posisi pekerjaan/asal bukti; bukan revisi produk.
- [Arsitektur](architecture.md), [MQTT contract](mqtt-contract.md), [test plan](test-plan.md).
- [Command envelope](../contracts/mqtt/command-envelope.schema.json), [response envelope](../contracts/mqtt/response-envelope.schema.json), [event envelope](../contracts/mqtt/event-envelope.schema.json); schema spesifik pada subfolder commands/responses/events.
- [OpenAPI](../contracts/http/openapi.yaml) dan [validator kontrak](../contracts/validate-contracts.mjs).
- [Panduan backend](../backend/AGENTS.md), [deployment](deployment.md), [operations runbook](operations-runbook.md), [release process](release-process.md).
- Rangkuman publish-subscribe.md dari pengguna: acuan gaya Publish/Subscribe dan tabel lima kolom, bukan pengganti V2.4.

Perubahan kontrak ditelusuri ke schema/fixture, firmware producer, backend publisher/consumer, simulator, HTTP DTO bila terdampak, database, UI, dokumentasi, dan test. Perubahan produk perlu pengesahan; field baru dari satu codebase bukan revisi spesifikasi otomatis.

**Batas pekerjaan:** dokumentasi saja; tidak menjalankan migration, scheduler, worker, simulator broker, command perangkat, upload, atau OTA. Tidak mengubah UI/master specification. Dokumen menguraikan tugas dan target kontrak backend untuk implementasi/pengujian berikutnya.
