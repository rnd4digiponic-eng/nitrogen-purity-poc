# Nitrogen Purity — Role Project & System Requirements V2.4

**Revisi dokumen:** V2.4  
**Tanggal:** 16 September 2026  
**Status:** Implementation Specification / kontrak lintas tim / master prompt pembangunan proyek  
**Target pembaca:** Firmware, MQTT Worker, HTTP API, Dashboard, Database, DevOps/Server, QA, PM, dan Technical Lead  
**Perangkat:** ESP32 DevKit V1 30-pin / ESP32-WROOM-32, Flash 4 MB, SRAM 520 KB  
**Sensor:** LuminOx LOX-02-F, UART 3,3 V TTL  
**Jaringan:** Wi-Fi, MQTT, HTTPS  
**Backend:** Laravel modular monolith; satu repository, beberapa process  

---

## Riwayat singkat perubahan dokumen

Bagian ini membantu anggota tim yang langsung menerima V2.4 tanpa pernah membaca versi sebelumnya. Nomor versi di bawah merupakan versi **dokumen arsitektur**, bukan versi firmware perangkat, versi HTTP API, ataupun versi file BIN.

| Versi | Konteks dan perubahan utama | Status implementasi |
|---|---|---|
| **V1** | Rancangan awal masih memakai banyak topik MQTT berdasarkan fungsi, publish sensor/status secara periodik, dan beberapa asumsi proses yang belum sesuai dengan karakter hardware final. V1 menjadi bahan diskusi awal dan belum pernah diterapkan sebagai codebase production. | Tidak diimplementasikan. |
| **V2** | Arsitektur dirombak menjadi tiga topik per perangkat: `command`, `response`, dan `event`. Komunikasi diubah menjadi event-driven/on-demand. Base MAC ESP32 dipilih sebagai identitas teknis perangkat. | Rancangan arsitektur pengganti V1. |
| **V2.1** | Kontrak diperinci: seluruh katalog command/response/event dan contoh JSON, FSM tanpa recovery aktif, stability window, auto/manual calibration, Wi-Fi failover tiga profil, dual-core FreeRTOS, backend Laravel, RBAC, owner scope, database, serta OTA MQTT + HTTPS. | Baseline teknis sebelum evaluasi hardware-final. |
| **V2.2** | Menambahkan glosarium lengkap, menghapus segmen `v2` dari topik MQTT, mengunci ESP32 DevKit V1 30-pin/4 MB/520 KB, mengunci mapping GPIO PCB, menghapus DS3231, mengevaluasi ulang SRAM/partition OTA, merinci layout LCD 20×4, dan memperluas analisis serta edge-case pada Bab 3. | Baseline sebelum audit keselamatan tekanan dan kontrak POS. |
| **V2.3** | Menambahkan interlock overpressure berbasis pembacaan tekanan absolut LuminOx, mengunci rangkaian digital buzzer/solenoid sesuai PCB, membersihkan parser topik MQTT dari segmen versi yang tersisa, dan mengunci POS API sebagai satu route dinamis dengan `outlet` pada URL serta service token berscope. | Baseline sebelum pembekuan lifecycle pesan dan concurrency. |
| **V2.4** | Membekukan kontrak lifecycle akhir: operation ID memakai `message_id` command pemulai; response `accepted` dan terminal memakai ID yang sama; event terminal duplikat dihapus; measurement timeout selalu `failed`; cancel/stop wajib menutup lifecycle command asal; `sequence` dan `connection_seq` dipisahkan; LWT dan `device.booted` diperjelas; `ttl_ms` dihapus; validasi waktu memakai `issued_at`/`expires_at` dengan urgent NTP sync; satu operasi mutating/asynchronous pada satu waktu; serta outbox memakai prioritas dan admission control fail-safe. | Dokumen aktif dan menjadi satu-satunya acuan pembangunan codebase V1. |

Aturan migrasi dokumen:

- Tim yang mulai membuat codebase harus memakai V2.4 sebagai satu-satunya acuan aktif.
- Contoh topik, pin, rangkaian aktuator, batas tekanan, lifecycle pesan, atau route API dari dokumen lama tidak boleh dicampur dengan V2.4.
- Jika terdapat perbedaan antara catatan diskusi lama dan V2.4, keputusan V2.4 yang berlaku.
- Perubahan berikutnya harus dicatat sebagai revisi dokumen baru beserta alasan, dampak firmware/backend, dan kebutuhan migrasinya.

---

## 0. Glosarium dan istilah teknis

Dokumen ini sengaja rinci. Anggota junior dapat membacanya dari awal, sedangkan anggota senior dapat langsung menuju tabel kontrak, algoritma, atau acceptance test.

Dokumen V2.4 memakai kata normatif berbahasa Indonesia **wajib**, **dilarang**, **sebaiknya**, dan **boleh** secara konsisten. Kata **wajib** dan **dilarang** adalah aturan implementasi yang harus dipenuhi; **sebaiknya** adalah rekomendasi kuat yang hanya boleh disimpangi dengan alasan teknis tertulis; sedangkan **boleh** adalah pilihan implementasi yang tidak mengubah kontrak sistem.

| Istilah/singkatan | Kepanjangan | Penjelasan dalam proyek ini |
|---|---|---|
| **ACL** | *Access Control List* | Daftar aturan pada broker MQTT yang menentukan topik mana yang boleh di-subscribe atau di-publish oleh suatu akun. Perangkat hanya boleh mengakses topiknya sendiri. |
| **API** | *Application Programming Interface* | Jalur komunikasi terstruktur antara dashboard/POS dan backend melalui HTTPS. Dashboard tidak berkomunikasi langsung dengan broker MQTT. |
| **API service client** | — | Identitas untuk aplikasi/mesin yang memanggil API, bukan akun manusia. POS memakai client ini dengan token dan outlet scope; client tidak dapat login ke dashboard. |
| **Backend** | — | Aplikasi server yang menangani API, autentikasi, database, MQTT Worker, schedule, audit, dan orchestration command. |
| **Base MAC Address** | *Base Media Access Control Address* | Alamat dasar unik yang tersimpan pada eFuse ESP32. Nilai ini dinormalisasi menjadi `hardware_id` 12 karakter hexadecimal lowercase. |
| **Base64url** | *Base64 URL-safe encoding* | Encoding teks yang memakai karakter aman untuk token/URL. Ia hanya mengubah bentuk byte random, bukan mengenkripsi data. |
| **Bearer token** | — | Secret yang dikirim pada header HTTP `Authorization: Bearer ...`. Pihak yang memegang token dianggap memiliki akses sesuai permission/scope, sehingga token harus dijaga seperti password. |
| **BIN** | *Binary Firmware File* | File hasil compile firmware yang ditulis ke flash ESP32, termasuk saat OTA. |
| **Boot** | — | Proses sejak ESP32 menyala/reset sampai seluruh konfigurasi, task, sensor, dan output aman berhasil diinisialisasi. |
| **Broker MQTT** | — | Server perantara MQTT. Publisher mengirim pesan ke broker, kemudian broker mendistribusikannya kepada subscriber topik terkait. |
| **Callback** | — | Function yang dipanggil otomatis ketika sebuah kejadian terjadi, misalnya saat payload MQTT diterima. Callback harus singkat dan tidak boleh menjalankan proses blocking. |
| **CI** | *Continuous Integration* | Proses otomatis untuk build dan menjalankan test setiap perubahan code agar kesalahan terdeteksi sebelum merge/release. |
| **CRC** | *Cyclic Redundancy Check* | Nilai pemeriksa integritas data. Firmware menghitung ulang CRC saat membaca NVS/outbox; jika hasil berbeda, data dianggap korup dan tidak langsung digunakan. CRC mendeteksi kerusakan data, tetapi bukan mekanisme keamanan atau enkripsi. |
| **CRUD** | *Create, Read, Update, Delete* | Empat operasi dasar pengelolaan data, misalnya membuat, melihat, mengubah, dan menghapus/mengarsipkan file firmware. |
| **Command** | — | Pesan permintaan dari backend kepada satu mesin, misalnya `measurement.start`. Command selalu mempunyai `message_id`, masa berlaku, dan parameter. |
| **Command acceptance window** | — | Rentang waktu dari `issued_at` sampai `expires_at` ketika command masih boleh mulai diterima. Rentang ini bukan durasi operasi. Setelah response `accepted`, batas proses memakai timeout monotonic milik operasi. |
| **Connection sequence** | — | Counter `uint32_t` per boot yang bertambah tepat sebelum setiap percobaan MQTT CONNECT. Field `connection_seq` membantu backend membedakan LWT dari koneksi lama dan status koneksi yang lebih baru. |
| **Correlation** | — | Cara menghubungkan command dengan response melalui `message_id` yang sama. |
| **Database/DB** | *Database* | Penyimpanan data terstruktur pada MySQL untuk owner, outlet, device, command, hasil measurement, konfigurasi, firmware, dan audit. |
| **Deduplikasi** | — | Proses mendeteksi pesan dengan `message_id` yang sudah pernah diproses agar QoS 1 atau retry tidak menjalankan aksi fisik dua kali. |
| **DHCP** | *Dynamic Host Configuration Protocol* | Mekanisme router memberikan IP address, gateway, dan DNS kepada ESP32 setelah Wi-Fi tersambung. |
| **DNS** | *Domain Name System* | Sistem yang menerjemahkan nama host seperti `api.example.com` menjadi IP address. |
| **DS3231** | — | IC *Real-Time Clock* eksternal dengan backup battery. PCB referensi pernah memuat rangkaian ini, tetapi hardware/firmware Nitrogen Purity V1 tidak menggunakannya; waktu kalender hanya berasal dari NTP dan clock internal ESP32. |
| **eFuse** | *Electronic Fuse* | Memori konfigurasi satu-kali-program pada chip ESP32 yang antara lain menyimpan Base MAC Address dari pabrik. |
| **ESP32** | *Espressif Systems 32-bit microcontroller family* | Mikrokontroler utama proyek. Varian hardware yang dikunci adalah ESP32-WROOM-32 pada DevKit V1 30-pin dengan flash 4 MB, total SRAM 520 KB, dua core, dan tanpa PSRAM. |
| **Event** | — | Pesan dari mesin akibat kejadian spontan, perubahan state, alarm, atau progress/live data, misalnya `fsm.changed`, `alarm.raised`, atau `measurement.sample`. Event tidak mengulang hasil terminal command; hasil resmi command selalu berada pada topik `response`. |
| **Event-driven** | — | Pola komunikasi yang mengirim data hanya ketika ada kejadian bermakna. Mesin tidak mengirim sensor/status rutin saat tidak ada kebutuhan. |
| **Fail-safe** | — | Kondisi aman ketika terjadi kegagalan. Pada proyek ini kondisi utama fail-safe adalah solenoid tidak memperoleh daya dan tertutup. Keamanan harus berasal dari kombinasi hardware dan firmware, bukan hanya perintah software. |
| **Failover** | — | Perpindahan otomatis dari profil Wi-Fi yang gagal ke profil berikutnya: primary, backup, lalu factory. |
| **Flow restrictor/orifice** | — | Komponen pasif dengan bukaan tetap yang membatasi laju aliran gas walaupun regulator bermasalah. Ukurannya harus ditentukan dari uji/rating sistem, bukan dari source code. |
| **Firmware** | — | Program C/C++ yang berjalan pada ESP32 dan mengendalikan sensor, FSM, jaringan, penyimpanan, buzzer, LCD, serta solenoid. |
| **Flash Memory** | — | Memori non-volatile tempat program, partition OTA, NVS, dan LittleFS disimpan. Hardware final mempunyai flash 4 MB. |
| **FSM** | *Finite State Machine* | Model logika berbasis state. Mesin hanya boleh berada pada satu state utama dan berpindah melalui transisi yang sudah ditetapkan, sehingga measurement, calibration, OTA, dan aktuator tidak bertabrakan. |
| **FreeRTOS** | *Free Real-Time Operating System* | Sistem operasi real-time yang digunakan ESP32 untuk menjalankan beberapa task dengan priority, queue, mutex, dan pinning core. |
| **GPIO** | *General-Purpose Input/Output* | Pin digital ESP32 untuk membaca atau mengendalikan perangkat luar. Contoh: GPIO25 mengendalikan solenoid. |
| **Hardware ID** | *Hardware Identifier* | Identitas teknis dari Base MAC/eFuse UID yang diformat menjadi 12 hexadecimal lowercase tanpa colon. Digunakan sebagai unique field database dan bagian path topik MQTT. |
| **Heap** | — | Area SRAM yang dialokasikan secara dinamis saat program berjalan. Fragmentasi atau heap yang terlalu kecil dapat menyebabkan gagal TLS, JSON, atau restart. |
| **HIL** | *Hardware-in-the-Loop* | Pengujian dengan firmware dan hardware asli, bukan hanya unit test di komputer. |
| **HTTP/HTTPS** | *Hypertext Transfer Protocol / HTTP Secure* | Protokol request-response untuk API dan download OTA. HTTPS menambahkan TLS agar data terenkripsi dan server dapat diverifikasi. |
| **I2C** | *Inter-Integrated Circuit* | Bus komunikasi dua kabel: SDA untuk data dan SCL untuk clock. LCD 20×4 memakai bus ini pada GPIO21/GPIO22. |
| **Internal RTC/Clock** | *Internal Real-Time Clock/Clock* | Sumber waktu internal ESP32 selama perangkat menyala. Tidak memiliki battery backup pada desain ini; setelah cold boot waktu kalender dianggap belum valid sampai NTP sukses. |
| **Interlock** | — | Logika pengaman yang mencegah operasi dimulai atau segera menghentikannya ketika kondisi tidak aman terdeteksi. Contoh V1 adalah menutup solenoid saat tekanan mencapai batas trip. |
| **IP Address** | *Internet Protocol Address* | Alamat perangkat pada jaringan, misalnya `192.168.1.70`. |
| **JSON** | *JavaScript Object Notation* | Format teks terstruktur untuk payload command, response, dan event. |
| **LittleFS** | *Little File System* | Filesystem pada partition flash ESP32 untuk outbox/persistensi file kecil. |
| **LEDC** | *LED Control peripheral* | Peripheral hardware ESP32 untuk menghasilkan PWM. Peripheral ini tidak dipakai untuk active buzzer proyek karena buzzer cukup dikendalikan digital ON/OFF. |
| **Latched fault** | — | Fault yang tetap aktif setelah kondisi pemicu sesaat hilang. Overpressure tetap latched sampai syarat clear terpenuhi dan command `fault.reset` diterima. |
| **Lowercase** | — | Huruf kecil. Hardware ID hanya memakai `a–f`, bukan `A–F`. |
| **LWT** | *Last Will and Testament* | Pesan offline yang sudah didaftarkan device saat MQTT connect. Broker memublikasikannya jika koneksi device terputus tidak normal. |
| **MAC Address** | *Media Access Control Address* | Nilai identitas jaringan berbentuk enam byte. Contoh `A1:B2:C3:D4:E5:F6` dinormalisasi menjadi `a1b2c3d4e5f6`. |
| **Measurement** | — | Proses membuka solenoid, membaca LuminOx, menilai stabilitas, menutup solenoid, menghitung purity, lalu menyimpan/mengirim hasil. |
| **Message ID** | *Message Identifier* | UUID v4 lowercase. Backend membuat ID command; seluruh response dalam lifecycle command menyalin ID tersebut; ESP32 membuat ID baru untuk setiap event baru. Retry pesan yang sama dilarang membuat ID baru. |
| **Monotonic uptime** | — | Penghitung waktu yang hanya bergerak maju sejak boot, menggunakan `millis()`/tick FreeRTOS. Dipakai untuk interval dan timeout agar perubahan jam NTP tidak mengacaukan proses. |
| **MQTT** | *Message Queuing Telemetry Transport* | Protokol publish-subscribe ringan yang menghubungkan backend dan ESP32 melalui broker. |
| **Mutex** | *Mutual Exclusion* | Mekanisme pengunci agar data bersama tidak dibaca/ditulis dua task pada saat bersamaan. Mutex tidak boleh ditahan ketika operasi lambat berlangsung. |
| **NTP** | *Network Time Protocol* | Protokol sinkronisasi waktu melalui internet. ESP32 mengambil waktu UTC dari NTP setelah Wi-Fi tersedia dan melakukan resinkronisasi berkala. |
| **NVS** | *Non-Volatile Storage* | Memori internal berbasis flash ESP32 untuk menyimpan konfigurasi yang tidak hilang saat listrik mati, seperti Wi-Fi, calibration factor, revision, dan record runtime penting. |
| **On-demand request** | — | Permintaan yang dikirim hanya ketika dashboard/backend membutuhkan data aktual, misalnya `sensor.read` atau `device.snapshot.read`. |
| **Operation ID** | — | Identitas sebuah measurement, stream, atau calibration. V1 tidak membuat UUID tambahan: `measurement_id`, `stream_id`, dan `calibration_id` wajib sama persis dengan `message_id` command yang memulai operasi tersebut. |
| **OTA** | *Over-the-Air* | Pembaruan firmware secara nirkabel. MQTT memicu proses, kemudian ESP32 mengunduh BIN melalui HTTPS ke partition OTA yang tidak aktif. |
| **Outbox** | — | Antrean persisten untuk response/event penting yang belum berhasil dikirim. Pesan dikirim ulang setelah MQTT kembali online. |
| **Owner** | — | Pemilik bisnis nitrogen yang dapat memiliki beberapa outlet, user, dan device. |
| **Outlet** | — | Lokasi bisnis tempat perangkat dipasang. Outlet bukan identitas hardware dan dapat tetap sama ketika ESP32 diganti. |
| **Payload** | — | Isi data yang dibawa oleh pesan MQTT atau HTTP, pada proyek ini umumnya berbentuk JSON. |
| **P0/P1 outbox priority** | *Priority 0 / Priority 1* | Kelas prioritas record persisten pada outbox. P0 adalah pesan keselamatan paling kritis; P1 adalah terminal/alarm penting lain. Angka lebih kecil berarti prioritas lebih tinggi. V1 tidak mempunyai kelas P2 persisten. |
| **PCB** | *Printed Circuit Board* | Papan rangkaian elektronik. Karena PCB sudah diproduksi, mapping GPIO dan jalur aktuator pada V2.4 bersifat tetap/hardware-first. |
| **POS** | *Point of Sale* | Aplikasi transaksi Nitromax yang membaca hasil measurement terakhir melalui HTTPS API backend. |
| **Prakondisi** | — | Syarat yang wajib benar sebelum operasi dimulai, misalnya FSM `idle` sebelum measurement. |
| **Poskondisi** | — | Kondisi yang wajib benar setelah operasi selesai/gagal, misalnya solenoid closed dan response terminal tersimpan. |
| **Publish/Publisher** | — | Mengirim pesan ke suatu topik MQTT/pihak yang mengirimnya. |
| **PUBACK/ACK** | *Publish Acknowledgement / Acknowledgement* | Konfirmasi bahwa publish QoS 1 telah diterima broker atau suatu langkah telah diakui. PUBACK tidak berarti MQTT Worker/database pasti sudah memproses pesan; karena itu broker persistence dan deduplikasi backend tetap diperlukan. |
| **PWM** | *Pulse-Width Modulation* | Teknik mengatur duty cycle sinyal digital untuk menghasilkan daya rata-rata/frekuensi tertentu. PWM tidak digunakan pada active buzzer atau solenoid proyek ini. |
| **QoS** | *Quality of Service* | Tingkat jaminan pengiriman MQTT. QoS 0 adalah best-effort. QoS 1 adalah at-least-once dan dapat menghasilkan duplikat, sehingga deduplikasi tetap wajib. |
| **Queue** | — | Antrean FreeRTOS untuk memindahkan data antar-task tanpa memanggil logic task lain secara langsung. |
| **Raw data** | — | Nilai asli sensor sebelum calibration factor diterapkan. Nilai raw wajib disimpan untuk audit. |
| **RBAC** | *Role-Based Access Control* | Kontrol akses berdasarkan role dan permission, kemudian dibatasi lagi oleh owner/device scope. |
| **Response** | — | Jawaban device terhadap command dengan `message_id` dan `name` yang sama. Statusnya `accepted`, `completed`, `rejected`, atau `failed`. |
| **Retained message** | — | Pesan terakhir yang disimpan broker pada satu topik dan langsung diberikan kepada subscriber baru. Pada proyek ini hanya `device.connection` yang retained. |
| **Retry** | — | Percobaan pengiriman ulang setelah gagal. Retry memakai `message_id` yang sama agar tidak mengeksekusi aksi dua kali. |
| **Safe-stop command** | — | Command yang hanya menghentikan operasi atau membawa sistem menuju keadaan lebih aman, yaitu `measurement.cancel` dan `sensor.stream.stop`. Command ini boleh diproses ketika wall clock belum valid. |
| **Sequence** | — | Counter `uint32_t` urutan event per boot. Counter bertambah satu untuk setiap event baru yang dibuat firmware; retry event yang sama mempertahankan nilai lama. Response tidak memakai dan tidak menaikkan counter ini. Nilai `0` dicadangkan untuk LWT. |
| **Rolling/sliding window** | — | Kumpulan N sampel terbaru yang terus bergeser. Dipakai untuk menghitung range, standard deviation, dan slope sebelum data dianggap stabil. |
| **RSSI** | *Received Signal Strength Indicator* | Indikator kekuatan sinyal Wi-Fi dalam dBm; nilai mendekati nol berarti lebih kuat, misalnya −55 dBm lebih kuat daripada −80 dBm. |
| **SHA-256** | *Secure Hash Algorithm 256-bit* | Nilai hash 32 byte/64 hexadecimal untuk memastikan BIN yang diunduh sama dengan file di server. Berbeda dari CRC, SHA-256 juga dipakai untuk verifikasi integritas yang lebih kuat. |
| **SRAM** | *Static Random-Access Memory* | Memori kerja volatile untuk stack task, heap, buffer MQTT/JSON, dan data runtime. ESP32 pada hardware ini memiliki total SRAM 520 KB; tidak seluruhnya tersedia bagi aplikasi. |
| **SIL** | *Safety Integrity Level* | Tingkat integritas fungsi keselamatan menurut standard industri. Proyek ini tidak mengklaim interlock LuminOx/ESP32 sebagai fungsi SIL-rated. |
| **SST Sensing** | — | Produsen sensor LuminOx dan penerbit datasheet/user guide yang menjadi referensi sensor proyek. Nama produsen bukan nilai konfigurasi firmware. |
| **Stack task** | — | Area SRAM khusus setiap task untuk variable lokal dan pemanggilan function. Stack terlalu kecil menyebabkan overflow/crash; terlalu besar memboroskan SRAM. |
| **Standard deviation** | — | Ukuran seberapa menyebar nilai sampel dari rata-ratanya. Nilai kecil berarti sampel rapat/konsisten dan membantu menentukan steady state. |
| **Subscribe/Subscriber** | — | Mendaftarkan minat pada topik MQTT/pihak yang menerima pesan dari topik tersebut. |
| **TBD** | *To Be Determined* | Parameter belum final karena masih membutuhkan data uji. Dokumen tetap menyediakan nilai awal; perubahan final harus tercatat dan diuji. |
| **Terminal response** | — | Response terakhir sebuah command. Nilainya tepat salah satu dari `completed`, `rejected`, atau `failed`. Satu command tidak boleh mempunyai lebih dari satu terminal response semantik. |
| **TLS** | *Transport Layer Security* | Lapisan keamanan untuk mengenkripsi koneksi HTTPS/MQTT dan memverifikasi identitas server menggunakan certificate. |
| **UART** | *Universal Asynchronous Receiver/Transmitter* | Komunikasi serial TX/RX. ESP32 memakai UART2 untuk LuminOx pada RX GPIO16 dan TX GPIO17. |
| **UTC** | *Coordinated Universal Time* | Zona waktu standar yang disimpan backend dan dikirim dalam timestamp. Konversi ke waktu lokal dilakukan pada tampilan. |
| **UUID** | *Universally Unique Identifier* | Identifier 128-bit yang ditulis sebagai 36 karakter, misalnya untuk `message_id` dan `boot_id`. |
| **Watchdog** | — | Timer pengawas yang me-reset ESP32 jika task penting macet dan tidak memberi tanda hidup. |
| **WebSocket/SSE** | *WebSocket / Server-Sent Events* | Jalur realtime dari backend ke browser. Browser tidak perlu subscribe MQTT langsung. |
| **Worker** | — | Process backend yang berjalan terus-menerus untuk subscribe MQTT atau mengerjakan queue job di luar request HTTP. |
| **AI** | *Artificial Intelligence* | Sistem kecerdasan buatan yang dapat membantu menghasilkan code dari dokumen ini. Hasil AI tetap wajib melewati review, test, dan acceptance criteria yang sama dengan code manusia. |
| **ASCII/UTF-8** | *American Standard Code for Information Interchange / Unicode Transformation Format 8-bit* | Encoding teks. Frame UART LuminOx menggunakan karakter ASCII, sedangkan JSON MQTT menggunakan UTF-8 yang valid. |
| **CA** | *Certificate Authority* | Penerbit sertifikat digital. Root CA yang dipercaya firmware dipakai untuk memverifikasi server HTTPS saat OTA dan broker MQTT TLS. |
| **CPU/LX6** | *Central Processing Unit / Tensilica Xtensa LX6* | Unit pemroses ESP32. Chip ini mempunyai dua core LX6 yang dibagi secara eksplisit antara tugas network/sensor dan application/control. |
| **CSRF** | *Cross-Site Request Forgery* | Serangan yang memaksa browser user mengirim request tanpa niat user. Dashboard web wajib memakai proteksi CSRF bawaan framework. |
| **CSS/JavaScript (JS)** | *Cascading Style Sheets / JavaScript* | Teknologi browser untuk tampilan dan interaksi dashboard. Keduanya tidak boleh menyimpan credential MQTT perangkat. |
| **dBm** | *decibel-milliwatt* | Satuan logaritmik kekuatan sinyal radio yang dipakai untuk nilai RSSI Wi-Fi. Nilainya biasanya negatif. |
| **DST** | *Daylight Saving Time* | Pergeseran jam musiman di sebagian zona waktu. Backend menyimpan UTC; DST hanya diterapkan saat menampilkan waktu lokal jika zona terkait menggunakannya. |
| **ESP-IDF** | *Espressif IoT Development Framework* | Framework dasar resmi ESP32 yang berada di bawah Arduino core dan menyediakan FreeRTOS, partition, OTA, NVS, watchdog, serta API level sistem. |
| **FIFO** | *First In, First Out* | Urutan antrean di mana data yang masuk lebih dahulu diproses lebih dahulu. Dipakai pada ring buffer/queue kecuali prioritas keselamatan menentukan lain. |
| **FK** | *Foreign Key* | Aturan database yang menghubungkan record antartabel, misalnya device ke owner atau outlet, dan mencegah referensi data yang tidak valid. |
| **HTTP verb GET/POST/PATCH/DELETE** | — | Kata kerja HTTP: GET membaca, POST membuat/menjalankan action, PATCH mengubah sebagian data, dan DELETE menghapus atau mengarsipkan sesuai aturan API. |
| **ISO 8601** | *International Organization for Standardization 8601* | Format timestamp seperti `2026-09-04T10:15:30.000Z`; akhiran `Z` berarti UTC. |
| **KB/MB** | *Kilobyte/Megabyte* | Satuan kapasitas. Pada batas memori biner dokumen ini, 1 KiB = 1.024 byte dan 1 MiB = 1.048.576 byte; label 4 MB pada modul mengacu kapasitas flash nominal 4.194.304 byte. |
| **LCD** | *Liquid Crystal Display* | Layar karakter opsional 20 kolom × 4 baris untuk development, demo, dan maintenance. Mesin tetap harus bekerja ketika LCD tidak terpasang. |
| **LuminOx LOX-02-F** | — | Model sensor oksigen flow-through yang mengirim ppO2, O2%, temperature, pressure, dan status melalui UART. Pembacaan `P` adalah tekanan absolut/barometrik; bukan tekanan gauge regulator. |
| **LTS** | *Long-Term Support* | Versi software yang memperoleh dukungan perbaikan dalam jangka lebih panjang dan lebih sesuai untuk server production. |
| **MIME** | *Multipurpose Internet Mail Extensions media type* | Label jenis content HTTP. Upload OTA menerima binary yang sesuai, misalnya `application/octet-stream`, tetapi tetap memverifikasi isi image dan bukan hanya nama/MIME. |
| **MySQL/SQL** | *My Structured Query Language / Structured Query Language* | MySQL adalah server database relasional; SQL adalah bahasa untuk membuat schema, query, constraint, dan transaksi. Schema proyek dikelola melalui migration, bukan edit manual production. |
| **N₂/O₂** | *Nitrogen/Oxygen* | Gas nitrogen dan oksigen. Purity nitrogen dihitung dari nilai oksigen terkalibrasi sesuai rumus yang ditetapkan dokumen. |
| **Nginx/PHP-FPM** | *Engine X / PHP FastCGI Process Manager* | Nginx menerima koneksi HTTP(S); PHP-FPM menjalankan code PHP/Laravel. Keduanya adalah process server terpisah dari MQTT Worker. |
| **PM/QA/QC** | *Project Manager / Quality Assurance / Quality Control* | PM mengendalikan scope/keputusan; QA merancang dan memastikan proses test; QC memeriksa hasil produk terhadap acceptance criteria. |
| **PSRAM** | *Pseudo-Static Random-Access Memory* | RAM eksternal tambahan pada sebagian board ESP32. Hardware final proyek ini tidak mempunyai PSRAM sehingga desain tidak boleh bergantung padanya. |
| **Redis** | — | Penyimpanan data cepat di memory server untuk queue, cache, lock, rate limit, dan koordinasi realtime. Redis bukan database utama hasil measurement. |
| **S3/MinIO** | *Simple Storage Service / MinIO object storage* | Penyimpanan object private untuk file BIN dan manifest OTA. Database hanya menyimpan metadata serta lokasi object, bukan menaruh BIN dalam kolom besar. |
| **SPA** | *Single-Page Application* | Dashboard browser yang sebagian besar navigasinya dijalankan JavaScript tanpa reload penuh. V1 memilih Blade/Livewire agar satu codebase lebih sederhana; SPA terpisah tidak diwajibkan. |
| **SSID** | *Service Set Identifier* | Nama jaringan Wi-Fi yang terlihat oleh user, misalnya `Nitromax-Office`. |
| **T90** | *Time to 90 percent* | Waktu respons sensor untuk mencapai 90% perubahan pembacaan akhir setelah konsentrasi gas berubah. Parameter ini bukan pengganti algoritma stability window. |
| **TCP/IP** | *Transmission Control Protocol / Internet Protocol* | Fondasi komunikasi jaringan yang digunakan MQTT dan HTTPS. Wi-Fi tersambung belum berarti DNS, internet, broker, atau API sudah dapat dicapai. |
| **UI** | *User Interface* | Antarmuka yang dilihat user pada dashboard atau LCD. UI menampilkan proyeksi state backend/firmware dan tidak menjadi sumber kebenaran aktuator. |
| **UID** | *Unique Identifier* | Identitas unik. Dalam istilah eFuse UID pada dokumen ini, nilai yang dipakai sebagai `hardware_id` adalah Base MAC ESP32 yang dinormalisasi. |
| **URL** | *Uniform Resource Locator* | Alamat resource jaringan, contohnya signed HTTPS URL untuk mengunduh BIN OTA. Query token URL bersifat rahasia dan tidak boleh dicatat ke log. |
| **VDC** | *Volts Direct Current* | Satuan tegangan arus searah pada rangkaian, misalnya supply solenoid. GPIO ESP32 tidak boleh langsung menggerakkan beban solenoid tanpa driver yang sesuai. |
| **VPN** | *Virtual Private Network* | Jaringan privat di atas koneksi lain. Dapat dipakai untuk akses administrasi server, tetapi tidak menggantikan TLS, autentikasi, atau ACL. |
| **WPA2/WPA3** | *Wi-Fi Protected Access 2/3* | Mekanisme keamanan Wi-Fi. Credential disimpan secara persisten sesuai aturan config dan hanya ditampilkan kepada role dashboard yang berwenang. |
| **WVM** | *Water Vending Machine* | Proyek mesin air sebelumnya yang menjadi referensi pola Wi-Fi task dan broker, tetapi kontrak MQTT Nitrogen Purity tetap mengikuti dokumen ini. |
| **Arduino framework** | — | Lapisan pemrograman C/C++ yang menyediakan `setup()`, `loop()`, library hardware, dan integrasi ESP32. Implementasi tetap boleh memakai API ESP-IDF/FreeRTOS yang tersedia di bawahnya. |
| **Blade/Livewire/Alpine.js/Tailwind CSS** | — | Tool antarmuka Laravel: Blade membuat template HTML, Livewire menghubungkan component server dengan browser, Alpine.js menangani interaksi JavaScript ringan, dan Tailwind menyediakan utility CSS. |
| **Composer** | — | Dependency manager PHP. `composer.json` mendefinisikan package dan `composer.lock` mengunci versi yang benar-benar dipasang. |
| **Credential** | — | Data untuk membuktikan identitas saat login/connect, misalnya username, password, API token, atau sertifikat. Credential bukan hardware ID dan wajib dilindungi. |
| **Docker Compose** | — | Tool untuk menjalankan beberapa container development—MySQL, Redis, dan broker test—menggunakan satu file konfigurasi agar lingkungan tim konsisten. |
| **Framework** | — | Kerangka software yang menyediakan lifecycle dan komponen dasar. Arduino/ESP-IDF dipakai pada firmware dan Laravel pada backend. |
| **Git/repository/monorepo** | — | Git mencatat riwayat perubahan source. Repository adalah tempat file proyek. Monorepo berarti firmware, backend, contract, simulator, dan infra berada dalam satu repository, tetapi tetap mempunyai build/process terpisah. |
| **Idempotent/idempotency** | — | Sifat operasi yang jika menerima permintaan sama berulang kali tetap menghasilkan efek akhir yang sama tanpa menggandakan aksi fisik atau record. |
| **JSON Schema** | — | Dokumen machine-readable yang menetapkan key, tipe, required field, enum, batas angka, dan bentuk JSON. Dipakai sebagai contract test lintas firmware/backend. |
| **Laravel** | — | Framework backend PHP yang dipakai untuk HTTP API, dashboard server-side, autentikasi, queue, scheduler, migration, policy, dan MQTT Worker command. |
| **mbar** | *millibar* | Satuan tekanan. LuminOx mengirim tekanan parsial oksigen (`ppO2`) dan tekanan barometrik dalam mbar. |
| **NO relay contact** | *Normally Open relay contact* | Kontak relay normal-terbuka. Saat coil relay tidak diberi daya, kontak terbuka sehingga solenoid 12 V tidak memperoleh daya. |
| **NC solenoid** | *Normally Closed solenoid valve* | Katup yang tertutup ketika tidak diberi daya. Kombinasi kontak relay NO dan solenoid NC membuat kehilangan daya cenderung menghasilkan aliran gas tertutup. |
| **Hysteresis** | — | Jarak antara batas aktif dan batas clear agar alarm tidak hidup-mati berulang akibat noise di sekitar satu angka. Trip 1150 mbar baru reset-eligible setelah turun hingga 1050 mbar sesuai durasi. |
| **Mechanical relief valve** | — | Katup pengaman mekanik yang membuka atau membuang tekanan saat set point terlampaui tanpa bergantung pada firmware atau listrik. |
| **Overpressure** | — | Kondisi tekanan melebihi batas aman yang ditetapkan konfigurasi. Firmware V1 mendeteksinya dari field `pressure_mbar` LuminOx dan segera menutup solenoid, tetapi mekanisme ini hanya proteksi sekunder dan bukan pengganti perangkat keselamatan mekanik independen. |
| **Pressure absolute** | *Absolute pressure* | Tekanan yang diukur terhadap vakum absolut. Field `P` LuminOx memakai konsep ini. Nilai sekitar 1.000 mbar dapat berarti tekanan atmosfer normal. |
| **Pressure gauge** | *Gauge pressure* | Tekanan relatif terhadap atmosfer yang umumnya ditunjukkan regulator. Nilai gauge 100 mbar kira-kira setara pressure absolute atmosfer + 100 mbar; keduanya dilarang dibandingkan langsung tanpa konversi dan karakterisasi. |
| **Pressure switch/transducer** | — | Pressure switch memberi sinyal trip pada batas tertentu; transducer mengubah tekanan menjadi nilai listrik. Komponen independen dapat memutus aktuator walaupun ESP32/LuminOx gagal. |
| **Migration/Seeder/Factory** | — | File code database: Migration membuat/mengubah schema, Seeder mengisi data awal, dan Factory menghasilkan data test. Ketiganya disimpan di Git. |
| **Modular monolith** | — | Satu aplikasi deployable dengan modul domain yang dipisahkan jelas. Web API, dashboard, dan worker berbagi codebase/model tetapi dijalankan sebagai process berbeda. |
| **Node.js/npm/Vite** | *Node.js / Node Package Manager / Vite build tool* | Tool build asset dashboard. npm memasang dependency JavaScript dari lockfile; Vite mengompilasi CSS/JavaScript untuk browser. |
| **OpenAPI** | *OpenAPI Specification* | Format standar untuk mendokumentasikan endpoint HTTP, parameter, autentikasi, request, response, dan error sehingga dapat diuji atau dibuatkan client. |
| **PlatformIO** | — | Toolchain pada VS Code untuk mengelola board, compiler, dependency, partition table, build, upload, serial monitor, dan test firmware ESP32. |
| **ppO₂** | *partial pressure of oxygen* | Tekanan parsial oksigen yang dibaca LuminOx. Nilai ini bukan langsung persentase O2 dan selalu harus disertai unit mbar ketika dikirim/disimpan. |
| **ULN2003A** | *Darlington transistor array driver* | IC driver tujuh kanal. GPIO ESP32 mengendalikan input logika ULN2003A; output driver kemudian menyalakan buzzer 5 V atau coil relay 5 V. GPIO dilarang langsung memasok arus beban tersebut. |
| **Flyback diode/TVS** | *Flyback diode / Transient Voltage Suppressor* | Proteksi terhadap lonjakan tegangan induktif saat coil relay atau solenoid dimatikan. COM diode ULN2003A melindungi coil relay 5 V; solenoid 12 V memerlukan proteksi flyback/TVS yang sesuai pada sisi bebannya. |
| **Scheduler/cron** | — | Process backend yang memeriksa jadwal dan membuat command pada waktunya. Jadwal kalender berada di backend, bukan loop kalender ESP32. |
| **Semantic version** | — | Pola versi `major.minor.patch`, misalnya `1.2.3`. Perubahan besar menaikkan major, fitur kompatibel menaikkan minor, dan perbaikan menaikkan patch. |
| **Supervisor/systemd** | — | Process manager server yang menjalankan dan me-restart MQTT Worker, queue worker, scheduler, atau realtime server jika process berhenti. |
| **TTL electrical** | *Transistor-Transistor Logic level* | Pada frasa UART 3,3 V TTL, istilah ini menjelaskan level tegangan logika serial. Istilah ini tidak berhubungan dengan masa berlaku command; payload MQTT V2.4 tidak mempunyai field `ttl_ms`. |
| **U8/U16/U32/I32** | *Unsigned 8/16/32-bit, Signed 32-bit integer* | Notasi ringkas tipe bilangan pada tabel kontrak. Padanan C++ adalah `uint8_t`, `uint16_t`, `uint32_t`, dan `int32_t`. |
| **VS Code** | *Visual Studio Code* | Editor yang digunakan bersama extension PlatformIO untuk mengembangkan, build, flash, test, dan debug firmware. |
| **Wi-Fi** | Nama teknologi jaringan nirkabel; bukan singkatan resmi | Koneksi radio ESP32 ke access point. Status Wi-Fi connected hanya berarti link/IP tersedia dan belum menjamin broker, DNS, NTP, atau internet dapat dicapai. |

Prioritas jika ada konflik:

1. Keselamatan aktuator dan penutupan solenoid.
2. Kontrak dokumen ini.
3. JSON Schema dan contract test repository.
4. Gaya penulisan kode developer.

Tim boleh mengubah gaya class, helper, atau komentar, tetapi tidak boleh mengganti nama MQTT, key JSON, state FSM, rumus, timeout, ownership task, atau lifecycle tanpa revisi dokumen dan persetujuan PM/Technical Lead.

---

## 1. Tujuan, ruang lingkup, dan batas V1 produk

Sistem mengukur kemurnian nitrogen dengan membaca kadar oksigen dari LuminOx, mengendalikan satu solenoid sampling, menyimpan hasil, dan menyediakan monitoring serta kontrol jarak jauh.

Dokumen mencakup firmware, kontrak MQTT, MQTT Worker, HTTP API, dashboard, MySQL, penyimpanan file firmware, owner/RBAC, OTA, pengujian, dan deployment.

### 1.1 Fakta hardware yang wajib dipatuhi

- Modul utama adalah ESP32 DevKit V1 30-pin dengan flash 4 MB dan total SRAM 520 KB, tanpa PSRAM.
- Hardware tidak memakai RTC eksternal DS3231; waktu kalender berasal dari NTP dan clock internal ESP32 selama perangkat menyala.
- Hardware hanya mempunyai **satu solenoid**.
- Solenoid hanya membuka/menutup aliran gas sampling dari tabung nitrogen menuju chamber/sensor.
- Jalur kendali solenoid final adalah `GPIO25 -> ULN2003A -> coil relay 5 V -> kontak relay -> solenoid 12 VDC`. Kontak relay wajib **Normally Open (NO)** dan solenoid wajib **Normally Closed (NC)** agar kehilangan daya menghasilkan valve closed.
- Buzzer final adalah active buzzer 5 V dengan jalur `GPIO26 -> ULN2003A -> active buzzer 5 V`. Buzzer dikendalikan digital ON/OFF; PWM, LEDC, `tone()`, dan asumsi passive buzzer tidak dipakai.
- Tidak ada solenoid kedua, blower, pompa, atau jalur udara ambien aktif.
- Karena itu **tidak ada state atau prosedur `RECOVERY`** pada V1.
- Setelah measurement, solenoid ditutup dan FSM kembali ke `IDLE` setelah finalisasi data.
- Kembalinya chamber menuju udara ambien hanya terjadi alami. Berdasarkan pengamatan proyek, pembacaan dapat kembali sekitar 19,5–21% O2 setelah lebih dari 10 jam dan dapat membutuhkan berhari-hari.
- Sulit memperoleh tepat 20,95% O2. Dokumen resmi LuminOx menyebut akurasi ppO2 kurang dari 2% full scale dan akurasi O2% ditentukan oleh akurasi ppO2 serta pressure.
- LCD bukan antarmuka produksi. LCD hanya dipasang sementara untuk development, debug, dan maintenance lapangan.
- Buzzer adalah indikator lokal utama unit produksi.
- LuminOx menyediakan pressure absolute/barometric 500–1200 mbar dengan resolusi 1 mbar dan akurasi pressure ±5 mbar. Nilai ini dipakai firmware sebagai **interlock overpressure sekunder**, bukan sebagai satu-satunya lapisan keselamatan tekanan.

### 1.2 Di luar ruang lingkup V1

- Recovery chamber aktif.
- Kontrol regulator tekanan elektronik.
- Pengendalian aktif regulator atau relief pressure melalui firmware. V1 hanya dapat menutup satu solenoid sampling.
- Mobile application native.
- Jadwal kalender mandiri di ESP32.
- Dashboard/POS terhubung langsung ke broker atau mesin.
- Secure element/sertifikat unik perangkat, kecuali menjadi hardening tahap berikutnya.

---

## 2. Keputusan arsitektur final

1. Target hardware firmware dikunci pada **ESP32 DevKit V1 30-pin / ESP32-WROOM-32 dengan flash 4 MB dan total SRAM 520 KB, tanpa PSRAM dan tanpa RTC DS3231**.
2. Setiap mesin menggunakan tepat tiga topik: `command`, `response`, dan `event`, dengan format `nitropurity/{hardware_id}/{topic}`. Tidak ada segmen versi pada path topik karena arsitektur sebelumnya belum pernah menjadi codebase production.
3. Identitas unik perangkat (`hardware_id`) diambil saat runtime dari **Base MAC Address/eFuse UID ESP32**, lalu dinormalisasi menjadi tepat **12 karakter hexadecimal lowercase tanpa colon**. Contoh: MAC `A1:B2:C3:D4:E5:F6` menjadi `a1b2c3d4e5f6`.
4. `hardware_id` disimpan sebagai kolom unique di database dan digunakan sebagai identifier routing pada path topik MQTT. Backend tetap boleh memakai `device_id` internal berbentuk UUID sebagai primary key relasional agar pergantian board dan histori assignment dapat dikelola dengan aman.
5. Owner/outlet dikelola database. Pergantian ESP32 tidak menghapus histori outlet.
6. **Mesin Nitrogen Purity tidak memublikasikan data pembacaan sensor O2 maupun status sistem secara periodik/rutin ke broker MQTT.** Pengiriman data berbasis **event-driven** untuk perubahan state/alarm/progress, melalui terminal `response` untuk hasil command, atau melalui **on-demand request** dari dashboard/backend seperti `sensor.read` dan `device.snapshot.read`.
7. Sample sensor selama measurement hanya dipublish bila command meminta `emit_samples=true`. Streaming hanya berjalan selama session `sensor.stream.start` yang mempunyai interval, durasi, dan jumlah sample maksimum. MQTT keepalive tetap berjalan di level protokol dan bukan publish data aplikasi.
8. Dashboard dan POS hanya memakai HTTPS API; realtime dashboard memakai WebSocket/SSE backend.
9. MQTT Worker, API, dashboard server-side, scheduler, dan queue worker berada dalam satu codebase Laravel, tetapi berjalan sebagai process terpisah.
10. MQTT broker dan MySQL adalah service terpisah.
11. ESP32 adalah otoritas keselamatan, aktuator, FSM, timeout, dan interlock.
12. Backend adalah otoritas user, permission, owner scope, outlet, jadwal, audit, file firmware, dan orchestration.
13. JSON tidak memakai `protocol_version`; `message_id` dan `name` wajib ada.
14. Pembagian dual-core pada Bab 15 bersifat mutlak.
15. Network socket dan UART sensor berada pada Core 0; parsing/build JSON, FSM, dan aktuator berada pada Core 1. Data berpindah melalui queue.
16. Perangkat menyimpan tiga profil Wi-Fi: primary, backup, dan factory. Failover tidak menghentikan FSM/sensor.
17. OTA dipicu MQTT, tetapi BIN diambil perangkat melalui HTTPS terverifikasi.
18. Setiap sample pressure LuminOx diperiksa oleh `ControlTask` sebelum dipakai untuk stability. Tekanan tidak aman, pressure invalid/stale saat valve open, atau fault pressure latched wajib menutup/mencegah pembukaan solenoid tanpa menunggu backend.
19. Default interlock pressure V1 adalah nilai rekayasa sementara: warning 1100 mbar absolute, trip 1150 mbar absolute, clear 1050 mbar absolute, satu sample trip, dan clear kontinu 10 detik. Nilai tersebut bukan rating maximum working/burst pressure dari SST dan wajib divalidasi pada hardware lengkap sebelum production.
20. Backend membuat `message_id` command. Semua response untuk command tersebut—termasuk `accepted` dan terminal—memakai `message_id` yang sama. ESP32 hanya membuat UUID baru untuk event baru.
21. `measurement_id`, `stream_id`, dan `calibration_id` sama persis dengan `message_id` command pemulai; ESP32 tidak membuat ID operasi tambahan.
22. Topik `response` adalah sumber resmi lifecycle dan hasil command. Event yang hanya menduplikasi `accepted`, `completed`, `rejected`, atau `failed` dilarang.
23. V1 hanya mempunyai hasil measurement `quality=stable`. Stability timeout selalu menghasilkan terminal `failed`; kebijakan `accept_estimated` tidak ada.
24. Hanya satu operasi mutating/asynchronous boleh aktif pada satu waktu. Separate stream hanya boleh dimulai ketika `idle`; live sample selama measurement memakai `emit_samples`.
25. Command cancel/stop wajib menyelesaikan lifecycle dirinya sendiri dan menutup lifecycle command pemulai sesuai Bab 11 dan Bab 13.
26. Masa penerimaan command hanya ditentukan `issued_at` dan `expires_at`; payload tidak mempunyai `ttl_ms`. Setelah `accepted`, timeout operasi dihitung dengan monotonic uptime dan tidak berubah akibat NTP.
27. `sequence` mengurutkan event per boot, sedangkan `connection_seq` mengurutkan percobaan MQTT CONNECT per boot. Keduanya mempunyai fungsi berbeda dan tidak boleh saling menggantikan.
28. Outbox tidak boleh mengorbankan terminal response atau alarm keselamatan untuk sample/progress. Ketika kapasitas aman tidak tersedia, firmware menolak operasi mutating baru tetapi tetap menjalankan read-only, cancel/stop, dan fail-safe.

---

## 3. Koreksi terhadap Role Project V1/V2.0

| Area lama | Masalah yang dapat terjadi | Keputusan V2.4 |
|---|---|---|
| Banyak topik | Backend memerlukan subscriber/handshake tambahan. | Tepat tiga topik. `name` menentukan fungsi. |
| Publish status periodik | Memboroskan broker, bandwidth, dan database. | Event-driven; snapshot atas command. |
| Online via heartbeat | Status dapat stale dan tetap kompleks. | Retained `device.connection` + LWT; handshake `device.snapshot.read`. |
| MAC sebagai identitas bisnis | Board replacement dapat memutus histori. | MAC hanya hardware routing; owner/outlet di relational database. |
| Recovery chamber | Hardware tidak mendukung dan recovery alami lama. | Hapus recovery. Finalisasi lalu `IDLE`. |
| Measurement menunggu 20,95% | Menghambat pengujian berulang. | Measurement berikutnya boleh langsung saat `IDLE`. |
| Calibration memakai recovery | Tidak mungkin pada hardware V1. | Auto sesudah idle alami + stabil; manual langsung menulis multiplier. |
| Stabilitas = nilai identik | Data nyata selalu memiliki noise. | Rolling window: jumlah, range, standard deviation, slope. |
| Timeout dianggap sukses/estimated | Hasil tidak stabil dapat dianggap sebagai hasil purity sah. | Timeout menutup solenoid dan selalu menghasilkan terminal `failed`; tidak ada hasil estimated pada V1. |
| Publish sebelum aman | Jaringan dapat menunda penutupan valve. | Tutup solenoid, persist, baru enqueue publish. |
| Session/command lama | Perintah lama dapat dieksekusi setelah reconnect. | Retained command dilarang; device memakai clean session/session-expiry nol, command dibatasi `issued_at`/`expires_at`, dan deduplikasi wajib. Persistent session hanya dipakai MQTT Worker untuk menjaga antrean response/event QoS 1 ketika worker restart. |
| ID operasi dibuat terpisah | Firmware harus membuat/menyimpan lebih banyak ID dan korelasi menjadi ganda. | `measurement_id`, `stream_id`, dan `calibration_id` sama dengan `message_id` command pemulai. |
| Response terminal disalin menjadi event | Worker/database menerima dua pesan dengan arti hasil yang sama. | Terminal result hanya pada `response`; event dipakai untuk keadaan spontan, alarm, progress, dan sample live. |
| Stream bersamaan dengan measurement | Dua mekanisme live sample dapat tumpang tindih dan membingungkan operator. | Separate stream hanya dari `idle`; measurement live sample hanya melalui `emit_samples`. |
| QoS 1 dianggap exactly-once | QoS 1 dapat duplikat. | Deduplikasi `message_id` di device dan backend. |
| Core berdasarkan profiling | Perilaku dapat berbeda antardeveloper. | Core allocation menjadi kontrak mutlak. |
| Tidak ada interlock pressure eksplisit | Regulator salah set/rusak dapat memberi tekanan berlebih selama valve open. | LuminOx menjadi secondary overpressure interlock; valve ditutup segera dan fault dilatch. Proteksi mekanik/independen tetap diwajibkan sebelum production. |
| Pressure absolute disamakan dengan gauge | Threshold dapat salah karena titik referensinya berbeda. | Semua `pressure_*_mbar` firmware memakai pressure absolute dari field `P`; gauge regulator harus dikonversi/diuji terpisah. |
| Buzzer dianggap PWM/passive | Code dapat mengaktifkan peripheral yang tidak sesuai PCB. | GPIO26 digital ON/OFF melalui ULN2003A ke active buzzer 5 V. |
| Solenoid hanya dideskripsikan sebagai GPIO | Fail-safe electrical tidak dapat diverifikasi. | GPIO25 digital melalui ULN2003A, relay 5 V NO, lalu solenoid 12 VDC NC. |
| POS dianggap role user/dashboard | Credential mesin dan scope outlet dapat tercampur dengan login manusia. | POS adalah API service client dengan token hash, permission minimal, dan scope outlet di database. |
| Password Wi-Fi disembunyikan | Operasional perlu mengetahui konfigurasi. | User berizin dapat melihat SSID/password; akses diaudit dan risiko diterima. |
| OTA parsial | Tidak ada CRUD/checksum/deployment state. | CRUD BIN, HTTPS, SHA-256, dua OTA slot, progress, validasi boot. |
| Role global | Bisnis berbeda dapat melihat mesin lain. | RBAC + owner/device scope di backend, bukan hanya UI. |
| Database manual | Lingkungan tidak reproducible. | Migration, model, seeder, index, dan test disimpan sebagai kode. |

### 3.1 Mengapa jumlah topik dikurangi menjadi tiga

Pada rancangan awal, fungsi seperti sensor, status, configuration, measurement, dan error mempunyai topik masing-masing. Pendekatan tersebut terlihat mudah ketika device hanya satu, tetapi menjadi mahal saat jumlah device bertambah karena firmware, broker ACL, MQTT Worker, dashboard, dokumentasi, dan test harus mengetahui banyak nama topik.

V2.4 menetapkan tiga jalur yang stabil:

- `command`: semua permintaan backend kepada device;
- `response`: semua jawaban device terhadap command;
- `event`: kejadian spontan, perubahan state, alarm, progress, dan live sample yang bukan hasil terminal command.

Jenis operasi dipindahkan ke key JSON `name`. Contohnya `measurement.start`, `config.read`, dan `firmware.update` tetap melewati topik command yang sama. Konsekuensinya, setiap `name` wajib memiliki schema dan handler eksplisit. Firmware dilarang membuat perilaku default untuk nama yang tidak dikenal; nama tersebut harus dijawab `UNKNOWN_COMMAND`.

Prakondisi topik:

1. Topic harus mempunyai tepat tiga segment total: segment 1 `nitropurity`, segment 2 hardware ID, dan segment 3 suffix final. Contoh valid: `nitropurity/a1b2c3d4e5f6/command`.
2. Hardware ID pada topic harus sama dengan hardware ID lokal untuk subscriber device.
3. Command tidak boleh retained.
4. Payload harus lolos batas ukuran dan schema sebelum diteruskan ke FSM.

Poskondisi:

- setiap command valid menghasilkan minimal satu response;
- command asynchronous menghasilkan `accepted` lalu tepat satu response terminal: `completed` atau `failed`;
- command yang tidak boleh dimulai menghasilkan `rejected` tanpa perubahan aktuator;
- response `accepted` dan terminal memakai `message_id` command yang sama;
- event tidak menggantikan dan tidak menduplikasi response terminal.

Edge-case yang harus ditangani:

- topic benar tetapi JSON rusak: jangan eksekusi; catat counter/error;
- topic hardware ID perangkat lain: abaikan dan catat pelanggaran ACL;
- suffix tidak dikenal: worker/device menolak;
- response/event duplicate karena QoS 1: backend melakukan deduplikasi;
- command duplicate: device mengirim ulang response lama tanpa menjalankan solenoid dua kali.

### 3.2 Event-driven dan on-demand, bukan periodic publish

Event-driven bukan berarti sensor berhenti dibaca. `SensorTask` tetap menerima frame LuminOx sekitar satu kali per detik agar firmware mempunyai data fresh untuk safety dan operasi. Yang dihentikan adalah **publish rutin ke broker ketika data tidak diperlukan**.

Publish aplikasi diperbolehkan hanya dalam keadaan berikut:

1. Response terhadap command.
2. Event perubahan koneksi, FSM, sensor, atau alarm yang benar-benar terjadi.
3. Event progress OTA yang bukan hasil terminal.
4. `measurement.sample` selama measurement jika `emit_samples=true`.
5. `sensor.stream.sample` selama separate stream yang diminta dan dibatasi.
6. Retained `device.connection` ketika MQTT online/offline.

Selesainya measurement, calibration, perubahan configuration/Wi-Fi, stream, restart, dan OTA disampaikan melalui terminal `response` command terkait. Firmware dilarang menerbitkan event kedua yang hanya menyalin hasil terminal tersebut.

Publish tidak diperbolehkan hanya karena timer 5/8/30/60 detik berlalu saat `idle`. Dashboard normal membaca projection terakhir dari database. Jika operator membutuhkan kondisi device aktual, dashboard mengirim `device.snapshot.read`. Jika membutuhkan satu frame sensor, gunakan `sensor.read`. Jika membutuhkan grafik sementara, gunakan stream bounded.

Edge-case:

- dashboard ditutup ketika stream aktif: device tetap menghentikan stream pada `duration_ms` atau `max_samples`;
- MQTT putus ketika terminal response dibuat: simpan ke outbox, jangan menahan FSM;
- banyak browser meminta snapshot: backend rate-limit dan boleh menggabungkan request yang berdekatan;
- sample live tertinggal: sample QoS 0 boleh hilang, tetapi terminal operasi yang sudah accepted wajib masuk QoS 1/outbox; pengecualian direct rejection saat reserve terlindungi mengikuti Bab 13.3;
- MQTT keepalive/PING bukan status publish aplikasi dan tetap diperbolehkan.

### 3.3 Identitas hardware, database, owner, dan outlet

Empat identitas mempunyai fungsi berbeda:

| Identitas | Contoh | Fungsi | Boleh berubah? |
|---|---|---|---|
| `hardware_id` | `a1b2c3d4e5f6` | Unique fingerprint board dan routing MQTT. | Berubah jika ESP32 diganti. |
| `device_id` internal | UUID database | Primary key relasional backend. | Tidak diubah pada record yang sama. |
| `owner_id` | UUID owner | Batas akses pemilik bisnis. | Assignment dapat berubah melalui audit. |
| `outlet_id` | UUID outlet | Lokasi mesin dan konteks hasil measurement. | Device dapat dipindahkan secara historis. |

Saat board baru pertama kali terlihat, backend tidak otomatis mempercayainya. Superadmin melakukan provisioning dan mengikat hardware ID ke record device. Unique constraint mencegah dua record aktif memakai hardware ID sama.

Saat ESP32 rusak/diganti:

1. Tutup `device_assignment` lama dengan timestamp.
2. Buat/provision device baru dengan Base MAC baru.
3. Buat assignment baru ke owner/outlet yang sama.
4. Jangan mengubah hardware ID record lama.
5. Histori measurement tetap menyimpan snapshot owner/outlet pada waktu pengukuran.

### 3.4 Otoritas keselamatan tetap berada di firmware

Istilah dashboard sebagai “master” dan mesin sebagai “slave” hanya menjelaskan arah permintaan, bukan otoritas keselamatan. Backend boleh meminta measurement, tetapi firmware yang memutuskan apakah prakondisi aman terpenuhi.

Firmware wajib menolak atau menggagalkan operasi jika:

- FSM tidak sesuai;
- sensor invalid/stale;
- payload/timeout invalid;
- critical fault masih latched;
- operasi mutating/asynchronous lain sedang aktif;
- solenoid tidak dapat dipastikan dalam keadaan aman.
- pressure LuminOx tidak fresh/valid, berada pada warning threshold saat precheck, mencapai trip threshold, atau fault pressure masih latched.

Untuk semua jalur sukses, timeout, cancel, sensor lost, brownout, watchdog, restart, dan OTA, poskondisi aktuator adalah solenoid closed. Menutup solenoid dilakukan sebelum build JSON, tulis network, atau pekerjaan lambat lain.

Overpressure tidak menunggu response MQTT atau keputusan server. `ControlTask` menutup valve sebagai aksi pertama, mengubah measurement menjadi terminal `failed`, melatch fault, lalu meminta `ApplicationTask` membuat response/event. Karena field pressure LuminOx hadir sekitar satu kali per detik dan sensor bukan komponen keselamatan tersertifikasi, firmware ini tidak boleh dianggap menggantikan flow restrictor, regulator yang benar, mechanical relief valve, atau pressure switch/transducer independen.

### 3.5 Measurement, stability, timeout, dan tidak adanya recovery aktif

Rancangan lama berpotensi menunggu chamber kembali ke 20,95% sebelum measurement berikutnya. Hardware final hanya mempunyai satu solenoid sampling dan tidak mempunyai jalur purge/ambient aktif. Pengamatan sensor juga menunjukkan recovery alami dapat memerlukan lebih dari 10 jam hingga berhari-hari.

Karena itu:

- setelah finalisasi measurement, FSM langsung kembali `idle`;
- measurement berikutnya boleh langsung dimulai tanpa menunggu ambient;
- nilai stable ditentukan dari rolling window, bukan menunggu angka tertentu;
- setiap operasi berdurasi panjang mempunyai batas monotonic eksplisit, misalnya `timeout_ms`, `duration_ms`, atau `verify_timeout_ms`;
- timeout selalu menutup valve;
- stability timeout selalu menghasilkan terminal `failed` dan tidak membuat hasil measurement valid;
- tidak ada state tersembunyi `recovery`, `purge`, atau `wait_ambient`.

Auto-calibration berbeda dari measurement. Auto-calibration mengasumsikan chamber sudah ambient secara alami setelah idle minimum, memeriksa raw O2 plausible/stabil, lalu menghitung `20.95 / raw`. Manual calibration langsung mengganti factor dengan audit dan range validation.

### 3.6 Network, waktu, retry, dan duplicate

Wi-Fi/MQTT tidak boleh memblokir sensor atau FSM. Ketika primary gagal, NetworkTask berpindah ke backup lalu factory. Measurement yang sudah accepted tetap diselesaikan secara lokal meskipun koneksi hilang.

ESP32 tidak mempunyai DS3231. Setelah cold boot dan sebelum NTP sukses, waktu kalender belum valid. Oleh sebab itu:

- interval dan timeout operasi memakai monotonic `millis()`;
- `issued_at` dan `expires_at` hanya dinilai saat wall clock valid dan hanya menentukan apakah command boleh mulai diterima;
- command read-only serta safe-stop tetap boleh diproses saat `time_valid=false`, sedangkan command mutating/start ditolak `TIME_NOT_VALID`;
- anomali waktu memicu urgent NTP sync non-blocking, tetapi command yang sudah ditolak tidak diproses ulang otomatis;
- event sebelum NTP memakai `occurred_at:null` dan `time_valid:false`;
- backend tetap menambahkan `received_at`.

Retry publish memakai `message_id` yang sama. Membuat ID baru untuk retry action fisik dilarang karena dapat menyebabkan measurement/OTA dijalankan dua kali.

### 3.7 Backend, tenant scope, dan OTA

Dashboard tidak boleh menyimpan credential broker atau publish MQTT langsung. API melakukan authentication, permission, owner/device scope, validation, idempotency, dan audit sebelum membuat command. MQTT Worker bertanggung jawab pada transport serta pemrosesan response/event.

Semua query device, measurement, configuration, Wi-Fi secret, firmware, deployment, export, dan realtime channel wajib dibatasi owner/device scope di backend. Menyembunyikan menu pada frontend saja tidak cukup.

OTA mempunyai dua jalur yang tidak boleh dicampur:

- MQTT membawa command dan metadata file;
- HTTPS membawa bytes BIN.

OTA hanya boleh dimulai saat `idle` dan solenoid closed. Size, SHA-256, target version, TLS certificate, partition capacity, dan boot validation harus lolos. Download 100% belum berarti sukses; deployment baru `completed` setelah firmware baru boot dan self-test.

### 3.8 Lifecycle umum yang wajib diterapkan setiap handler

Setiap handler command, baik firmware maupun backend, harus mempunyai empat bagian yang dapat terlihat di source/test:

1. **Prakondisi:** periksa schema, permission backend, `issued_at`/`expires_at`, deduplikasi, current state, active operation, dependency, kapasitas outbox, dan range parameter.
2. **Aksi:** lakukan hanya melalui owner task/service yang ditentukan; jangan mengubah state/aktuator dari callback transport.
3. **Poskondisi:** tetapkan state akhir, persist data penting, enqueue terminal response serta event alarm/progress yang memang relevan dan tidak duplikatif, release buffer/mutex, dan pastikan output aman.
4. **Penanganan kegagalan:** gunakan error code stabil, tentukan retryable, jangan menutupi partial failure, dan jangan meninggalkan operasi tanpa response terminal.

Implementasi dianggap mempunyai “celah improvisasi logic” jika developer harus menebak salah satu dari: state yang diizinkan, timeout, unit, nilai default, output aman, status terminal, data yang dipersist, atau error yang dihasilkan. Jika detail tersebut belum ada, dokumen/schema harus direvisi sebelum coding, bukan diputuskan diam-diam di source.

---

## 4. Arsitektur sistem

```mermaid
flowchart TB
    UI["Dashboard / POS"] --> API["Laravel HTTPS API"]
    API <--> DB[("MySQL")]
    API --> Q["Redis Queue"]
    Q --> MW["MQTT Worker"]
    MW <--> B["Existing MQTT Broker"]
    B <--> D["ESP32 + LuminOx"]
    MW --> DB
    API --> RT["WebSocket / SSE"]
    RT --> UI
```

Alur command:

1. User menekan aksi di dashboard.
2. Dashboard memanggil HTTPS API.
3. API memeriksa login, permission, owner, device, dan input.
4. API membuat record command di MySQL lalu memasukkan job ke Redis.
5. MQTT Worker publish command.
6. Mesin mengirim response/event.
7. Worker deduplikasi, menyimpan data, dan memperbarui state terakhir.
8. Dashboard menerima update realtime.

---

### 4.1 Satu codebase, beberapa process

| Process | Contoh perintah | Tugas |
|---|---|---|
| Web/API | PHP-FPM + Nginx | HTTPS API dan dashboard. |
| MQTT consumer | `php artisan mqtt:consume` | Subscribe response/event. |
| Queue worker | `php artisan queue:work` | Publish command dan job asynchronous. |
| Scheduler | `php artisan schedule:work` | Measurement terjadwal/housekeeping. |
| Realtime | Reverb/WebSocket/SSE | Update browser. |

MySQL adalah server database, bukan folder kode. Namun tabel, kolom, foreign key, index, dan data awal **wajib dibuat sebagai migration/seeder** di repository Laravel agar development, staging, dan production identik.

### 4.2 Source of truth

| Data | Sumber kebenaran |
|---|---|
| State fisik, aktuator, FSM aktif | ESP32 |
| Last known state UI | Projection database dari worker |
| Histori measurement | MySQL |
| Hasil terakhir/outbox offline | NVS/filesystem ESP32 |
| Config efektif | NVS ESP32; backend menyimpan mirror/audit |
| Owner, outlet, user, permission | MySQL/backend |
| BIN/metadata firmware | Private storage + MySQL |
| Jadwal | Backend scheduler |
| Waktu terima | Backend `received_at` |
| Waktu kejadian | `occurred_at` jika `time_valid=true` |

---

## 5. Role dan tanggung jawab

### 5.1 Firmware

Firmware wajib menangani MAC runtime, Wi-Fi failover, MQTT/LWT/deduplikasi, UART non-blocking, parser, FSM, solenoid fail-safe, stability/timeout, NVS/outbox, buzzer, optional LCD, OTA HTTPS, watchdog, log, dan telemetry on-demand. Firmware dilarang mengandalkan backend untuk menutup solenoid.

### 5.2 Backend/full-stack

Backend wajib menangani autentikasi, RBAC/owner scope, CRUD bisnis, command orchestration, MQTT, projection state, measurement history/POS, schedule, CRUD BIN/deployment OTA, dashboard, migration, backup, log, alert, dan deployment.

### 5.3 Dashboard

Dashboard tidak boleh mempunyai credential broker dan tidak boleh publish MQTT. Semua aksi melewati API.

### 5.4 PM/Technical Lead

PM/Lead menjaga agar mapping pin/polarity dan kapasitas flash yang sudah final tidak berubah tanpa revisi hardware/dokumen. PM/Lead juga mengesahkan stability window hasil uji, default timeout, broker ACL, permission matrix, retensi, dan parameter calibration production.

---

## 6. Identitas perangkat dan namespace topik

`hardware_id` adalah Base MAC Address/eFuse UID ESP32 yang dibaca firmware saat runtime, bukan angka yang ditulis manual pada source code atau dibedakan pada setiap flash.

```text
MAC fisik   : A4:CF:12:34:56:78
hardware_id : a4cf12345678
```

Aturan normalisasi:

1. Ambil enam byte Base MAC dari eFuse ESP32.
2. Ubah setiap byte menjadi dua digit hexadecimal.
3. Gunakan huruf `a–f` lowercase.
4. Hapus colon (`:`), dash (`-`), spasi, dan separator lain.
5. Hasil akhir harus cocok dengan regex `^[0-9a-f]{12}$`.

Sumber yang dipakai wajib **Base MAC default dari eFuse**, bukan SSID, IP address, nama outlet, nilai yang di-hardcode per firmware, ataupun MAC interface yang sudah diberi offset. Contoh implementasi minimum:

```cpp
#include <esp_mac.h>

char hardwareId[13] = {0};
uint8_t baseMac[6] = {0};

const esp_err_t result = esp_efuse_mac_get_default(baseMac);
if (result != ESP_OK) {
    // Boot tetap fail-safe; jangan membuka solenoid atau connect MQTT
    enterCriticalFault("HARDWARE_ID_READ_FAILED");
}

snprintf(
    hardwareId,
    sizeof(hardwareId),
    "%02x%02x%02x%02x%02x%02x",
    baseMac[0], baseMac[1], baseMac[2],
    baseMac[3], baseMac[4], baseMac[5]
);
```

Buffer berukuran 13 byte karena 12 karakter ID membutuhkan satu byte tambahan untuk null terminator C. Setelah format, firmware wajib memeriksa panjang tepat 12 dan seluruh karakter cocok regex. Kegagalan membaca/memformat identitas adalah critical boot fault: solenoid tetap closed dan MQTT tidak boleh connect memakai client ID kosong/palsu.

Nilai tersebut disimpan pada `devices.hardware_id` dengan unique constraint dan digunakan pada topic path. `hardware_id` bukan credential keamanan. Jika board diganti, backend membuat record hardware/device baru lalu memindahkan assignment owner/outlet secara historis; record lama tidak diubah atau dipakai ulang.

```text
nitropurity/{hardware_id}/command
nitropurity/{hardware_id}/response
nitropurity/{hardware_id}/event
```

Contoh untuk `hardware_id=a1b2c3d4e5f6`:

```text
nitropurity/a1b2c3d4e5f6/command
nitropurity/a1b2c3d4e5f6/response
nitropurity/a1b2c3d4e5f6/event
```

| Topik | Publisher | Subscriber | QoS | Retained | Fungsi |
|---|---|---|---:|---|---|
| `command` | MQTT Worker | ESP32 | 1 | **false** | Aksi/read. |
| `response` | ESP32 | MQTT Worker | 1 | false | Jawaban command. |
| `event` | ESP32/broker LWT | MQTT Worker | 1 penting; 0 stream | Hanya `device.connection` | Kejadian/progress/state. |

ACL perangkat hanya mengizinkan subscribe `nitropurity/{hardware_id}/command` miliknya sendiri serta publish response/event miliknya sendiri. Worker subscribe wildcard `nitropurity/+/response` dan `nitropurity/+/event`. Worker wajib menolak topic yang mempunyai jumlah level berbeda, hardware ID tidak valid, atau suffix selain tiga nama final.

LWT retained:

```json
{"message_id":"20000000-0000-4000-8000-000000000002","name":"device.connection","occurred_at":null,"time_valid":false,"uptime_ms":4800,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":0,"connection_seq":1,"data":{"status":"offline","reason":"mqtt_lwt"}}
```

LWT dibuat ulang sebelum setiap percobaan CONNECT memakai event UUID baru, `boot_id` boot aktif, `sequence=0`, dan `connection_seq` percobaan tersebut. `uptime_ms` pada LWT adalah waktu payload didaftarkan, bukan waktu koneksi terputus; backend memakai `received_at` broker/worker sebagai waktu observasi offline. Sesudah connect+subscribe, device publish retained `online` dengan `sequence` event normal dan `connection_seq` yang sama. Tidak ada JSON heartbeat. MQTT keepalive direkomendasikan 30 detik.

---

## 7. Konvensi JSON dan batas memori

- UTF-8; root selalu object.
- Key `snake_case`; nama pesan `domain.action` lowercase.
- Unit di nama field: `_ms`, `_seconds`, `_percent`, `_mbar`, `_celsius`, `_bytes`.
- UTC ISO-8601, contoh `2026-08-31T10:15:30.123Z`.
- Jika waktu belum valid: `occurred_at:null`, `time_valid:false`.
- Unknown root key command ditolak. Unknown event disimpan raw oleh backend tanpa menjatuhkan worker.
- Payload MQTT maksimum **4096 byte**; inbound buffer minimum 4097 byte.
- String mempunyai batas agar heap tidak terfragmentasi.

JSON adalah teks. Angka `120000` memakai enam karakter di wire, tetapi `uint32_t` memakai empat byte RAM. `char[37]` memakai 37 byte termasuk terminator. `String` bersifat dinamis; data bounded wajib memakai fixed buffer/struct. `JsonObject` tidak mempunyai ukuran tetap dan harus segera disalin ke struct tervalidasi.

| Tipe konseptual | JSON | C++ ESP32 | RAM C++ | Catatan |
|---|---|---|---:|---|
| Boolean | boolean | `bool` | 1 byte | Bukan 1 bit. |
| U8 | number | `uint8_t` | 1 byte | 0–255. |
| U16 | number | `uint16_t` | 2 byte | 0–65535. |
| U32 | number | `uint32_t` | 4 byte | Uptime/timeout/sequence. |
| I32 | number | `int32_t` | 4 byte | Signed. |
| Decimal sensor | number | `float` | 4 byte | Jangan bandingkan equality. |
| Decimal kalkulasi | number | `double` | 8 byte / 64 bit | Dipakai sementara untuk factor/statistik yang membutuhkan headroom; hasil bounded dapat disimpan `float`. |
| UUID | string | `char[37]` | 37 byte | UUID v4 36 + `\0`. |
| Datetime | string/null | `char[30]` | 30 byte | Termasuk fractional second. |
| Nama pesan | string | `char[40]` | 40 byte | Maks. 39 karakter. |
| URL HTTPS | string | `char[512]` | 512 byte | Maks. 511 karakter. |
| SHA-256 hex | string | `char[65]` | 65 byte | Digest biner 32 byte. |
| Object | object | struct/`JsonObjectConst` | dinamis | Validasi lalu salin. |
| Sampel | array | ring buffer fixed | `N × sizeof` | N dibatasi config. |

V1 memakai UUID v4 lowercase. Backend membuat `message_id` command. Device menyalinnya ke seluruh response command tersebut dan membuat ID baru hanya untuk event baru. `boot_id` baru dibuat setiap boot. `sequence` event dimulai dari 1 setiap boot; nilai 0 hanya untuk LWT. `connection_seq` dimulai dari 0 lalu dinaikkan tepat sebelum setiap MQTT CONNECT attempt.

Firmware tidak memerlukan library UUID berat. Implementasi boleh mengisi 16 byte memakai `esp_fill_random()`, mengatur bit version/variant UUID v4, lalu memformatnya ke fixed buffer `char[37]`. UUID event hanya berada di RAM/outbox selama diperlukan; retry event yang sama memakai UUID, `sequence`, dan payload yang sama. Membuat UUID baru ketika retry akan dianggap event baru dan dilarang.

Aturan operation ID:

```text
measurement_id = message_id dari measurement.start
stream_id      = message_id dari sensor.stream.start
calibration_id = message_id dari calibration.auto.start atau calibration.manual.apply
```

Tidak ada counter `m-...`, `s-...`, atau `c-...`. Field ID operasi tetap dipertahankan pada payload agar maknanya mudah dibaca manusia, tetapi nilainya adalah UUID command pemulai yang sama.

---

## 8. Tabel lengkap topik `command`

### 8.1 Envelope

| JSON path | Wajib | Tipe konseptual | Tipe C++ | Ukuran/batas | Fungsi |
|---|---|---|---|---:|---|
| `message_id` | Ya | UUID string | `char[37]` | 37 byte | ID unik backend untuk deduplikasi/korelasi. |
| `name` | Ya | enum string | `char[40]` | 40 byte | Nama command pada katalog. Case-sensitive. |
| `issued_at` | Ya | UTC datetime | `char[30]` | 30 byte | Waktu API membuat command. |
| `expires_at` | Ya | UTC datetime | `char[30]` | 30 byte | Batas absolut terakhir command boleh mulai diterima; bukan deadline selesainya operasi. |
| `data` | Ya | object | struct per command | maks. 3072 byte payload | Parameter. Object kosong tetap `{}`. |

```json
{
  "message_id": "550e8400-e29b-41d4-a716-446655440000",
  "name": "device.ping",
  "issued_at": "2026-08-31T10:15:30.000Z",
  "expires_at": "2026-08-31T10:16:30.000Z",
  "data": {}
}
```

Backend memakai acceptance window default 60 detik. Untuk command mutating/start, `expires_at - issued_at` wajib 30–600 detik. Untuk command read-only/safe-stop, rentang valid adalah lebih dari 0 sampai 600 detik; backend tetap memakai default 60 detik. Firmware menolak `expires_at <= issued_at` dan rentang yang melewati batas kelas command. Setelah response `accepted` dibuat, berlalunya `expires_at` tidak membatalkan operasi; deadline proses berasal dari parameter monotonic operasi.

### 8.2 Urutan validasi di firmware

1. Core 0 menyalin topic/payload ke inbound queue tanpa parse JSON.
2. Jika payload >4096 byte atau JSON tidak valid secara sintaksis, buang payload tanpa side effect, naikkan diagnostic counter/local log, dan gunakan pattern buzzer error. Firmware tidak mengirim response karena `message_id`/`name` dari payload yang tidak dapat dipercaya tidak boleh dipakai sebagai correlation key.
3. Setelah JSON valid, validasi root object serta `message_id` dan `name` lebih dahulu. Jika dua correlation field ini hilang/invalid, buang tanpa response. Jika keduanya valid tetapi field root lain, tipe, panjang, `issued_at`/`expires_at`, atau acceptance window salah, kirim `rejected` dengan error schema yang sesuai.
4. Cari `message_id` tervalidasi pada cache deduplikasi.
5. Duplicate tidak dieksekusi; response terakhir dikirim ulang. Pemeriksaan duplicate mendahului waktu agar retry command yang sudah terminal tetap dapat menerima replay walaupun acceptance window kini lewat.
6. Terapkan aturan waktu Bab 21.3. Read-only/safe-stop boleh berjalan saat `time_valid=false`; mutating/start ditolak.
7. Validasi schema `data`; untuk mutating/asynchronous non-safe-stop, periksa admission outbox lebih dahulu sesuai Bab 13.3, lalu FSM, active operation, sensor, dan interlock.
8. Buzzer callback valid berbunyi setelah JSON dan envelope correlation valid; ia tidak boleh memperlambat handler.
9. Command cepat menghasilkan response terminal. Command asynchronous yang lolos seluruh admission/precondition menghasilkan `accepted`; setelah titik ini kegagalan apa pun harus berakhir `failed`, bukan `rejected`.

### 8.3 Semua nama command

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

---

## 9. Tabel lengkap topik `response`

### 9.1 Envelope

| JSON path | Wajib | Tipe konseptual | Tipe C++ | Ukuran/batas | Fungsi |
|---|---|---|---|---:|---|
| `message_id` | Ya | UUID | `char[37]` | 37 byte | Sama persis dengan command. |
| `name` | Ya | enum string | `char[40]` | 40 byte | Sama dengan command. |
| `status` | Ya | enum | `ResponseStatus:uint8_t` | 1 byte internal | `accepted`, `completed`, `rejected`, `failed`. |
| `occurred_at` | Ya | datetime/null | `char[30]` | 30 byte | Waktu response dibuat. |
| `time_valid` | Ya | boolean | `bool` | 1 byte | Validitas waktu. |
| `uptime_ms` | Ya | U32 | `uint32_t` | 4 byte | Uptime; wrap sekitar 49,7 hari harus aman. |
| `boot_id` | Ya | UUID | `char[37]` | 37 byte | Sesi boot. |
| `data` | Ya | object | struct per response | maks. 3072 byte | Hasil/detail acceptance. |
| `error` | Ya | object/null | `ErrorInfo` | bounded | Object saat rejected/failed; `null` saat accepted/completed. |

| Status | Terminal | Arti |
|---|---|---|
| `accepted` | Tidak | Valid dan pekerjaan asynchronous dimulai. |
| `completed` | Ya | Selesai sesuai kontrak. |
| `rejected` | Ya | Tidak pernah dimulai karena input/state/precondition. |
| `failed` | Ya | Sudah diterima/dimulai tetapi gagal. |

Lifecycle response bersifat satu command–satu ID:

- command cepat tidak mengirim `accepted` dan menghasilkan tepat satu terminal response: `completed` jika sukses, `rejected` bila tidak pernah mulai karena validation/precondition, atau `failed` bila eksekusi/transaction sudah dimulai lalu gagal;
- command asynchronous yang lolos prakondisi menghasilkan `accepted`, lalu tepat satu terminal response `completed` atau `failed`;
- response `accepted` dan terminal membawa `message_id` serta `name` yang sama persis dengan command;
- `accepted` bukan terminal dan tidak boleh dianggap hasil operasi;
- terminal pertama yang valid menjadi hasil final; terminal kedua untuk command yang sama adalah protocol conflict;
- retry/replay response mempertahankan payload semantik yang sama dan tidak menjalankan ulang aksi fisik;
- event dilarang dipakai sebagai pengganti atau salinan terminal response.

### 9.2 Object `error`

| Key | Wajib | C++ | Batas | Fungsi |
|---|---|---|---:|---|
| `code` | Ya | `char[40]` | 39 karakter | Kode stabil untuk program. |
| `message` | Ya | `char[160]` | 159 karakter | Pesan manusia tanpa secret. |
| `details` | Ya | bounded object | 512 byte | Konteks; `{}` bila kosong. |
| `retryable` | Ya | `bool` | 1 byte | Boleh ditawarkan retry; bukan auto-retry aksi fisik. |

```json
{
  "message_id": "550e8400-e29b-41d4-a716-446655440000",
  "name": "device.ping",
  "status": "completed",
  "occurred_at": "2026-08-31T10:15:30.150Z",
  "time_valid": true,
  "uptime_ms": 84520,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "data": {"pong": true, "processing_ms": 3},
  "error": null
}
```

---

## 10. Tabel lengkap topik `event`

### 10.1 Envelope

| JSON path | Wajib | Tipe konseptual | Tipe C++ | Ukuran/batas | Fungsi |
|---|---|---|---|---:|---|
| `message_id` | Ya | UUID | `char[37]` | 37 byte | ID unik event. |
| `name` | Ya | enum string | `char[40]` | 40 byte | Nama event katalog. |
| `occurred_at` | Ya | datetime/null | `char[30]` | 30 byte | Waktu kejadian asli. |
| `time_valid` | Ya | boolean | `bool` | 1 byte | Validitas waktu. |
| `uptime_ms` | Ya | U32 | `uint32_t` | 4 byte | Uptime saat event. |
| `boot_id` | Ya | UUID | `char[37]` | 37 byte | Sesi boot event. |
| `sequence` | Ya | U32 | `uint32_t` | 4 byte | Urutan per boot untuk gap/duplicate detection. |
| `connection_seq` | Ya | U32 | `uint32_t` | 4 byte | Nomor MQTT CONNECT attempt pada boot aktif; tidak berubah sampai attempt berikutnya. |
| `data` | Ya | object | struct per event | maks. 3072 byte | Isi event. |

```json
{
  "message_id": "6b98e68d-d915-41e0-a7dc-e178ba28e101",
  "name": "fsm.changed",
  "occurred_at": "2026-08-31T10:16:01.000Z",
  "time_valid": true,
  "uptime_ms": 115300,
  "boot_id": "bbce8c2f-1111-4d93-9000-123456789abc",
  "sequence": 12,
  "connection_seq": 1,
  "data": {"from":"measurement_precheck","to":"measurement_sampling","reason":"precheck_passed"}
}
```

Untuk event normal, firmware menaikkan `sequence` tepat satu kali saat object event baru dibuat. Publish retry dan replay outbox mempertahankan `message_id`, `sequence`, `connection_seq`, serta payload asli. Response tidak mempunyai `sequence`. LWT selalu memakai `sequence=0` dan tidak menaikkan counter event. Event hanya dikirim saat koneksi/state/progress/error berubah atau live sample diminta. `measurement.sample` hanya selama measurement; `sensor.stream.sample` hanya selama separate stream. Tidak ada event periodik di `idle` dan tidak ada event yang menduplikasi terminal response.

---

## 11. Schema dan contoh seluruh command/response

Semua contoh memakai envelope lengkap. Field C++ pada tabel adalah field setelah JSON tervalidasi dan disalin ke struct, bukan ukuran teks JSON.

### 11.1 `device.ping`

`data` harus object kosong. Command ini tidak membaca ulang sensor dan tidak mengubah FSM.

```json
{
  "message_id":"10000000-0000-4000-8000-000000000001",
  "name":"device.ping",
  "issued_at":"2026-08-31T10:00:00.000Z",
  "expires_at":"2026-08-31T10:01:00.000Z",
  "data":{}
}
```

```json
{
  "message_id":"10000000-0000-4000-8000-000000000001",
  "name":"device.ping",
  "status":"completed",
  "occurred_at":"2026-08-31T10:00:00.025Z",
  "time_valid":true,
  "uptime_ms":45025,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"pong":true,"processing_ms":2},
  "error":null
}
```

### 11.2 `device.snapshot.read`

Snapshot boleh pada semua state, termasuk `restarting`, selama komunikasi dan pemrosesan command masih tersedia. Tidak ada penolakan khusus berdasarkan state `restarting`; validasi pesan, deduplikasi, dan aturan waktu read-only tetap berlaku. Respons mungkin tidak diterima jika reboot memutus komunikasi. Backend tetap memeriksa permission, scope, perangkat aktif, dan projection online sebelum membuat command baru; izin pada semua state tidak berarti melewati pemeriksaan tersebut.

| `data` key | Wajib | Tipe/C++ | Ukuran/batas | Fungsi |
|---|---|---|---:|---|
| `sections` | Tidak | array enum / bitmask `uint16_t` | maks. 10 item | Pilihan: `identity`, `connectivity`, `fsm`, `sensor`, `last_measurement`, `calibration`, `config`, `firmware`, `memory`, `faults`. Hilang/kosong berarti semua. |

```json
{
  "message_id":"10000000-0000-4000-8000-000000000002",
  "name":"device.snapshot.read",
  "issued_at":"2026-08-31T10:01:00.000Z",
  "expires_at":"2026-08-31T10:02:00.000Z",
  "data":{"sections":["connectivity","fsm","sensor","last_measurement","calibration","firmware"]}
}
```

Response `data` memakai field berikut:

| Path | Tipe C++ | Ukuran | Fungsi |
|---|---|---:|---|
| `identity.hardware_id` | `char[13]` | 13 byte | MAC/eFuse normalized. |
| `connectivity.wifi_status` | enum U8 | 1 byte | `connected`/`disconnected`/`connecting`. |
| `connectivity.active_profile` | enum U8 | 1 byte | `primary`/`backup`/`factory`/`none`. |
| `connectivity.ssid` | `char[33]` | 33 byte | SSID aktif, bukan password. |
| `connectivity.rssi_dbm` | `int8_t` | 1 byte | RSSI; 0 jika tidak connected. |
| `connectivity.mqtt_status` | enum U8 | 1 byte | Status MQTT. |
| `connectivity.connection_seq` | `uint32_t` | 4 byte | MQTT CONNECT attempt aktif pada boot ini. |
| `fsm.state` | enum U8 | 1 byte | State final Bab 17. |
| `fsm.solenoid_open` | `bool` | 1 byte | Kondisi output aktuator. |
| `fsm.active_operation_type` | enum U8/null | 1 byte | `measurement`, `stream`, `calibration_auto`, `wifi_update`, `ota`, `restart`, atau null. |
| `fsm.active_operation_id` | `char[37]`/null | 37 byte | Originating command ID operasi aktif. |
| `sensor.*` | `SensorSample` | 24–32 byte | Sample terakhir dan usia. |
| `last_measurement` | struct/nullable | bounded | Ringkasan measurement terakhir. |
| `calibration.factor` | `float` | 4 byte | Multiplier aktif. |
| `calibration.method` | enum U8 | 1 byte | `factory`, `auto`, `manual`. |
| `config.pressure` | `PressureSafetyConfig` | sekitar 12 byte setelah alignment | Lima threshold/duration aktif dari Bab 16.4. Selalu memakai mbar absolute. |
| `faults.active` | array maksimum 10 `FaultSnapshot` | bounded maks. 1024 byte | Setiap item memuat `code`, `severity`, `latched`, `reset_eligible`, `raised_uptime_ms`, dan `details`. |
| `faults.active[].details` untuk pressure | typed object | bounded 256 byte | `pressure_mbar`, warning/trip/clear, `safe_duration_ms`, `required_duration_ms`, dan `solenoid_open`. Tidak boleh berisi credential. |
| `firmware.version` | `char[24]` | 24 byte | Versi aktif. |
| `firmware.ota_state` | enum U8 | 1 byte | Status OTA. |

```json
{
  "message_id":"10000000-0000-4000-8000-000000000002",
  "name":"device.snapshot.read",
  "status":"completed",
  "occurred_at":"2026-08-31T10:01:00.050Z",
  "time_valid":true,
  "uptime_ms":105050,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{
    "identity":{"hardware_id":"a4cf12345678"},
    "connectivity":{"wifi_status":"connected","active_profile":"primary","ssid":"Nitromax-Office","rssi_dbm":-58,"mqtt_status":"connected","connection_seq":1},
    "fsm":{"state":"idle","solenoid_open":false,"active_operation_type":null,"active_operation_id":null},
    "sensor":{"oxygen_raw_percent":20.12,"oxygen_calibrated_percent":20.95,"pp_o2_mbar":203.1,"pressure_mbar":970,"temperature_celsius":29.4,"sensor_status":"0000","age_ms":420},
    "last_measurement":{"measurement_id":"10000000-0000-4000-8000-000000000004","completed_at":"2026-08-31T09:30:00.000Z","nitrogen_percent_calculated":99.72,"quality":"stable"},
    "calibration":{"factor":1.041252,"method":"auto","updated_at":"2026-08-28T08:00:00.000Z"},
    "firmware":{"version":"1.0.0","ota_state":"idle"}
  },
  "error":null
}
```

### 11.3 `device.restart`

| `data` key | Wajib | Tipe/C++ | Batas | Fungsi |
|---|---|---|---:|---|
| `delay_ms` | Ya | U32 / `uint32_t` | 500–10000 | Memberi waktu persist dan publish. |
| `reason` | Ya | string / `char[80]` | 79 karakter | Alasan audit. |

```json
{
  "message_id":"10000000-0000-4000-8000-000000000003",
  "name":"device.restart",
  "issued_at":"2026-08-31T10:02:00.000Z",
  "expires_at":"2026-08-31T10:03:00.000Z",
  "data":{"delay_ms":1500,"reason":"maintenance_remote"}
}
```

```json
{
  "message_id":"10000000-0000-4000-8000-000000000003",
  "name":"device.restart",
  "status":"accepted",
  "occurred_at":"2026-08-31T10:02:00.050Z",
  "time_valid":true,
  "uptime_ms":165050,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"restart_in_ms":1500,"solenoid_open":false},
  "error":null
}
```

Setelah admission lolos, firmware menyimpan pending restart phase `restart_requested`, mengirim `accepted`, menjaga valve closed, dan menunggu `delay_ms` secara monotonic. Tepat sebelum memanggil `esp_restart()`, firmware mengubah record secara atomic menjadi `restart_armed`. Setelah boot baru, terminal `completed` berikut hanya sah bila record `restart_armed` valid dan reset reason menunjukkan software restart; power loss/watchdog sebelum pemanggilan tersebut menghasilkan `failed/DEVICE_REBOOTED_DURING_OPERATION`. Terminal recovery dikirim sebelum `device.booted` event:

```json
{
  "message_id":"10000000-0000-4000-8000-000000000003",
  "name":"device.restart",
  "status":"completed",
  "occurred_at":"2026-08-31T10:02:04.000Z",
  "time_valid":true,
  "uptime_ms":2300,
  "boot_id":"ccce8c2f-2222-4d93-9000-123456789abc",
  "data":{"restart_reason":"maintenance_remote","firmware_version":"1.0.0"},
  "error":null
}
```

### 11.4 `measurement.start`

| `data` key | Wajib | Tipe/C++ | Ukuran/batas | Fungsi |
|---|---|---|---:|---|
| `trigger` | Ya | enum U8 | 1 byte | `dashboard`, `schedule`, `api`, `maintenance`. |
| `timeout_ms` | Ya | U32 | 4 byte; 10.000–600.000 | Batas total precheck+sampling. Tidak boleh tanpa timeout. |
| `emit_samples` | Ya | bool | 1 byte | Aktifkan `measurement.sample`. |
| `sample_interval_ms` | Ya jika `emit_samples=true`; dilarang jika false | U32 | 1.000–10.000 | Throttle sample event; tidak mengubah rate UART. |
| `request_context` | Tidak | string | `char[65]` | ID schedule/order/tiket; bukan secret. |

```json
{
  "message_id":"10000000-0000-4000-8000-000000000004",
  "name":"measurement.start",
  "issued_at":"2026-08-31T10:03:00.000Z",
  "expires_at":"2026-08-31T10:04:00.000Z",
  "data":{"trigger":"dashboard","timeout_ms":120000,"emit_samples":true,"sample_interval_ms":1000,"request_context":"dashboard-user-42"}
}
```

```json
{
  "message_id":"10000000-0000-4000-8000-000000000004",
  "name":"measurement.start",
  "status":"accepted",
  "occurred_at":"2026-08-31T10:03:00.060Z",
  "time_valid":true,
  "uptime_ms":225060,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"measurement_id":"10000000-0000-4000-8000-000000000004","fsm":"measurement_precheck","timeout_ms":120000,"started_uptime_ms":225060},
  "error":null
}
```

Field hasil terminal:

| Path | C++ | Ukuran | Fungsi |
|---|---|---:|---|
| `measurement_id` | `char[37]` | 37 byte | Sama persis dengan `message_id` command `measurement.start`. |
| `started_at`/`completed_at` | `char[30]` | 30 byte masing-masing | Waktu proses. |
| `duration_ms` | `uint32_t` | 4 byte | Lama proses. |
| `oxygen_raw_percent` | `float` | 4 byte | Rata-rata raw LuminOx. |
| `calibration_factor` | `float` | 4 byte | Faktor aktif saat measurement. |
| `oxygen_calibrated_percent` | `float` | 4 byte | `raw × factor`. |
| `other_gases_percent` | `float` | 4 byte | Asumsi gas lain dari config. |
| `nitrogen_percent_calculated` | `float` | 4 byte | `100 - O2_calibrated - other_gases`. Clamp hanya untuk tampilan, data raw tetap disimpan. |
| `pp_o2_mbar`, `pressure_mbar`, `temperature_celsius` | `float` | 4 byte masing-masing | Rata-rata window. |
| `sample_count` | `uint16_t` | 2 byte | Sampel valid total. |
| `window_range_percent`, `window_stddev_percent`, `window_slope_percent_per_s` | `float` | 4 byte masing-masing | Bukti stabilitas. |
| `quality` | enum U8 | 1 byte | V1 hanya `stable`; field tetap disimpan agar kontrak eksplisit dan siap untuk pengembangan versioned pada masa depan. |

```json
{
  "message_id":"10000000-0000-4000-8000-000000000004",
  "name":"measurement.start",
  "status":"completed",
  "occurred_at":"2026-08-31T10:03:42.000Z",
  "time_valid":true,
  "uptime_ms":267000,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"measurement_id":"10000000-0000-4000-8000-000000000004","started_at":"2026-08-31T10:03:00.060Z","completed_at":"2026-08-31T10:03:42.000Z","duration_ms":41940,"oxygen_raw_percent":0.268,"calibration_factor":1.041252,"oxygen_calibrated_percent":0.279,"other_gases_percent":0.000,"nitrogen_percent_calculated":99.721,"pp_o2_mbar":2.71,"pressure_mbar":971.0,"temperature_celsius":29.6,"sample_count":38,"window_range_percent":0.018,"window_stddev_percent":0.006,"window_slope_percent_per_s":-0.0004,"quality":"stable"},
  "error":null
}
```

### 11.5 `measurement.cancel`

| `data` key | Wajib | Tipe/C++ | Batas | Fungsi |
|---|---|---|---:|---|
| `measurement_id` | Ya | string `char[37]` | 36 karakter | Target aktif. Mencegah membatalkan proses berbeda. |
| `reason` | Ya | string `char[80]` | 79 karakter | Alasan audit. |

```json
{
  "message_id":"10000000-0000-4000-8000-000000000005",
  "name":"measurement.cancel",
  "issued_at":"2026-08-31T10:04:00.000Z",
  "expires_at":"2026-08-31T10:05:00.000Z",
  "data":{"measurement_id":"10000000-0000-4000-8000-000000000023","reason":"operator_cancelled"}
}
```

```json
{
  "message_id":"10000000-0000-4000-8000-000000000005",
  "name":"measurement.cancel",
  "status":"completed",
  "occurred_at":"2026-08-31T10:04:00.032Z",
  "time_valid":true,
  "uptime_ms":285032,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"measurement_id":"10000000-0000-4000-8000-000000000023","cancelled":true,"solenoid_open":false,"fsm":"idle"},
  "error":null
}
```

Response di atas menutup lifecycle command cancel `...0005`. Pada contoh lifecycle cancel ini, measurement aktif berasal dari command `measurement.start` `...0023`; ID tersebut sengaja berbeda dari contoh measurement sukses `...0004` agar satu command tidak tampak mempunyai dua terminal alternatif. Firmware juga wajib menutup lifecycle command pemulai `...0023` dengan terminal berikut. Urutan internal wajib: tutup solenoid, persist terminal operasi asal, persist terminal cancel, hapus active-operation record, lalu publish. Backend tetap harus menerima kedua response dalam urutan jaringan mana pun karena retry/reconnect dapat mengubah waktu kedatangan.

```json
{
  "message_id":"10000000-0000-4000-8000-000000000023",
  "name":"measurement.start",
  "status":"failed",
  "occurred_at":"2026-08-31T10:04:00.031Z",
  "time_valid":true,
  "uptime_ms":285031,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"measurement_id":"10000000-0000-4000-8000-000000000023","cancelled_by_message_id":"10000000-0000-4000-8000-000000000005","solenoid_open":false,"sample_count":15,"reason":"operator_cancelled"},
  "error":{"code":"MEASUREMENT_CANCELLED","message":"Measurement dihentikan oleh command cancel yang valid.","details":{"cancelled_by_message_id":"10000000-0000-4000-8000-000000000005"},"retryable":true}
}
```

Jika measurement aktif tetapi target ID berbeda, command cancel menghasilkan `rejected/OPERATION_ID_MISMATCH`. Jika tidak ada measurement aktif, hasilnya `rejected/OPERATION_NOT_ACTIVE`. Keduanya tidak mengubah state. Duplicate cancel dengan command ID yang sama mengirim ulang response yang sudah tersimpan tanpa menghasilkan terminal kedua untuk command asal.

### 11.6 `sensor.read`

| `data` key | Wajib | Tipe/C++ | Batas | Fungsi |
|---|---|---|---:|---|
| `max_age_ms` | Ya | U32 | 1.000–10.000 | Maksimum usia cached sample. Jika lebih tua, tunggu frame baru maksimal `sensor.read_timeout_ms`; jangan bergantung pada wall clock. |

```json
{
  "message_id":"10000000-0000-4000-8000-000000000006",
  "name":"sensor.read",
  "issued_at":"2026-08-31T10:05:00.000Z",
  "expires_at":"2026-08-31T10:06:00.000Z",
  "data":{"max_age_ms":2000}
}
```

```json
{
  "message_id":"10000000-0000-4000-8000-000000000006",
  "name":"sensor.read",
  "status":"completed",
  "occurred_at":"2026-08-31T10:05:00.050Z",
  "time_valid":true,
  "uptime_ms":345050,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"sampled_at":"2026-08-31T10:05:00.010Z","age_ms":40,"oxygen_raw_percent":20.12,"calibration_factor":1.041252,"oxygen_calibrated_percent":20.95,"pp_o2_mbar":203.1,"pressure_mbar":970.0,"temperature_celsius":29.4,"sensor_status":"0000"},
  "error":null
}
```

### 11.7 `sensor.stream.start`

Separate stream hanya boleh dimulai ketika FSM `idle` dan tidak ada operasi mutating/asynchronous aktif. Ketika measurement berjalan, live data hanya boleh dikirim melalui `measurement.start.data.emit_samples=true`; `sensor.stream.start` pada keadaan tersebut ditolak `DEVICE_BUSY`.

| `data` key | Wajib | Tipe/C++ | Batas | Fungsi |
|---|---|---|---:|---|
| `interval_ms` | Ya | U32 | 1.000–10.000 | Interval publish event, bukan rate UART. |
| `duration_ms` | Ya | U32 | 1.000–600.000 | Batas durasi mutlak. |
| `max_samples` | Ya | U16 | 1–600 | Batas kedua; berhenti saat salah satu tercapai. |

```json
{
  "message_id":"10000000-0000-4000-8000-000000000007",
  "name":"sensor.stream.start",
  "issued_at":"2026-08-31T10:06:00.000Z",
  "expires_at":"2026-08-31T10:07:00.000Z",
  "data":{"interval_ms":1000,"duration_ms":30000,"max_samples":30}
}
```

```json
{
  "message_id":"10000000-0000-4000-8000-000000000007",
  "name":"sensor.stream.start",
  "status":"accepted",
  "occurred_at":"2026-08-31T10:06:00.020Z",
  "time_valid":true,
  "uptime_ms":405020,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"stream_id":"10000000-0000-4000-8000-000000000007","interval_ms":1000,"duration_ms":30000,"started_uptime_ms":405020},
  "error":null
}
```

```json
{
  "message_id":"10000000-0000-4000-8000-000000000007",
  "name":"sensor.stream.start",
  "status":"completed",
  "occurred_at":"2026-08-31T10:06:30.020Z",
  "time_valid":true,
  "uptime_ms":435020,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"stream_id":"10000000-0000-4000-8000-000000000007","sent_samples":30,"stop_reason":"duration_reached"},
  "error":null
}
```

Setelah admission idle/outbox/time/schema lolos, firmware mempersist `ActiveOperation` dengan `stream_id` sama dengan command ID dan `started_uptime_ms`, lalu mengirim `accepted`. `duration_ms` dihitung monotonic dari titik acceptance. Setiap interval hanya membuat event QoS 0 jika MQTT/outbound buffer tersedia; sample yang terlewat tidak diulang. Stream berhenti pada kondisi pertama yang terjadi: `max_samples`, `duration_ms`, command stop valid, sensor failure, safety/fatal fault, atau restart. Dua kondisi pertama menghasilkan originating terminal `completed`; sensor/safety fault menghasilkan originating terminal `failed`; restart mengikuti Bab 13.7.

### 11.8 `sensor.stream.stop`

| `data` key | Wajib | Tipe/C++ | Batas | Fungsi |
|---|---|---|---:|---|
| `stream_id` | Ya | string `char[37]` | 36 karakter | Session yang dihentikan. |

```json
{
  "message_id":"10000000-0000-4000-8000-000000000008",
  "name":"sensor.stream.stop",
  "issued_at":"2026-08-31T10:07:00.000Z",
  "expires_at":"2026-08-31T10:08:00.000Z",
  "data":{"stream_id":"10000000-0000-4000-8000-000000000024"}
}
```

```json
{
  "message_id":"10000000-0000-4000-8000-000000000008",
  "name":"sensor.stream.stop",
  "status":"completed",
  "occurred_at":"2026-08-31T10:07:00.032Z",
  "time_valid":true,
  "uptime_ms":465032,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"stream_id":"10000000-0000-4000-8000-000000000024","sent_samples":18,"stop_reason":"command"},
  "error":null
}
```

Response di atas menutup lifecycle command stop `...0008`. Pada contoh lifecycle stop ini, stream aktif berasal dari command `sensor.stream.start` `...0024`; ID tersebut sengaja berbeda dari contoh stream yang selesai alami `...0007`. Command pemulai `...0024` juga wajib menerima terminal normal berikut karena berhenti atas permintaan adalah akhir stream yang sah, bukan kegagalan. Firmware mempersist terminal command pemulai lebih dahulu, terminal stop berikutnya, lalu menghapus active-operation record; backend tidak bergantung pada urutan kedatangan akibat retry.

```json
{
  "message_id":"10000000-0000-4000-8000-000000000024",
  "name":"sensor.stream.start",
  "status":"completed",
  "occurred_at":"2026-08-31T10:07:00.031Z",
  "time_valid":true,
  "uptime_ms":465031,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"stream_id":"10000000-0000-4000-8000-000000000024","sent_samples":18,"stop_reason":"command","stopped_by_message_id":"10000000-0000-4000-8000-000000000008"},
  "error":null
}
```

Jika target ID tidak sama dengan stream aktif, command stop menghasilkan `rejected` `OPERATION_ID_MISMATCH`. Jika stream berhenti akibat sensor/internal error, command pemulai berakhir `failed`; command stop yang datang setelah terminal hanya mengembalikan `rejected` `OPERATION_NOT_ACTIVE` atau replay hasil lama jika merupakan duplicate.
### 11.9 `config.read`

| `data` key | Wajib | Tipe/C++ | Batas | Fungsi |
|---|---|---|---:|---|
| `sections` | Tidak | array enum / bitmask U16 | maks. 8 section atau satu `all` | `measurement`, `stability`, `calibration`, `sensor`, `pressure`, `buzzer`, `time`, `mqtt`, `all`. Hilang berarti `all`; jika `all` dikirim, ia wajib menjadi satu-satunya item. Duplicate section ditolak. Wi-Fi dipisahkan ke command khusus. |

```json
{
  "message_id":"10000000-0000-4000-8000-000000000009",
  "name":"config.read",
  "issued_at":"2026-08-31T10:08:00.000Z",
  "expires_at":"2026-08-31T10:09:00.000Z",
  "data":{"sections":["measurement","stability","calibration","pressure","buzzer"]}
}
```

Field konfigurasi V1:

| Path | C++ | Batas/default awal | Fungsi |
|---|---|---|---|
| `measurement.default_timeout_ms` | `uint32_t` | 10.000–600.000; 120.000 | Default UI; command tetap wajib mengirim timeout. |
| `measurement.other_gases_percent` | `float` | 0,0–20,0; 0,0 | Pengurang selain O2 pada kalkulasi N2. |
| `measurement.sample_event_interval_ms` | `uint32_t` | 1.000–10.000; 1.000 | Default event sample. |
| `stability.window_samples` | `uint8_t` | 5–60; 10 | Jumlah sample rolling window. |
| `stability.min_stable_duration_ms` | `uint32_t` | 5.000–120.000; 10.000 | Durasi seluruh syarat stabil harus terus terpenuhi. |
| `stability.max_range_percent` | `float` | 0,001–5,0; 0,05 TBD | Maks `max-min` O2 calibrated. |
| `stability.max_stddev_percent` | `float` | 0,001–2,0; 0,02 TBD | Maks standard deviation. |
| `stability.max_abs_slope_percent_per_s` | `float` | 0,0001–1,0; 0,005 TBD | Maks nilai absolut slope regresi linear. |
| `calibration.factor` | `float` | 0,5–1,5; 1,0 | Multiplier aktif. Hanya command calibration yang boleh mengubah. |
| `calibration.min_idle_hours` | `uint16_t` | 10–720; 72 | Minimum sejak measurement selesai sebelum auto. |
| `calibration.ambient_min_percent` | `float` | 15–20,95; 19,0 | Batas plausible ambient natural. |
| `calibration.ambient_max_percent` | `float` | 20,0–23,0; 21,5 | Batas plausible ambient natural. |
| `calibration.auto_timeout_ms` | `uint32_t` | 10.000–600.000; 120.000 | Batas mencari stable raw untuk auto-calibration. |
| `sensor.max_frame_age_ms` | `uint32_t` | 1.000–10.000; 2.500 | Frame lebih tua dianggap stale. |
| `sensor.frame_timeout_ms` | `uint32_t` | 1.000–10.000; 2.500 | Alarm lost jika frame tidak tiba. |
| `sensor.read_timeout_ms` | `uint32_t` | 1.000–10.000; 5.000 | Batas monotonic menunggu frame baru untuk `sensor.read`, termasuk ketika wall clock invalid. |
| `pressure.warning_mbar` | `uint16_t` | 501–1198; **1100** | Ambang peringatan pressure absolute. Pada atau di atas nilai ini measurement baru tidak boleh dimulai. Default adalah engineering baseline, bukan nilai datasheet SST. |
| `pressure.trip_mbar` | `uint16_t` | 502–1199; **1150** | Ambang trip pressure absolute. Pada atau di atas nilai ini valve ditutup dan fault `PRESSURE_OVER_LIMIT` dilatch. |
| `pressure.clear_mbar` | `uint16_t` | 500–1197; **1050** | Pressure harus berada pada atau di bawah nilai ini secara kontinu sebelum fault boleh di-reset. |
| `pressure.trip_consecutive_samples` | `uint8_t` | 1–3; **1** | Jumlah sample valid berturut-turut `>= trip_mbar` yang memicu trip. Default satu dipilih fail-safe; satu sample valid cukup menutup valve. |
| `pressure.clear_duration_ms` | `uint32_t` | 1.000–60.000; **10.000** | Durasi pressure valid `<= clear_mbar` tanpa terputus sebelum reset diizinkan. |
| `buzzer.enabled` | `bool` | true | Master buzzer; critical safety pattern tidak boleh dimute permanen tanpa keputusan hardware. |
| `time.ntp_resync_hours` | `uint16_t` | 1–24; **1** | Interval sinkronisasi berkala saat online. |
| `time.ntp_sync_timeout_ms` | `uint32_t` | 3.000–60.000; 10.000 | Batas satu percobaan sinkronisasi NTP. |
| `time.ntp_max_valid_age_hours` | `uint16_t` | 1–168; **24** | Umur maksimum sinkronisasi sukses terakhir sebelum wall clock menjadi invalid. |
| `time.ntp_urgent_cooldown_ms` | `uint32_t` | 10.000–600.000; **60.000** | Jarak minimum urgent sync agar command anomali tidak membuat NTP storm. |
| `time.ntp_recent_sync_guard_ms` | `uint32_t` | 60.000–3.600.000; **300.000** | Jika sinkronisasi baru sukses dalam rentang ini, anomali command tidak memaksa sync lagi. |
| `time.command_clock_skew_tolerance_ms` | `uint32_t` | 1.000–30.000; **5.000** | Toleransi `issued_at` sedikit di masa depan akibat perbedaan clock/network. |
| `mqtt.keepalive_seconds` | `uint16_t` | 15–120; 30 | Keepalive protokol. |

```json
{
  "message_id":"10000000-0000-4000-8000-000000000009",
  "name":"config.read",
  "status":"completed",
  "occurred_at":"2026-08-31T10:08:00.040Z",
  "time_valid":true,
  "uptime_ms":525040,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"config_revision":7,"measurement":{"default_timeout_ms":120000,"other_gases_percent":0.0,"sample_event_interval_ms":1000},"stability":{"window_samples":10,"min_stable_duration_ms":10000,"max_range_percent":0.05,"max_stddev_percent":0.02,"max_abs_slope_percent_per_s":0.005},"calibration":{"factor":1.041252,"method":"auto","min_idle_hours":72,"ambient_min_percent":19.0,"ambient_max_percent":21.5,"auto_timeout_ms":120000},"pressure":{"warning_mbar":1100,"trip_mbar":1150,"clear_mbar":1050,"trip_consecutive_samples":1,"clear_duration_ms":10000},"buzzer":{"enabled":true}},
  "error":null
}
```

### 11.10 `config.update`

Update bersifat atomic: semua perubahan lolos atau tidak ada yang disimpan. Tidak boleh memperbarui Wi-Fi atau `calibration.factor` melalui command ini.

Perubahan path `pressure.*` termasuk perubahan konfigurasi keselamatan. Backend hanya boleh mengirimnya untuk user dengan permission `safety.configure`, wajib meminta reason, dan wajib membuat audit before/after. Firmware tetap menjadi validator terakhir dan hanya menerima konfigurasi yang memenuhi seluruh relasi berikut:

```text
500 <= pressure.clear_mbar
pressure.clear_mbar < pressure.warning_mbar
pressure.warning_mbar < pressure.trip_mbar
pressure.trip_mbar < 1200
```

Jika satu perubahan membuat relasi di atas tidak benar, seluruh transaksi ditolak `CONFIG_VALUE_OUT_OF_RANGE`; revision dan NVS lama tidak berubah. Config pressure baru hanya boleh diterapkan ketika FSM `idle`, valve closed, tidak ada pressure fault latched, dan current pressure valid di bawah `warning_mbar` baru. Nilai disimpan atomic beserta CRC dan dibaca ulang sebelum revision dinaikkan.

| `data` key | Wajib | Tipe/C++ | Batas | Fungsi |
|---|---|---|---:|---|
| `expected_revision` | Ya | U32 | 4 byte | Optimistic locking; mencegah menimpa config baru. |
| `changes` | Ya | array object | 1–20 item | Setiap item mempunyai `path` dan `value`. Hanya allowlist tabel di atas; duplicate `path` dalam satu command ditolak agar urutan array tidak mengubah hasil. |
| `reason` | Ya | string `char[80]` | 79 karakter | Audit. |

```json
{
  "message_id":"10000000-0000-4000-8000-000000000010",
  "name":"config.update",
  "issued_at":"2026-08-31T10:09:00.000Z",
  "expires_at":"2026-08-31T10:10:00.000Z",
  "data":{"expected_revision":7,"changes":[{"path":"stability.window_samples","value":12},{"path":"stability.max_range_percent","value":0.04}],"reason":"hasil_uji_luminox_batch_03"}
}
```

```json
{
  "message_id":"10000000-0000-4000-8000-000000000010",
  "name":"config.update",
  "status":"completed",
  "occurred_at":"2026-08-31T10:09:00.080Z",
  "time_valid":true,
  "uptime_ms":585080,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"previous_revision":7,"config_revision":8,"applied_paths":["stability.window_samples","stability.max_range_percent"],"persisted_to_nvs":true,"restart_required":false},
  "error":null
}
```

Contoh khusus update seluruh pressure safety config. Backend hanya boleh membuat command ini setelah user lolos `config.update` **dan** `safety.configure`:

```json
{
  "message_id":"10000000-0000-4000-8000-000000000020",
  "name":"config.update",
  "issued_at":"2026-08-31T10:09:30.000Z",
  "expires_at":"2026-08-31T10:10:30.000Z",
  "data":{"expected_revision":8,"changes":[{"path":"pressure.warning_mbar","value":1100},{"path":"pressure.trip_mbar","value":1150},{"path":"pressure.clear_mbar","value":1050},{"path":"pressure.trip_consecutive_samples","value":1},{"path":"pressure.clear_duration_ms","value":10000}],"reason":"baseline_pressure_v1_disetujui_untuk_HIL"}
}
```

```json
{
  "message_id":"10000000-0000-4000-8000-000000000020",
  "name":"config.update",
  "status":"completed",
  "occurred_at":"2026-08-31T10:09:30.080Z",
  "time_valid":true,
  "uptime_ms":615080,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"previous_revision":8,"config_revision":9,"applied_paths":["pressure.warning_mbar","pressure.trip_mbar","pressure.clear_mbar","pressure.trip_consecutive_samples","pressure.clear_duration_ms"],"persisted_to_nvs":true,"restart_required":false},
  "error":null
}
```

### 11.11 `wifi.config.read`

| `data` key | Wajib | Tipe/C++ | Batas | Fungsi |
|---|---|---|---:|---|
| `include_passwords` | Ya | bool | 1 byte | Harus `true` untuk menampilkan password. API hanya boleh mengirim jika user memiliki `wifi.view_secret`. |

```json
{
  "message_id":"10000000-0000-4000-8000-000000000011",
  "name":"wifi.config.read",
  "issued_at":"2026-08-31T10:10:00.000Z",
  "expires_at":"2026-08-31T10:11:00.000Z",
  "data":{"include_passwords":true}
}
```

Schema profile:

| Key | C++ | Batas | Fungsi |
|---|---|---:|---|
| `slot` | enum U8 | 1 byte | `primary`, `backup`, `factory`. |
| `enabled` | bool | 1 byte | Ikut seleksi. Factory selalu true. |
| `ssid` | `char[33]` | 32 karakter | Nama jaringan. |
| `password` | `char[65]` | 64 karakter | Plaintext di response sesuai keputusan operasional; dilarang ditulis ke log/event. |
| `priority` | U8 | 1 byte | Primary=1, backup=2, factory=3. |
| `immutable` | bool | 1 byte | Factory true. |

```json
{
  "message_id":"10000000-0000-4000-8000-000000000011",
  "name":"wifi.config.read",
  "status":"completed",
  "occurred_at":"2026-08-31T10:10:00.040Z",
  "time_valid":true,
  "uptime_ms":645040,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"wifi_revision":3,"active_slot":"primary","profiles":[{"slot":"primary","enabled":true,"ssid":"Nitromax-Office","password":"operasional-primary-123","priority":1,"immutable":false},{"slot":"backup","enabled":true,"ssid":"Nitromax-Backup","password":"operasional-backup-456","priority":2,"immutable":false},{"slot":"factory","enabled":true,"ssid":"Nitromax-Factory","password":"factory-support-789","priority":3,"immutable":true}]},
  "error":null
}
```

Keputusan menampilkan password adalah risk acceptance proyek. Backend wajib membatasi permission, memakai HTTPS, mencatat siapa/kapan melihat, tidak menyimpan response pada application log, dan tidak mengirim password ke WebSocket broadcast umum.

### 11.12 `wifi.config.update`

| `data` key | Wajib | Tipe/C++ | Batas | Fungsi |
|---|---|---|---:|---|
| `expected_revision` | Ya | U32 | 4 byte | Cegah overwrite. |
| `slot` | Ya | enum U8 | primary/backup | Factory tidak dapat diubah remote. |
| `enabled` | Ya | bool | 1 byte | Aktif/nonaktif; primary dan backup tidak boleh dua-duanya disabled. |
| `ssid` | Ya jika enabled; dilarang jika false | `char[33]` | 1–32 | SSID baru. Saat slot dinonaktifkan, credential lama tetap tersimpan tetapi tidak dipakai. |
| `password` | Ya jika enabled; dilarang jika false | `char[65]` | 8–64 karakter WPA2/WPA3 | Password baru. Jaringan open tidak didukung pada V1 agar schema dan security policy tetap tunggal. |
| `verify_timeout_ms` | Ya | U32 | 10.000–120.000 | Batas koneksi dan verifikasi. |
| `reason` | Ya | `char[80]` | 79 karakter | Audit. |

```json
{
  "message_id":"10000000-0000-4000-8000-000000000012",
  "name":"wifi.config.update",
  "issued_at":"2026-08-31T10:11:00.000Z",
  "expires_at":"2026-08-31T10:12:00.000Z",
  "data":{"expected_revision":3,"slot":"backup","enabled":true,"ssid":"Outlet-Backup-New","password":"backup-password-new","verify_timeout_ms":45000,"reason":"router_outlet_diganti"}
}
```

```json
{
  "message_id":"10000000-0000-4000-8000-000000000012",
  "name":"wifi.config.update",
  "status":"accepted",
  "occurred_at":"2026-08-31T10:11:00.050Z",
  "time_valid":true,
  "uptime_ms":705050,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"slot":"backup","phase":"staged","previous_revision":3},
  "error":null
}
```

```json
{
  "message_id":"10000000-0000-4000-8000-000000000012",
  "name":"wifi.config.update",
  "status":"completed",
  "occurred_at":"2026-08-31T10:11:04.200Z",
  "time_valid":true,
  "uptime_ms":709200,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"slot":"backup","verified":true,"committed":true,"wifi_revision":4,"active_slot":"primary"},
  "error":null
}
```

Firmware harus menyimpan old profile sampai new profile lolos join, memperoleh IP, dan bila profile aktif diuji, dapat reconnect MQTT. Jika gagal, rollback ke old profile, lalu kirim `failed` setelah konektivitas pulih melalui old/factory profile.

### 11.13 `calibration.auto.start`

| `data` key | Wajib | Tipe/C++ | Batas | Fungsi |
|---|---|---|---:|---|
| `target_oxygen_percent` | Ya | float | V1 harus 20,95 | Referensi udara ambien. |
| `timeout_ms` | Ya | U32 | 10.000–600.000 | Batas menunggu stable window. |
| `acknowledge_ambient_assumption` | Ya | bool | harus true | Operator mengakui chamber diasumsikan sudah ambient secara alami. |
| `reason` | Ya | `char[80]` | 79 karakter | Audit. |

```json
{
  "message_id":"10000000-0000-4000-8000-000000000013",
  "name":"calibration.auto.start",
  "issued_at":"2026-08-31T10:12:00.000Z",
  "expires_at":"2026-08-31T10:13:00.000Z",
  "data":{"target_oxygen_percent":20.95,"timeout_ms":120000,"acknowledge_ambient_assumption":true,"reason":"idle_lebih_dari_72_jam"}
}
```

```json
{
  "message_id":"10000000-0000-4000-8000-000000000013",
  "name":"calibration.auto.start",
  "status":"accepted",
  "occurred_at":"2026-08-31T10:12:00.050Z",
  "time_valid":true,
  "uptime_ms":765050,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"calibration_id":"10000000-0000-4000-8000-000000000013","fsm":"calibration_sampling","last_measurement_age_hours":96.5},
  "error":null
}
```

```json
{
  "message_id":"10000000-0000-4000-8000-000000000013",
  "name":"calibration.auto.start",
  "status":"completed",
  "occurred_at":"2026-08-31T10:12:18.000Z",
  "time_valid":true,
  "uptime_ms":783000,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"calibration_id":"10000000-0000-4000-8000-000000000013","method":"auto","target_oxygen_percent":20.95,"stable_raw_oxygen_percent":19.62,"previous_factor":1.000000,"new_factor":1.067788,"formula":"20.95 / 19.62","persisted_to_nvs":true,"config_revision":9},
  "error":null
}
```

### 11.14 `calibration.manual.apply`

| `data` key | Wajib | Tipe/C++ | Batas | Fungsi |
|---|---|---|---:|---|
| `factor` | Ya | float | 0,5–1,5 | Multiplier baru. Batas mencegah NaN/inf/kerusakan config; tidak memeriksa ambient. |
| `reason` | Ya | `char[120]` | 119 karakter | Audit wajib. |

```json
{
  "message_id":"10000000-0000-4000-8000-000000000014",
  "name":"calibration.manual.apply",
  "issued_at":"2026-08-31T10:13:00.000Z",
  "expires_at":"2026-08-31T10:14:00.000Z",
  "data":{"factor":1.052500,"reason":"hasil_perbandingan_dengan_reference_analyzer"}
}
```

```json
{
  "message_id":"10000000-0000-4000-8000-000000000014",
  "name":"calibration.manual.apply",
  "status":"completed",
  "occurred_at":"2026-08-31T10:13:00.060Z",
  "time_valid":true,
  "uptime_ms":825060,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"calibration_id":"10000000-0000-4000-8000-000000000014","method":"manual","previous_factor":1.067788,"new_factor":1.052500,"persisted_to_nvs":true,"config_revision":10},
  "error":null
}
```

### 11.15 `fault.reset`

| `data` key | Wajib | Tipe/C++ | Batas | Fungsi |
|---|---|---|---:|---|
| `fault_codes` | Ya | array string | maks. 10 × 39 karakter | Fault yang diminta reset; array kosong berarti semua resettable fault. |
| `reason` | Ya | `char[80]` | 79 karakter | Audit. |

Khusus `PRESSURE_OVER_LIMIT`, command reset hanya boleh berhasil jika semua syarat berikut benar: valve sudah closed, sample pressure valid dan fresh, pressure `<= pressure.clear_mbar` tanpa terputus selama minimal `pressure.clear_duration_ms`, serta tidak ada fault keselamatan lain. Timer clear di-reset ke nol setiap kali pressure naik di atas clear threshold atau sample menjadi invalid/stale. Reset tidak pernah membuka valve dan tidak pernah melanjutkan measurement lama. Jika syarat belum terpenuhi, response `rejected` memakai `PRESSURE_NOT_SAFE_TO_RESET` dan fault tetap latched.

Contoh reset fault sensor:

```json
{
  "message_id":"10000000-0000-4000-8000-000000000015",
  "name":"fault.reset",
  "issued_at":"2026-08-31T10:14:00.000Z",
  "expires_at":"2026-08-31T10:15:00.000Z",
  "data":{"fault_codes":["SENSOR_FRAME_TIMEOUT"],"reason":"sensor_connection_repaired"}
}
```

```json
{
  "message_id":"10000000-0000-4000-8000-000000000015",
  "name":"fault.reset",
  "status":"completed",
  "occurred_at":"2026-08-31T10:14:00.070Z",
  "time_valid":true,
  "uptime_ms":885070,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"cleared":["SENSOR_FRAME_TIMEOUT"],"remaining":[],"fsm":"idle"},
  "error":null
}
```

Contoh reset overpressure yang sudah memenuhi clear window:

```json
{
  "message_id":"10000000-0000-4000-8000-000000000017",
  "name":"fault.reset",
  "issued_at":"2026-08-31T10:24:00.000Z",
  "expires_at":"2026-08-31T10:25:00.000Z",
  "data":{"fault_codes":["PRESSURE_OVER_LIMIT"],"reason":"regulator_diperiksa_dan_pressure_sudah_aman"}
}
```

```json
{
  "message_id":"10000000-0000-4000-8000-000000000017",
  "name":"fault.reset",
  "status":"completed",
  "occurred_at":"2026-08-31T10:24:00.070Z",
  "time_valid":true,
  "uptime_ms":1485070,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"cleared":["PRESSURE_OVER_LIMIT"],"remaining":[],"fsm":"idle","pressure_mbar":1038.0,"clear_mbar":1050,"clear_duration_ms":10000,"solenoid_open":false},
  "error":null
}
```

### 11.16 `firmware.update`

Penyelarasan G10, 19 November 2026: upgrade dan downgrade menggunakan permission backend `firmware.deploy` yang sama, dengan scope perangkat yang sesuai. Ketentuan lama tentang permission khusus downgrade dikoreksi mengikuti keputusan pengguna dan implementasi existing; versi dokumen tetap V2.4. Flag `allow_downgrade` tetap diperlukan sebagai persetujuan eksplisit untuk versi lebih rendah, dan seluruh pemeriksaan OTA lainnya tetap berlaku.

| `data` key | Wajib | Tipe/C++ | Ukuran/batas | Fungsi |
|---|---|---|---:|---|
| `firmware_id` | Ya | UUID `char[37]` | 37 byte | ID database file. |
| `version` | Ya | semver `char[24]` | 23 karakter | Target version. |
| `url` | Ya | HTTPS URL `char[512]` | 511 karakter | Signed/authorized download URL; `http://` ditolak. |
| `sha256` | Ya | hex `char[65]` | 64 hex | Verifikasi seluruh BIN. |
| `size_bytes` | Ya | U32 | 1–ukuran OTA slot | Cegah download terlalu besar. |
| `allow_downgrade` | Ya | bool | 1 byte | Default false; true menyatakan persetujuan eksplisit memasang versi lebih rendah. Upgrade dan downgrade sama-sama memakai permission `firmware.deploy` dan scope perangkat yang sesuai, tanpa permission tambahan khusus downgrade. |
| `reboot_delay_ms` | Ya | U32 | 1.000–30.000 | Waktu publish/persist sebelum reboot. |

```json
{
  "message_id":"10000000-0000-4000-8000-000000000016",
  "name":"firmware.update",
  "issued_at":"2026-08-31T10:15:00.000Z",
  "expires_at":"2026-08-31T10:16:00.000Z",
  "data":{"firmware_id":"f0000000-0000-4000-8000-000000000001","version":"1.1.0","url":"https://api.example.com/firmware/download/signed-token","sha256":"4f4c92f83bba8a5a8df6a2eb2f2eb079f4196c508a690b8b8baafcbf10bc0011","size_bytes":1089536,"allow_downgrade":false,"reboot_delay_ms":3000}
}
```

```json
{
  "message_id":"10000000-0000-4000-8000-000000000016",
  "name":"firmware.update",
  "status":"accepted",
  "occurred_at":"2026-08-31T10:15:00.080Z",
  "time_valid":true,
  "uptime_ms":945080,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"firmware_id":"f0000000-0000-4000-8000-000000000001","from_version":"1.0.0","target_version":"1.1.0","ota_state":"ota_precheck"},
  "error":null
}
```

Terminal response dikirim oleh firmware baru setelah boot self-test dan MQTT reconnect:

```json
{
  "message_id":"10000000-0000-4000-8000-000000000016",
  "name":"firmware.update",
  "status":"completed",
  "occurred_at":"2026-08-31T10:16:25.000Z",
  "time_valid":true,
  "uptime_ms":8200,
  "boot_id":"ddce8c2f-3333-4d93-9000-123456789abc",
  "data":{"firmware_id":"f0000000-0000-4000-8000-000000000001","from_version":"1.0.0","version":"1.1.0","sha256_verified":true,"boot_validated":true,"rollback":false},
  "error":null
}
```

### 11.17 Contoh response penolakan dan kegagalan

Semua command dapat menghasilkan schema envelope yang sama. Setiap contoh kegagalan di bawah memakai `message_id` berbeda karena masing-masing menggambarkan lifecycle command alternatif; satu command nyata tetap hanya boleh mempunyai satu terminal. Contoh expired:

```json
{
  "message_id":"10000000-0000-4000-8000-000000000025",
  "name":"measurement.start",
  "status":"rejected",
  "occurred_at":"2026-08-31T10:20:00.000Z",
  "time_valid":true,
  "uptime_ms":1245000,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{},
  "error":{"code":"COMMAND_EXPIRED","message":"Command diterima pada atau setelah expires_at dan tidak dieksekusi.","details":{"issued_at":"2026-08-31T10:03:00.000Z","expires_at":"2026-08-31T10:04:00.000Z","device_now":"2026-08-31T10:20:00.000Z"},"retryable":true}
}
```

Contoh mutating command ditolak ketika wall clock belum valid. Firmware tetap meminta urgent NTP sync di background, tetapi command ini sudah terminal dan tidak diproses ulang:

```json
{
  "message_id":"10000000-0000-4000-8000-000000000021",
  "name":"measurement.start",
  "status":"rejected",
  "occurred_at":null,
  "time_valid":false,
  "uptime_ms":1247000,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{},
  "error":{"code":"TIME_NOT_VALID","message":"Wall clock belum dapat memverifikasi masa berlaku command.","details":{"urgent_ntp_sync_requested":true,"command_reprocess":false},"retryable":true}
}
```

Contoh `issued_at` berada terlalu jauh di masa depan terhadap clock device:

```json
{
  "message_id":"10000000-0000-4000-8000-000000000022",
  "name":"config.update",
  "status":"rejected",
  "occurred_at":"2026-08-31T10:20:00.000Z",
  "time_valid":true,
  "uptime_ms":1248000,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{},
  "error":{"code":"COMMAND_ISSUED_IN_FUTURE","message":"issued_at melewati toleransi clock device.","details":{"issued_at":"2026-08-31T10:21:00.000Z","device_now":"2026-08-31T10:20:00.000Z","clock_skew_tolerance_ms":5000,"urgent_ntp_sync_requested":true},"retryable":true}
}
```

Contoh device busy:

```json
{
  "message_id":"10000000-0000-4000-8000-000000000026",
  "name":"calibration.auto.start",
  "status":"rejected",
  "occurred_at":"2026-08-31T10:20:05.000Z",
  "time_valid":true,
  "uptime_ms":1250000,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{},
  "error":{"code":"DEVICE_BUSY","message":"Calibration hanya boleh dimulai dari state idle.","details":{"current_fsm":"measurement_sampling"},"retryable":true}
}
```

Contoh measurement timeout:

```json
{
  "message_id":"10000000-0000-4000-8000-000000000027",
  "name":"measurement.start",
  "status":"failed",
  "occurred_at":"2026-08-31T10:22:00.000Z",
  "time_valid":true,
  "uptime_ms":1375000,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"measurement_id":"10000000-0000-4000-8000-000000000027","solenoid_open":false,"sample_count":101,"last_window_range_percent":0.41},
  "error":{"code":"MEASUREMENT_STABILITY_TIMEOUT","message":"Data belum memenuhi stability window sebelum timeout.","details":{"timeout_ms":120000,"result_persisted":false},"retryable":true}
}
```

Contoh terminal failure karena overpressure. Pada saat payload ini dibuat, valve **sudah** closed; penutupan valve tidak menunggu serialisasi atau publish MQTT:

```json
{
  "message_id":"10000000-0000-4000-8000-000000000028",
  "name":"measurement.start",
  "status":"failed",
  "occurred_at":"2026-08-31T10:22:31.000Z",
  "time_valid":true,
  "uptime_ms":1406000,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"measurement_id":"10000000-0000-4000-8000-000000000028","solenoid_open":false,"sample_count":22,"last_pressure_mbar":1156.0,"trip_pressure_mbar":1150},
  "error":{"code":"PRESSURE_OVER_LIMIT","message":"Tekanan absolut mencapai batas trip; solenoid telah ditutup dan fault dilatch.","details":{"pressure_mbar":1156.0,"warning_mbar":1100,"trip_mbar":1150,"trip_consecutive_samples":1},"retryable":false}
}
```

Contoh precheck ditolak karena pressure belum aman untuk membuka valve:

```json
{
  "message_id":"10000000-0000-4000-8000-000000000018",
  "name":"measurement.start",
  "status":"rejected",
  "occurred_at":"2026-08-31T10:23:00.000Z",
  "time_valid":true,
  "uptime_ms":1435000,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"solenoid_open":false},
  "error":{"code":"PRESSURE_NOT_SAFE_TO_START","message":"Pressure absolute harus di bawah warning threshold sebelum valve dibuka.","details":{"pressure_mbar":1104.0,"warning_mbar":1100,"unit":"mbar_absolute"},"retryable":true}
}
```

Contoh reset ditolak karena clear window belum terpenuhi:

```json
{
  "message_id":"10000000-0000-4000-8000-000000000019",
  "name":"fault.reset",
  "status":"rejected",
  "occurred_at":"2026-08-31T10:23:30.000Z",
  "time_valid":true,
  "uptime_ms":1465000,
  "boot_id":"bbce8c2f-1111-4d93-9000-123456789abc",
  "data":{"solenoid_open":false},
  "error":{"code":"PRESSURE_NOT_SAFE_TO_RESET","message":"Pressure belum berada pada clear threshold selama durasi yang diwajibkan.","details":{"pressure_mbar":1042.0,"clear_mbar":1050,"safe_duration_ms":3200,"required_duration_ms":10000},"retryable":true}
}
```

### 11.18 Tipe dan ukuran `data` response seluruh command

Tabel ini melengkapi envelope Bab 9. Field yang tidak disebut harus ditolak; `error` mengikuti Bab 9.2.

| Command/status | `data` keys, tipe C++, dan batas |
|---|---|
| `device.ping/completed` | `pong` bool 1 byte; `processing_ms` U32 4 byte. |
| `device.snapshot.read/completed` | Struct section pada Bab 11.2; payload gabungan maksimum 3072 byte. |
| `device.restart/accepted` | `restart_in_ms` U32; `solenoid_open` bool. |
| `device.restart/completed` | `restart_reason` `char[80]`; `firmware_version` `char[24]`. |
| `measurement.start/accepted` | `measurement_id` `char[37]` yang sama dengan command; `fsm` enum U8; `timeout_ms`/`started_uptime_ms` U32. |
| `measurement.start/rejected` | Default `{}`; untuk `PRESSURE_NOT_SAFE_TO_START`, `solenoid_open` bool wajib false dan observed pressure berada pada `error.details`. |
| `measurement.start/completed` | Struct hasil Bab 11.4: ID `char[37]`, dua waktu `char[30]`, duration U32, sample count U16, sebelas float 4 byte, quality enum U8. |
| `measurement.start/failed` | `measurement_id` `char[37]`; `solenoid_open` bool; `sample_count` U16; metric terakhir float. Untuk pressure failure, wajib menambahkan `last_pressure_mbar` float dan `trip_pressure_mbar` U16. |
| `measurement.cancel/completed` | `measurement_id` `char[37]`; `cancelled` bool; `solenoid_open` bool; `fsm` enum U8. |
| `sensor.read/completed` | `sampled_at` datetime `char[30]` atau null ketika wall clock invalid; `age_ms` U32 selalu dihitung monotonic; raw/factor/calibrated/ppO2/pressure/temp float; `sensor_status` `char[5]`. |
| `sensor.stream.start/accepted` | `stream_id` `char[37]` yang sama dengan command; `interval_ms`, `duration_ms`, dan `started_uptime_ms` U32. |
| `sensor.stream.start/completed` | `stream_id` `char[37]`; `sent_samples` U16; `stop_reason` enum U8. |
| `sensor.stream.stop/completed` | `stream_id` command pemulai; `sent_samples` U16; `stop_reason=command`. Terminal command pemulai menambahkan `stopped_by_message_id`. |
| `config.read/completed` | `config_revision` U32 dan nested config sesuai tabel Bab 11.9; maks. 3072 byte. |
| `config.update/completed` | `previous_revision`/`config_revision` U32; `applied_paths` maks. 20×`char[48]`; `persisted_to_nvs`/`restart_required` bool. |
| `wifi.config.read/completed` | `wifi_revision` U32; `active_slot` enum U8; tiga profile, masing-masing enabled/immutable bool, SSID `char[33]`, password `char[65]`, priority U8. |
| `wifi.config.update/accepted` | `slot` enum U8; `phase` enum U8; `previous_revision` U32. |
| `wifi.config.update/completed` | `slot` enum U8; `verified`/`committed` bool; `wifi_revision` U32; `active_slot` enum U8. |
| `calibration.auto.start/accepted` | `calibration_id` `char[37]`; `fsm` enum U8; `last_measurement_age_hours` float. |
| `calibration.auto.start/completed` | ID `char[37]`; method enum U8; target/raw/previous/new factor float; formula `char[40]`; persisted bool; revision U32. |
| `calibration.manual.apply/completed` | `calibration_id` sama dengan message ID command; method enum U8; previous/new factor float; persisted bool; revision U32. |
| `fault.reset/completed` | `cleared`/`remaining` array maks. 10×`char[40]`; `fsm` enum U8. Untuk overpressure tambahkan `pressure_mbar` float, `clear_mbar` U16, `clear_duration_ms` U32, dan `solenoid_open` bool. |
| `fault.reset/rejected` | `solenoid_open` bool wajib false untuk pressure reset; observed pressure dan clear-window progress berada pada `error.details`. |
| `firmware.update/accepted` | firmware ID `char[37]`; from/target version `char[24]`; OTA state enum U8. |
| `firmware.update/completed` | firmware ID `char[37]`; from/version `char[24]`; `sha256_verified`, `boot_validated`, `rollback` bool. |

---

## 12. Katalog event lengkap

### 12.1 Schema `data` seluruh event

Semua event memakai envelope Bab 10. `command_id` adalah UUID command pemicu dan boleh `null` hanya untuk kejadian lokal.

Katalog ini sengaja tidak mempunyai `measurement.started/completed/failed/cancelled`, `sensor.stream.started/stopped`, `config.changed`, `wifi.config.changed`, `calibration.started/completed/failed`, maupun `firmware.update.started/completed/failed`. Informasi tersebut sudah berada pada response lifecycle command dan dilarang diduplikasi sebagai event. Progress/sample/alarm tetap event karena dapat terjadi berkali-kali atau secara spontan.

Untuk alarm, firmware membuat satu `alarm_id` ketika kondisi berubah dari tidak aktif menjadi aktif. Sample berikutnya dengan kondisi sama tidak membuat `alarm.raised` baru. `alarm.cleared` memakai `alarm_id` yang sama; jika kondisi muncul lagi setelah clear, buat `alarm_id` baru. Aturan ini berlaku untuk warning non-latched maupun fault latched.

| `name` | QoS / retained | `data` key, tipe C++, dan batas | Trigger |
|---|---|---|---|
| `device.connection` | 1 / ya | `status` enum U8 (`online/offline`); `reason` `char[40]` | MQTT ready atau LWT. |
| `device.booted` | 1 / tidak | `reset_reason` `char[32]`; `firmware_version` `char[24]`; `previous_firmware_version` `char[24]`/null; `self_test_passed` bool; `pending_ota_command_id` `char[37]`/null | Tepat satu kali setelah self-test setiap physical boot; reconnect hanya retry ID yang sama bila belum ACK. |
| `wifi.connected` | 1 / tidak | `slot` enum U8; `ssid` `char[33]`; `rssi_dbm` int8; `ip_address` `char[16]` | Mendapat IP. |
| `wifi.disconnected` | 1 / tidak | `slot` enum U8; `reason` `char[40]`; `retry_in_ms` U32 | Transisi putus; tidak dipersist jika transport sedang unavailable. |
| `mqtt.connected` | 1 / tidak | `session_present` bool; `active_wifi_slot` enum U8 | Subscribe command berhasil. |
| `mqtt.disconnected` | 1 / tidak | `reason` `char[40]`; `offline_duration_ms` U32 | Setelah reconnect boleh melaporkan periode disconnect dari snapshot RAM; tidak menggeser terminal/safety outbox. |
| `fsm.changed` | 1 / tidak | `from` enum U8; `to` enum U8; `reason` `char[64]`; `command_id` UUID/null | Setiap transisi FSM. |
| `measurement.sample` | 0 / tidak | `measurement_id` `char[37]`; `sample_index` U16; lima nilai sensor float; `stable_now` bool | Hanya jika `emit_samples=true`, throttled. |
| `sensor.stream.sample` | 0 / tidak | `stream_id` `char[37]`; `sample_index` U16; `oxygen_raw_percent`, `oxygen_calibrated_percent`, `pp_o2_mbar`, `pressure_mbar`, `temperature_celsius` float; `sensor_status` `char[5]` | Setiap interval stream. |
| `sensor.connection_lost` | 1 / tidak | `last_frame_age_ms` U32; `frame_timeout_ms` U32 | UART frame timeout pertama. |
| `sensor.connection_restored` | 1 / tidak | `downtime_ms` U32; `sensor_status` `char[5]` | Frame valid kembali. |
| `sensor.error` | 1 / tidak | `code` `char[40]`; `raw_frame` `char[128]`; `consecutive_count` U16 | Error protocol/status sensor melewati threshold. |
| `alarm.raised` | 1 / tidak | `alarm_id` UUID; `code` `char[40]`; `severity` enum U8; `message` `char[160]`; `latched` bool; `details` object maks. 256 byte | Fault/alarm baru. Untuk pressure, details wajib memuat pressure dan threshold. |
| `alarm.cleared` | 1 / tidak | `alarm_id` UUID `char[37]`; `code` `char[40]`; `clear_reason` `char[80]`; `details` object maks. 256 byte | Alarm pulih/reset. Untuk pressure, details memuat pressure dan clear duration aktual. |
| `firmware.update.progress` | 0 / tidak | `command_id`/`firmware_id` UUID `char[37]`; `downloaded_bytes`/`total_bytes` U32; `percent` U8 | Maksimal setiap kenaikan 5% atau 5 detik. |
| `firmware.update.downloaded` | 1 / tidak | `command_id`/`firmware_id` UUID `char[37]`; `sha256_verified` bool; `reboot_in_ms` U32 | Image verified dan boot partition diset. |

### 12.2 Contoh semua event

Untuk keterbacaan, contoh dibuat satu baris tetapi semuanya valid JSON dan memakai envelope lengkap. Nomor `sequence` pada contoh menunjukkan urutan dalam satu boot dan boleh mempunyai gap karena katalog hanya menampilkan event yang relevan. Setiap contoh memakai `connection_seq=1`; pada reconnect berikutnya nilainya berubah mengikuti Bab 13.1.

#### `device.connection` online

```json
{"message_id":"20000000-0000-4000-8000-000000000001","name":"device.connection","occurred_at":"2026-08-31T11:00:00.000Z","time_valid":true,"uptime_ms":5000,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":3,"connection_seq":1,"data":{"status":"online","reason":"mqtt_connected"}}
```

#### `device.connection` offline/LWT

```json
{"message_id":"20000000-0000-4000-8000-000000000002","name":"device.connection","occurred_at":null,"time_valid":false,"uptime_ms":4800,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":0,"connection_seq":1,"data":{"status":"offline","reason":"mqtt_lwt"}}
```

#### `device.booted`

```json
{"message_id":"20000000-0000-4000-8000-000000000003","name":"device.booted","occurred_at":"2026-08-31T11:00:01.000Z","time_valid":true,"uptime_ms":6000,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":4,"connection_seq":1,"data":{"reset_reason":"power_on","firmware_version":"1.0.0","previous_firmware_version":null,"self_test_passed":true,"pending_ota_command_id":null}}
```

#### `wifi.connected`

```json
{"message_id":"20000000-0000-4000-8000-000000000004","name":"wifi.connected","occurred_at":"2026-08-31T10:59:58.000Z","time_valid":true,"uptime_ms":3000,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":1,"connection_seq":1,"data":{"slot":"primary","ssid":"Nitromax-Office","rssi_dbm":-58,"ip_address":"192.168.1.70"}}
```

#### `wifi.disconnected`

```json
{"message_id":"20000000-0000-4000-8000-000000000005","name":"wifi.disconnected","occurred_at":"2026-08-31T11:40:00.000Z","time_valid":true,"uptime_ms":2407000,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":34,"connection_seq":1,"data":{"slot":"primary","reason":"beacon_timeout","retry_in_ms":1000}}
```

#### `mqtt.connected`

```json
{"message_id":"20000000-0000-4000-8000-000000000006","name":"mqtt.connected","occurred_at":"2026-08-31T10:59:59.000Z","time_valid":true,"uptime_ms":4000,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":2,"connection_seq":1,"data":{"session_present":false,"active_wifi_slot":"primary"}}
```

#### `mqtt.disconnected`

```json
{"message_id":"20000000-0000-4000-8000-000000000007","name":"mqtt.disconnected","occurred_at":"2026-08-31T11:40:01.000Z","time_valid":true,"uptime_ms":2408000,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":35,"connection_seq":1,"data":{"reason":"tcp_connection_lost","offline_duration_ms":4200}}
```

#### `fsm.changed`

```json
{"message_id":"20000000-0000-4000-8000-000000000008","name":"fsm.changed","occurred_at":"2026-08-31T11:15:00.010Z","time_valid":true,"uptime_ms":908010,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":7,"connection_seq":1,"data":{"from":"idle","to":"measurement_precheck","reason":"command_accepted","command_id":"10000000-0000-4000-8000-000000000004"}}
```

#### `measurement.sample`

```json
{"message_id":"20000000-0000-4000-8000-000000000010","name":"measurement.sample","occurred_at":"2026-08-31T11:15:12.100Z","time_valid":true,"uptime_ms":920100,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":9,"connection_seq":1,"data":{"measurement_id":"10000000-0000-4000-8000-000000000004","sample_index":12,"oxygen_raw_percent":1.42,"oxygen_calibrated_percent":1.48,"pp_o2_mbar":14.1,"pressure_mbar":969.0,"temperature_celsius":29.6,"stable_now":false}}
```

#### `sensor.stream.sample`

```json
{"message_id":"20000000-0000-4000-8000-000000000015","name":"sensor.stream.sample","occurred_at":"2026-08-31T11:20:01.000Z","time_valid":true,"uptime_ms":1209000,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":14,"connection_seq":1,"data":{"stream_id":"10000000-0000-4000-8000-000000000007","sample_index":1,"oxygen_raw_percent":20.12,"oxygen_calibrated_percent":20.95,"pp_o2_mbar":203.1,"pressure_mbar":970.0,"temperature_celsius":29.4,"sensor_status":"0000"}}
```

#### `sensor.connection_lost`

```json
{"message_id":"20000000-0000-4000-8000-000000000017","name":"sensor.connection_lost","occurred_at":"2026-08-31T11:21:00.000Z","time_valid":true,"uptime_ms":1268000,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":16,"connection_seq":1,"data":{"last_frame_age_ms":2600,"frame_timeout_ms":2500}}
```

#### `sensor.connection_restored`

```json
{"message_id":"20000000-0000-4000-8000-000000000018","name":"sensor.connection_restored","occurred_at":"2026-08-31T11:21:05.000Z","time_valid":true,"uptime_ms":1273000,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":17,"connection_seq":1,"data":{"downtime_ms":5000,"sensor_status":"0000"}}
```

#### `sensor.error`

```json
{"message_id":"20000000-0000-4000-8000-000000000019","name":"sensor.error","occurred_at":"2026-08-31T11:22:00.000Z","time_valid":true,"uptime_ms":1328000,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":18,"connection_seq":1,"data":{"code":"LUMINOX_INVALID_FRAME","raw_frame":"E 02","consecutive_count":3}}
```

#### `alarm.raised`

```json
{"message_id":"20000000-0000-4000-8000-000000000020","name":"alarm.raised","occurred_at":"2026-08-31T11:22:01.000Z","time_valid":true,"uptime_ms":1329000,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":19,"connection_seq":1,"data":{"alarm_id":"a0000000-0000-4000-8000-000000000001","code":"SENSOR_FRAME_TIMEOUT","severity":"error","message":"Frame LuminOx tidak diterima melewati timeout.","latched":true,"details":{"last_frame_age_ms":2600,"frame_timeout_ms":2500}}}
```

#### `alarm.cleared`

```json
{"message_id":"20000000-0000-4000-8000-000000000021","name":"alarm.cleared","occurred_at":"2026-08-31T11:23:00.000Z","time_valid":true,"uptime_ms":1388000,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":20,"connection_seq":1,"data":{"alarm_id":"a0000000-0000-4000-8000-000000000001","code":"SENSOR_FRAME_TIMEOUT","clear_reason":"valid_frames_restored","details":{"valid_consecutive_frames":3}}}
```

Contoh tambahan rangkaian event overpressure. Keempatnya tetap memakai nama event yang sudah ada; terminal failure measurement dikirim pada topik `response`, sehingga tidak ada event `measurement.failed`:

```json
{"message_id":"20100000-0000-4000-8000-000000000004","name":"alarm.raised","occurred_at":"2026-08-31T11:29:45.000Z","time_valid":true,"uptime_ms":1794000,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":29,"connection_seq":1,"data":{"alarm_id":"a0000000-0000-4000-8000-000000000003","code":"PRESSURE_WARNING","severity":"warning","message":"Pressure absolute mencapai warning threshold.","latched":false,"details":{"pressure_mbar":1110.0,"warning_mbar":1100,"trip_mbar":1150,"solenoid_open":true,"source":"luminox_p"}}}
```

```json
{"message_id":"20100000-0000-4000-8000-000000000005","name":"alarm.cleared","occurred_at":"2026-08-31T11:29:58.000Z","time_valid":true,"uptime_ms":1807000,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":30,"connection_seq":1,"data":{"alarm_id":"a0000000-0000-4000-8000-000000000003","code":"PRESSURE_WARNING","clear_reason":"pressure_below_clear_threshold","details":{"pressure_mbar":1044.0,"clear_mbar":1050,"continuous_safe_duration_ms":10000,"solenoid_open":true}}}
```

```json
{"message_id":"20100000-0000-4000-8000-000000000002","name":"alarm.raised","occurred_at":"2026-08-31T11:30:01.010Z","time_valid":true,"uptime_ms":1810010,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":32,"connection_seq":1,"data":{"alarm_id":"a0000000-0000-4000-8000-000000000002","code":"PRESSURE_OVER_LIMIT","severity":"critical","message":"Pressure absolute mencapai trip; solenoid telah ditutup.","latched":true,"details":{"pressure_mbar":1156.0,"warning_mbar":1100,"trip_mbar":1150,"solenoid_open":false,"source":"luminox_p"}}}
```

```json
{"message_id":"20100000-0000-4000-8000-000000000003","name":"alarm.cleared","occurred_at":"2026-08-31T11:32:30.000Z","time_valid":true,"uptime_ms":1959000,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":33,"connection_seq":1,"data":{"alarm_id":"a0000000-0000-4000-8000-000000000002","code":"PRESSURE_OVER_LIMIT","clear_reason":"manual_fault_reset_after_safe_clear_window","details":{"pressure_mbar":1038.0,"clear_mbar":1050,"continuous_safe_duration_ms":10000,"solenoid_open":false}}}
```

#### `firmware.update.progress`

```json
{"message_id":"20000000-0000-4000-8000-000000000028","name":"firmware.update.progress","occurred_at":"2026-08-31T11:29:20.000Z","time_valid":true,"uptime_ms":1768000,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":27,"connection_seq":1,"data":{"command_id":"10000000-0000-4000-8000-000000000016","firmware_id":"f0000000-0000-4000-8000-000000000001","downloaded_bytes":544768,"total_bytes":1089536,"percent":50}}
```

#### `firmware.update.downloaded`

```json
{"message_id":"20000000-0000-4000-8000-000000000029","name":"firmware.update.downloaded","occurred_at":"2026-08-31T11:29:45.000Z","time_valid":true,"uptime_ms":1793000,"boot_id":"bbce8c2f-1111-4d93-9000-123456789abc","sequence":28,"connection_seq":1,"data":{"command_id":"10000000-0000-4000-8000-000000000016","firmware_id":"f0000000-0000-4000-8000-000000000001","sha256_verified":true,"reboot_in_ms":3000}}
```

## 13. Lifecycle MQTT, deduplikasi, dan outbox

### 13.1 Boot dan connect

1. GPIO solenoid diinisialisasi ke kondisi **tertutup** sebelum task/network dimulai.
2. Firmware membaca NVS, hardware ID, active-operation record, lalu membuat satu `boot_id` baru. Set `sequence=0` dan `connection_seq=0` pada RAM boot ini.
3. Local self-test berjalan dengan valve tetap closed. Setelah self-test, firmware hanya menandai flag RAM `boot_event_pending=true`; pada tahap ini UUID, `sequence`, dan envelope `device.booted` **belum** dibuat. Hal ini mencegah nomor urut boot event mendahului event koneksi padahal publikasinya wajib menunggu recovery.
4. Wi-Fi Manager mencoba primary, backup, lalu factory. Kejadian `wifi.connected` sebelum MQTT tersedia boleh ditahan sebagai satu pending event bounded di RAM; ia tidak ditulis ke persistent outbox.
5. Tepat sebelum setiap MQTT CONNECT attempt, naikkan `connection_seq` satu kali. Nilai tidak naik ketika sekadar retry publish pada koneksi yang sama. Pending event pra-koneksi selain `device.booted`, misalnya `wifi.connected`, difinalkan memakai nilai attempt yang akan membawanya ke broker, kemudian UUID/sequence/payload event tersebut menjadi immutable.
6. Buat UUID event baru untuk LWT attempt tersebut, lalu daftarkan retained offline dengan `boot_id` aktif, `sequence=0`, dan `connection_seq` saat ini.
7. MQTT client memakai client ID `nitropurity-{hardware_id}`, credential perangkat, clean session `true`/session expiry nol, lalu connect. Retained command tetap dilarang.
8. Setelah connect, device subscribe command QoS 1. Device belum boleh menyatakan online sebelum subscribe sukses.
9. Setelah subscribe sukses, buat/publish `mqtt.connected`, lalu publish retained `device.connection=online`; keduanya event normal dengan UUID/`sequence` masing-masing dan `connection_seq` attempt aktif. Status online tidak boleh dipublish sebelum subscribe sukses.
10. Selesaikan recovery record command restart/OTA/interrupted operation sesuai Bab 13.7 dan persist terminalnya. Jika ada terminal recovery, drain outbox memakai priority/FIFO normal sampai terminal recovery memperoleh PUBACK; P0 atau P1 yang memang lebih dahulu boleh mendahuluinya. `device.booted` belum boleh dipublish sebelum titik tersebut. Urutan ini membuat lifecycle restart/OTA/operasi terputus ditutup sebelum pengumuman boot selesai.
11. Setelah syarat langkah 10 terpenuhi: (a) jika object `device.booted` immutable dari attempt sebelumnya masih menunggu PUBACK, publish ulang object itu tanpa perubahan; atau (b) jika belum ada object dan `boot_event_pending=true`, buat UUID baru, ambil nomor `sequence` berikutnya, isi `connection_seq` dengan attempt aktif, bekukan payload, set `boot_event_pending=false`, lalu publish QoS 1. Simpan object immutable itu di RAM sampai PUBACK. Jika koneksi putus sebelum PUBACK, reconnect hanya me-retry UUID/sequence/payload yang sama walaupun `connection_seq` global sudah bertambah; jangan membuat boot event kedua. Setelah PUBACK, object RAM boleh dilepas dan flag `boot_event_acked=true` mencegah pembuatan ulang. Dengan urutan ini contoh normal menjadi `wifi.connected sequence=1`, `mqtt.connected sequence=2`, `device.connection online sequence=3`, dan `device.booted sequence=4`. Replay sisa outbox kemudian mengikuti priority dan FIFO dalam priority. Device tidak memublikasikan seluruh sensor/status otomatis setelah reconnect; snapshot tetap on-demand.

Pada graceful restart/disconnect, device berusaha publish retained offline dengan reason yang sesuai sebelum memutus socket. Jika Wi-Fi/power hilang mendadak, broker LWT mengambil alih. Command yang sudah valid tetap dieksekusi walaupun publish `accepted` gagal; response masuk outbox dan FSM tidak bergantung pada jaringan.

Aturan counter yang tidak boleh tertukar:

- `sequence` naik ketika firmware **membuat event baru**; response tidak memakainya;
- `connection_seq` naik ketika firmware **akan melakukan MQTT CONNECT attempt**;
- retry/replay event mempertahankan kedua nilai;
- LWT memakai `sequence=0` dan tidak mengonsumsi counter event;
- graceful offline adalah event normal sehingga memakai sequence berikutnya, bukan 0;
- backend tidak boleh memakai `sequence` untuk menghitung jumlah koneksi atau memakai `connection_seq` untuk mengurutkan semua event.

Untuk status online/offline, worker menyimpan pasangan current `(boot_id, connection_seq)`. LWT offline dengan `boot_id` lama atau `connection_seq` lebih kecil daripada koneksi online aktif tidak boleh menurunkan projection menjadi offline. Perbandingan ini hanya menentukan projection koneksi; event alarm/sample lain dengan `connection_seq` lama tetap diproses menurut `message_id`/`sequence` karena dapat dibuat ketika offline lalu datang setelah reconnect. `received_at` server menjadi waktu observasi LWT karena payload broker tidak dapat mengetahui waktu disconnect yang sebenarnya.

Untuk event diagnostik `mqtt.disconnected`, saat socket terputus firmware hanya menyimpan snapshot RAM bounded berisi reason, `disconnected_at`/uptime, dan `connection_seq` koneksi yang berakhir. Bila MQTT pulih pada boot yang sama, sesudah `connection_seq` attempt baru dinaikkan tetapi sebelum membuat event `mqtt.connected`, firmware menghitung `offline_duration_ms`, membuat UUID/`sequence` baru untuk `mqtt.disconnected`, dan tetap mengisi `connection_seq` dari koneksi lama pada snapshot. `occurred_at` merepresentasikan saat putus, bukan saat reconnect. Object kemudian dipublish setelah subscribe siap. Jika device reboot atau snapshot RAM hilang sebelum reconnect, event ini boleh hilang; retained LWT tetap menjadi sumber status offline resmi.

`connection_seq` lama tidak otomatis berarti event domain harus dibuang, tetapi `boot_id` lama tidak boleh menimpa **live state projection** boot baru. Worker tetap menyimpan raw event lama; alarm diproses menurut `alarm_id`, sample/history menurut operation ID, sedangkan `fsm.changed`, Wi-Fi/MQTT/sensor connection state, dan live sensor snapshot hanya memperbarui projection jika `boot_id` sama dengan boot aktif serta sequence-nya lebih baru untuk projection terkait.

### 13.2 Deduplikasi device

- Cache RAM menyimpan 32 fingerprint command terakhir, bukan 32 salinan JSON 4 KB. Setiap entry berisi `message_id`, bounded name/name hash, SHA-256 exact command payload, lifecycle status, dan index terminal journal bila tersedia; target anggaran metadata seluruh cache maksimum 6 KiB.
- Exact response `accepted` hanya perlu disimpan untuk satu `ActiveOperation` global pada satu buffer bounded. Exact terminal response delapan ID terakhir dibaca streaming dari terminal replay journal, bukan dimuat seluruhnya ke RAM.
- Firmware tidak melakukan canonical-JSON reserialization hanya untuk dedup; retry backend wajib mengirim byte payload yang sama.
- Persistensi dedup setelah reboot terdiri dari dua lapis bounded: NVS menyimpan 32 tombstone ringkas terakhir dalam packed binary record maksimum total 4 KiB (`message_id` 16-byte binary, name hash, command payload hash, terminal status, terminal payload hash, CRC), sedangkan LittleFS menyimpan exact terminal payload untuk delapan ID terbaru pada terminal replay journal maksimum 36 KiB. NVS tidak menyimpan JSON 4 KB.
- Jika duplicate masih `accepted`, kirim ulang response `accepted` dan state aktif.
- Jika duplicate terminal, ambil exact response dari terminal replay journal dan kirim ulang byte payload yang sama. Jika tombstone ada tetapi payload journal hilang/korup, jangan pernah menjalankan command lagi dan jangan membuat terminal berbeda; latch `OUTBOX_STORAGE_ERROR` untuk maintenance.
- Jika ID sama tetapi `name` atau hash payload berbeda, tolak `MESSAGE_ID_CONFLICT`.
- Jika fingerprint RAM masih mengenali duplicate tetapi exact terminal sudah ter-evict dari journal, firmware tetap dilarang mengeksekusi ulang. Ia menaikkan diagnostic `DEDUP_REPLAY_PAYLOAD_MISSING` dan tidak membuat terminal baru yang berbeda untuk ID lama; backend harus menyelesaikannya sebagai timeout/manual reconciliation.
- `measurement_id`, `stream_id`, atau `calibration_id` bukan key deduplikasi terpisah karena nilainya sama dengan command `message_id` pemulai.
- Retry `accepted`/terminal tidak menaikkan event `sequence` dan tidak membuat event terminal.
- Cache dibersihkan menurut urutan tertua, bukan waktu wall clock.

### 13.3 Outbox device

- Outbox adalah circular log pada LittleFS, maksimum 96 KiB atau 64 record, mana yang tercapai dahulu. Satu encoded record, termasuk metadata, dibatasi maksimum 4.608 byte.
- Seluruh terminal response yang lahir dari operasi yang sudah dimulai/accepted, kedua terminal cancel/stop, dan seluruh event `alarm.raised`/`alarm.cleared` wajib masuk outbox sebelum publish. Terminal command cepat/rejection juga dipersist selama kapasitas normal tersedia. Hasil measurement/calibration/OTA berada di terminal response tersebut dan tidak disalin menjadi event terminal.
- Response `accepted` tidak wajib dipersist. Jika hilang, terminal response tetap menutup lifecycle command.
- Pressure trip snapshot dan latch terlebih dahulu disimpan pada runtime NVS; terminal `measurement.start/failed` dan `alarm.raised` overpressure memperoleh priority tertinggi.
- `measurement.sample`, `sensor.stream.sample`, `firmware.update.progress`, `firmware.update.downloaded`, dan event connectivity biasa tidak dipersist. Pesan tersebut boleh hilang tanpa mengubah hasil resmi command.
- Record berisi message ID, topic kind, QoS, retained flag, payload length, CRC, retry count, dan payload.
- Saat terminal dibuat, firmware menulis exact payload ke terminal replay journal dan tombstone NVS, kemudian menandainya pending publish pada outbox. ACK broker hanya menghapus status pending/outbox. Exact payload tetap berada di replay journal sampai ter-evict oleh terminal kesembilan; tombstone ringkasnya tetap bertahan sampai ter-evict oleh terminal ke-33. Urutan commit harus mencegah tombstone menunjuk payload yang belum verified.
- Hapus record hanya setelah library MQTT mengonfirmasi publish QoS 1/ack sesuai capability library.
- Replay mempunyai dua priority persisten yang final: **P0** untuk `alarm.raised` severity `critical` dan terminal `failed` akibat interlock/fault keselamatan; **P1** untuk terminal response lain serta event alarm lainnya, termasuk `alarm.cleared`. Tidak ada kelas P2 persisten pada V1. Urutan di dalam satu priority tetap FIFO.
- Firmware menyisakan reserve minimum **8 record dan 36 KiB** untuk cancel/stop, terminal operasi aktif, serta alarm keselamatan. Sebelum menerima command mutating/asynchronous baru, keduanya harus tersedia. Jika salah satu tidak tersedia, command tidak dijalankan dan dijawab `rejected` dengan `OUTBOX_FULL`.
- `OUTBOX_FULL` adalah pengecualian persistensi yang disengaja: response rejection dikirim langsung QoS 1 dan disimpan pada dedup RAM, tetapi tidak boleh memakai reserve persistent yang sedang dilindungi. Karena command hanya dapat tiba saat MQTT online dan retained command dilarang, aturan ini menjaga pesan lama yang lebih penting. Jika direct publish gagal, backend dapat berakhir `expired`/delivery unknown; firmware tetap tidak memulai operasi.
- Setelah schema, correlation ID, dedup, dan validasi waktu lolos, admission outbox diperiksa sebelum precondition operasi mutating/asynchronous lain. Saat admission tertutup, new command jenis itu deterministik menerima `OUTBOX_FULL`; safe-stop dikecualikan.
- Command read-only tetap boleh diproses ketika MQTT online; ketika reserve terlindungi, response-nya juga direct/best-effort dan tidak mengonsumsi persistent outbox. Safe-stop `measurement.cancel` dan `sensor.stream.stop` tidak boleh ditolak hanya karena admission reserve rendah; aksi stop fisik/logis tetap dilakukan lebih dahulu. Jika terminal wajibnya tidak dapat dipersist setelah semua record noncritical dibuang, firmware melatch `OUTBOX_STORAGE_ERROR`, mempertahankan valve closed, dan tidak menghidupkan kembali operasi.
- Ketika kapasitas dibutuhkan untuk pesan wajib, record noncritical sisa versi lama/partial migration yang masih antre dibuang dari yang tertua. Implementasi V2.4 tidak pernah menulis sample, progress, connectivity, `fsm.changed`, atau `device.booted` ke persistent outbox. Terminal response dan event alarm dilarang dihapus untuk memberi ruang kepada pesan noncritical.
- Jika outbox berisi hanya record wajib dan tidak dapat menerima terminal/alarm baru, firmware menutup valve, melatch `OUTBOX_STORAGE_ERROR`, menolak operasi mutating baru, dan mempertahankan record lama. Setelah replay menyediakan reserve minimum, admission otomatis dibuka kembali; fault filesystem tetap mengikuti policy reset/repair.
- Jika filesystem rusak, format otomatis hanya boleh setelah satu upaya mount+repair gagal. Format tidak boleh dilakukan ketika masih ada record mandatory yang dapat dibaca/replay.
- FSM keselamatan tidak boleh menunggu outbox atau broker.

### 13.4 Lifecycle command backend

Status database:

```mermaid
stateDiagram-v2
    [*] --> created
    created --> queued
    queued --> published
    queued --> publish_failed
    published --> accepted: async diterima
    published --> completed: command cepat sukses
    published --> rejected: tidak mulai
    published --> failed: command cepat mulai lalu gagal
    published --> expired: belum accepted dan expires_at lewat
    accepted --> completed: operasi sukses
    accepted --> failed: operasi gagal/cancel/reboot
    accepted --> terminal_timeout: terminal belum terlihat
    terminal_timeout --> completed: terminal terlambat
    terminal_timeout --> failed: terminal terlambat
    expired --> completed: terminal terlambat membuktikan eksekusi
    expired --> failed: terminal terlambat membuktikan eksekusi
    expired --> rejected: terminal terlambat membuktikan penolakan
```

- API membalas HTTP `202 Accepted` ketika command berhasil dibuat, bukan ketika mesin selesai.
- Worker mengorelasikan semua response berdasarkan `message_id` dan `name` yang sama.
- `expires_at` hanya berlaku sebelum firmware menerima command. Command asynchronous yang sudah `accepted` dilarang berubah menjadi `expired`. Status backend `expired` berarti acceptance window berakhir tanpa response apa pun terlihat dan worker berhenti republish; status ini bukan bukti absolut bahwa device tidak sempat menerima command, sehingga terminal terlambat tetap boleh merekonsiliasinya.
- Backend terminal-wait timeout dihitung dari timeout maksimum operasi ditambah network grace. Status `terminal_timeout` berarti hasil device belum diketahui, bukan bukti operasi gagal.
- Terminal yang datang terlambat tetap dapat merekonsiliasi `terminal_timeout` menjadi `completed` atau `failed` secara idempotent.
- Backend tidak boleh otomatis mengulang `measurement.start`, `calibration.*`, `device.restart`, atau `firmware.update` dengan ID baru. User harus memutuskan retry.
- Publish ulang dengan ID sama diperbolehkan selama belum expired; device deduplikasi.
- Backend membentuk `message_stage`: response `accepted` -> `accepted`; response `completed/rejected/failed` -> `terminal`; event -> `event`. Unique key raw message adalah `(device_id, topic_kind, message_id, message_stage)`.
- Duplicate dengan unique key dan payload hash sama diabaikan setelah ACK. Hash/name/status berbeda pada key yang sama adalah protocol conflict. Terminal valid pertama menang dan side effect database hanya dijalankan sekali.
- Response `accepted` yang datang setelah terminal akibat network reordering boleh disimpan sebagai raw accepted, tetapi dilarang menurunkan status command dari terminal kembali menjadi accepted.

### 13.5 Handshake tanpa topik tambahan

Ketika worker melihat retained/baru `device.connection=online`, worker boleh mengirim satu `device.snapshot.read` jika projection belum diperbarui untuk `boot_id` tersebut. Gunakan debounce dan unique job agar banyak instance worker tidak mengirim handshake ganda.

### 13.6 Satu active operation dan concurrency

Firmware hanya mempunyai satu `ActiveOperation` global untuk operasi asynchronous. Record bounded ini minimal berisi `type`, originating `message_id`, `name`, `started_uptime_ms`, operation timeout/duration, phase, dan CRC bila dipersist. Record persisten ditulis ketika operasi dibuat dan pada phase checkpoint yang diperlukan untuk recovery; record tidak boleh ditulis pada setiap sample/progress karena akan mempercepat wear flash. Command mutating cepat seperti `config.update`, manual calibration, dan `fault.reset` wajib melewati mutation guard yang sama serta hanya berjalan ketika tidak ada `ActiveOperation`; karena selesai dalam satu transaction, command cepat tidak perlu menjadi record operasi jangka panjang. Callback MQTT dilarang membuat operasi kedua atau menulis state langsung.

| Command saat operasi aktif | Keputusan |
|---|---|
| `device.snapshot.read` | Boleh pada semua state, termasuk `restarting`, selama komunikasi dan pemrosesan command masih tersedia; mengambil snapshot thread-safe. Respons mungkin tidak diterima jika reboot memutus komunikasi. |
| `device.ping`, `config.read`, `wifi.config.read` | Boleh selama tidak berada pada fase `restarting`; mengambil snapshot thread-safe. |
| `sensor.read` | Boleh jika sensor/OTA state mengizinkan; memakai cached/fresh sample tanpa mengubah operation. |
| `measurement.cancel` | Hanya boleh menargetkan measurement ID aktif; merupakan safe-stop. |
| `sensor.stream.stop` | Hanya boleh menargetkan stream ID aktif; merupakan safe-stop. |
| Semua command mutating/start lain | Ditolak `DEVICE_BUSY` dengan `active_operation_type`, `active_operation_id`, dan `current_fsm` pada `error.details`. |
| Pressure trip, sensor invalid saat flow, watchdog/brownout handler | Selalu mem-preempt operasi sesuai fail-safe; bukan command dan tidak dapat ditolak. |

Separate stream hanya boleh aktif dari `idle`. Measurement tidak pernah memulai separate stream; `emit_samples=true` memakai sample measurement yang sama sehingga tidak membuat `ActiveOperation` kedua.

Penyelarasan G09, 19 November 2026: aturan `device.snapshot.read` dipisahkan dari pengecualian `restarting` agar konsisten dengan Bab 8.3 dan implementasi snapshot existing, sesuai keputusan pengguna. Versi dokumen tetap V2.4; aturan command lain pada tabel tidak berubah.

Satu-satunya pengecualian terhadap baris “semua command mutating” adalah recovery record yang gagal CRC/schema: setelah output dipastikan aman dan diagnostic snapshot disimpan, `fault.reset` dengan target `ACTIVE_OPERATION_RECORD_CORRUPT` boleh melewati guard hanya untuk menghapus record korup secara atomic sesuai Bab 13.7. Pengecualian ini tidak boleh dipakai untuk fault atau operasi lain.

Untuk semua operasi asynchronous, `ActiveOperation` baru boleh dihapus setelah terminal command pemulai berhasil dipersist ke dedup/outbox. Pada cancel/stop, kedua terminal—command pemulai dan command safe-stop—harus dipersist sebelum record operasi dilepas. Aturan ini mencegah restart pada celah terakhir menghilangkan hasil lifecycle.

### 13.7 Operasi terputus karena restart/reset

Pada boot, valve sudah closed sebelum recovery record dibaca. Measurement, auto-calibration, separate stream, dan Wi-Fi verification yang terputus **tidak boleh dilanjutkan** dari phase lama karena sensor window, koneksi, atau monotonic deadline sudah tidak valid.

1. Jika NVS menemukan active-operation record, verifikasi CRC, originating command ID, name, dan phase. Record invalid tidak boleh dipakai membuat response dengan ID tebakan: pertahankan valve closed, latch `ACTIVE_OPERATION_RECORD_CORRUPT`, blok operasi mutating, dan minta pemeriksaan/reset maintenance.
2. Sebelum membuat hasil recovery baru, cari terminal command yang sama pada dedup/outbox. Jika terminal sudah ada—misalnya reset terjadi setelah terminal dipersist tetapi sebelum active record dihapus—jangan membuat terminal kedua; replay terminal yang ada lalu bersihkan stale active record.
3. Jika terminal belum ada, pastikan valve closed dan rollback staging config/Wi-Fi sesuai transaction record.
4. Buat terminal response `failed` memakai `message_id`/`name` command asal, dengan code `DEVICE_REBOOTED_DURING_OPERATION`, `previous_boot_id`, `reset_reason`, interrupted phase, dan safe output state.
5. Simpan terminal ke dedup/outbox dan hapus active-operation record hanya setelah terminal record berhasil dipersist.
6. Setelah MQTT tersedia, kirim terminal tersebut tanpa menjalankan ulang operasi.

Khusus `ACTIVE_OPERATION_RECORD_CORRUPT`, `fault.reset` yang secara eksplisit menargetkan kode tersebut boleh menjadi satu-satunya mutating exception setelah valve closed dan diagnostic snapshot disimpan. Reset menghapus record korup secara atomic dan tetap tidak membuat terminal command lama karena ID-nya tidak dapat dipercaya; kejadian wajib tampil sebagai alarm/audit maintenance.

`device.restart` adalah pengecualian hanya ketika pending record berphase `restart_armed` dan reset reason sesuai software restart; kondisi itu diselesaikan `completed` setelah boot/self-test. Phase `restart_requested` yang terputus oleh power loss/watchdog ditutup `failed`. OTA hanya menjadi pengecualian bila pending record menunjukkan phase `boot_pending`, SHA/image sudah verified, next boot partition sudah berhasil diset, dan firmware yang berjalan cocok dengan target. Power loss/watchdog pada phase `ota_precheck`, `ota_downloading`, atau `ota_verifying` adalah operasi non-resumable: boot dari image lama, hapus/abaikan partial inactive image, lalu tutup originating command `failed` dengan `DEVICE_REBOOTED_DURING_OPERATION` dan detail phase. Rollback sesudah mencoba target menghasilkan `OTA_ROLLED_BACK`/`OTA_BOOT_VALIDATION_FAILED`, bukan `completed`. Duplicate command yang datang setelah recovery menerima replay terminal yang sama. Event `device.booted` tetap dibuat satu kali; reconnect tidak mengubah operasi terputus menjadi boot baru.

---

## 14. Baseline firmware dan boot sequence

### 14.1 Target hardware yang dikunci

| Item | Spesifikasi final | Dampak pada implementasi |
|---|---|---|
| Modul | ESP32 DevKit V1 30-pin dengan ESP32-WROOM-32 | Pinout mengikuti PCB yang sudah diproduksi; dilarang memilih pin baru hanya untuk mempermudah source code. |
| CPU | Dual-core Xtensa LX6 | Task dibagi dan dipin sesuai Bab 15. |
| Flash | 4 MB / 0x400000 byte | Partition table Bab 23 harus berakhir tepat pada atau sebelum 0x400000. Firmware tidak boleh memakai layout 8/16 MB. |
| SRAM | Total 520 KB | Tidak seluruh SRAM tersedia untuk aplikasi karena dipakai ROM/RTOS/Wi-Fi/TCP/IP. Buffer, stack, JSON, dan TLS wajib dibatasi dan diuji. |
| PSRAM | Tidak tersedia | Firmware dilarang bergantung pada `ps_malloc()` atau external RAM. |
| Bluetooth | Tidak digunakan dan dinonaktifkan | Mengurangi pemakaian SRAM/stack radio yang tidak diperlukan. |
| RTC eksternal | Tidak ada DS3231 | Waktu kalender berasal dari NTP; timeout memakai monotonic uptime. |
| LCD | I2C 20×4, dapat dipasang sesuai kebutuhan unit | Firmware tetap berfungsi bila LCD tidak terpasang. |

Nilai 520 KB adalah total SRAM chip, bukan angka heap bebas yang dapat langsung dipakai aplikasi. Firmware wajib memeriksa free heap, largest free block, minimum-ever free heap, dan stack watermark pada hardware asli.

### 14.2 Tool dan framework

- VS Code + PlatformIO.
- Framework Arduino untuk ESP32, dengan akses FreeRTOS/ESP-IDF API bila dibutuhkan.
- Semua dependency dikunci di `platformio.ini` dan lock/CI build; jangan memakai versi floating pada production release.
- Serial monitor development 115200 baud. UART LuminOx terpisah 9600 8N1.
- Compile warning minimal `-Wall -Wextra`; warning baru harus diperbaiki atau dijelaskan.
- Production build mematikan log yang dapat menampilkan password/URL token.

### 14.3 Boot order wajib

1. Set pin solenoid output ke level CLOSED secepat mungkin.
2. Set buzzer ke OFF.
3. Mulai serial debug.
4. Baca reset reason dan validasi NVS dengan schema version+CRC.
5. Jika config rusak, load safe default, pertahankan solenoid closed, dan raise fault.
6. Buat queues, mutex, event groups, dan fixed buffer pools.
7. Mulai task pinned sesuai Bab 15.
8. Sensor task mulai menerima stream LuminOx.
9. Wi-Fi task mulai failover; FSM control tetap berjalan meskipun network belum ada.
10. Main loop hanya health monitoring/yield; tidak berisi logic bisnis.

### 14.4 Mapping GPIO final dan fail-safe

PCB telah diproduksi. Mapping berikut adalah kontrak hardware-first dan wajib ditulis satu kali di `include/board_config.h`, bukan sebagai literal yang tersebar.

| Signal | GPIO final | Peripheral/direction | Boot/idle level | Active level dan koneksi | Owner task |
|---|---:|---|---|---|---|
| Solenoid valve | **GPIO25** | Digital output | LOW = CLOSED | **Active HIGH**: `GPIO25 -> ULN2003A -> coil relay 5 V -> kontak NO -> solenoid NC 12 VDC`. HIGH mengaktifkan relay dan memberi daya ke solenoid sehingga aliran sampling terbuka; LOW melepas relay dan menutup aliran. | ControlTask Core 1 |
| Buzzer indikator | **GPIO26** | Digital output | LOW = OFF | **Active HIGH**: `GPIO26 -> ULN2003A -> active buzzer 5 V`. HIGH menyalakan bunyi dan LOW mematikannya. Tidak menggunakan PWM/LEDC/`tone()`. | BuzzerTask Core 1 |
| LuminOx RX ESP32 | **GPIO16** | UART2 RX / input | Input | Terhubung ke TX 3,3 V TTL milik LuminOx. | SensorTask Core 0 |
| LuminOx TX ESP32 | **GPIO17** | UART2 TX / output | UART idle HIGH | Terhubung ke RX 3,3 V TTL milik LuminOx. | SensorTask Core 0 |
| LCD SDA | **GPIO21** | I2C SDA / bidirectional | Bus idle HIGH | Jalur data LCD 20×4 melalui backpack I2C dan pull-up hardware. | LcdDebugTask Core 1 |
| LCD SCL | **GPIO22** | I2C SCL / output clock | Bus idle HIGH | Jalur clock LCD 20×4. | LcdDebugTask Core 1 |

Konstanta minimum:

```cpp
static constexpr gpio_num_t PIN_SOLENOID = GPIO_NUM_25;
static constexpr gpio_num_t PIN_BUZZER = GPIO_NUM_26;
static constexpr int PIN_LUMINOX_RX = 16;
static constexpr int PIN_LUMINOX_TX = 17;
static constexpr int PIN_LCD_SDA = 21;
static constexpr int PIN_LCD_SCL = 22;
static constexpr uint8_t LUMINOX_UART_PORT = 2;
```

Inisialisasi interface:

```cpp
HardwareSerial luminoxSerial(LUMINOX_UART_PORT);
luminoxSerial.begin(9600, SERIAL_8N1, PIN_LUMINOX_RX, PIN_LUMINOX_TX);
Wire.begin(PIN_LCD_SDA, PIN_LCD_SCL);
```

Urutan aman GPIO solenoid:

1. Tulis latch output LOW.
2. Baru ubah GPIO25 menjadi `OUTPUT`.
3. Jangan pernah melakukan pulse test valve saat boot.
4. Hanya `ControlTask` boleh memanggil `SolenoidDriver::open()`/`close()`.
5. `close()` harus idempotent: pemanggilan berulang tetap aman.

Kontrak electrical fail-safe yang wajib diverifikasi pada schematic, PCB, dan HIL:

1. Relay memakai kontak **Normally Open (NO)**. Ketika coil 5 V tidak aktif, jalur 12 V menuju solenoid terputus.
2. Solenoid 12 VDC bertipe **Normally Closed (NC)**. Ketika tidak diberi daya, valve tertutup.
3. GPIO25 LOW membuat kanal ULN2003A off, coil relay de-energized, kontak NO terbuka, solenoid unpowered, dan valve closed.
4. GPIO25 HIGH membuat kanal ULN2003A sink current, coil relay energized, kontak NO tertutup, solenoid powered, dan valve open.
5. GPIO25 wajib memiliki pull-down eksternal yang cukup untuk menahan input ULN2003A LOW selama reset/boot/high-impedance. Internal pull-down ESP32 saja tidak diterima sebagai satu-satunya pengaman.
6. Pin COM ULN2003A untuk kanal coil relay harus dihubungkan sesuai datasheet ke rail +5 V agar diode clamp internal bekerja; ground logic ESP32, ULN2003A, dan supply 5 V harus mempunyai referensi yang benar sesuai schematic.
7. Solenoid 12 VDC berada di sisi kontak relay dan tidak dilindungi oleh diode clamp internal ULN2003A. Coil solenoid wajib memiliki flyback diode atau TVS yang dirating sesuai arus, polaritas, dan release-time valve; proteksi ini juga mengurangi arcing pada kontak relay.
8. Kehilangan daya ESP32/5 V harus membuat relay de-energized. Namun kontak relay yang welded atau valve macet adalah failure mode terpisah; sebelum production harus ditangani oleh review hardware, rating komponen, maintenance, dan proteksi pressure independen.

Kontrak buzzer:

1. Komponen adalah active buzzer 5 V; buzzer menghasilkan nada internal ketika memperoleh daya.
2. Firmware hanya membuat pattern durasi ON/OFF melalui `digitalWrite(PIN_BUZZER, HIGH/LOW)` dari `BuzzerTask`.
3. PWM, LEDC, `tone()`, konfigurasi frequency, dan cabang compile untuk passive buzzer dilarang karena tidak sesuai hardware final.
4. GPIO26 wajib ditulis LOW sebelum diubah menjadi `OUTPUT` agar tidak berbunyi sesaat saat boot.

Solenoid wajib tertutup pada boot, watchdog reset, brownout, overpressure, pressure invalid/stale saat valve open, error fatal, cancel, timeout, sebelum OTA, dan sebelum restart. Hanya `ControlTask` boleh menulis GPIO25; callback MQTT, SensorTask, ApplicationTask, OtaTask, dan BuzzerTask dilarang menulis pin tersebut secara langsung.

### 14.5 Anggaran SRAM 520 KB

Anggaran berikut adalah batas desain, bukan klaim bahwa seluruh 520 KB tersedia sebagai heap. Angka final wajib diverifikasi menggunakan map file, `ESP.getFreeHeap()`, `ESP.getMinFreeHeap()`, `heap_caps_get_largest_free_block()`, dan stack watermark.

| Komponen aplikasi | Batas/alokasi V2.4 | Penjelasan |
|---|---:|---|
| Stack task normal tanpa LCD | sekitar 30 KB | Sensor 4 KB + Network 8 KB + Control 5 KB + Application 10 KB + Buzzer 3 KB. |
| Stack LCD optional | 3 KB | Hanya dibuat jika LCD diaktifkan/terdeteksi. |
| Stack OTA on-demand | 12 KB | Dibuat hanya selama OTA dan dihapus setelah selesai/gagal. |
| Inbound MQTT pool | 3 × 4097 = 12.291 byte | Maksimum tiga payload menunggu parsing. Callback tidak mengalokasikan buffer baru. |
| Outbound MQTT pool | 4 × 4097 = 16.388 byte | Maksimum empat payload siap publish. Event sample QoS 0 boleh dijatuhkan lebih dahulu ketika penuh. |
| Rolling window sensor | maksimum 60 × 32 = 1.920 byte | `SensorSample` wajib `static_assert(sizeof(SensorSample) <= 32)`. Default N=10 hanya memakai maksimal 320 byte. |
| Queue/control structs | target maksimum 8 KB | Queue menyimpan struct/index, bukan salinan JSON 4 KB tambahan. |
| Dedup RAM metadata | target maksimum 6 KB | 32 fingerprint/index bounded; exact terminal payload tetap di LittleFS. |
| JSON working memory | target maksimum 12 KB per ApplicationTask | Hanya satu command di-parse/build pada satu waktu; dokumen dilepas sebelum command berikutnya. |
| LittleFS outbox/dedup metadata RAM | target maksimum 8 KB | Payload outbox dan terminal replay journal dibaca streaming; jangan load seluruh journal ke SRAM. |

Aturan penerimaan memori:

- Fixed allocation milik aplikasi—stack, pools, queues, globals—ditargetkan tidak melebihi 150 KB.
- Bluetooth wajib dimatikan pada build production.
- Normal operation setelah Wi-Fi+MQTT stabil harus menyisakan free 8-bit heap minimal 80 KB.
- Minimum-ever free heap selama OTA/TLS tidak boleh turun di bawah 45 KB.
- Largest free block sebelum membuat koneksi TLS OTA minimal 32 KB; jika tidak terpenuhi, OTA ditolak `OTA_INSUFFICIENT_MEMORY` tanpa restart paksa.
- Stack high-water mark setiap task minimal 25% dari alokasi pada soak test.
- Tidak boleh ada tren penurunan heap terus-menerus pada soak test 72 jam.
- Batas di atas harus menjadi metric diagnostik dan acceptance test, bukan hanya catatan dokumentasi.

---

## 15. Arsitektur dual-core FreeRTOS yang wajib

### 15.1 Pembagian mutlak

| Task | Core | Priority | Stack awal | Pola kerja | Ownership |
|---|---:|---:|---:|---|---|
| `SensorTask` | 0 | 4 | 4096 byte | Loop non-blocking, yield maks. 10 ms | UART LuminOx, frame assembly/parser ASCII, publish `SensorSample` valid dan `SensorSafetySignal` invalid/stale ke queue. Tidak menulis aktuator. |
| `NetworkTask` | 0 | 3 | 8192 byte | Event-driven + reconnect backoff | Wi-Fi, DNS, NTP trigger, MQTT socket, subscribe/publish transport. Tidak parse/build JSON. |
| `OtaTask` | 0 | 2 | 12288 byte | Dibuat hanya saat OTA; chunked perform+yield | HTTPS/TLS download dan OTA partition. Tidak menyentuh solenoid. |
| `ControlTask` | 1 | 5 | 5120 byte | Tick 20 ms atau queue wakeup | FSM, timeout, interlock, solenoid. Satu-satunya writer actuator. |
| `ApplicationTask` | 1 | 3 | 10240 byte | Block pada inbound queue | Parse/build JSON, schema validation, command dispatch, config/NVS, response/event composition. |
| `BuzzerTask` | 1 | 2 | 3072 byte | Queue + software timer | Pattern buzzer non-blocking. |
| `LcdDebugTask` | 1 | 1 | 3072 byte | Optional, refresh 250 ms | LCD development/maintenance/demo dan unit production yang memasangnya. |

Priority lebih besar berarti lebih tinggi. Stack awal wajib diukur dengan `uxTaskGetStackHighWaterMark`; acceptance mengharuskan sisa stack minimum 25% pada soak test, tetapi core/task ownership tidak boleh dipindah.

### 15.2 Batas tanggung jawab Core 0 dan Core 1

- MQTT callback pada Core 0 hanya memvalidasi panjang, mengambil buffer dari pool, menyalin payload/topic, lalu enqueue index buffer.
- MQTT callback dilarang deserialize JSON, menulis NVS, mengubah FSM, membuka valve, atau membuat `String` besar.
- `ApplicationTask` Core 1 melakukan JSON parse, menghasilkan struct command, dan mengirim `ControlCommand` ke `ControlTask`.
- `ControlTask` mengirim state/result struct kembali ke `ApplicationTask`.
- `ApplicationTask` serialize response/event ke fixed outbound buffer dan enqueue ke `NetworkTask`.
- `SensorTask` boleh parse frame ASCII LuminOx di Core 0 karena parsing UART termasuk tanggung jawab sensor. SensorTask tidak membangun JSON atau menulis GPIO; invalid frame dikirim sebagai typed `SensorSafetySignal` agar `ControlTask` dapat menutup valve.

```mermaid
flowchart TD
    MQTT["Core 0: MQTT bytes"] --> IQ["Inbound buffer queue"]
    IQ --> APP["Core 1: JSON + validation"]
    APP --> CQ["Control command queue"]
    CQ --> FSM["Core 1: FSM + solenoid"]
    FSM --> APP
    APP --> OQ["Outbound JSON queue"]
    OQ --> MQTT
    UART["Core 0: UART parser"] --> SQ["Sample + safety queues"]
    SQ --> FSM
```

### 15.3 Queue, buffer, dan mutex

| Object | Kapasitas | Isi | Producer -> consumer |
|---|---:|---|---|
| `InboundMqttPool` | 3 × 4097 byte | Fixed payload buffer | Network -> Application |
| `InboundMqttQueue` | 3 index | Index pool, topic kind, length | Network -> Application |
| `OutboundMqttPool` | 4 × 4097 byte | Serialized JSON | Application -> Network |
| `OutboundMqttQueue` | 4 index | Topic kind, QoS, retained, length | Application -> Network |
| `SensorSampleQueue` | 32 struct | Parsed valid sample | Sensor -> Control saja; Application menerima snapshot/event data melalui `ControlResultQueue` agar sample tidak dicuri dua consumer. |
| `SensorSafetyQueue` | 1 struct/mailbox | Latest `SensorSafetySignal`; producer memakai `xQueueOverwrite` | Sensor -> Control |
| `ControlCommandQueue` | 8 struct | Command typed, tanpa JSON pointer | Application -> Control |
| `ControlResultQueue` | 16 struct | State/progress/result | Control -> Application |
| `BuzzerQueue` | 16 struct | Pattern ID + priority | Semua -> Buzzer |
| `OtaRequestQueue` | 1 struct | URL/hash/size/version | Application -> OTA |

- Buffer pool harus mempunyai acquire/release yang aman dan timeout 0 pada callback.
- Jika inbound pool penuh, payload dibuang, counter dinaikkan, dan alarm dikirim saat resource pulih.
- Sensor snapshot dilindungi mutex pendek; copy struct lalu release. Dilarang memegang mutex ketika publish/NVS/TLS.
- `SensorSafetyQueue` dibuat length 1 agar signal keselamatan terbaru tidak gagal karena queue penuh. `ControlTask` menunggu queue tersebut bersama tick/sample; signal tidak boleh hilang hanya karena stream/UI sibuk.
- Aktuator tidak memakai mutex karena hanya `ControlTask` yang menulis.
- Dilarang menyimpan pointer ke `JsonDocument` setelah fungsi parse selesai.

### 15.4 Pembuatan task

Implementasi wajib memakai `xTaskCreatePinnedToCore` dan memeriksa return value:

```cpp
xTaskCreatePinnedToCore(sensorTask, "SensorTask", 4096, nullptr, 4, &sensorTaskHandle, 0);
xTaskCreatePinnedToCore(networkTask, "NetworkTask", 8192, nullptr, 3, &networkTaskHandle, 0);
xTaskCreatePinnedToCore(controlTask, "ControlTask", 5120, nullptr, 5, &controlTaskHandle, 1);
xTaskCreatePinnedToCore(applicationTask, "ApplicationTask", 10240, nullptr, 3, &applicationTaskHandle, 1);
xTaskCreatePinnedToCore(buzzerTask, "BuzzerTask", 3072, nullptr, 2, &buzzerTaskHandle, 1);
```

Jika satu task gagal dibuat, solenoid tetap closed, boot masuk safe error, dan kode tidak melanjutkan seolah normal.

---

## 16. Integrasi LuminOx LOX-02-F

### 16.1 Kontrak fisik/protocol

- Supply sensor harus 4,5–5,5 VDC sesuai dokumen sensor; UART adalah 3,3 V TTL.
- UART: 9600 baud, no flow control, no parity, 1 stop bit, 8 data bits.
- Stream mode adalah default saat power-up dan menghasilkan sekitar satu frame per detik.
- Datasheet LOX-02-F Rev. 5 menyatakan range barometric pressure 500–1200 mbar, accuracy pressure ±5 mbar, resolution pressure 1 mbar, flow rate 0,5–1,0 L/min, dan T90 O2 <10 detik untuk varian flow-through.
- Range 500–1200 mbar adalah **rentang pengukuran output pressure**, bukan pernyataan maximum allowable inlet pressure, maximum working pressure, atau burst pressure. Dokumen SST yang menjadi referensi proyek tidak menetapkan lima threshold interlock pada Bab 16.4.
- SST memperingatkan bahwa sensor tidak boleh menjadi satu-satunya komponen pada aplikasi safety ketika kegagalannya dapat menyebabkan cedera. Oleh karena itu pembacaan pressure LuminOx hanya menjadi proteksi software sekunder.
- Format stream:

```text
O xxxx.x T yxx.x P xxxx % xxx.xx e xxxx\r\n
```

- `O`: ppO2 mbar.
- `T`: temperatur internal sensor °C.
- `P`: barometric/absolute pressure mbar. Nilai ini berbeda dari pressure gauge pada regulator.
- `%`: oxygen percentage dari sensor.
- `e`: status; `0000` berarti baik.

### 16.2 Parser non-blocking

1. Baca byte yang tersedia tanpa `readStringUntil`, `delay`, atau busy wait.
2. Simpan ke frame buffer `char[128]`.
3. Frame selesai hanya pada `\r\n`.
4. Jika buffer penuh sebelum terminator, buang frame dan catat `LUMINOX_FRAME_OVERFLOW`.
5. Token harus lengkap dan berurutan. Tolak NaN, infinity, partial token, extra token, dan status non-`0000`.
6. Range fisik awal: ppO2 0–300 mbar; O2 0–25%; pressure 500–1200 mbar; temperature 0–45 °C. Nilai di luar range tidak masuk stability buffer.
7. Saat valve closed, setelah tiga frame invalid berturut-turut kirim `sensor.error` dan raise alarm. Saat valve open, satu frame lengkap yang tidak dapat menghasilkan pressure valid/status `0000` langsung dianggap `PRESSURE_SENSOR_INVALID_DURING_FLOW`: `ControlTask` menutup valve dan menggagalkan measurement tanpa menunggu tiga frame.
8. Jika tidak ada frame valid sampai umur sample melewati `sensor.frame_timeout_ms`, state sensor `lost`. Saat valve open, `ControlTask` menutup valve sebagai aksi pertama dan measurement gagal `PRESSURE_SENSOR_INVALID_DURING_FLOW`; saat valve closed gunakan `SENSOR_FRAME_TIMEOUT`.
9. Satu frame valid setelah lost mengirim `sensor.connection_restored`, tetapi latched alarm dapat memerlukan `fault.reset` sesuai severity.

### 16.3 Model data sensor

```cpp
struct SensorSample {
    float ppO2Mbar;
    float temperatureCelsius;
    float pressureMbar;
    float oxygenRawPercent;
    float oxygenCalibratedPercent;
    uint32_t capturedUptimeMs;
    uint16_t sourceSequence;
    bool valid;
};

enum class SensorSafetyReason : uint8_t {
    InvalidFrame,
    StatusError,
    PressureNotFinite,
    PressureOutOfRange
};

struct SensorSafetySignal {
    SensorSafetyReason reason;       // 1 byte
    uint32_t capturedUptimeMs;       // 4 byte; struct ter-alignment menjadi sekitar 8 byte
};
```

`SensorTask` mengirim `SensorSample` hanya jika seluruh frame valid. Untuk satu completed frame yang tidak dapat dipercaya, ia mengirim `SensorSafetySignal` melalui mailbox length 1 menggunakan `xQueueOverwrite`. Ketiadaan frame tidak memerlukan signal dari SensorTask: `ControlTask` membandingkan monotonic uptime dengan timestamp sample valid terakhir dan mengeksekusi timeout safety sendiri.

`oxygen_raw_percent` adalah nilai `%` LuminOx dan tidak pernah ditimpa. Calibration V1 hanya diterapkan pada O2%:

```text
oxygen_calibrated_percent = oxygen_raw_percent × calibration_factor
nitrogen_percent_calculated = 100 - oxygen_calibrated_percent - other_gases_percent
```

Data raw, faktor, dan hasil calibrated wajib disimpan bersama agar histori dapat diaudit/recalculate. ppO2, pressure, dan temperature tetap nilai sensor asli.

Sensor LuminOx mempunyai T90 tipikal <10 detik untuk varian flow-through, tetapi measurement tetap menggunakan stability window dan timeout hasil uji sistem lengkap karena selang, chamber, flow, serta tekanan memengaruhi respons aktual.

### 16.4 Pressure absolute dan overpressure interlock

#### 16.4.1 Makna variabel dan default V1

Semua variabel berikut memakai **mbar absolute** dari field `P` LuminOx. Jangan memakai `ppO2_mbar`, angka pada gauge regulator, atau hasil perhitungan O2 sebagai input interlock.

| Variable config | Tipe C++ / ukuran | Default V1 | Arti operasional |
|---|---:|---:|---|
| `pressure.warning_mbar` | `uint16_t`, 16-bit/2 byte | `1100` | Peringatan dini. Measurement baru hanya boleh dibuka jika current pressure `< 1100`. Saat sampling, nilai 1100–1149 memunculkan warning tetapi belum trip. |
| `pressure.trip_mbar` | `uint16_t`, 16-bit/2 byte | `1150` | Batas penghentian. Sample valid `>= 1150` dihitung sebagai trip sample. Ketika jumlah berturut-turut terpenuhi, valve segera ditutup. |
| `pressure.clear_mbar` | `uint16_t`, 16-bit/2 byte | `1050` | Hysteresis agar alarm tidak berulang di sekitar warning/trip. Pressure harus `<= 1050` secara kontinu agar fault boleh di-reset. |
| `pressure.trip_consecutive_samples` | `uint8_t`, 8-bit/1 byte | `1` | Jumlah sample trip berturut-turut. Default satu dipilih fail-safe karena output sensor sekitar 1 Hz; menaikkan nilai ini memperlambat penutupan. |
| `pressure.clear_duration_ms` | `uint32_t`, 32-bit/4 byte | `10000` | Lama kondisi `<= clear_mbar` harus terus benar. Setiap invalid/stale atau kenaikan di atas clear mereset timer menjadi nol. |

Nama pada kolom pertama adalah path JSON/dashboard. Pada typed firmware/NVS, kelima variable wajib dipetakan satu-ke-satu dan tidak boleh mempunyai default berbeda:

```cpp
struct PressureSafetyConfig {
    uint16_t pressure_warning_mbar;              // JSON: pressure.warning_mbar
    uint16_t pressure_trip_mbar;                 // JSON: pressure.trip_mbar
    uint16_t pressure_clear_mbar;                // JSON: pressure.clear_mbar
    uint8_t pressure_trip_consecutive_samples;   // JSON: pressure.trip_consecutive_samples
    uint32_t pressure_clear_duration_ms;         // JSON: pressure.clear_duration_ms
};
```

NVS menyimpan struct/record tersebut di config atomic A/B bersama `schema_version`, `config_revision`, dan CRC. Perubahan nama internal boleh mengikuti style guide hanya jika mapping JSON, default, unit, range, dan contract test tetap persis sama.

Nilai di atas adalah **engineering baseline sementara**, bukan rekomendasi atau rating keselamatan resmi SST. Alasannya: datasheet menyebut range pressure 500–1200 mbar dan accuracy ±5 mbar, tetapi tidak menyebut warning/trip/clear, jumlah sample, clear duration, maximum inlet pressure, working pressure, ataupun burst pressure. Nilai final wajib berasal dari karakterisasi rangkaian gas lengkap, rating chamber/selang/fitting/regulator/valve, konfirmasi manufacturer, dan risk assessment sebelum production.

Validator config wajib memastikan:

```text
500 <= clear_mbar < warning_mbar < trip_mbar < 1200
1 <= trip_consecutive_samples <= 3
1000 <= clear_duration_ms <= 60000
```

#### 16.4.2 Absolute pressure bukan gauge pressure

Gauge regulator mengukur selisih terhadap atmosfer, sedangkan LuminOx melaporkan absolute pressure. Perkiraan sederhana hanya untuk memahami konsep:

```text
pressure_absolute ≈ pressure_atmospheric + pressure_gauge
```

Contoh: atmosfer lokal 970 mbar dan regulator menunjukkan +100 mbar gauge dapat menghasilkan sekitar 1070 mbar absolute. Angka ini hanya pendekatan; pressure drop pada regulator, orifice, tubing, chamber, flow, dan lokasi sensor harus diuji. Firmware dilarang memperlakukan `1100 mbar absolute` sebagai `1100 mbar gauge`.

#### 16.4.3 Algoritma yang wajib dijalankan `ControlTask`

`SensorTask` Core 0 hanya mem-parse frame dan mengantrekan typed `SensorSample`. `ControlTask` Core 1 menerima **setiap** sample—bukan hanya sample yang akan dipublish—dan mengevaluasi pressure sebelum menambahkan nilai O2 ke stability window.

1. Jika sample/frame tidak valid, status bukan `0000`, pressure non-finite/out-of-range, atau current sample menjadi stale saat valve open: panggil `SolenoidDriver::close()` terlebih dahulu; set `PRESSURE_SENSOR_INVALID_DURING_FLOW`; gagalkan measurement; latch fault; masuk `error`; baru enqueue response/event/buzzer/LCD.
2. Jika pressure `< warning_mbar`: reset trip consecutive counter. Warning yang sudah aktif baru boleh clear setelah pressure `<= clear_mbar` kontinu selama `clear_duration_ms`.
3. Jika `warning_mbar <= pressure < trip_mbar`: reset trip counter, raise satu alarm warning `PRESSURE_WARNING` pada transisi pertama, tampilkan LCD/buzzer warning, dan lanjutkan measurement. Jangan mengirim warning berulang setiap sample.
4. Jika pressure `>= trip_mbar`: increment saturating trip counter. Setelah counter `>= trip_consecutive_samples`, jalankan urutan trip Bab 16.4.4.
5. Bila sample berikutnya berada di bawah `trip_mbar` sebelum jumlah consecutive terpenuhi, trip counter kembali nol. Dengan default `1`, sample trip pertama langsung mengeksekusi trip.
6. `millis()`/FreeRTOS tick dipakai untuk clear duration dan age; perubahan waktu NTP tidak boleh memengaruhi interlock.

Karena LuminOx menghasilkan kira-kira satu frame per detik, software hanya dapat bereaksi setelah frame tiba dan diproses. Tidak ada jaminan sub-millisecond atau SIL-rated response. Inilah alasan proteksi hardware independen tetap diperlukan.

#### 16.4.4 Urutan trip yang tidak boleh diubah

Ketika trip terdeteksi pada state mana pun:

1. `ControlTask` menulis GPIO25 LOW melalui `SolenoidDriver::close()` sebagai **aksi pertama**.
2. Verifikasi state logic driver menjadi closed dan simpan snapshot `pressure_mbar`, threshold, sample count, uptime, FSM, dan active measurement ID.
3. Jika measurement aktif, tandai terminal `failed` dengan `PRESSURE_OVER_LIMIT`; hasil tidak boleh diberi quality `stable` atau dikirim ke POS.
4. Latch fault `PRESSURE_OVER_LIMIT`, ubah FSM ke `error`, dan larang semua operasi yang dapat membuka valve.
5. Enqueue terminal response `measurement.start/failed` bila relevan dan event `alarm.raised` severity `critical`, lalu aktifkan buzzer critical serta LCD overpressure. Tidak ada event `measurement.failed`. Publish dapat tertunda/outbox; valve tetap closed.
6. Jangan auto-reset, auto-resume, atau auto-open walaupun pressure turun.

Jika pressure `>= trip_mbar` terdeteksi saat valve sudah closed/idle, firmware tetap melatch `PRESSURE_OVER_LIMIT` dan masuk `error`; langkah close tetap dipanggil secara idempotent. Kondisi tersebut dapat menunjukkan trapped pressure, regulator/fitting bermasalah, atau data sensor tidak wajar.

#### 16.4.5 Precheck, clear, dan manual reset

- `measurement.start` hanya lolos jika sample fresh/status `0000`, pressure finite dalam range sensor, pressure **strictly `< warning_mbar`**, dan tidak ada pressure fault latched.
- Pressure `>= warning_mbar` tetapi `< trip_mbar` pada admission precondition sebelum `accepted` menghasilkan `rejected/PRESSURE_NOT_SAFE_TO_START`; valve tidak pernah dibuka. Jika kondisi yang sama baru muncul pada revalidasi sesudah `accepted` tetapi sebelum GPIO25 HIGH, originating command menghasilkan `failed/MEASUREMENT_PRECHECK_FAILED`. Jika warning belum aktif, enqueue satu `alarm.raised/PRESSURE_WARNING` non-latched.
- Pressure `>= trip_mbar` pada precheck juga mengeksekusi trip/latch karena kondisi sudah berada di critical region.
- Setelah trip, valve harus closed dan pressure harus valid `<= clear_mbar` secara kontinu selama `clear_duration_ms`. Setelah syarat ini tercapai fault hanya berstatus *reset-eligible*, belum cleared.
- User berizin wajib mengirim `fault.reset`. Reset sebelum eligible ditolak `PRESSURE_NOT_SAFE_TO_RESET`; reset yang berhasil mengirim `alarm.cleared`, masuk `idle`, dan tetap tidak membuka valve.
- Reboot tidak boleh menghapus pressure fault tanpa evaluasi. Latched fault dan snapshot trip disimpan di NVS dengan CRC. Sesudah boot, fault tetap aktif sampai pressure clear window terpenuhi dan manual reset diterima.
- `PRESSURE_SENSOR_INVALID_DURING_FLOW` menjadi reset-eligible hanya setelah valve closed dan minimal tiga frame berturut-turut kembali mempunyai status `0000`, pressure finite 500–1200 mbar, serta umur sample di bawah `max_frame_age_ms`. Sesudah itu tetap memerlukan `fault.reset`; reset tidak melanjutkan measurement yang gagal.

#### 16.4.6 Lapisan hardware yang diwajibkan sebelum production

Interlock LuminOx dapat gagal karena sensor hang, UART putus, firmware crash, power loss, pressure spike di antara sample, atau pressure melampaui range. Sebelum unit digunakan sebagai produk, review keselamatan wajib menentukan dan memverifikasi minimal:

- regulator dengan inlet/outlet rating dan fail behavior yang sesuai sumber nitrogen;
- fixed flow restrictor/orifice agar flow sensor berada pada target 0,5–1,0 L/min dan fault regulator tidak langsung memberikan unrestricted flow;
- mechanical relief valve yang disetel di bawah rating komponen terlemah;
- pressure switch atau transducer independen di upstream yang dapat memutus relay/solenoid tanpa bergantung pada ESP32/LuminOx;
- rating pressure chamber, tubing, fitting, relay, dan solenoid; serta proteksi flyback/TVS;
- konfirmasi tertulis manufacturer mengenai allowable inlet/working/burst pressure LOX-02-F pada konfigurasi pemasangan aktual.

Jika hardware V1 yang sudah diproduksi belum memiliki semua lapisan tersebut, firmware tetap mengimplementasikan interlock sekunder ini, tetapi status production safety harus ditandai belum tervalidasi dan dicatat sebagai risiko terbuka; software tidak boleh mengklaim hardware sudah pressure-safe.

---

## 17. FSM utama tanpa recovery

### 17.1 Daftar state

| State | Solenoid | Arti | Keluar ketika |
|---|---|---|---|
| `booting` | Closed | Inisialisasi, config, task, self-test | Minimum sistem siap -> `idle`; fatal -> `error`. |
| `idle` | Closed | Siap menerima pekerjaan | Command valid. |
| `measurement_precheck` | Closed | Revalidasi sensor/config/deadline/pressure sesudah command diterima tetapi sebelum valve dibuka | Lolos -> sampling; kondisi berubah tidak aman -> terminal `failed`; pressure trip -> terminal `failed` dan `error`. |
| `measurement_sampling` | Open | Gas nitrogen mengalir; pressure diperiksa sebelum stability | Stabil, cancel, timeout, pressure trip/invalid, atau error. |
| `measurement_finalizing` | **Closed** | Persist hasil sukses atau diagnosis gagal beserta terminal response; tidak membuka valve | Langsung `idle` setelah record terminal aman. |
| `calibration_precheck` | Closed | Validasi idle alami/ambient untuk auto | Lolos -> sampling; gagal -> idle. |
| `calibration_sampling` | Closed | Kumpulkan raw ambient stabil | Stabil/timeout/error. |
| `calibration_finalizing` | Closed | Hitung/tulis factor NVS | `idle`. |
| `ota_precheck` | Closed | Validasi safe state, version, size, URL | Lolos -> downloading; gagal -> idle. |
| `ota_downloading` | Closed | HTTPS download ke inactive slot | Selesai -> verifying; gagal -> idle/error. |
| `ota_verifying` | Closed | Size/SHA/image validation | Valid -> restarting; gagal -> idle/error. |
| `restarting` | Closed | Persist state dan reboot | Hardware restart. |
| `error` | Closed | Fault fatal/latched | Penyebab aman + `fault.reset` atau restart. |

Tidak ada `recovery`, `purging_ambient`, atau menunggu O2 kembali 20,95%. Network dan streaming sensor memiliki sub-state sendiri dan tidak mengubah aturan solenoid.

### 17.2 Transisi inti

```mermaid
stateDiagram-v2
    [*] --> booting
    booting --> idle: self-test pass
    booting --> error: fatal
    idle --> measurement_precheck: measurement.start
    measurement_precheck --> measurement_sampling: pass/open valve
    measurement_precheck --> measurement_finalizing: noncritical post-check gagal
    measurement_precheck --> error: pressure trip/invalid
    measurement_sampling --> measurement_finalizing: stable/cancel/timeout
    measurement_sampling --> error: pressure trip/invalid
    measurement_finalizing --> idle: valve closed + persisted
    idle --> calibration_precheck: calibration.auto
    calibration_precheck --> calibration_sampling: ambient eligible
    calibration_precheck --> calibration_finalizing: post-accept check gagal
    calibration_sampling --> calibration_finalizing: stable/timeout/error
    calibration_finalizing --> idle: terminal persisted
    idle --> ota_precheck: firmware.update
    ota_precheck --> ota_downloading: pass
    ota_precheck --> idle: failed
    ota_downloading --> ota_verifying: downloaded
    ota_downloading --> idle: failed
    ota_verifying --> restarting: valid
    ota_verifying --> idle: failed
    idle --> restarting: device.restart
    error --> restarting: device.restart
    error --> idle: fault.reset pass
```

Manual calibration dari `idle` dapat langsung menjalankan finalizing tanpa sampling. Semua jalur keluar dari `measurement_sampling` wajib menutup solenoid sebagai aksi pertama, sebelum JSON, filesystem, buzzer, atau network.

Pada jalur pressure trip/invalid, `ControlTask` menutup valve lalu membuat terminal failure langsung dari snapshot measurement; state `measurement_finalizing` tidak dipakai untuk perhitungan hasil sukses. Persistensi failure/outbox boleh dilakukan setelah FSM masuk `error`.

### 17.3 Aturan saat network hilang

- Measurement yang sudah accepted tetap berjalan.
- Sensor parsing/FSM/solenoid tidak berhenti.
- Terminal response hasil disimpan ke outbox; sample live boleh hilang.
- Measurement baru normal dari dashboard tidak mungkin datang saat offline.
- Wi-Fi reconnect/failover berjalan di Core 0 dan tidak memegang lock control.

---

## 18. Algoritma measurement

### 18.1 Precondition

Sebelum mengirim response `accepted`, handler `measurement.start` wajib memeriksa admission/precondition awal berikut. Kegagalan pada tahap ini menghasilkan terminal `rejected` dan tidak membuat active operation:

- FSM `idle`;
- tidak ada OTA/calibration aktif;
- timeout command valid;
- LuminOx menghasilkan frame valid dan fresh;
- status sensor `0000`;
- config CRC valid;
- solenoid output dapat diperintah closed sebelum dibuka;
- tidak ada critical latched fault.
- pressure absolute current valid/fresh dan strictly `< pressure.warning_mbar`.

Tidak ada precondition oxygen ambient 20,95%. Measurement kedua boleh dimulai beberapa detik setelah measurement pertama selesai. Ini penting untuk development, maintenance, dan repeatability test.

### 18.2 Urutan measurement

1. Setelah admission awal lolos, set `measurement_id` sama dengan `message_id` command `measurement.start`. Ambil `started_uptime_ms`, hitung deadline monotonic dari nilai ini, persist active-operation record, lalu reset ring buffer/stability timer. Jika persist gagal, hasil masih `rejected` dan valve tidak dibuka.
2. Set state `measurement_precheck`, enqueue response `accepted`, dan buat event `fsm.changed`. Operasi tidak menunggu PUBACK untuk melanjutkan, tetapi status `accepted` menandai bahwa seluruh kegagalan berikutnya wajib menjadi terminal `failed`.
3. Tepat sebelum membuka valve, revalidasi sample fresh, status `0000`, deadline belum habis, dan pressure `< warning_mbar`. Revalidasi ini menutup race antara pemeriksaan admission dengan aksi fisik. Jika kondisi berubah tidak aman, jangan pernah memberi pulse HIGH pada GPIO25; buat terminal `failed` dengan `MEASUREMENT_PRECHECK_FAILED`—atau `PRESSURE_OVER_LIMIT` bila threshold trip tercapai—bukan `rejected`, karena command sudah accepted.
4. Buka solenoid hanya melalui ControlTask lalu set state `measurement_sampling`. Deadline yang dipakai tetap deadline dari langkah 1; jangan memulai ulang timeout setelah precheck.
5. Setiap frame masuk ke pemeriksaan pressure Bab 16.4 lebih dahulu. Hanya frame yang lolos pemeriksaan dan valid masuk rolling window.
6. Bila diminta, publish sample event sesuai throttle; publish tidak memengaruhi FSM.
7. Hitung range, mean, standard deviation, dan slope setiap window penuh.
8. Jika seluruh syarat stabil terus terpenuhi selama `min_stable_duration_ms`, tutup solenoid.
9. Hitung hasil dari stable window, simpan hasil lokal dan terminal response `completed` secara transaction-safe. Hapus active-operation record hanya setelah terminal berhasil dipersist ke dedup/outbox, lalu masuk `idle`. Tidak ada event `measurement.completed`.
10. Pada cancel/error/timeout/pressure trip/pressure invalid, tutup solenoid lebih dahulu, lalu buat terminal response `failed` untuk command pemulai. Tidak ada jalur hasil estimated.

### 18.3 Stability window

Untuk window berisi `N` nilai oxygen calibrated `x[i]` dengan waktu `t[i]`:

```text
mean   = sum(x[i]) / N
range  = max(x[i]) - min(x[i])
stddev = sqrt(sum((x[i] - mean)^2) / N)
slope  = least-squares slope x terhadap waktu dalam detik
```

Window stabil jika semuanya benar:

```text
N >= window_samples
range <= max_range_percent
stddev <= max_stddev_percent
abs(slope) <= max_abs_slope_percent_per_s
semua sample valid, fresh, status 0000
```

Accumulator mean/variance/regression wajib memakai `double` 64-bit untuk mengurangi error numerik; hasil yang sudah divalidasi boleh disimpan/publish sebagai `float`.

Jika satu syarat gagal, stable-duration timer kembali nol, tetapi total timeout tidak di-reset. Default awal: N=10, range≤0,05%, stddev≤0,02%, |slope|≤0,005%/s, stabil terus 10 detik. Nilai ini wajib disesuaikan dari replay dataset LuminOx dan dikunci sebagai release config.

### 18.4 Timeout

- Deadline memakai monotonic `uptime_ms`, bukan wall clock.
- `timeout_ms` dihitung sejak command accepted, sehingga precheck juga dibatasi.
- Pada deadline: close valve immediately.
- Response terminal selalu `failed` dengan `MEASUREMENT_STABILITY_TIMEOUT`; tidak ada hasil purity valid dan tidak ada record measurement sukses.
- Sample/window terakhir boleh disimpan sebagai diagnosis kegagalan, tetapi wajib diberi konteks non-result dan tidak boleh muncul pada POS sebagai measurement.
- `expires_at` command tidak diperiksa kembali setelah accepted dan tidak menggantikan `timeout_ms` ini.

### 18.5 Penyimpanan hasil

Simpan command ID/measurement ID yang nilainya sama, boot ID, start/end time, trigger, seluruh rata-rata sensor, raw O2, factor, calibrated O2, calculated N2, stability metrics, sample count, quality `stable`, firmware version, config revision, dan error/warning. Untuk measurement gagal, simpan record diagnosis terpisah dari hasil sukses. Untuk pressure failure, simpan last/peak observed pressure, warning/trip/clear threshold aktif, trip consecutive count, uptime trip, dan bukti valve diperintah closed. Jangan hanya menyimpan angka nitrogen akhir.

---

## 19. Calibration multiplier

### 19.1 Prinsip matematis

Calibration V1 hanya mengubah satu multiplier O2. Jangan mengubah data raw.

```text
auto_factor = 20.95 / stable_raw_oxygen_percent
oxygen_calibrated_percent = oxygen_raw_percent × active_factor
```

Contoh raw ambient yang stabil 19,62%:

```text
factor = 20.95 / 19.62 = 1.067788...
```

Perhitungan factor **selalu memakai raw O2 saat ini**, bukan nilai yang sudah dikalikan factor lama. Factor baru menggantikan factor lama dan tidak dikalikan secara kumulatif.

### 19.2 Auto-calibration

Auto-calibration berarti firmware mencari factor otomatis dengan asumsi chamber sudah kembali ke udara ambien secara alami. Tidak ada valve recovery.

Admission precondition yang diperiksa sebelum response `accepted`:

1. FSM `idle`, solenoid closed, tidak ada stream/OTA/measurement.
2. `last_measurement_completed_at` tersedia dan umurnya minimal `calibration.min_idle_hours`; default awal 72 jam.
3. Command menyatakan `acknowledge_ambient_assumption=true`.
4. Sample raw O2 terbaru berada dalam batas plausible ambient; default 19,0–21,5%.
5. Frame valid, fresh, status `0000`.
6. Timeout command valid dan reserve outbox tersedia.

Umur idle tidak boleh dihitung dari jam yang meragukan. Jika last measurement terjadi pada `boot_id` yang sama, gunakan selisih monotonic uptime. Jika melewati reboot, gunakan selisih UTC hanya ketika timestamp last measurement tersimpan valid dan wall clock saat ini `time_valid=true`; selisih negatif, timestamp hilang, atau anomali clock membuat auto-calibration ditolak dan meminta verifikasi waktu/operator. Manual calibration tetap menjadi jalur berizin bila asumsi ambient telah diverifikasi di lapangan.

Stability raw dan candidate factor belum dapat dipastikan pada tahap admission karena keduanya adalah hasil proses sampling. Setelah command `accepted`, raw O2 harus tetap berada dalam plausible range, memenuhi stability window, dan menghasilkan candidate factor finite 0,5–1,5. Kegagalan setelah `accepted` menghasilkan terminal `failed`, bukan `rejected`.

Urutan:

1. Solenoid tetap closed. Buat/persist `ActiveOperation` dengan `calibration_id` sama dengan command ID dan deadline monotonic dari saat acceptance.
2. Enqueue response `accepted`, hapus window lama, lalu kumpulkan raw sample baru tanpa me-reset deadline.
3. Jika raw keluar plausible range, sensor invalid, atau timeout tercapai sebelum stabil, factor lama tetap aktif dan terminalnya `failed`.
4. Jika stabil sebelum timeout, hitung `double candidate = 20.95 / static_cast<double>(raw_mean)`, validasi finite dan 0,5–1,5, lalu simpan sebagai `float` enam digit desimal.
5. Simpan record calibration dan factor ke NVS secara atomic.
6. Baca ulang NVS dan verifikasi CRC/value. Kegagalan write/readback menghasilkan `failed` dan factor lama tetap aktif.
7. Baru aktifkan factor baru, persist terminal `completed`, hapus active-operation record, lalu publish/replay response.

Auto-calibration dilarang jika last measurement time tidak diketahui, baru saja measurement, atau raw di luar plausible range. User dapat menunggu lebih lama atau menggunakan manual calibration dengan otorisasi.

### 19.3 Manual calibration

Manual calibration langsung mengganti variable factor dan menyimpannya ke NVS. Ia mengabaikan kondisi chamber, idle duration ambient, raw range, dan stability window. Ia tetap memerlukan FSM `idle`, factor finite 0,5–1,5, reason, permission backend, atomic NVS write, serta audit. Manual tidak boleh dilakukan melalui `config.update`. Validation/precondition gagal menghasilkan `rejected`; kegagalan NVS/readback setelah transaction mulai menghasilkan `failed` dan factor lama tetap aktif.

### 19.4 Record calibration

Setiap calibration menyimpan:

- calibration ID dan command ID yang nilainya sama dengan `message_id` command calibration;
- method `auto`/`manual`;
- target 20,95 untuk auto;
- stable raw/metrics untuk auto, null untuk manual;
- previous/new factor;
- operator/reason dari backend audit;
- device time, server time, firmware version, config revision;
- NVS verification result.

---

## 20. Wi-Fi Manager: tiga profil, reconnect, dan failover

### 20.1 Profil wajib

| Slot | Sumber | Priority | Dapat diubah remote | Fungsi |
|---|---|---:|---|---|
| `primary` | NVS | 1 | Ya | Wi-Fi utama outlet. |
| `backup` | NVS | 2 | Ya | Wi-Fi cadangan outlet/hotspot. |
| `factory` | Compile-time `factory_credentials.h` | 3 | Tidak | Jaringan support/factory terakhir. |

Factory SSID/password tetap tampil pada `wifi.config.read` untuk role berizin sesuai risk acceptance, tetapi tidak pernah ditulis log atau event. Firmware binary dapat diekstrak; hardcoded credential bukan security boundary. Broker credential harus terpisah.

### 20.2 Wi-Fi task model WVM

NetworkTask memiliki state machine tersendiri:

| State | Aksi | Batas |
|---|---|---|
| `wifi_init` | Load/validasi profil | sekali saat boot/config change |
| `wifi_scan` | Scan asynchronous | maks. 10 s; jika gagal tetap mencoba profil berurutan |
| `wifi_select` | Pilih enabled profile terbaik sesuai priority dan visibility | non-blocking |
| `wifi_connecting` | `WiFi.begin`, poll status | 15 s per profil |
| `wifi_verifying` | Tunggu IP valid dan DNS/basic reachability | maks. 10 s |
| `wifi_online` | Monitor event disconnect | tidak polling blocking |
| `wifi_backoff` | Tunggu sebelum siklus baru | 1, 2, 5, 10, 30, 60 s + jitter 0–500 ms; max 60 s |

Seleksi satu siklus: primary -> backup -> factory. Satu kegagalan/timeout berpindah ke slot berikutnya tanpa memblokir ControlTask. Setelah semua gagal, masuk backoff lalu mulai lagi dari primary. Jika sedang online di backup/factory, scan ulang untuk primary boleh dilakukan setiap 5 menit, tetapi perpindahan kembali hanya saat `idle` agar tidak mengganggu OTA; measurement tetap boleh berjalan pada koneksi sekarang.

### 20.3 Reconnect tidak menghentikan komputasi

- Tidak ada `while (WiFi.status()!=WL_CONNECTED)` pada setup/loop.
- Semua connect memakai event/timeouts.
- UART/FSM/solenoid terus berjalan saat scan/connect.
- Saat Wi-Fi putus, MQTT dianggap disconnected dan reconnect dilakukan setelah IP kembali.
- Ringkasan disconnect boleh disimpan di RAM dan dikirim setelah reconnect, tetapi tidak memakai reserve persistent outbox terminal/safety.
- Reconnect tidak me-reset stability window atau measurement timeout.

### 20.4 Transaction update Wi-Fi

1. API authorization dan audit.
2. Firmware validasi revision, slot, SSID, password, dan FSM idle.
3. Simpan candidate ke staging NVS, bukan active slot.
4. Persist `ActiveOperation` Wi-Fi verification beserta command ID/CRC, lalu enqueue response `accepted` sebelum koneksi aktif mungkin berubah.
5. Jika update slot yang tidak aktif, lakukan test connection pada safe window, lalu kembali ke active profile jika perlu.
6. Jika update slot aktif, simpan old profile dan coba candidate.
7. Verifikasi join, DHCP/IP, dan MQTT reconnect dalam timeout.
8. Jika sukses, promote staging, revision++, hapus staging, persist terminal response `completed`, lalu hapus active-operation record; tidak ada event `wifi.config.changed`.
9. Jika gagal, restore old profile. Jika old gagal, coba backup/factory. Persist terminal `failed`, hapus active-operation record, lalu kirim setelah MQTT pulih.
10. Power loss di tengah update: boot memilih active record lama; staging tidak pernah dianggap active tanpa committed flag+CRC.

### 20.5 Password pada dashboard

- Menu menampilkan SSID dan password kepada user dengan permission `wifi.view_secret`.
- Endpoint tidak boleh memasukkan secret ke cache publik, analytics, error tracker, WebSocket broadcast umum, atau access log body.
- Tombol update membutuhkan `wifi.update`.
- Setiap read-secret dan update membuat audit record user, owner, device, IP, user agent, timestamp, dan purpose.
- Screenshot/browser memory tetap menjadi risiko yang diterima proyek.

---

## 21. NVS, konfigurasi, waktu, dan persistensi

### 21.1 Namespace dan atomic record

| Namespace | Isi |
|---|---|
| `app_cfg_a`, `app_cfg_b` | Dua slot config umum dengan schema, revision, length, CRC, committed flag. |
| `wifi_cfg_a`, `wifi_cfg_b` | Dua slot primary/backup dan revision. |
| `calibration` | Factor, method, raw reference, updated time, revision, CRC. |
| `runtime` | Last measurement summary/time, boot counter, pending restart/OTA command, latched pressure fault, dan pressure-trip snapshot+CRC. |
| `dedup` | 32 tombstone terminal pada fixed rotating slots packed-binary, total maksimum 4 KiB; satu terminal hanya memperbarui slot berikutnya/index, bukan menulis ulang JSON besar. Exact payload delapan ID terbaru berada pada terminal replay journal LittleFS maksimum 36 KiB. |

Update atomic memakai pola write inactive slot -> verify readback+CRC -> set committed -> switch active pointer. Jangan overwrite satu blob aktif langsung.

LittleFS membagi ruang logis untuk outbox pending maksimum 96 KiB dan terminal replay journal maksimum 36 KiB. Implementasi wajib menghitung metadata/garbage-collection overhead dan dilarang mengalokasikan seluruh partition 256 KiB sebagai payload efektif.

### 21.2 Config validation

- Setiap boot memeriksa magic, schema version internal NVS, revision, length, CRC, range semua field.
- Jika active invalid tetapi slot lain valid, rollback slot dan raise warning.
- Jika keduanya invalid, load compile-time safe defaults, solenoid closed, raise `CONFIG_CORRUPT`.
- Nilai NaN/infinity ditolak.
- Revision bertambah hanya setelah commit sukses.
- `protocol_version` tidak ada di MQTT; schema version internal NVS tetap diperlukan dan tidak dikirim pada setiap pesan.
- Relasi `500 <= pressure.clear_mbar < pressure.warning_mbar < pressure.trip_mbar < 1200` divalidasi sebagai satu kesatuan. Default safety config tidak boleh dipakai sebagian.
- `PRESSURE_OVER_LIMIT` yang tersimpan tetap latched sesudah reboot. Clear-duration timer mulai lagi dari nol setelah boot karena monotonic uptime tidak bertahan melewati reset.

### 21.3 Time

Hardware Nitrogen Purity **tidak memasang RTC eksternal DS3231 dan tidak memiliki battery-backed clock**. Sistem menggunakan dua jenis waktu yang berbeda dan keduanya tidak boleh dipertukarkan:

| Jenis waktu | Sumber | Dipakai untuk | Perilaku setelah listrik mati |
|---|---|---|---|
| Wall clock/tanggal kalender | Internal system clock ESP32 setelah disinkronkan NTP melalui Wi-Fi | `occurred_at`, tanggal hasil, log, dan audit | Kembali tidak valid pada cold boot sampai NTP sukses. |
| Monotonic uptime | `millis()` atau tick FreeRTOS sejak boot | Timeout, interval, debounce, backoff, stability duration, stream duration, OTA timeout | Mulai dari nol pada boot; tidak terpengaruh koreksi NTP. |

Flow sinkronisasi waktu:

1. Saat cold boot, set `time_valid=false` dan jangan membuat timestamp kalender palsu.
2. NetworkTask mulai Wi-Fi/failover tanpa memblokir FSM.
3. Setelah Wi-Fi memperoleh IP dan DNS siap, jalankan NTP dengan timeout default 10 detik.
4. Jika NTP sukses, set internal system clock UTC, simpan `last_ntp_sync_uptime_ms`, `last_ntp_sync_at`, lalu set `time_valid=true`.
5. Lakukan resinkronisasi berkala default setiap 1 jam selama online.
6. Jika percobaan gagal, pertahankan waktu hasil sinkronisasi terakhir hanya selama umur sinkronisasi belum melewati default 24 jam. Retry memakai backoff NetworkTask dan tidak memblokir task lain.
7. Jika belum pernah sinkron atau umur sinkronisasi sukses terakhir melewati 24 jam, ubah `time_valid=false`; event/response berikutnya memakai `occurred_at:null` sampai NTP pulih.
8. Hanya satu NTP request boleh aktif. Satu percobaan dibatasi 10 detik dan seluruh state sinkronisasi dimiliki NetworkTask Core 0.
9. Backend selalu menambahkan `received_at` dari clock server, termasuk ketika device time invalid.

`time_valid=true` tidak berarti clock selalu identik sampai milidetik dengan server. Artinya firmware mempunyai sinkronisasi yang masih berada dalam umur kepercayaan. Toleransi skew default 5 detik dipakai hanya untuk `issued_at`; timeout operasi tetap tidak bergantung pada wall clock.

#### 21.3.1 Validasi waktu command

Urutan berikut wajib dijalankan setelah JSON/schema dasar dan deduplikasi dapat membaca `message_id`, tetapi sebelum side effect:

1. Pastikan `issued_at` dan `expires_at` ISO-8601 UTC valid, `expires_at > issued_at`, dan acceptance window berada dalam batas kontrak. Backend memakai default 60 detik; mutating/start wajib 30–600 detik, sedangkan read-only/safe-stop wajib lebih dari 0 sampai 600 detik.
2. Jika `time_valid=true`, ambil `device_now` sekali sebagai snapshot untuk seluruh validasi command.
3. Jika `issued_at > device_now + clock_skew_tolerance`, tolak `COMMAND_ISSUED_IN_FUTURE` dan minta urgent NTP sync.
4. Jika `device_now >= expires_at`, tolak `COMMAND_EXPIRED` dan minta urgent NTP sync.
5. Jika command lolos, `expires_at` tidak digunakan lagi. Command async menjalankan timeout/duration monotonic dari saat `accepted`.
6. Command yang ditolak karena waktu tidak pernah diproses ulang otomatis setelah NTP sukses. Backend/operator wajib membuat command baru dengan `message_id`, `issued_at`, dan `expires_at` baru.

Jika `time_valid=false`, firmware tidak mempunyai dasar aman untuk membandingkan timestamp kalender. Karena itu firmware **tidak** menganggap command selalu valid dan tidak mencoba menghitung expiry relatif dari waktu payload diterima:

| Kelas command | Perilaku ketika `time_valid=false` | Alasan |
|---|---|---|
| Read-only: ping, snapshot, sensor/config/Wi-Fi read | Diizinkan setelah schema/dedup/state check; response memakai `occurred_at:null`. | Tidak menyalakan aktuator atau mengubah konfigurasi. |
| Safe-stop: `measurement.cancel`, `sensor.stream.stop` | Diizinkan jika target operation ID cocok. | Membawa sistem menuju keadaan lebih aman. |
| Mutating/start/restart/reset fault/OTA | Ditolak `TIME_NOT_VALID`. | Perintah lama tidak boleh mengubah mesin ketika umur command tidak dapat diverifikasi. |

`fault.reset` bukan safe-stop karena menghapus latch keselamatan; command tersebut tetap ditolak ketika waktu invalid. Pressure trip dan fail-safe internal bukan command sehingga selalu bekerja tanpa memerlukan NTP.

#### 21.3.2 Urgent NTP sync akibat anomali command

Kondisi berikut mengirim request internal ke NetworkTask untuk urgent sync tanpa menunggu jadwal satu jam:

- `time_valid=false` ketika command diterima;
- `COMMAND_ISSUED_IN_FUTURE`;
- `COMMAND_EXPIRED`;
- koreksi system clock terdeteksi melampaui toleransi implementasi.

Urgent sync aman hanya jika dibatasi:

1. Ia non-blocking; MQTT callback/ApplicationTask hanya enqueue request ke NetworkTask.
2. Jika NTP request sedang berjalan, request baru digabung dan tidak memulai socket kedua.
3. Jika sinkronisasi sukses kurang dari 5 menit lalu, trigger anomali tidak memaksa sync baru kecuali `time_valid=false` akibat invalidation eksplisit.
4. Urgent attempt mempunyai cooldown minimum 60 detik dan timeout 10 detik.
5. Kegagalan urgent sync tidak me-reset Wi-Fi, tidak menghentikan UART/FSM, dan tidak mengubah timeout operasi aktif.
6. Keberhasilan urgent sync hanya memperbarui clock dan `time_valid`; command pemicu yang telah ditolak tetap terminal `rejected`.

Aturan implementasi timeout:

```cpp
const uint32_t elapsedMs = static_cast<uint32_t>(millis() - startedAtMs);
const bool timedOut = elapsedMs >= timeoutMs;
```

Pola pengurangan unsigned tersebut wajib digunakan agar wrap-around `millis()` sekitar 49,7 hari tetap aman. Dilarang memakai `occurred_at`, Unix timestamp, atau jam hasil NTP untuk deadline measurement, calibration, Wi-Fi retry, buzzer, stream, dan OTA. Perubahan/koreksi NTP tidak boleh mempercepat, memperlambat, atau membatalkan proses yang sedang berjalan.

### 21.4 Schedule

Jadwal harian/mingguan/bulanan berada di backend. Scheduler membuat command `measurement.start` dengan `trigger=schedule`, unique schedule-run ID, dan expiry pendek. ESP32 tidak menyimpan cron/calendar V1.

---

## 22. Buzzer dan LCD maintenance

### 22.1 Notasi pattern

`ON 150 / OFF 150 / ON 150` berarti GPIO26 HIGH selama 150 ms, LOW 150 ms, lalu HIGH 150 ms. Active buzzer 5 V menghasilkan nada internal selama ON. Seluruh pattern dijalankan software timer/`vTaskDelayUntil` di BuzzerTask; dilarang `delay()` pada callback/control dan dilarang memakai PWM/LEDC/`tone()`.

| Kondisi | Priority | Pattern tepat | Repeat |
|---|---:|---|---|
| Awal menyala | 20 | `ON 800` | 1× setelah GPIO/task siap |
| Wi-Fi connected | 30 | `ON 150 / OFF 150 / ON 150` | 1× per transisi |
| MQTT connected | 35 | `ON 120 / OFF 120 / ON 120 / OFF 120 / ON 120` | 1× per transisi |
| Wi-Fi disconnected | 60 | `ON 700 / OFF 200 / ON 150` | 1× per transisi |
| MQTT disconnected | 55 | `ON 700 / OFF 200 / ON 150 / OFF 150 / ON 150` | 1× per transisi |
| Callback command valid | 10 | `ON 80` | 1×; debounce 300 ms |
| JSON/command invalid | 70 | `ON 100 / OFF 100` sebanyak 5 beep | 1 cycle |
| Pressure warning | 75 | `ON 250 / OFF 250 / ON 250` | 1× saat warning aktif, lalu ulang tiap 30 s selama belum clear |
| Error/critical alarm | 100 | `ON 500 / OFF 200` sebanyak 4 beep | Ulang tiap 10 s selama latched |
| Overpressure trip | **110** | `ON 1000 / OFF 200` sebanyak 5 beep | Ulang tiap 5 s selama `PRESSURE_OVER_LIMIT` latched |
| Measurement selesai stable | 50 | `ON 400 / OFF 200 / ON 400` | 1× |
| Measurement failed | 80 | `ON 600 / OFF 200` sebanyak 3 beep | 1× |
| Calibration selesai | 50 | `ON 200 / OFF 200 / ON 700` | 1× |
| OTA mulai | 45 | `ON 100 / OFF 100 / ON 100 / OFF 100 / ON 800` | 1× |
| OTA sukses/boot baru valid | 65 | `ON 200 / OFF 150 / ON 200 / OFF 150 / ON 900` | 1× |
| OTA gagal | 90 | `ON 900 / OFF 200 / ON 200 / OFF 200 / ON 900` | 2× |

Priority tinggi memotong pattern rendah dan menaruh ulang hanya pattern penting. Event sejenis yang sudah antre digabung. Buzzer OFF saat boot pin init untuk mencegah bunyi liar. `buzzer.enabled=false` boleh membisukan pattern operasional, tetapi tidak boleh membisukan overpressure trip selama hardware V1 belum mempunyai indikator keselamatan lokal lain.

### 22.2 LCD

LCD menggunakan ukuran **20 kolom × 4 baris**, backpack I2C, SDA GPIO21, dan SCL GPIO22. LCD dipakai untuk development, maintenance, QC, demo, dan unit production yang secara fisik memasangnya. Firmware dan keselamatan mesin tetap wajib bekerja penuh ketika LCD tidak terpasang atau rusak.

#### 22.2.1 Inisialisasi dan batas implementasi

- Build memakai `ENABLE_LCD_SUPPORT=1` agar satu firmware dapat dipakai untuk maintenance tanpa source berbeda.
- Saat boot, lakukan probe I2C ke alamat `0x27`, kemudian `0x3F`. Alamat final dapat dikunci di `board_config.h` setelah batch LCD dipastikan.
- Jika LCD tidak merespons setelah tiga probe dengan jeda non-blocking, catat `LCD_NOT_DETECTED`, hapus/suspend LcdDebugTask, dan lanjutkan operasi normal tanpa alarm critical.
- Setiap baris dibangun dalam `char line[21]`: maksimum 20 karakter tampilan ditambah null terminator.
- Dilarang memakai `String` dinamis berulang pada refresh LCD.
- Refresh nilai yang berubah dilakukan setiap 250 ms. Clear seluruh layar dilarang pada setiap refresh karena menyebabkan flicker; update hanya baris/karakter yang berubah.
- Carousel berpindah setiap tepat 2.000 ms memakai monotonic uptime, bukan `delay(2000)`.
- LCD hanya membaca snapshot thread-safe. LCD dilarang mengubah FSM, config, valve, buzzer, atau network.
- Password Wi-Fi, MQTT credential, OTA signed URL, token, dan data rahasia lain dilarang ditampilkan.

Kode indikator koneksi di sisi kanan baris 1:

| Kode | Arti |
|---|---|
| `W+` | Wi-Fi connected dan sudah memperoleh IP. |
| `W~` | Wi-Fi scan/connect/verify sedang berlangsung. |
| `W-` | Wi-Fi disconnected/backoff. |
| `M+` | MQTT connected dan subscribe command berhasil. |
| `M~` | MQTT sedang connect/subscribe. |
| `M-` | MQTT disconnected. |

Priority tampilan adalah: critical error → OTA → measurement → calibration → boot → network connecting → idle/stream. Artinya, network disconnect tidak mengganti layar measurement; status koneksi cukup berubah menjadi `W- M-` pada baris 1 agar operator tetap melihat proses utama.

#### 22.2.2 Format nilai dan overflow

- O2/N2 ditampilkan dua digit desimal. Data database tetap memakai precision penuh.
- Nilai unavailable/stale ditampilkan `--.--`, bukan `0.00`.
- Text yang melebihi 20 karakter dipotong dengan indikator `>` pada karakter ke-20 atau digeser melalui page carousel; jangan menulis melewati buffer.
- Error code panjang dipetakan ke short display code, sedangkan kode lengkap tetap tersedia pada serial log/dashboard.
- Uptime memakai format `Dd HH:MM:SS`; jika hari >99, tampilkan `99d+`.
- RSSI memakai satuan dBm.
- Semua contoh berikut harus dipad/truncate menjadi tepat 20 karakter oleh renderer, walaupun spasi akhir tidak terlihat dalam Markdown.

#### 22.2.3 Layout setiap state utama

**A. `booting`**

```text
BOOTING      W- M-
FW:1.0.0
Init:NVS/TASK
MAC:a1b2c3d4e5f6
```

- Baris 2 menampilkan firmware version.
- Baris 3 menampilkan tahap aktif bergantian: `Init:GPIO`, `Init:NVS`, `Init:QUEUE`, `Init:TASK`, `Init:SENSOR`.
- Jika satu tahap gagal, layar berpindah ke layout error; jangan tertahan selamanya pada BOOTING.

**B. Wi-Fi connecting/failover**

```text
IDLE         W~ M-
WiFi:PRIMARY
SSID:Nitromax-Offic>
Try:1 Remain:12s
```

- Baris 2 menunjukkan slot `PRIMARY`, `BACKUP`, atau `FACTORY`.
- Baris 3 menampilkan SSID, bukan password.
- Baris 4 carousel antara nomor attempt/sisa timeout, RSSI hasil scan, dan backoff berikutnya.
- Ketika berpindah profil, label slot harus berubah pada refresh berikutnya.

**C. Wi-Fi connected, MQTT connecting**

```text
IDLE         W+ M~
IP:192.168.1.70
MQTT:CONNECTING
Retry:2 Remain:08s
```

- Jika subscribe gagal setelah TCP/MQTT connect, baris 3 menampilkan `MQTT:SUBSCRIBE` dan retry tetap bounded.

**D. `idle` normal**

```text
IDLE         W+ M+
O2:20.95% N2:79.05%
Sensor:OK Age:0.4s
IP:192.168.1.70
```

- Baris 2 menampilkan sample fresh terakhir. N2 merupakan hasil kalkulasi dan bukan measurement final baru.
- Baris 3 menampilkan `Sensor:OK`, `STALE`, `LOST`, atau short error.
- Baris 4 memakai carousel umum Bab 22.2.4.

**E. `measurement_precheck`**

```text
MEAS PRECHK  W+ M+
Sensor:OK Valve:C
Timeout:120s
Check:INTERLOCK
```

- `Valve:C` berarti closed.
- Baris 4 berganti: `Check:SENSOR`, `Check:CONFIG`, `Check:FAULT`, `Check:INTERLOCK`.
- Valve tidak boleh ditampilkan open pada state ini.

**F. `measurement_sampling`**

```text
MEASURING    W+ M+
O2:00.28% N2:99.72%
STB:07/10 R:0.018
Elapsed:042/120s
```

- Baris 2 memakai current rolling mean, bukan satu frame acak.
- Baris 3: `STB:x/N` adalah jumlah sample window dan `R` adalah range O2%. Page kedua menampilkan `SD:0.006 SL:-.0004` untuk standard deviation dan slope.
- Baris 4 menunjukkan elapsed/timeout dan berganti dengan sample count, pressure, temperature, serta MQTT outbox count.
- Page pressure wajib menampilkan `P:0971 ABS mbar`; label `ABS` mencegah teknisi menganggapnya pressure gauge regulator.
- Jika Wi-Fi putus, proses dan angka tetap tampil; hanya indikator menjadi `W- M-`.

**G. `measurement_finalizing`**

```text
MEAS FINAL   W+ M+
Valve:C Save:...
N2:99.72% STABLE
Result:QUEUE
```

- Urutan status baris 4: `Result:CALCULATE` → `Result:SAVE` → `Result:QUEUE` → `Result:DONE`.
- `Valve:C` wajib muncul sebelum proses penyimpanan/publish.

**H. Measurement selesai**

Tampilan ini muncul 5 detik tanpa memblokir FSM yang sudah kembali `idle`:

```text
MEASURE DONE W+ M+
O2:00.28% N2:99.72%
Quality:STABLE
Dur:42s Samp:38
```

V1 tidak mempunyai hasil estimated. Jika stability timeout, LCD berpindah ke layout error/failed dan tidak menampilkan nilai terakhir sebagai purity final.

**I. `calibration_precheck` / `calibration_sampling`**

```text
CAL AUTO     W+ M+
Raw O2:19.62%
STB:10/10 R:0.012
Idle:096.5h
```

- Precheck menampilkan `Check:IDLE AGE`, `Check:AMBIENT`, `Check:SENSOR`.
- Sampling menampilkan raw O2; dilarang menampilkan calibrated O2 sebagai input formula.
- Baris 4 carousel antara idle age, timeout, range, standard deviation, dan slope.

**J. Calibration selesai/manual applied**

```text
CAL DONE     W+ M+
Old:1.000000
New:1.067788
Saved:NVS OK
```

- Ditampilkan 5 detik lalu kembali ke layout state aktif.
- Kegagalan tulis NVS berpindah ke error dan factor lama tetap ditampilkan/aktif.

**K. Sensor stream saat `idle`**

```text
IDLE+STREAM  W+ M+
O2:20.95% P:970mb
Sent:018/030
Remain:012s Int:1s
```

- Stream tidak menjadi FSM utama dan tidak membuka solenoid.
- Berhenti otomatis pada duration/max samples walaupun dashboard ditutup.

**L. `ota_precheck`**

```text
OTA PRECHECK W+ M+
Valve:C Idle:OK
From:1.0.0
To:1.1.0
```

Baris 2 wajib memastikan valve closed dan state aman sebelum download.

**M. `ota_downloading`**

```text
OTA DOWNLOAD W+ M+
Progress:050%
544768/1089536 B
Heap:086KB
```

- Progress diperbarui berdasarkan bytes aktual.
- Baris 4 carousel antara heap, transfer rate, elapsed, dan remaining estimate.

**N. `ota_verifying` / `restarting`**

```text
OTA VERIFY   W+ M+
Size:OK SHA:...
Image:VALID
Reboot in:03s
```

Urutan baris 2/3: `Size:CHECK`, `SHA:CHECK`, `Image:CHECK`, lalu hasil. Saat restarting, baris 1 menjadi `RESTARTING` dan valve tetap closed.

**O. Pressure warning dan overpressure trip**

Saat `warning_mbar <= P < trip_mbar`, layout proses utama diganti oleh warning berikut tanpa menghentikan measurement:

```text
PRESS WARN   W+ M+
P:1110 Trip:1150
Valve:O Continue
Warn:1100 ABS mbar
```

- `Valve:O` berarti valve masih open karena baru warning. Angka current/warning/trip berasal dari snapshot config yang sama dengan `ControlTask`.
- Warning tidak boleh dibuat setiap sample. Tampilan bertahan selama warning aktif dan clear setelah pressure `<= clear_mbar` kontinu sesuai clear duration.

Saat trip, `ControlTask` menutup valve lebih dahulu lalu renderer menampilkan:

```text
OVERPRESS   W+ M+
P:1156 Trip:1150
Valve:C  LATCHED
RESET AFTER P<=1050
```

- `Valve:C` wajib berasal dari commanded safe state setelah `close()`, bukan asumsi UI.
- Layout ini mempunyai priority tertinggi, mengalahkan OTA/network/measurement. Carousel 2 detik boleh mengganti baris 4 dengan `CHECK REGULATOR`, `CLEAR:10s`, uptime trip, dan short alarm ID; baris 1–3 tidak boleh menyembunyikan pressure dan valve.
- Setelah pressure aman, layar tetap menunjukkan `LATCHED` sampai `fault.reset` berhasil. Firmware tidak boleh menampilkan `IDLE` hanya karena angka pressure sudah turun.

**P. `error` atau critical alarm selain layout pressure khusus**

```text
ERROR        W+ M+
SENSOR FRAME TIMEOUT
Valve:C Latched:YES
Code page 1/3
```

- Baris 1 selalu mempertahankan indikator koneksi.
- Baris 2/3 menampilkan error berpriority tertinggi.
- Jika pesan panjang atau alarm lebih dari satu, gunakan carousel 2 detik: short code, pesan ringkas, occurred time/uptime, dan instruksi `CHECK DASHBOARD`.
- Valve state harus selalu terlihat. Jika software membaca output bukan closed, tampilkan `VALVE:!UNSAFE!` dan buzzer critical.
- Setelah `fault.reset` berhasil dan penyebab benar-benar hilang, kembali ke layout state aktual.

#### 22.2.4 Carousel umum baris 4

Ketika state tidak membutuhkan baris 4 khusus, urutan page berikut berulang setiap 2 detik:

| Page | Template | Sumber data |
|---:|---|---|
| 1 | `IP:192.168.1.70` | Local IP; `IP:--` jika offline. |
| 2 | `Up:01d 02:03:04` | Monotonic uptime. |
| 3 | `Count:000123` | Total completed measurement dari persistent counter. |
| 4 | `RSSI:-58 P:PRIMARY` | RSSI dan Wi-Fi slot aktif. |
| 5 | `FW:1.0.0 CFG:0008` | Firmware/config revision. |
| 6 | `Heap:086 Min:061KB` | Current/minimum free heap. |
| 7 | `MAC:a1b2c3d4e5f6` | Hardware ID. |
| 8 | `Outbox:03 Alarm:01` | Pesan tertunda dan alarm aktif. |

Carousel hanya mengganti page jika state dan error priority tidak berubah. Saat state berubah, page index kembali ke 1 agar informasi utama langsung terbaca.

---

## 23. OTA firmware melalui MQTT + HTTPS

### 23.1 Prinsip

- MQTT hanya membawa metadata dan trigger.
- BIN tidak pernah dikirim sebagai MQTT payload/base64.
- Device hanya menerima HTTPS URL dengan TLS server verification menggunakan root CA/certificate bundle.
- Device membandingkan size, version policy, dan SHA-256 sebelum boot partition diaktifkan.
- Flash partition wajib mempunyai `otadata`, `ota_0`, dan `ota_1`.
- OTA hanya dari `idle`, solenoid closed, supply stabil, dan tidak ada stream/calibration.
- Karena modul hanya mempunyai SRAM 520 KB tanpa PSRAM, OTA wajib mengunduh data secara *streaming/chunked* langsung ke partisi tidak aktif. Firmware dilarang menampung seluruh file BIN di SRAM.

### 23.2 Flow end-to-end

1. Authorized dashboard user upload BIN + manifest.
2. API memvalidasi extension, MIME/octet-stream, ukuran, SHA-256, keunikan project+version+environment+sha256, dan menyimpan private.
3. User memilih device yang berada dalam owner scope.
4. API membuat deployment dan signed HTTPS download URL berumur cukup untuk download.
5. Worker publish `firmware.update`.
6. Sebelum acceptance, firmware memeriksa admission awal: state `idle`, tidak ada operasi aktif, valve closed, URL HTTPS, version policy, ukuran BIN tidak melebihi slot 1.900.544 byte, free heap minimal 80 KB, largest free block minimal 32 KB, serta reserve outbox. Jika salah satu gagal, command tidak dimulai dan terminalnya `rejected`; boot partition tidak berubah.
7. Jika admission lolos, firmware membuat active-operation/pending record, mengirim response `accepted`, menegaskan valve closed, dan masuk `ota_precheck`. Signed URL/token hanya berada pada memory bounded yang diperlukan untuk download dan tidak boleh masuk log atau outbox permanen. Revalidasi lokal yang gagal setelah `accepted` wajib menghasilkan `failed`, bukan `rejected`.
8. OtaTask mengunduh data secara chunked langsung ke inactive slot sambil memberi kesempatan task lain berjalan; SensorTask tetap melakukan parsing UART.
9. Progress dipublish maksimal setiap kenaikan 5% atau setiap 5 detik, mana yang lebih dahulu. Kegagalan publish progress tidak membatalkan download.
10. Firmware memverifikasi byte count, SHA-256, image header, target chip, project, dan kebijakan version.
11. Setelah seluruh verifikasi lulus, firmware menetapkan next boot partition, lalu secara atomic memperbarui pending record menjadi phase `boot_pending` dengan command ID, from/target version, target partition, dan verified SHA. Hanya setelah readback record serta next partition benar, firmware membuat event downloaded dan reboot.
12. Firmware baru menjalankan local self-test: config valid, ControlTask hidup, solenoid closed, watchdog normal, task/queue berhasil dibuat, dan heap memenuhi ambang minimum.
13. Firmware menandai app valid untuk membatalkan rollback. Sensor atau network boleh sedang unavailable; kerusakan periferal tidak boleh menyebabkan boot loop rollback.
14. Setelah MQTT tersedia, firmware mengirim terminal response `firmware.update/completed` dari outbox. Event `firmware.update.completed` tidak dibuat karena akan menduplikasi response terminal.
15. Jika app baru crash sebelum ditandai valid dan rollback ESP-IDF aktif, bootloader kembali ke image sebelumnya; firmware lama mengirim failed dengan `rollback=true`.

### 23.3 Error minimum

`OTA_DEVICE_BUSY`, `OTA_INSUFFICIENT_MEMORY`, `OTA_URL_NOT_HTTPS`, `OTA_TLS_VERIFY_FAILED`, `OTA_HTTP_STATUS`, `OTA_SIZE_MISMATCH`, `OTA_PARTITION_TOO_SMALL`, `OTA_WRITE_FAILED`, `OTA_SHA256_MISMATCH`, `OTA_IMAGE_INVALID`, `OTA_VERSION_DOWNGRADE_DENIED`, `OTA_BOOT_VALIDATION_FAILED`, `OTA_ROLLED_BACK`.

URL signed/token tidak boleh muncul di response, event, serial log production, database raw log, atau error tracker.

### 23.4 Partition table untuk flash 4 MiB

File `partitions_ota.csv`:

```csv
# Name,     Type, SubType, Offset,   Size,     Flags
nvs,        data, nvs,     0x9000,   0x5000,
otadata,    data, ota,     0xE000,   0x2000,
app0,       app,  ota_0,   0x10000,  0x1D0000,
app1,       app,  ota_1,   0x1E0000, 0x1D0000,
littlefs,   data, spiffs,  0x3B0000, 0x40000,
coredump,   data, coredump,0x3F0000, 0x10000,
```

Kedua app slot masing-masing berukuran `0x1D0000` atau **1.900.544 byte**, `littlefs` berukuran `0x40000` atau **262.144 byte**, dan alamat terakhir `coredump` tepat berakhir pada `0x400000` atau **4.194.304 byte**. Tidak ada partisi yang saling tumpang tindih.

Ukuran 256 KB untuk LittleFS dipilih agar outbox pending 96 KiB, terminal replay journal 36 KiB, metadata, serta file sementara masih mempunyai ruang untuk overhead filesystem dan proses garbage collection. Firmware BIN:

- wajib ditolak oleh post-build script dan CI jika ukurannya lebih dari 1.900.544 byte;
- menghasilkan warning jika melebihi 90% slot, yaitu 1.710.489 byte;
- tidak boleh mengurangi ukuran slot OTA secara sepihak karena kedua slot harus tetap sama besar untuk rollback;
- wajib diuji memakai board flash 4 MB. Ukuran flash dan partition table ini merupakan keputusan final V2.4, bukan nilai TBD.

### 23.5 `platformio.ini`

```ini
[platformio]
default_envs = nitropurity_esp32

[env:nitropurity_esp32]
platform = espressif32
board = esp32dev
framework = arduino
monitor_speed = 115200
board_upload.flash_size = 4MB
board_build.partitions = partitions_ota.csv
board_build.filesystem = littlefs
extra_scripts = post:post_extra_script.py
build_flags =
    -Wall
    -Wextra
    -D ENABLE_LCD_SUPPORT=1
lib_deps =
    256dpi/MQTT@2.5.3
    bblanchon/ArduinoJson@7.4.3
```

Konfigurasi di atas adalah baseline implementasi pertama untuk Role Project V2.4. Tidak ada dependency library RTC eksternal karena pewaktuan memakai clock internal ESP32 dan NTP. Library MQTT dipilih karena menyediakan QoS, LWT, clean-session option, advanced callback, dan buffer size yang dapat diatur. Konstruktor read buffer wajib dikonfigurasi ≥4097 byte. Platform ESP32 juga harus dipin ke exact version setelah build/HIL pertama lulus; update dependency hanya melalui pull request dengan regression test.

Header version tunggal `include/app_version.h`:

```cpp
#pragma once
#define FIRMWARE_VERSION "1.0.0"
#define FIRMWARE_PROJECT "nitropurity"
```

### 23.6 `post_extra_script.py`

Script berikut wajib berada sejajar dengan `platformio.ini`. Perbaikan dari contoh lama: source BIN diambil dari callback sehingga tidak hardcode nama environment; script juga membuat SHA-256 dan manifest OTA. Folder `artifacts/firmware`, bukan `data/`, dipilih agar BIN tidak ikut masuk image LittleFS ketika `buildfs` dijalankan.

```python
from os import makedirs
from os.path import exists, getsize, join
import hashlib
import json
import re
import shutil

Import("env")

PROJECT_DIR = env["PROJECT_DIR"]
ARTIFACT_DIR = join(PROJECT_DIR, "artifacts", "firmware")
VERSION_HEADER = join(PROJECT_DIR, "include", "app_version.h")
FLASH_SIZE_BYTES = 0x400000
OTA_SLOT_SIZE_BYTES = 0x1D0000
OTA_SLOT_WARNING_BYTES = int(OTA_SLOT_SIZE_BYTES * 0.90)


def get_firmware_version():
    if not exists(VERSION_HEADER):
        raise RuntimeError(f"Version header tidak ditemukan: {VERSION_HEADER}")

    with open(VERSION_HEADER, "r", encoding="utf-8") as file:
        for line in file:
            match = re.search(r'^\s*#define\s+FIRMWARE_VERSION\s+"([^"]+)"', line)
            if match:
                version = match.group(1).strip()
                if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?", version):
                    raise RuntimeError(f"Format FIRMWARE_VERSION tidak valid: {version}")
                return version

    raise RuntimeError("FIRMWARE_VERSION tidak ditemukan pada app_version.h")


def sha256_file(path):
    digest = hashlib.sha256()
    with open(path, "rb") as file:
        for chunk in iter(lambda: file.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def copy_firmware_bin(source, target, build_env):
    source_bin = source[0].get_abspath()
    firmware_version = get_firmware_version()
    pio_environment = build_env["PIOENV"]
    artifact_name = f"nitropurity_esp_{firmware_version}_{pio_environment}.bin"
    destination_bin = join(ARTIFACT_DIR, artifact_name)

    print("\n" + "=" * 80)
    print("Post Build: Nitrogen Purity Firmware Artifact")
    print("=" * 80)
    print(f"Source : {source_bin}")

    if not exists(source_bin):
        raise RuntimeError(f"Source firmware tidak ditemukan: {source_bin}")

    size_bytes = getsize(source_bin)
    if size_bytes > OTA_SLOT_SIZE_BYTES:
        raise RuntimeError(
            f"Firmware {size_bytes} byte melebihi OTA slot "
            f"{OTA_SLOT_SIZE_BYTES} byte"
        )

    if size_bytes > OTA_SLOT_WARNING_BYTES:
        print(
            f"WARNING: Firmware memakai {size_bytes}/{OTA_SLOT_SIZE_BYTES} byte "
            "(lebih dari 90% OTA slot)"
        )

    makedirs(ARTIFACT_DIR, exist_ok=True)
    shutil.copy2(source_bin, destination_bin)

    digest = sha256_file(destination_bin)
    sha_file = destination_bin + ".sha256"
    manifest_file = destination_bin + ".json"

    with open(sha_file, "w", encoding="utf-8", newline="\n") as file:
        file.write(f"{digest}  {artifact_name}\n")

    manifest = {
        "project": "nitropurity",
        "environment": pio_environment,
        "version": firmware_version,
        "filename": artifact_name,
        "size_bytes": size_bytes,
        "flash_size_bytes": FLASH_SIZE_BYTES,
        "ota_slot_size_bytes": OTA_SLOT_SIZE_BYTES,
        "sha256": digest,
    }
    with open(manifest_file, "w", encoding="utf-8", newline="\n") as file:
        json.dump(manifest, file, indent=2, sort_keys=True)
        file.write("\n")

    print(f"BIN     : {destination_bin}")
    print(f"Size    : {size_bytes} bytes")
    print(f"SHA-256 : {digest}")
    print(f"Manifest: {manifest_file}")
    print("=" * 80 + "\n")


env.AddPostAction("$BUILD_DIR/${PROGNAME}.bin", copy_firmware_bin)
```

### 23.7 Dashboard CRUD BIN

Dashboard menyediakan list, detail, upload, edit release notes/status, archive/delete aman, download authorized, dan deploy. Delete hanya boleh untuk file `draft` yang belum memiliki deployment; record/file yang pernah dideploy di-archive agar audit tidak hilang.

Keputusan produk 10 November 2026: lingkungan rilis firmware hanya `staging` dan `production`, sebagai metadata administrasi tanpa pembatas perangkat tujuan. Satu dashboard digunakan untuk perangkat percobaan maupun operasional; tidak diwajibkan kategori lingkungan pada pendaftaran perangkat. Status `released`, permission deploy, scope perangkat, dan admission keselamatan tetap wajib. Pengaturan preset role/akun ditunda ke pekerjaan menu akun; tidak diubah melalui revisi OTA ini.

Promosi hanya dari `staging/released` ke `production/released`, tanpa mengubah ID, versi, BIN, checksum, atau storage path. Catatan promosi wajib; actor, waktu, nilai sebelum/sesudah disimpan atomik dengan perubahan. Jika record lain dengan kombinasi project+version+production+sha256 yang sama sudah ada, promosi ditolak dengan konflik; tidak melakukan merge atau menghapus record. Aturan keunikan upload tetap project+version+environment+sha256, bukan version saja.

Arsip dapat dipulihkan ke `draft` dengan alasan wajib, kemudian dirilis kembali. Riwayat deployment tetap dipertahankan; draft hasil pemulihan yang pernah dipakai tetap tidak dapat dihapus. Arsip/delete ditolak selama command terkait queued/published/accepted atau terminal_timeout belum terselesaikan. Deployment baru menyimpan `release_environment` saat permintaan dibuat. Nilai historis yang tidak tercatat tetap null, tidak diisi dari lingkungan firmware saat ini.

---

## 24. Backend/full-stack: tool dan codebase

### 24.1 Stack rekomendasi V1

| Kebutuhan | Tool | Alasan |
|---|---|---|
| Language/backend | PHP versi stable yang didukung + Laravel stable | Dokumentasi besar, migration/queue/scheduler/auth terintegrasi, sesuai solo developer/V1. |
| Dashboard | Blade + Livewire + Alpine.js + Tailwind CSS | Satu codebase dan tidak memerlukan SPA API client terpisah. |
| Dependency PHP | Composer + `composer.lock` | Reproducible build. |
| Asset frontend | Node.js LTS + npm + Vite + lockfile | Build CSS/JS. |
| Database | MySQL 8.x | Relational data owner/outlet/device/audit. |
| Queue/cache/lock | Redis | Job publish MQTT, unique job, rate limit, realtime coordination. |
| MQTT | Broker existing WVM/Nitromax Bridge | Infrastruktur yang sudah dikenal; buat ACL namespace Nitrogen Purity. |
| MQTT client PHP | Library yang terbukti mendukung TLS, QoS 1, wildcard subscribe, reconnect | Harus dibungkus interface `MqttTransport`; jangan menyebarkan call library ke domain. |
| Realtime | Laravel Reverb/WebSocket atau SSE | Browser menerima projection update tanpa MQTT credential. |
| Web server | Nginx + PHP-FPM | Production HTTP. |
| Process manager | Supervisor atau systemd | Menjaga worker/scheduler/realtime hidup. |
| Local development | Docker Compose | MySQL, Redis, dan test broker konsisten. |
| API contract | OpenAPI 3.1 | Dokumentasi dan testing HTTP. |
| MQTT contract | JSON Schema + fixtures | Kontrak firmware/backend dapat diuji otomatis. |

Versi dependency harus dipilih dari release stable yang didukung saat implementasi, kemudian dipin dengan lockfile. Jangan menulis `latest` di production deployment.

### 24.2 Yang berada dalam codebase Laravel yang sama

- HTTP API controllers/requests/resources.
- Dashboard routes/pages/components.
- Domain model dan service.
- MQTT publisher job dan subscriber command.
- Scheduler.
- Realtime events.
- Database migration/seeder/factory.
- Authorization policies.
- File firmware service.
- Test unit/feature/integration.

Yang tetap service di luar source Laravel: MQTT broker, MySQL server, Redis server, Nginx, object storage, dan OS process manager.

### 24.3 Modul domain

| Modul | Isi |
|---|---|
| Identity | User, password reset, session/token. |
| Tenancy | Owner scope dan policy. |
| Fleet | Device, outlet, assignment, projection state. |
| Messaging | Command, response, event, MQTT transport/schema. |
| Measurement | Result, sample, quality, POS endpoint. |
| Configuration | General config, Wi-Fi secrets, audit. |
| Calibration | Auto/manual history. |
| Firmware | BIN, manifest, deployment, signed download. |
| Scheduling | Schedule dan schedule run. |
| Monitoring | Alarm, log, metrics, health. |

### 24.4 Rule arsitektur backend

- Controller hanya validasi HTTP/authorization dan memanggil application service.
- MQTT subscriber tidak memanggil controller; ia memanggil handler domain yang sama.
- Publish command harus melalui `CreateDeviceCommandService` + queued job.
- SQL query tenant wajib melalui policy/query scope owner.
- Dashboard tidak membaca tabel raw MQTT secara langsung.
- Side effect (publish/realtime) dilakukan setelah transaction database commit.
- Gunakan idempotency key untuk endpoint yang memulai aksi.

---

## 25. Database MySQL

### 25.1 Penjelasan untuk pemula

MySQL menyimpan data pada tabel. Laravel Model digunakan untuk membaca/menulis record, Migration adalah kode untuk membuat/mengubah tabel, Seeder membuat data awal, dan Factory membuat data test. Developer tidak perlu menulis semua SQL manual, tetapi tetap harus memahami foreign key, unique index, transaction, dan backup.

Semua datetime disimpan UTC. Semua password user di-hash dengan algoritma framework; password user tidak pernah dapat dibaca kembali. Ini berbeda dengan password Wi-Fi yang berdasarkan keputusan proyek harus dapat ditampilkan dan karena itu disimpan encrypted/reversible, bukan hashed.

### 25.2 Tabel identitas dan tenancy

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

### 25.3 Tabel device dan operasi

| Tabel | Kolom penting | Constraint/index | Fungsi |
|---|---|---|---|
| `devices` | `id uuid`, `hardware_id char(12)`, name, current_owner_id, current_outlet_id, status, firmware_version | unique hardware_id; owner/outlet indexes | Hardware dan assignment aktif. |
| `device_assignments` | device_id, owner_id, outlet_id, assigned_at, unassigned_at, assigned_by | device+unassigned index | Histori pemasangan. Hanya satu record aktif per device, ditegakkan transaction/service. |
| `device_state_projections` | device_id, boot_id, connection_seq, last_event_sequence, online_status, last_seen_at, fsm, solenoid, sensor JSON, active_wifi_slot, RSSI, config_revision | unique device_id | Snapshot cepat dashboard. `connection_seq` mencegah LWT lama menimpa koneksi baru. |
| `device_commands` | `message_id uuid`, device_id, name, canonical payload JSON/hash, status, issued_at, expires_at, published/accepted/terminal timestamps, actor, error | unique message_id; device/status/time | Lifecycle command. Status pasca-accepted tidak pernah menjadi `expired`; `terminal_timeout` dapat direkonsiliasi terminal terlambat. |
| `device_messages` | id, device_id, message_id, topic_kind, `message_stage`, name, status nullable, payload JSON redacted, `payload_hash`, occurred_at, received_at, boot_id, sequence nullable, connection_seq nullable | unique `(device_id,topic_kind,message_id,message_stage)`; retention index | Raw response/event. Stage adalah `accepted`, `terminal`, atau `event`; hash berbeda pada key sama adalah protocol conflict. |
| `device_alarms` | alarm_id, device_id, code, severity, message, details JSON, raised/cleared, latched | unique device+alarm_id | Alarm aktif/histori; overpressure menyimpan observed pressure, threshold, dan commanded valve state. |

### 25.4 Measurement dan calibration

| Tabel | Kolom penting | Tipe/constraint |
|---|---|---|
| `measurements` | `id uuid` yang sama dengan originating command `message_id`, device_id, owner_id, outlet_id, status, trigger, started/completed, raw O2, factor, calibrated O2, other gas, calculated N2, ppO2, pressure, temp, stability metrics, count, quality nullable, firmware, config revision, terminal error, pressure-trip snapshot JSON | `id` juga FK/unique ke command pemulai. Gunakan `DECIMAL(10,6)` dan index outlet+completed, device+completed, status/quality. Hanya completed stable menjadi hasil POS; failed menyimpan diagnosis tanpa purity result sah. |
| `measurement_samples` | measurement_id, sample_index, occurred_at, raw/calibrated O2, ppO2, pressure, temp, stable flag | Opsional/retensi pendek; unique measurement+index. Hanya simpan jika bisnis membutuhkan. |
| `calibrations` | `id uuid` yang sama dengan calibration command `message_id`, device_id, method, target, raw_reference, stability JSON, previous/new factor, reason, actor, occurred/received, firmware | Primary/unique ID sekaligus referensi command; index device+occurred. |

### 25.5 Config, Wi-Fi, schedule, dan OTA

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

### 25.6 Owner scope yang tidak boleh bocor

1. Superadmin global boleh semua owner.
2. User biasa harus mempunyai `user_owner_scopes` untuk owner target.
3. Jika `user_device_scopes` terisi, akses dipersempit lagi ke device terdaftar.
4. Authorization dijalankan pada setiap API read/write, export, realtime channel, signed URL, dan command.
5. Frontend menu hiding bukan security control.
6. MQTT worker mengambil owner dari assignment database, bukan dari payload device.
7. Measurement menyimpan snapshot owner/outlet saat kejadian.
8. Scope POS berasal dari `api_client_outlet_scopes`, bukan dari outlet ID yang dipercaya begitu saja dari URL.

### 25.7 Migration dan backup

- Tidak boleh membuat tabel manual hanya melalui phpMyAdmin.
- Setiap perubahan schema mempunyai migration up/down yang aman.
- Production backup MySQL harian, retensi minimal sesuai policy bisnis, dan restore drill terjadwal.
- Firmware storage juga dibackup; database backup tanpa BIN tidak cukup.
- Migration production dijalankan satu kali oleh deployment job dengan backup dan health check.

---

## 26. HTTP API

Prefix HTTP API: `/api/v1`. Semua path di tabel Bab 26 ditulis **relatif terhadap prefix tersebut** agar tabel ringkas. Contoh: baris `GET /devices` berarti URL final `GET /api/v1/devices`. Angka `v1` di sini adalah versi kontrak HTTP API dan tidak berhubungan dengan versi dokumen V2.4, versi firmware, atau topik MQTT yang tidak memiliki segmen versi. Semua response JSON konsisten dan memakai request ID server. Endpoint aksi device mengembalikan command resource.

### 26.1 Auth, owner, user, dan role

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

### 26.2 Device, measurement, config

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

### 26.3 Firmware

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

### 26.4 Schedule dan POS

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

### 26.5 HTTP behavior

- `202` untuk command dibuat; body berisi message ID/status URL.
- `200/201` untuk CRUD synchronous.
- `401` belum login, `403` permission/owner, `404` resource di luar scope juga boleh disamarkan, `409` conflict/revision/device busy, `422` validation, `429` rate limit.
- Header `Idempotency-Key` wajib untuk command creation; duplicate key+same body mengembalikan command lama, body berbeda menghasilkan 409.
- OpenAPI dan examples harus cocok dengan implementation test.

---

## 27. MQTT Worker

### 27.1 Subscriber

1. Connect broker memakai TLS/credential service, stable client ID khusus environment, dan persistent MQTT session (`cleanSession=false` pada MQTT 3.1.1). Hanya satu subscriber V1 boleh memakai client ID tersebut pada satu waktu.
2. Subscribe wildcard response/event QoS 1 dan pastikan broker mengaktifkan persistence/queue untuk session worker. Dengan demikian terminal QoS 1 yang sudah di-ACK broker tetap tersedia ketika worker restart singkat; ukuran/retensi queue broker wajib dimonitor dan diuji.
3. Pecah topic berdasarkan `/` dan wajib memperoleh tepat tiga segment: `namespace`, `hardware_id`, dan `kind`. Format final adalah `nitropurity/{hardware_id}/{kind}`; **tidak ada segment version**.
4. Validasi `namespace` sama persis `nitropurity`, `hardware_id` cocok regex `^[0-9a-f]{12}$`, dan `kind` untuk subscriber worker hanya `response` atau `event`. Empty segment, uppercase hardware ID, extra segment, leading/trailing slash, `command`, atau kind lain ditolak dan dicatat sebagai protocol violation tanpa memproses payload.
5. Cari device berdasarkan exact hardware ID.
6. Validasi payload ≤4096, JSON, dan envelope. Response dengan `name` di luar command catalog ditolak/quarantine. Event dengan envelope valid tetapi `name` belum dikenal disimpan raw sebagai unknown event tanpa projection/side effect; event yang dikenal wajib lolos schema `data` spesifik.
7. Sanitize secret dan URL sebelum log.
8. Derive `message_stage` dari payload: response accepted=`accepted`, response terminal=`terminal`, event=`event`; hitung canonical payload hash.
9. Insert `device_messages` memakai unique key Bab 25. Duplicate dengan hash sama dianggap sukses tanpa side effect kedua; hash/name/status berbeda dicatat sebagai protocol conflict dan tidak diterapkan.
10. Untuk event, validasi `boot_id`, `sequence`, dan `connection_seq`. LWT stale tidak boleh menimpa projection koneksi yang lebih baru; event boot lama disimpan/ditangani historis sesuai jenisnya tetapi dilarang menimpa live FSM/connectivity/sensor projection boot aktif.
11. Jalankan handler dalam transaction. Terminal response pertama menang; terminal kedua tidak mengubah domain record.
12. Commit lalu broadcast realtime.

Wildcard subscription final adalah `nitropurity/+/response` dan `nitropurity/+/event`. Parser wajib mempunyai unit test untuk topic valid, uppercase ID, ID kurang/lebih 12 karakter, suffix salah, empty segment, extra segment, serta trailing slash.

Unknown hardware ID disimpan pada quarantine log/metric, tidak otomatis membuat device production. Provisioning device harus aksi superadmin.

### 27.2 Publisher

- API hanya membuat `device_commands` dan queued job.
- Job mengambil distributed lock `publish-command:{message_id}`.
- Pastikan device owner scope sudah divalidasi dan command belum expired/terminal.
- Serialize schema exact satu kali dengan deterministic encoder, simpan exact MQTT payload/hash pada command, dan gunakan byte yang sama pada seluruh retry; payload maksimum 4096, QoS 1, retained false.
- Update `published_at/status` sesudah transport ack.
- Network failure memakai bounded exponential retry dengan ID sama sampai expiry.
- Tidak membuat ID baru pada retry.

### 27.3 Handler mapping

| Pesan | Side effect utama |
|---|---|
| Response | Update command lifecycle berdasarkan `message_stage`; handler `name` menyimpan hasil domain. |
| `device.connection` | Projection online/offline berdasarkan `(boot_id,connection_seq)`; online dapat enqueue snapshot handshake sekali per boot. |
| `fsm.changed` | Projection FSM. |
| Response terminal `measurement.start` | Upsert measurement memakai operation ID=command message ID; update last measurement hanya jika completed stable. |
| `measurement.sample`/`sensor.stream.sample` | Realtime broadcast; DB optional/retensi pendek. |
| Response terminal config/Wi-Fi/calibration | Update mirror/audit tanpa memasukkan secret ke generic log. |
| Alarm | Upsert/clear alarm dan notification. |
| OTA progress event / terminal response | Progress event memperbarui persentase; terminal response menentukan hasil deployment/version. |

### 27.4 Scaling

Untuk ratusan device, satu subscriber process dengan stable persistent-session client ID cukup pada V1 bila throughput rendah. Jalankan process manager auto-restart; instance pengganti harus mengambil alih client ID yang sama, bukan berjalan bersamaan. Jika scale-out, gunakan shared subscription broker bila didukung atau satu consumer yang mendistribusikan job internal; desain ulang client/session ID dan queue durability secara eksplisit. Jangan menjalankan beberapa wildcard consumer identik tanpa strategi karena setiap instance dapat menerima pesan sama atau saling memutus koneksi. Database unique constraint tetap lapisan deduplikasi terakhir.

### 27.5 Health/metrics

- broker connected, reconnect count, last message time;
- message count per name/QoS;
- invalid/quarantine/duplicate count;
- command latency created->published->accepted->terminal;
- out-of-order/gap `sequence` per `boot_id` serta stale `connection_seq`;
- queue depth/failures;
- device online count;
- measurement failure rate;
- OTA success/failure/rollback.

---

## 28. Dashboard, RBAC, dan owner scope

### 28.1 Role preset dan role custom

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

### 28.2 POS API service client

POS Nitromax direpresentasikan sebagai record `api_clients`, bukan `users`. Satu service client mempunyai raw bearer token, permission minimal, dan satu atau beberapa outlet scope.

Aturan lifecycle:

1. `superadmin` atau user yang mempunyai `api_clients.manage` membuat client, memberi nama yang dapat diaudit, memilih expiry, lalu memilih owner/outlet yang boleh diakses.
2. Server membuat 32 random byte dari cryptographically secure random generator lalu mengodekannya base64url dengan prefix `np_pos_`. Contoh bentuk: `np_pos_{43-karakter-base64url}`. Raw token ditampilkan **satu kali**. Database menyimpan `token_prefix` untuk identifikasi UI dan `token_hash = SHA-256(raw_token)` sebagai 64 hexadecimal; lookup dan comparison tidak boleh mencatat raw token. Token lama tidak dapat dibaca kembali.
3. Raw token dipasang pada konfigurasi POS dan dikirim melalui header `Authorization: Bearer ...` ke route final Bab 26.4.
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

### 28.3 Permission minimum

`owners.manage`, `outlets.manage`, `users.manage_global`, `users.manage_owner`, `roles.manage`, `api_clients.manage`, `pos.measurements.read`, `devices.view`, `devices.view_live`, `devices.control`, `devices.assign`, `devices.restart`, `devices.stream`, `measurements.view`, `measurements.start`, `measurements.cancel`, `measurements.export`, `config.view`, `config.update`, `safety.configure`, `wifi.view_secret`, `wifi.update`, `calibration.auto`, `calibration.manual`, `faults.reset`, `firmware.view`, `firmware.manage`, `firmware.download`, `firmware.deploy`, `schedules.view`, `schedules.manage`, `alarms.view`, `audit.view`.

Permission action diperiksa backend. `menu_key` hanya membantu UI menyembunyikan menu yang tidak relevan. `pos.measurements.read` diberikan kepada service client POS, bukan otomatis kepada role user dashboard. `safety.configure` diperlukan selain `config.update` untuk mengubah `pressure.*`.

### 28.4 Menu/page

1. Overview owner/fleet.
2. Owners (global).
3. Outlets.
4. Devices/list/detail.
5. Live state/sensor/stream.
6. Measurements/history/export.
7. Schedules.
8. General config.
9. Wi-Fi profiles + reveal password.
10. Calibration.
11. Alarms/fault reset.
12. Firmware library.
13. OTA deployments.
14. Users/roles/permissions.
15. POS API clients: create, scope outlet, rotate, revoke, expiry, dan last-used.
16. Audit/system health.

### 28.5 Device detail behavior

- Halaman membuka projection database, bukan langsung meminta device.
- Tombol Refresh Live mengirim `device.snapshot.read`.
- Tombol Read Sensor mengirim one-shot `sensor.read`.
- Stream meminta interval/duration/max samples dan menampilkan countdown; maksimum 10 menit.
- FSM/status berubah melalui realtime event.
- Online badge berasal dari retained connection projection dan `last_received_at`.
- Tombol action disabled bila permission/state tidak sesuai, tetapi API tetap memvalidasi.
- Measurement menampilkan accepted/progress/sample/final/failed dengan command ID.
- Measurement `stable` tampil sebagai hasil sah; measurement `failed` hanya tampil pada histori diagnosis dan tidak boleh diberi tampilan seolah-olah hasil purity final.
- Panel safety menampilkan pressure absolute current, warning/trip/clear threshold, pressure alarm latch, clear-window progress, serta commanded valve state. UI wajib menulis unit `mbar absolute`, bukan hanya `mbar`. Nilai/progress aktual diperbarui melalui event yang tersedia atau tombol **Refresh Safety** yang mengirim satu `device.snapshot.read`; dashboard dilarang membuat polling periodik tersembunyi.
- Saat `PRESSURE_OVER_LIMIT`, banner critical tidak hilang hanya karena device offline atau pressure kemudian turun. User berizin boleh menekan reset setelah memeriksa regulator dan melakukan refresh on-demand; API/firmware tetap melakukan validasi final dan mengembalikan `PRESSURE_NOT_SAFE_TO_RESET` bila clear window belum terpenuhi.

### 28.6 OTA UI

- Upload BIN memerlukan version, environment, release notes, dan manifest; server hitung SHA-256 sendiri dan membandingkan manifest.
- Daftar menampilkan size, hash, uploader, status, usage/deployment count.
- Deploy dialog menampilkan current/target version, device owner/outlet, online/FSM, checksum, dan warning downgrade.
- User harus konfirmasi; backend mencatat actor.
- Progress berasal dari deployment projection.
- Jika device offline, jangan publish command tanpa keputusan eksplisit queue; V1 default menolak 409 `DEVICE_OFFLINE`.
- Success hanya setelah post-boot terminal, bukan saat download 100%.

### 28.7 User/password

Superadmin dapat membuat akun, menetapkan password awal, memaksa ganti password, reset, disable, memilih owner scope, device scope, role, dan permission. Password user hanya disimpan hash dan tidak pernah dapat ditampilkan kembali.

---

## 29. Security, server, dan operasional

### 29.1 Minimum security

- HTTPS untuk browser/API/OTA; MQTT TLS bila broker mendukung. Jika broker existing belum TLS, risiko harus dicatat dan network dibatasi VPN/private LAN sambil membuat migration plan.
- Credential MQTT unik per device sangat direkomendasikan. MAC bukan credential.
- Broker ACL topic per hardware ID.
- Laravel secret di environment/secret manager, tidak di Git.
- Wi-Fi password tidak di-log; DB encrypted at rest; endpoint diaudit.
- OTA SHA-256 wajib. Signed firmware/Secure Boot dapat menjadi hardening berikutnya; checksum sendiri tidak membuktikan publisher bila server disusupi.
- Rate limit login, command, stream, secret reveal, dan firmware download.
- CSRF/session protection dashboard; raw POS token dikirim hanya sebagai bearer header, dibuat dari random source kriptografis, ditampilkan sekali, dan database hanya menyimpan hash+prefix.
- POS token wajib memiliki permission minimal, outlet scope, status, optional expiry, rotate/revoke, `last_used_at`, rate limit, dan audit. Raw token dilarang berada di query string, log, database, screenshot audit, atau WebSocket.
- Audit log append-only untuk action sensitif.

### 29.2 Server process

Production minimal:

- Nginx + PHP-FPM web replicas;
- satu atau lebih queue worker;
- satu MQTT consumer terkoordinasi;
- scheduler singleton;
- Redis persisten sesuai kebutuhan queue;
- MySQL dengan backup;
- private firmware storage;
- broker MQTT dengan retained/LWT dan persistent-session queue disimpan durable; batas queue, expiry, disk, dan alarm penuh dikonfigurasi untuk terminal QoS 1;
- process manager dengan auto-restart dan log rotation.

Health endpoints dibedakan:

- `/up`: process web hidup;
- `/health/ready`: DB+Redis tersedia;
- internal worker heartbeat: MQTT connected dan last loop alive.

Jangan membuat readiness web bergantung broker jika API read-only masih dapat berfungsi; action device mengembalikan error yang jelas ketika publisher unavailable.

### 29.3 Environment

Lingkungan pengembangan dan deployment sistem berbeda dari metadata lingkungan rilis firmware. Pengembangan lokal tetap dapat digunakan. Untuk pengelolaan OTA, keputusan produk 10 November 2026 menggunakan satu dashboard dengan dua kategori administratif firmware: staging dan production. Kategori tersebut tidak mengubah broker/credential maupun membatasi perangkat tujuan; tidak ada klasifikasi local/staging/production pada perangkat untuk admission OTA. Pengguna dengan permission firmware.deploy dan scope yang sesuai boleh memilih firmware released dari kedua kategori, dengan pemeriksaan kondisi perangkat dan kebijakan downgrade yang sama. Kategori production bukan bukti otomatis kelulusan pengujian. Pengelolaan identitas, credential, dan keamanan broker tetap berlaku.

`.env.example` backend wajib memuat `POS_MEASUREMENT_FRESHNESS_SECONDS=86400`. `config/nitropurity.php` membaca, mengubah ke integer, dan memvalidasi nilai 60–2.592.000 detik saat boot; nilai invalid harus membuat deployment/readiness gagal, bukan diam-diam menjadi nol. Override production hanya melalui change record dan regression test kontrak stale.

### 29.4 Logging dan privacy

- Structured JSON log: request ID, command ID, device internal ID, hardware ID, message name, status, duration.
- Redact `password`, `url`, `token`, `authorization`, cookie, dan raw Wi-Fi response.
- MQTT raw payload retention dibatasi; password command/response disanitasi sebelum persist generic message table.
- Timezone UI boleh lokal, storage tetap UTC.

---

## 30. Katalog error code

Kode berikut stabil untuk firmware, backend, UI, dan alert. Human message boleh diperbaiki tanpa mengganti kode.

### 30.1 Command/protocol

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
| `INBOUND_BUFFER_EXHAUSTED` | tidak ada response untuk payload yang tidak berhasil disalin; diagnostic lokal dan `alarm.raised` bila outbound tersedia | true | Pool penuh; callback tidak boleh memakai correlation field dari payload parsial. Naikkan counter, bunyikan pattern error, dan laporkan alarm bounded ketika jalur outbound kembali tersedia; cek burst/stack/performance. |

### 30.2 Sensor/measurement

| Code | Efek wajib |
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

### 30.3 Calibration/config/storage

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

### 30.4 Wi-Fi/MQTT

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

### 30.5 OTA/system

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

### 30.6 HTTP/POS integration

| Code | HTTP | Arti/tindakan |
|---|---:|---|
| `API_TOKEN_INVALID_OR_EXPIRED` | 401 | Bearer token tidak ditemukan, disabled, revoked, atau expired. Response tidak membedakan penyebab rinci kepada client. |
| `API_PERMISSION_DENIED` | 403 | Token valid tetapi tidak memiliki permission endpoint. |
| `TOKEN_TRANSPORT_INVALID` | 422 | POS token dikirim melalui query/cookie/body, bukan bearer header; request ditolak dan raw token tidak di-log. |
| `DEVICE_OFFLINE` | 409 | Endpoint pembuat command menolak default ketika projection device offline; user harus menunggu online, bukan membuat command tertunda tanpa batas. |
| `OUTLET_NOT_FOUND` | 404 | Outlet tidak ada atau berada di luar token scope; response sengaja sama agar tenant lain tidak dapat dienumerasi. |
| `MEASUREMENT_NOT_FOUND` | 404 | Belum ada measurement `quality=stable` pada outlet tersebut. |

---

## 31. Struktur repository yang wajib dihasilkan

Untuk V1/solo developer, gunakan monorepo agar contract berubah dalam commit yang sama. Firmware dan backend tetap project/build terpisah.

```text
nitrogen-purity/
├── README.md
├── .editorconfig
├── .gitignore
├── docs/
│   ├── role-project-v2.4.md
│   ├── architecture.md
│   ├── mqtt-contract.md
│   ├── firmware-installation.md
│   ├── backend-installation.md
│   ├── deployment.md
│   ├── repository-management.md
│   ├── operations-runbook.md
│   ├── troubleshooting.md
│   ├── test-plan.md
│   └── release-process.md
├── contracts/
│   ├── mqtt/
│   │   ├── command-envelope.schema.json
│   │   ├── response-envelope.schema.json
│   │   ├── event-envelope.schema.json
│   │   ├── commands/*.schema.json
│   │   ├── responses/*.schema.json
│   │   ├── events/*.schema.json
│   │   └── fixtures/{valid,invalid}/*.json
│   └── http/openapi.yaml
├── firmware/
│   ├── platformio.ini
│   ├── partitions_ota.csv
│   ├── post_extra_script.py
│   ├── include/
│   │   ├── app_version.h
│   │   ├── board_config.h
│   │   ├── build_config.h
│   │   ├── task_config.h
│   │   ├── error_codes.h
│   │   ├── protocol_types.h
│   │   ├── sensor_types.h
│   │   ├── config_types.h
│   │   ├── factory_credentials.example.h
│   │   └── factory_credentials.h        # generated/untracked secret
│   ├── src/
│   │   ├── main.cpp
│   │   ├── app/app_context.{h,cpp}
│   │   ├── tasks/
│   │   │   ├── sensor_task.{h,cpp}
│   │   │   ├── network_task.{h,cpp}
│   │   │   ├── ota_task.{h,cpp}
│   │   │   ├── application_task.{h,cpp}
│   │   │   ├── control_task.{h,cpp}
│   │   │   ├── buzzer_task.{h,cpp}
│   │   │   └── lcd_debug_task.{h,cpp}
│   │   ├── drivers/
│   │   │   ├── luminox_uart.{h,cpp}
│   │   │   ├── solenoid_driver.{h,cpp}
│   │   │   ├── buzzer_driver.{h,cpp}
│   │   │   └── lcd_debug.{h,cpp}
│   │   ├── control/
│   │   │   ├── machine_fsm.{h,cpp}
│   │   │   ├── measurement_engine.{h,cpp}
│   │   │   ├── pressure_safety.{h,cpp}
│   │   │   ├── stability_window.{h,cpp}
│   │   │   └── calibration_engine.{h,cpp}
│   │   ├── network/
│   │   │   ├── wifi_manager.{h,cpp}
│   │   │   ├── mqtt_transport.{h,cpp}
│   │   │   ├── time_sync.{h,cpp}
│   │   │   └── ota_manager.{h,cpp}
│   │   ├── protocol/
│   │   │   ├── command_parser.{h,cpp}
│   │   │   ├── response_builder.{h,cpp}
│   │   │   ├── event_builder.{h,cpp}
│   │   │   ├── schema_validator.{h,cpp}
│   │   │   └── message_id.{h,cpp}
│   │   ├── storage/
│   │   │   ├── config_store.{h,cpp}
│   │   │   ├── wifi_store.{h,cpp}
│   │   │   ├── calibration_store.{h,cpp}
│   │   │   ├── dedup_store.{h,cpp}
│   │   │   └── outbox_store.{h,cpp}
│   │   └── diagnostics/
│   │       ├── health_monitor.{h,cpp}
│   │       ├── structured_log.{h,cpp}
│   │       └── metrics.{h,cpp}
│   ├── test/
│   │   ├── test_luminox_parser/
│   │   ├── test_stability_window/
│   │   ├── test_measurement_fsm/
│   │   ├── test_pressure_safety/
│   │   ├── test_calibration/
│   │   ├── test_protocol/
│   │   ├── test_wifi_manager/
│   │   └── fixtures/
│   └── artifacts/firmware/.gitkeep
├── backend/
│   ├── app/
│   │   ├── Domain/{Identity,Tenancy,Fleet,Messaging,Measurement,Configuration,Safety,Calibration,Firmware,Scheduling,Monitoring}/
│   │   ├── Application/
│   │   ├── Http/{Controllers,Requests,Resources,Middleware}/
│   │   ├── Console/Commands/MqttConsumeCommand.php
│   │   ├── Jobs/
│   │   ├── Events/
│   │   ├── Listeners/
│   │   ├── Policies/
│   │   └── Providers/
│   ├── bootstrap/
│   ├── config/{mqtt.php,nitropurity.php,firmware.php}
│   ├── database/{migrations,seeders,factories}/
│   ├── public/
│   ├── resources/{views,js,css}/
│   ├── routes/{web.php,api.php,channels.php,console.php}
│   ├── storage/app/private/firmware/.gitignore
│   ├── tests/{Unit,Feature,Integration,Contract}/
│   ├── .env.example
│   ├── artisan
│   ├── composer.json
│   ├── composer.lock
│   ├── package.json
│   ├── package-lock.json
│   └── vite.config.js
├── simulator/
│   ├── README.md
│   ├── device-simulator source
│   └── scenarios/
├── infra/
│   ├── docker-compose.yml
│   ├── nginx/
│   ├── supervisor/
│   ├── mysql/
│   └── mqtt-test-broker/
└── .github/workflows/{firmware.yml,backend.yml,contract.yml,security.yml}
```

### 31.1 Aturan generator AI/developer

Jika dokumen ini dipakai sebagai prompt pembangunan:

1. Buat seluruh file/folder yang disebut, bukan hanya contoh arsitektur.
2. Implementasi harus compile/run; dilarang meninggalkan stub kosong, pseudo-code, `TODO` logic wajib, atau method yang selalu return dummy.
3. Gunakan nama topic, key, state, error, formula, permission, dan flow persis dokumen.
4. Buat JSON Schema dan fixture untuk **semua** command, response, event.
5. Backend enum/schema dan firmware enum/parser harus berasal dari kontrak yang sama atau contract test yang mencegah drift.
6. Secret nyata tidak masuk Git; sediakan `.example` dan petunjuk provisioning.
7. Buat README root dengan urutan setup, build, flash, migration, run worker, run test, dan troubleshooting.
8. Buat code comments yang menjelaskan alasan safety/concurrency, bukan mengulang syntax.
9. Gunakan defaults dokumen untuk build pertama. Perubahan hasil uji menjadi config/versioned commit, bukan improvisasi tersembunyi.
10. Gaya kode boleh mengikuti standard tim, tetapi behavior tidak boleh berubah.

---

## 32. Test plan dan acceptance criteria

### 32.1 Contract test

- Semua contoh JSON di dokumen/fixtures lolos parser/schema.
- Setiap command valid mendapat response expected.
- Missing/unknown/wrong-type/out-of-range key ditolak.
- Payload 4096 diterima jika valid; 4097 ditolak.
- Payload oversize, JSON invalid, serta missing/invalid `message_id`/`name` tidak menghasilkan response correlation palsu dan tidak menimbulkan side effect; diagnostic counter bertambah.
- Backend dan firmware memiliki daftar `name` yang identik.
- Tidak terdapat root key `protocol_version`.
- Tidak terdapat root key `ttl_ms` dan tidak terdapat enum/config `accept_estimated` atau `timeout_policy`.
- Setiap fixture `measurement_id`, `stream_id`, dan `calibration_id` sama dengan `message_id` command pemulainya.
- Response `accepted` dan terminal satu command memakai `message_id`/`name` sama; tepat satu terminal diperbolehkan.
- Event schema mewajibkan `sequence` dan `connection_seq`; LWT memakai `sequence=0`, sedangkan event normal memakai sequence mulai 1.
- Daftar event tidak mengandung event terminal duplikat yang dilarang Bab 12.
- Topic parser menolak hardware ID malformed.
- Topic parser worker menerima hanya `nitropurity/{12-hex-lowercase}/response|event` dengan tepat tiga segment dan menolak segment version, `command`, uppercase, empty/extra segment, leading/trailing slash.
- OpenAPI mengandung tepat route POS final `/api/v1/pos/outlets/{outlet}/nitrogen-purity/latest`; tidak ada route per-outlet hasil generate dan tidak ada route POS self tanpa parameter outlet.

### 32.2 Firmware unit test

| Area | Kasus minimum |
|---|---|
| LuminOx parser | valid stream, fragmented bytes, multiple frames, overflow, bad terminator, `E 00`–`E 03`, status nonzero, NaN/range. |
| Stability | constant, noisy, drifting, outlier, window reset, slope sign, timeout wrap-around `uint32_t`. |
| Measurement FSM | success, cancel yang menutup dua lifecycle, sensor lost, timeout selalu failed, repeated measurement immediately, network loss. |
| Pressure safety | boundary 1049/1050/1099/1100/1149/1150/1199/1200 mbar; precheck; warning dedup; trip counter 1–3; invalid/stale during flow; close-before-event; latch across reboot; clear timer reset; manual reset; `millis()` wrap-around. |
| Calibration | formula 20,95/raw, raw not calibrated, 72h not met, ambient range, unstable, manual ignore ambient, NVS failure. |
| Config | range, revision conflict, atomic A/B, CRC corruption, power-loss simulation. |
| Wi-Fi | primary success, primary->backup, backup->factory, all fail/backoff, reconnect during measurement, update commit/rollback/power loss. |
| Protocol | UUID event dari `esp_fill_random`, operation ID=command ID, accepted+terminal ID sama, message-ID conflict, expiry/future/time-invalid, read-only/safe-stop saat time invalid, response replay. |
| Event counter/LWT | sequence naik per event baru, retry tetap, response tidak menaikkan; connection_seq naik sebelum setiap CONNECT; LWT sequence 0; device.booted sekali per physical boot; stale LWT diabaikan backend simulator. |
| Concurrency | Hanya satu active operation; stream hanya idle; measurement live memakai emit_samples; mutating lain ditolak DEVICE_BUSY; read-only tidak mengubah operasi. |
| Cancel/stop | Cancel menutup command cancel completed + originating measurement failed; stop menutup command stop completed + originating stream completed; mismatch/not-active/duplicate. |
| Restart recovery | Measurement/calibration/stream/Wi-Fi verify tidak dilanjutkan; originating command failed `DEVICE_REBOOTED_DURING_OPERATION`; terminal yang sudah ada direplay tanpa diganti; restart hanya completed untuk `restart_armed`+software reset; OTA hanya expected-reboot pada `boot_pending`. |
| NTP/time | initial sync, periodic 1 jam, invalid setelah 24 jam, urgent trigger, one in-flight, 60 detik cooldown, 5 menit guard, current command tidak diproses ulang, operation timeout tidak berubah. |
| Outbox/dedup storage | enqueue/replay/CRC/duplicate ACK dan power loss pada setiap commit step; 32 tombstone NVS ≤4 KiB + exact terminal journal 8 ID/36 KiB; P0/P1; 8-record+36-KiB reserve; tidak ada P2 persisten; drop noncritical; direct QoS1 `OUTBOX_FULL` tidak memakai reserve; safe-stop tetap diterima; missing journal payload tidak mengeksekusi ulang. |
| Buzzer | GPIO26 digital only; exact ON/OFF timing, priority/preemption/debounce; overpressure highest priority; tidak ada LEDC/PWM/`tone()`. |
| Hardware ID | Base MAC sukses, lowercase 12 digit, leading zero tidak hilang, dan failure masuk critical fault. |
| LCD | probe ada/tidak ada, seluruh layout state, truncate 20 karakter, carousel 2 detik, dan tidak ada `String` leak. |
| OTA | URL scheme, size, SHA mismatch, partition, downgrade, phase checkpoint; power loss sebelum `boot_pending` wajib failed/non-resume; expected reboot `boot_pending` completed; rollback record failed. |

### 32.3 Hardware-in-the-loop

1. Boot/power cycle/brownout/watchdog: solenoid tidak pernah terbuka liar.
2. Cabut Wi-Fi/MQTT saat sampling: measurement selesai/timeout lokal dan valve closed.
3. Cabut UART LuminOx saat sampling: valve closed dalam siklus ControlTask setelah fault diterima.
4. Jalankan measurement beberapa kali dengan jeda singkat tanpa menunggu ambient; semua flow boleh dimulai dan hasil tersimpan.
5. Replay dataset LuminOx yang pernah diuji untuk mengunci threshold stability dan default timeout.
6. Simulasikan auto-calibration sesudah idle minimum; periksa factor dan NVS setelah reboot.
7. Wi-Fi failover tiga profil sambil sensor stream internal berjalan; tidak ada reset FSM.
8. OTA success, checksum salah, server putus, power loss pada beberapa progress point, app baru crash, rollback.
9. Production build tanpa LCD tetap berfungsi.
10. Soak test minimal 72 jam: tidak ada heap trend turun, queue leak, watchdog, outbox corruption; stack watermark ≥25%.
11. Ukur GPIO25 saat boot/reset/brownout: tidak boleh ada pulse HIGH yang membuka solenoid; verifikasi GPIO26, UART2 GPIO16/17, dan I2C GPIO21/22 terhadap PCB produksi.
12. Boot tanpa internet memastikan waktu kalender invalid tetapi measurement timeout tetap bekerja; sambungkan internet dan verifikasi NTP mengubah `time_valid` tanpa mengganggu FSM.
13. Pasang dan lepas LCD saat skenario maintenance; ketidakadaan LCD tidak boleh mengubah state, timing sensor, valve, atau koneksi MQTT.
14. Verifikasi rangkaian aktual: GPIO26 -> ULN2003A -> active buzzer 5 V dan GPIO25 -> ULN2003A -> relay 5 V NO -> solenoid 12 VDC NC. Ukur bahwa GPIO LOW/power loss membuat relay lepas dan valve closed; inspeksi COM/flyback/pull-down.
15. Replay UART pressure 1099, 1100, 1149, dan 1150 mbar. Pada 1100 precheck menolak tanpa membuka valve; pada 1150 selama sampling GPIO25 harus LOW pada aksi ControlTask pertama sebelum event/JSON/log.
16. Saat valve open, injeksikan frame malformed, status non-`0000`, pressure out-of-range, dan UART timeout; setiap kasus menutup valve serta menghasilkan `PRESSURE_SENSOR_INVALID_DURING_FLOW`.
17. Simulasikan trip lalu reboot: fault tetap latched. Pressure yang hanya sesaat `<=1050` tidak boleh reset; setelah valid kontinu 10 detik, reset manual berhasil tetapi valve tetap closed.
18. Uji pneumatic aktual hanya pada rig terkendali dengan calibrated reference, fixed restrictor, relief, shield/prosedur keselamatan, dan tetap di bawah rating komponen terlemah. Jangan menggunakan batas 1200 mbar sensor sebagai izin memberi tekanan sebesar itu sebelum manufacturer/rating sistem dikonfirmasi.
19. Putuskan daya/reset pada setiap phase measurement, calibration, stream, dan Wi-Fi verification; setelah boot valve tetap closed, operasi tidak resume, dan terminal recovery memakai originating message ID.
20. Lakukan beberapa MQTT reconnect tanpa reboot; `connection_seq` harus naik setiap attempt sedangkan `boot_id` tetap. Reboot fisik harus mengganti `boot_id`, mereset kedua counter, dan menghasilkan satu `device.booted` saja.
21. Paksa clock invalid/future/expired: mutating ditolak dan urgent NTP sync berjalan non-blocking; ping/snapshot/cancel/stop tetap mengikuti kelasnya; command lama tidak otomatis berjalan setelah sync.

### 32.4 Backend test

- Snapshot: perangkat aktif dan projection online dengan FSM `restarting` tidak ditolak hanya karena state tersebut; permission, scope, input, dan kebijakan offline tetap diperiksa. Uji integrasi terpisah memastikan snapshot dapat diproses jika jalur komunikasi masih tersedia, serta hilangnya respons saat reboot ditangani melalui lifecycle/timeout existing tanpa hasil sukses buatan. Ini kriteria uji, bukan pernyataan bahwa skenario sudah lulus.

- Migration fresh/rollback pada test DB.
- Auth/password/role/permission policy.
- Cross-owner access seluruh endpoint menghasilkan 403/404; termasuk export, realtime, firmware, Wi-Fi secret, POS.
- Superadmin global dan custom permission.
- Idempotency key HTTP.
- Command state transition valid; illegal transition ditolak.
- Insert accepted lalu terminal dengan message ID sama berhasil melalui `message_stage` berbeda; duplicate hash sama tidak menimbulkan side effect; payload/terminal konflik dikarantina dan terminal pertama menang.
- Duplicate/out-of-order MQTT tidak menduplikasi measurement/calibration/alarm.
- LWT dengan boot/connection sequence lama tidak mengubah device baru yang sudah online menjadi offline; delayed FSM/connectivity event dari boot lama juga tidak menimpa live projection boot aktif.
- Handler hanya membuat measurement/calibration/config/OTA result dari terminal response, bukan dari event terminal duplikat.
- Unknown device quarantined.
- Wi-Fi password tidak muncul di log/raw message/broadcast, tetapi tampil pada endpoint user berizin.
- Firmware upload hash/size/version, delete policy, signed URL, deployment lifecycle.
- POS: valid token+outlet, multi-outlet scope, no data, stable, stale `200`, failed-only `404`, disabled/expired/rotated token, missing permission, cross-owner/outlet concealed `404`, bearer query token rejected, dan endpoint tidak membuat MQTT command.
- API client create menunjukkan raw token sekali; database/log hanya berisi prefix+hash; rotate mencabut token lama secara atomic.
- Schedule run unique pada DST/timezone/restart scheduler.

### 32.5 Integration/load/security

- Device simulator minimal 100–500 device dengan connection/event/command response.
- Broker restart, DB restart, Redis restart, dan worker restart; terminal QoS 1 yang di-ACK broker saat worker offline harus diterima setelah persistent session pulih.
- Reconnect storm memverifikasi `connection_seq`, satu `device.booted` per boot, dan retained LWT tidak membalik projection baru.
- Burst event sample tidak memblokir terminal response atau alarm keselamatan.
- API latency dan queue depth dipantau.
- TLS certificate invalid ditolak device.
- Fuzz JSON/UART bounded tanpa crash.
- Secret scanning repository dan dependency vulnerability scan CI.
- End-to-end pressure trip memastikan terminal response `measurement.start/failed` dan event `alarm.raised` idempotent tersimpan, projection latched, dashboard critical, dan hasil gagal tidak dapat dibaca endpoint POS.
- CI membaca `partitions_ota.csv` dan memverifikasi app0/app1 sama-sama 0x1D0000, tidak overlap, serta alamat akhir tidak melewati 0x400000.
- CI menjalankan post-build terhadap BIN di bawah, tepat pada, dan di atas batas slot; hanya dua kasus pertama boleh menghasilkan artifact.

---

## 33. Definition of Done

### 33.1 Firmware selesai jika

- Build PlatformIO sukses dan post script menghasilkan BIN/hash/manifest.
- Task benar-benar pinned sesuai core/priority/stack.
- Tiga Wi-Fi profile/failover transactional berjalan.
- Parser LuminOx non-blocking dan semua test lulus.
- Pressure interlock Bab 16.4 lulus boundary/unit/HIL: precheck, warning, immediate trip default satu sample, invalid/stale fail-safe, close-before-publish, latch NVS, clear window, dan manual reset.
- GPIO26 hanya digital melalui ULN2003A ke active buzzer 5 V; GPIO25 melalui ULN2003A/relay NO ke solenoid NC; tidak ada PWM/LEDC/`tone()` dan seluruh electrical fail-safe Bab 14.4 diverifikasi.
- Measurement stability/timeout/repeated test lulus tanpa recovery state.
- Timeout measurement selalu `failed`; tidak ada code/schema/UI/database path estimated.
- Operation ID sama dengan originating command ID; cancel/stop menutup kedua lifecycle sesuai kontrak.
- Hanya satu mutating/asynchronous operation aktif; separate stream hanya idle dan measurement live memakai `emit_samples`.
- Auto/manual calibration memakai rumus/persistensi benar.
- Tiga topic dan seluruh katalog message terimplementasi.
- Deduplikasi stage, outbox priority/reserve/admission, LWT sequence 0, `sequence`, `connection_seq`, dan satu `device.booted` per boot berjalan.
- Buzzer pattern exact; production tidak bergantung LCD.
- LCD 20×4 menampilkan seluruh state utama, overflow aman, dan carousel berganti setiap 2 detik tanpa memblokir task lain.
- Cold boot tanpa internet mempertahankan `time_valid=false`; periodic/urgent NTP, command time classes, invalidation 24 jam, dan seluruh timeout berbasis `millis()` lulus uji wrap-around.
- Partition table berakhir tepat pada 4 MB, kedua slot OTA sama besar, dan build >1.900.544 byte ditolak.
- OTA success/failure/rollback lulus.
- Safety HIL dan soak test lulus.

### 33.2 Backend selesai jika

- Fresh install dari README menghasilkan API/dashboard/worker/scheduler berjalan.
- Seluruh migration/seeder/test lulus.
- RBAC + owner/device scope lulus cross-tenant test.
- MQTT worker memproses seluruh response/event secara idempotent.
- Database menerima accepted+terminal dengan ID sama melalui message stage, menolak terminal konflik, dan mengabaikan stale LWT berdasarkan boot/connection sequence.
- Dashboard dapat measurement, stream bounded, config, Wi-Fi secret, calibration, alarm, user/role, firmware CRUD/deploy.
- Endpoint POS last measurement sesuai contract.
- POS memakai service client terpisah dari user dashboard, token hash+rotation/revocation, permission minimal, outlet scope database, dan satu route dinamis dengan outlet UUID pada URL.
- MQTT Worker hanya menerima topic response/event tiga segment tanpa version dan seluruh negative parser test lulus.
- Backup/restore, process restart, health, log redaction, dan deployment docs diuji.

### 33.3 Kontrak lintas tim selesai jika

- JSON Schema, examples, firmware, worker, OpenAPI, dan UI memakai nama/tipe yang sama.
- Tidak ada topik tambahan tanpa revisi arsitektur.
- Tidak ada publish aplikasi periodik saat idle.
- Tidak ada event yang menduplikasi terminal response; daftar event persis Bab 12.
- Tidak ada operation ID tambahan di luar originating command `message_id`.
- Tidak ada `ttl_ms`, `accept_estimated`, atau eksekusi mutating ketika `time_valid=false`.
- Setiap command async yang accepted mempunyai tepat satu terminal, termasuk setelah cancel/stop/restart recovery.
- Tidak ada penggunaan outlet name sebagai routing MQTT.
- Tidak ada password/token pada log.
- Semua field/config/error/event/UI/test overpressure memakai `pressure_mbar` absolute dari LuminOx, bukan ppO2 atau gauge regulator.
- Semua acceptance evidence dilampirkan ke release.

---

## 34. Nilai yang harus dikonfirmasi sebelum production

Ini bukan celah logic; implementation memakai default dokumen sampai hasil uji disetujui:

Mapping GPIO, polarity logic firmware, kapasitas flash 4 MB, kapasitas SRAM 520 KB, serta batas OTA slot 1.900.544 byte sudah dikunci pada V2.4 dan bukan nilai TBD. Hal yang masih membutuhkan hasil uji atau keputusan deployment adalah:

1. Threshold stability/timeout dari dataset LuminOx.
2. Threshold pressure final. Codebase pertama wajib memakai 1100/1150/1050 mbar absolute, satu trip sample, dan clear 10 detik, tetapi angka ini masih harus divalidasi dan bukan rating resmi SST.
3. Maximum allowable inlet/working/burst pressure LOX-02-F dan semua komponen jalur gas; harus diperoleh dari manufacturer/rating tertulis.
4. Flow actual 0,5–1,0 L/min, ukuran fixed restrictor, set point relief valve, dan spesifikasi pressure switch/transducer independen.
5. Minimum idle auto-calibration; default 72 jam.
6. Plausible ambient; default 19,0–21,5%.
7. Broker host/port/TLS/ACL/credential provisioning.
8. Factory Wi-Fi credential provisioning.
9. Exact version PlatformIO ESP32 platform/framework setelah baseline library Bab 23 lulus HIL.
10. Retensi raw MQTT/sample/audit dan backup.
11. Persetujuan bisnis terhadap default POS freshness 86.400 detik. Sampai berubah secara versioned, API wajib tetap memakai default tersebut, mengembalikan stale sebagai HTTP 200, dan mengecualikan measurement failed.

Setiap perubahan production mengharuskan versioned config/document, test evidence, dan approval PM/Lead.

---

## 35. Checklist invariant keselamatan

- Solenoid hanya ditulis ControlTask Core 1.
- Solenoid closed sebelum boot network, JSON, restorasi NVS, OTA, dan restart.
- Semua abnormal exit measurement menutup solenoid dahulu.
- GPIO25 LOW -> ULN off -> relay NO de-energized/open -> solenoid NC unpowered/closed; GPIO25 mempunyai external pull-down.
- Pressure absolute diperiksa sebelum stability; pressure trip atau pressure invalid/stale saat flow menutup solenoid sebelum JSON/event/log.
- `PRESSURE_OVER_LIMIT` tetap latched setelah pressure turun/reboot; hanya clear window valid + `fault.reset` yang boleh menghapusnya, tanpa membuka valve.
- LuminOx adalah secondary software interlock, bukan pengganti restrictor, relief, regulator, dan independent pressure cut-off.
- Network/database/dashboard tidak pernah menjadi syarat menutup solenoid.
- Measurement berikutnya tidak menunggu chamber ambient.
- Calibration auto tidak membuka solenoid dan tidak mengklaim active recovery.
- Manual factor tidak memakai raw/ambient check tetapi tetap range+NVS validation.
- Timeout monotonic dan selalu bounded.
- Command duplicate tidak mengeksekusi aktuator dua kali.
- Satu operasi mutating/asynchronous pada satu waktu; cancel/stop dan fail-safe tetap dapat mem-preempt menuju kondisi aman.
- Stability timeout tidak pernah menghasilkan purity estimated.
- Outbox penuh tidak boleh menyebabkan operasi fisik baru dimulai tanpa reserve terminal/safety.
- OTA hanya idle/closed, HTTPS verified, size+SHA verified, dual slot.
- Wi-Fi failover tidak memblokir UART/FSM.
- Tidak ada LCD sebagai dependency production.

---

## 36. Referensi teknis utama

1. SST Sensing, **LuminOx LOX-02-F Datasheet Rev. 5** — range/resolution/accuracy pressure, flow 0,5–1,0 L/min, T90, electrical rating, dan safety disclaimer. Repository wajib menyimpan controlled copy beserta revision yang disetujui; dokumen ini tidak boleh dianggap menetapkan working/burst pressure yang tidak ada pada datasheet.
2. SST Sensing, **LuminOx User Guide SST-UG-001 Rev3** — UART 9600 8N1, poll/stream mode, frame, field pressure, dan error code: <https://sstsensing.com/wp-content/uploads/2026/06/SST-UG-001-Rev3.pdf>
3. PlatformIO, **Pre & Post Actions** — `extra_scripts = post:...` dan `env.AddPostAction`: <https://docs.platformio.org/en/latest/scripting/actions.html>
4. Espressif, **ESP HTTPS OTA** — HTTPS server verification dan API OTA: <https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/system/esp_https_ota.html>
5. Espressif, **Over The Air Updates (OTA)** — OTA data partition, dua app slot, image state, valid/rollback: <https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/system/ota.html>
6. OASIS, **MQTT Version 3.1.1**: <https://docs.oasis-open.org/mqtt/mqtt/v3.1.1/mqtt-v3.1.1.html>
7. Laravel documentation: <https://laravel.com/docs>
8. MySQL 8.0 Reference Manual: <https://dev.mysql.com/doc/refman/8.0/en/>
9. 256dpi, **arduino-mqtt** — QoS, LWT, clean session, advanced callback, dan buffer: <https://github.com/256dpi/arduino-mqtt>
10. Benoit Blanchon, **ArduinoJson releases**: <https://github.com/bblanchon/ArduinoJson/releases>

---

## 37. Ringkasan satu halaman

Nitrogen Purity V1 memakai ESP32 + LuminOx + satu solenoid. Device dituju dengan base MAC runtime, bukan define per flash dan bukan nama outlet. MQTT hanya mempunyai tiga topik per device. Backend membuat `message_id` command; response accepted dan terminal memakai ID yang sama. `measurement_id`, `stream_id`, dan `calibration_id` juga memakai command ID pemulai. Event mempunyai UUID buatan ESP32, `boot_id`, `sequence` per event, dan `connection_seq` per CONNECT attempt. LWT memakai sequence 0; `device.booted` hanya sekali per physical boot.

Sistem tidak publish aplikasi secara periodik. Response adalah hasil resmi command; event terminal duplikat dilarang. Separate stream hanya boleh saat idle, sedangkan live sample measurement memakai `emit_samples`. Hanya satu operasi mutating/asynchronous boleh aktif. Cancel/stop menutup lifecycle command dirinya dan command pemulai. Outbox mempertahankan terminal response/alarm, membuang data noncritical, dan menolak operasi baru ketika reserve aman habis.

Measurement boleh diulang langsung tanpa menunggu O2 kembali 20,95%. Stability ditentukan window range, standard deviation, slope, dan durasi, dengan timeout monotonic wajib. Timeout selalu failed dan tidak menghasilkan estimated result. Setelah measurement, valve closed, hasil disimpan, FSM langsung idle—tidak ada recovery. Auto-calibration dilakukan setelah idle alami default 72 jam dengan factor `20.95/raw`; manual langsung mengganti factor. Keduanya persist NVS.

Core 0 eksklusif menangani UART parser dan network/OTA; Core 1 menangani JSON, FSM, actuator, dan buzzer melalui task pinned/queues. GPIO26 mengendalikan active buzzer 5 V secara digital melalui ULN2003A. GPIO25 mengendalikan relay 5 V NO melalui ULN2003A, kemudian relay memberi daya ke solenoid 12 VDC NC. Wi-Fi mempunyai primary, backup, factory dan failover non-blocking. Production tanpa LCD; buzzer mempunyai pattern exact.

Setiap pressure absolute LuminOx diperiksa sebelum stability. Default engineering interlock adalah warning 1100, trip 1150, clear 1050 mbar, trip satu sample, dan clear 10 detik. Trip/pressure invalid saat flow menutup valve sebelum publish, melatch fault, dan memerlukan clear window + manual reset. Sensor ini hanya proteksi sekunder; production tetap membutuhkan validasi rating dan proteksi mekanik/independen.

Backend adalah satu codebase Laravel modular monolith tetapi process web, MQTT consumer, queue worker, scheduler, dan realtime terpisah. MySQL schema dibuat sebagai migration. RBAC selalu digabung owner/device scope. Dashboard mengelola firmware BIN, deployment OTA, alarm pressure, dan POS API clients. POS memakai bearer token hash/rotatable berscope outlet dan membaca last stable measurement melalui satu route `GET /api/v1/pos/outlets/{outlet}/nitrogen-purity/latest`; route ini tidak memicu MQTT.

Command memakai `issued_at`/`expires_at` hanya untuk acceptance; tidak ada `ttl_ms`. Operasi yang sudah accepted memakai `millis()`. NTP sync berkala satu jam, urgent sync dipicu anomali dengan cooldown, dan wall clock menjadi invalid setelah 24 jam tanpa sync sukses. Ketika waktu invalid, read-only dan safe-stop tetap boleh, sedangkan mutating/start ditolak dan command lama tidak diproses ulang otomatis.



---
