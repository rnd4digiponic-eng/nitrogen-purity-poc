# Dashboard untuk operator: revisi setelah pengujian hardware

Pembaruan: 29 Oktober 2026, Asia/Jakarta. Acuan normatif tetap [Role Project V2.4](role-project-v2.4.md), terutama Bab 11, 17, 28.4 dan 28.5. Dokumen ini mencatat keputusan UI, bukan perubahan protokol atau pernyataan lulus HIL.

## Kontrol perangkat dan keselamatan — 29 Oktober 2026

- Pembacaan `pressure_mbar` diberi label Tekanan chamber di seluruh tampilan dashboard, termasuk rincian dan riwayat pengukuran. Satuan tetap mbar absolute/abs. Pada Alarm & keselamatan, judul kelompok konfigurasi adalah Konfigurasi keselamatan tekanan. Tekanan chamber dan Solenoid valve memakai kotak nilai dengan style N2/O2, tetap dua kolom pada HP; satuan boleh membungkus di bawah angka.
- Maksimal sampel pada Pantau sensor langsung memakai stepper yang sama dengan input pengukuran, termasuk tombol −/+ berukuran sentuh. Tidak ada petunjuk rentang permanen; nilai kosong, pecahan, atau di luar 1–600 diberi pesan di bawah input saat blur/submit. Koreksi nilai memperbarui pesan, dan input tidak valid tidak mengirim permintaan. Jarak label ke pembungkus input pengukuran/pemantauan mengikuti field konfigurasi.
- Tautan cepat Alarm, Pengukuran, dan Perintah di Riwayat aktivitas memakai font tebal dan latar aksen lembut. Reset filter berupa tombol sekunder dengan ukuran/font sepadan dengan Terapkan filter; tetap membuka URL riwayat tanpa filter, bukan sekadar mengosongkan field lokal.
- Pemantauan menyediakan card Kontrol perangkat di bawah Pantau sensor langsung. Validasi online mengirim satu `device.ping` dan tetap tersedia saat status tersimpan offline, kecuali perangkat tidak aktif atau sedang restarting. Tidak ada ping otomatis berulang.
- Mulai ulang perangkat membuka tinjauan dengan alasan. Pengiriman mengikuti permission/scope dan hanya tersedia saat online, idle/error, tanpa operasi lain. Status accepted berarti perangkat sedang memulai ulang; keberhasilan menunggu completed setelah boot. Kedua tombol memakai gaya sekunder tanpa ikon saat diam; spinner standar muncul selama menunggu dan menghormati reduced motion.
- Kontrol perangkat mempunyai satu footer hasil: nama aksi dan feedback singkat. Percobaan baru menggantikan feedback sebelumnya; Detail teknis membuka dialog berisi identitas, status, dan waktu command. Hasil selesai dari kunjungan lama tidak dimunculkan kembali. Permintaan yang belum selesai tetap dipulihkan dan mengunci aksi terkait. Feedback gagal/tidak terkonfirmasi tidak dihapus oleh refresh projection biasa. Riwayat aktivitas dan lima Aktivitas pemantauan terbaru tetap dipertahankan.
- Alarm & keselamatan memakai aksi pembacaan Perbarui kondisi. Card Kondisi keselamatan menggabungkan gangguan aktif dengan dua kelompok: Kondisi perangkat dan Konfigurasi tekanan. Pada desktop keduanya sejajar dan baris detail sejajar; pada layar kecil masing-masing kelompok diikuti detailnya. Alarm terakhir tetap di bawah card. Informasi gas, jaringan, serta firmware tetap berada pada submenu yang relevan.
- Daftar gangguan memakai snapshot `faults.active` pada boot yang sama dan event alarm yang lebih baru. Gangguan non-latched tidak mempunyai aksi reset. Tinjau reset gangguan tersedia setelah perangkat melaporkan `reset_eligible=true`; laporan yang belum tersedia berbeda dari tidak ada gangguan. Progress Durasi clear memakai nilai laporan perangkat dan tidak bertambah sendiri mengikuti waktu browser.
- Catatan pemeriksaan dan konfirmasi kondisi fisik diisi saat meninjau reset. Keduanya dikosongkan pada tinjauan baru; perubahan status/kelayakan selama dialog terbuka dapat menonaktifkan pengiriman. Firmware tetap menentukan hasil akhir reset. Reset selesai tidak berarti membuka valve atau memulai pengukuran. Hasil reset pada sesi berjalan berada di area gangguan; hasil historis tidak muncul lagi sebagai pemberitahuan atau instruksi pada kunjungan baru.
- Tekanan dan valve menjadi pembacaan utama. Usia sampel/kode sensor berada di Detail pembacaan; Batas peringatan/trip/clear berada di Konfigurasi tekanan, dengan Sampel pemicu/Durasi clear di Parameter tambahan. Tekanan dan konfigurasi memakai snapshot lengkap pada boot yang sama. Waktu header adalah penerimaan snapshot oleh backend. Waktu berbeda ditampilkan lokal bila fault atau valve berasal dari pesan lain; event yang sama untuk fault dan valve memakai satu waktu bersama. Kesamaan sumber ditentukan oleh record pesan, bukan kesamaan tanggal yang diformat. Valve berbasis FSM tetap ditandai sebagai inferensi status operasi.
- Penjelasan di bawah tekanan membedakan acuan vakum (absolute) dari atmosfer setempat (gauge). Contoh psi gauge dihitung sebagai `(pressure_mbar - 1013.25) / 68.9475729`, dibulatkan dua desimal dan diberi label perkiraan dengan asumsi atmosfer 1013.25 mbar. Contoh 963 mbar absolute menghasilkan -0.73 psi gauge pada asumsi tersebut; ini bukan hasil ukur atmosfer/gauge lokal, bukan setpoint, dan tidak menentukan kelayakan reset. Nilai kosong/tidak numerik/non-finite/negatif tidak menghasilkan perkiraan. Acuan: [WIKA tentang absolute dan gauge](https://blog.wika.com/en/knowhow/difference-between-gauge-pressure-and-absolute-pressure-measurement/), [konversi tekanan NIST](https://www.nist.gov/pml/owm/metric-si/unit-conversion/pressure-and-gas-flow-unit-conversions), [atmosfer standar IUPAC](https://goldbook.iupac.org/terms/view/A00490).
- Tingkat alarm mengikuti nilai perangkat `warning`, `error`, dan `critical`. Header Tingkat mempunyai tooltip ringkas untuk hover, fokus keyboard, dan sentuhan. Kondisi Aktif/Pulih tetap terpisah dari tingkat alarm; urutan kolom riwayat tidak diubah.
- Konfigurasi memakai istilah Batas clear, Sampel pemicu, dan Durasi clear mengikuti card Pemantauan. Rentang, satuan editor, dan nilai perangkat tetap sama.
- Riwayat aktivitas mencakup filter Validasi online dan Mulai ulang perangkat. Rincian restart/reset menampilkan pelaku, alasan, serta parameter yang diminta. Aktivitas pemantauan terbaru juga mencakup kedua aksi baru.

## Kalibrasi ringkas — 28 Oktober 2026

- Aksi perangkat pada submenu Kalibrasi hanya Baca sensor dan Baca konfigurasi, masing-masing tetap mengikuti permission. Link Lihat pengaturan kalibrasi dan Buka Kalibrasi dihapus.
- Kondisi kalibrasi menampilkan O₂ mentah, O₂ terkalibrasi, dan faktor dalam tiga kotak bergaya sama dengan nilai N2/O2, tetap sejajar horizontal pada desktop maupun HP. Padding, jarak, dan ukuran teks menyesuaikan layar kecil; angka tetap utuh tanpa mengurangi desimal. Waktu pembacaan, kode status sensor, dan metode ditampilkan ringkas. Faktor sampel lama tetap tersedia jika berbeda; sampel tidak dihitung ulang dengan faktor baru. Revisi tetap di judul, kode status tidak diterjemahkan, dan footer hasil tidak ditambah label/waktu Hasil terakhir.
- Aturan kalibrasi otomatis menampilkan waktu idle minimum, rentang O₂ mentah ambien, dan referensi 20.95 %. Waktu sejak pengukuran completed terakhir memakai timestamp UTC tersimpan; sisa minimum dibulatkan ke atas dalam menit. Minimum waktu terpenuhi tidak berarti semua prasyarat perangkat terpenuhi. Waktu kosong/tidak valid/masa depan tidak menghasilkan progress fiktif.
- Hitung faktor membuka dialog lokal dengan rumus 20.95 dibagi O₂ mentah dan hasil enam desimal. Sampel dibekukan saat dialog terbuka. Salin faktor mendukung Clipboard API serta fallback HTTP; jika keduanya tidak tersedia, nilai dipilih untuk disalin manual. Nilai nol/kosong/tidak valid dan hasil di luar 0.5–1.5 diberi status singkat tanpa menerapkan faktor.
- Panel otomatis/manual mengikuti kontrol pengukuran. Batas waktu awal berasal dari konfigurasi tersimpan dan memakai detik; faktor manual dimasukkan pengguna. Draf dipertahankan saat projection berubah. Tombol mengikuti isian, sementara footer hasil tidak meregangkan panel sebelah. Alasan audit berada dalam dialog tinjauan; checkbox konfirmasi ambien hanya untuk otomatis, selalu dimulai tanpa centang, dan direset ketika baseline berubah. Operasi pending mengunci kedua formulir.
- Konfigurasi tetap memakai judul Pengaturan kalibrasi. Istilah faktor, metode, waktu idle minimum, dan O₂ mentah ambien konsisten di kedua submenu serta dialog. Faktor dan metode tetap hanya baca, dengan garis dan jarak yang sama seperti field lainnya. Copy penjelasan tambahan yang disepakati untuk dihapus tidak ditampilkan.
- Angka desimal pada konteks/form/rentang/hasil kalibrasi memakai titik; faktor ditampilkan enam desimal tanpa mewajibkan pengguna mengetik nol tambahan. Bantuan permanen hanya rentang 10–600 detik dan 0.5–1.5. Kesalahan batas/ketelitian baru muncul saat validasi, tetap merah hingga nilai valid, dan tidak menghapus hasil command sebelumnya.
- Completed tetap menjadi sumber sukses; queued/published/accepted adalah proses, hasil tidak terkonfirmasi adalah peringatan. Detail teknis tetap tersedia pada panel terkait. Kalkulator dan penghitung waktu tidak membuat command ataupun streaming sensor.

## Baris password dan ikon keadaan — 27 Oktober 2026

- Revisi preferensi pengguna: latar ikon mata transparan pada login, nilai profil Wi-Fi, dan editor Wi-Fi, termasuk hover, tekan, fokus, serta sorotan tap bawaan browser. Ukuran area klik/sentuh dipertahankan; outline fokus keyboard tetap terlihat. Build Vite dan 72 pemeriksaan fixture Chrome tema gelap/terang pada desktop 1440 px serta emulasi sentuh 390 px lulus; belum diuji pada HP fisik.
- Baris nilai password profil Wi-Fi memakai tinggi normal yang sama dengan SSID/status. Tombol mata tidak menambah tinggi baris; area sentuh tetap 44 px pada pointer coarse dan 32 px pada desktop. Nilai panjang atau pesan error dapat memperbesar baris sesuai isi.
- Ikon menunjukkan keadaan password: mata terbuka saat terlihat dan mata tercoret saat tersembunyi. Berlaku pada login, nilai profil Wi-Fi, dan editor Wi-Fi; label aksesibilitas tetap menyebut aksi berikutnya (Tampilkan/Sembunyikan).
- Validasi: 60 test JavaScript, build Vite, fixture render SQLite in-memory (1 test / 28 assertions), dan 30 pemeriksaan browser dengan API mock (desktop 1440 px/sentuh 390 px). Tidak mengirim command perangkat atau melakukan HIL.

## Konsistensi interaksi angka — 26 Oktober 2026

- Klarifikasi pengguna: pengujian dilakukan di laptop dengan roda mouse, klik kiri pada panah kecil di textbox, dan keyboard fisik. Roda mouse pada textbox aktif tetap mengubah angka; besar langkah sama dengan klik dan panah keyboard. Textbox tidak aktif tidak mengambil alih pengguliran halaman.
- Klik sekali mengubah satu langkah. Klik-tahan panah textbox mengubah satu langkah saat ditekan, lalu mengulang setelah jeda 400 ms setiap 100 ms. Langkah tidak dipercepat dan tidak ada tambahan langkah saat tombol dilepas. Keyboard tetap mengikuti pengulangan keydown dengan increment parameter yang sama.
- Pengulangan berhenti saat pointer keluar, dilepas/dibatalkan, kehilangan fokus, input dinonaktifkan/read-only/tidak terlihat, halaman disembunyikan, atau nilai mencapai batas. Ctrl+wheel dan wheel horizontal tidak ditangani sebagai perubahan angka. Nilai pecahan tersimpan dan batas API tetap dipertahankan.
- Validasi: 47 test JavaScript Windows, empat test stepper WSL, build Vite, serta 45 pemeriksaan event pada fixture Chrome headless dengan API mock. Tidak menguji hardware, layar sentuh, atau seluruh kombinasi browser/perangkat mouse.

## Koreksi Konfigurasi — 25 Oktober 2026

- Nilai awal timeout dan interval Pengukuran berasal dari konfigurasi terakhir di database, termasuk ketika offline/data lama. Tidak memerlukan command Baca konfigurasi. Operator hanya menerima dua default yang diperlukan tanpa membuka akses seluruh konfigurasi. Nilai yang tidak pernah tersimpan tidak dikarang; form tetap meminta input. Refresh tidak mengubah form Pengukuran yang sedang dipakai.
- Increment interaksi dipisahkan dari ketelitian API: waktu dalam detik 1 detik, jam 1 jam, jumlah 1 sampel, tekanan 1 mbar, gas/ambient 0,01%, rentang/simpangan baku 0,001%, slope 0,0001%/detik, waktu sensor 100 ms, waktu NTP 1000 ms. Tombol dan panah keyboard konsisten, dibatasi min/max, mempertahankan pecahan tersimpan. Nilai wire tetap mengikuti validator dan kontrak.
- Label tooltip tanpa garis titik-titik, tetap mendukung hover/fokus/ketukan. Polling menunda penggantian nilai selama tooltip terbuka. Indikator fokus dialog diarahkan ke kontrol, bukan garis besar seluruh dialog.
- Draf yang berubah mengaktifkan konfirmasi browser saat meninggalkan/reload halaman. Review lokal tersedia ketika offline atau perangkat sibuk; Simpan tetap diblokir dengan alasan di dialog. Form tanpa perubahan mengikuti revisi baru otomatis; form dengan draf mempertahankan baseline dan perlindungan konflik.
- Dialog pembuangan hanya memiliki Lanjut mengedit dan Buang perubahan, dengan copy singkat. Kegagalan konfigurasi memberi petunjuk berdasarkan kode terkurasi; Detail teknis tetap tersedia. Respons completed tetap berarti berhasil walaupun refresh tampilan berikutnya gagal, dengan pesan terpisah bahwa tampilan belum dimuat.

Validasi memakai test PHP SQLite in-memory, unit JavaScript, build Vite dan fixture browser desktop/sempit. API fixture dimock; belum merupakan pengujian perangkat aktif.

## Konfigurasi — 24 Oktober 2026

Duabelas temuan yang disetujui pengguna diterapkan:

- Baca konfigurasi menyatu dengan ringkasan perangkat dan footer feedback/Detail teknis. Pembacaan dan penyimpanan memakai pesan terminal berbeda, mengikuti respons perangkat; antrean, acceptance, kegagalan, dan polling terputus tetap ditampilkan lokal tanpa toast duplikat.
- Satu judul Konfigurasi perangkat dengan waktu terakhir dibaca dan bantuan revisi. Satu daftar kategori menggantikan daftar baca dan editor yang berulang. Urutannya Pengukuran, Kriteria stabil, Pembacaan sensor, Kalibrasi, Keselamatan tekanan, Buzzer, Sinkronisasi waktu, Koneksi MQTT.
- Setiap kategori memiliki tampilan baca dan Ubah di tempat yang sama. Batal memakai dialog pembuangan draf bila nilai berubah. Muat nilai terakhir dibaca muncul untuk konflik revisi dan tidak mengirim command pembacaan baru.
- Label baca/edit berbagi metadata presentasi yang sama, termasuk Simpangan baku, Laju perubahan, Asumsi gas lain dan O₂ udara ambient. Faktor/metode kalibrasi tetap hanya dibaca; perubahan faktor mengikuti submenu Kalibrasi dan kontrak yang ada.
- Durasi pengukuran, interval sampel, durasi stabil, batas kalibrasi dan durasi aman ditampilkan dalam detik dengan resolusi 0,001 detik. API tetap memakai integer ms; batas dan tipe tetap berasal dari validator. Waktu teknis sensor/NTP tetap ms. Nilai kosong bukan nol/default.
- Lebar nilai/form dibatasi, jarak label dan input dipadatkan, checkbox Buzzer di kiri label. Bantuan istilah/rumus memakai hover, fokus dan ketukan pada label tanpa ikon baru per field. Batas serta error input ditampilkan dekat field.
- Tinjau perubahan membuka dialog old → new hanya untuk parameter yang berubah, berikut revisi dasar dan alasan perubahan wajib. Penyimpanan tetap per kategori, mempertahankan expected_revision, reason, permission dan admission backend. Batas tekanan serta relasi bawah/atas diperiksa di UI sebagai bantuan, tanpa menggantikan validator backend/perangkat.
- Draf, fokus, kategori terbuka dan feedback tidak diganti oleh refresh projection. Perubahan revisi saat dialog terbuka menonaktifkan penyimpanan; pengguna harus memuat nilai terakhir dibaca dan meninjau ulang. Selesai terminal mengembalikan tampilan baca; gagal mempertahankan draf. Dialog mengembalikan fokus dan transisi mengikuti reduced motion.

Validasi: 43 test PHP / 576 assertions pada SQLite in-memory melalui Bash WSL, 42 test JavaScript pada PowerShell Windows/Bash WSL, build Vite serta view clear lulus. Fixture Laravel tambahan memakai data buatan; 29 pemeriksaan Chrome headless dalam enam skenario memverifikasi desktop/mobile, terang/gelap, reduced motion, dialog/fokus, draf/revisi, empty state/permission dan feedback queued/accepted/completed/failed/error tanpa toast ganda. API browser dimock; bukan pengujian database operasional atau perangkat aktif. Tidak mengubah kontrak, firmware, audit reason, permission, ataupun nilai konfigurasi perangkat.

## Riwayat aktivitas — 23 Oktober 2026

Pembaruan 28 Oktober 2026: buka **Riwayat aktivitas → Riwayat perintah → Rincian** untuk melihat pelaku dan alasan perubahan konfigurasi, Wi-Fi, atau kalibrasi, termasuk percobaan gagal/ditolak/kedaluwarsa. Parameter yang diminta terpisah dari hasil operasi; hasil kalibrasi berhasil menampilkan faktor sebelum → sesudah dari catatan operasi yang sama. Nilai lama konfigurasi/Wi-Fi tidak direkonstruksi dari konfigurasi saat ini. Catatan lama tanpa alasan ditampilkan sebagai Tidak tercatat. Nama pelaku berasal dari record pengguna saat dilihat; nama yang sudah tidak tersedia diberi fallback.

Rincian tetap dibatasi akses perangkat. Nilai konfigurasi memerlukan `config.view`; SSID memerlukan `wifi.view_secret`; parameter/hasil kalibrasi memerlukan `config.view` atau izin kalibrasi pada perangkat tersebut. Password tidak pernah ditampilkan: hanya Password diubah untuk perintah completed, atau Perubahan password diminta untuk status lain. Payload mentah tidak diteruskan. Menu umum Alarm & pemantauan tetap tidak berubah.

Validasi pembaruan: 10 test PHP / 186 assertions lulus dengan SQLite in-memory dan queue palsu, meliputi alasan/pelaku, escaping, redaksi password, izin, nilai historis, status gagal, relasi hasil kalibrasi, dan regresi akses/riwayat. Fixture Blade tambahan 1 test / 3 assertions serta 12 pemeriksaan Chrome headless pada 1440/390/320 px lulus; API browser dimock, bukan HIL.

- Susunan kartu tetap alarm, pengukuran, perintah; lebar penuh dipertahankan. Ringkasan memiliki footer Dashboard tersinkron yang sama dengan Pemantauan/Pengukuran. Navigasi bagian mempersingkat perpindahan antartabel.
- Filter riwayat dapat dibuka sesuai kebutuhan: tanggal, kondisi alarm, hasil pengukuran, status dan jenis perintah. Tanggal mengacu pada waktu alarm muncul atau permintaan dibuat, dengan zona browser yang dikirim eksplisit. Pagination terpisah (10 alarm, 15 pengukuran, 20 perintah per halaman) menjaga akses ke data lama dan mempertahankan filter.
- Alarm memakai pesan terkurasi, tanpa meneruskan pesan/payload perangkat mentah. Tingkat Kesalahan/Kritis merah, Peringatan kuning; kondisi Aktif/Pulih terpisah. Rincian alarm juga tidak menampilkan merek sensor atau isi payload.
- Pengukuran yang dibatalkan tampil Dibatalkan pada kedua tabel. Status protokol failed dan kode MEASUREMENT_CANCELLED tetap tersedia dalam rincian perintah. Waktu respons perangkat dibedakan dari kedaluwarsa atau berakhirnya batas tunggu backend. Tidak ada timestamp akhir yang direkonstruksi dari waktu permintaan.
- Rincian perintah/alarm memakai dialog bergaya Detail teknis, Salin ID, dan informasi terstruktur. Hubungan mulai–batalkan/hentikan hanya ditampilkan jika ID, jenis command, dan perangkat cocok. Rincian pengukuran memakai dialog yang sudah ada. Kolom aksi tampil hanya bila ada aksi tersedia dan permission sesuai.
- Tabel memakai padding vertikal rapat, waktu sekunder, tautan Rincian dengan hover/fokus, dan tanpa perluasan baris untuk UUID/timeline. Dialog memiliki transisi singkat dan mengikuti reduced motion.
- Pembaruan latar belakang tidak mengganti isi tabel secara otomatis. Tombol Perbarui daftar menerapkan data terbaru saat pengguna siap, mempertahankan scroll, dan tidak mengganggu aksi/dialog yang masih aktif. Feedback pembaruan/copy/gagal muat bersifat lokal tanpa toast baru.

Validasi: test PHP berbasis SQLite in-memory untuk pagination/filter/zona waktu, redaksi, pembatalan, relasi operasi dan akses antarperangkat; test JavaScript untuk retensi parameter dan perlindungan refresh; build aset dan fixture Chrome headless desktop/sempit terang/gelap. Clipboard fixture dimock, bukan bukti izin clipboard setiap browser. Tidak menguji perangkat aktif atau mengubah firmware/kontrak.

## Copy tooltip sensor Pengukuran — 23 Oktober 2026

Tooltip Pembacaan sensor terakhir khusus Pengukuran memakai teks berikut sesuai koreksi lanjutan pengguna:

> Nilai pembacaan sensor pada card ini bukan hasil pengukuran stabil resmi atau hasil akhir pengukuran. Kilau singkat menandai pembacaan baru diterima, meskipun angkanya tetap sama. N₂ calculated = 100 − O₂ terkalibrasi − asumsi gas lain yang dikonfirmasi perangkat. Waktu di bawah menunjukkan penerimaan data terakhir.

Tooltip Pemantauan tidak berubah. Fixture Laravel (1 test / 3 assertions) dan pemeriksaan HTML memverifikasi copy pada Pengukuran kosong/stabil serta kesamaan tooltip Pemantauan dengan fixture sebelumnya. Riwayat aktivitas belum direvisi.

## Penekanan tooltip sensor pada Pengukuran — 23 Oktober 2026

Kalimat tambahan Nilai ini bukan hasil akhir pengukuran tidak lagi tampil di bawah timestamp. Jarak keterangan waktu ke kotak N₂/O₂ memakai susunan dan aturan bersama dengan kartu Pengukuran terbaru. Khusus tooltip Pembacaan sensor terakhir pada Pengukuran, kalimat Nilai pemantauan bukan hasil pengukuran stabil resmi ditempatkan paling awal, tanpa duplikasi. Urutan tooltip pada Pemantauan tetap seperti sebelumnya. Fixture render Laravel dan pemeriksaan browser desktop/sempit memverifikasi kesamaan jarak serta urutan copy; tidak mengubah data atau operasi perangkat.

## Feedback aksi tetap terlihat — 23 Oktober 2026

Koreksi pengguna ini menggantikan keputusan sebelumnya yang menyembunyikan feedback acceptance saat proses aktif. Footer kontrol Pemantauan dan Pengukuran tetap menampilkan feedback aksi sepanjang proses. Pembaruan countdown maupun projection tidak menghapus atau mengganti respons yang sudah diterima. Bila halaman dibuka saat operasi aktif tanpa feedback lokal, label projection mengisi footer awal.

Saat stream mendapat respons completed, pesan akhirnya Pemantauan terakhir · Selesai. Pesan umum Pemantauan tidak aktif. Periksa hasil akhir di riwayat aktivitas tidak lagi digunakan. Idle dan countdown nol bukan bukti completed; status akhir tetap mengikuti respons command. Error, penghentian dan pembatalan tetap terlihat. Lokasi footer, Detail teknis, animasi dan kebijakan tanpa toast duplikat dipertahankan.

Validasi: 35 test JavaScript Windows/WSL serta build Vite lulus. Empat fixture browser memeriksa status aktif, pergantian kontrol idle, ketahanan hasil terminal/error dan overflow. Pembaruan status pada fixture disimulasikan, tanpa command perangkat atau HIL.

## Konsistensi visual dan notifikasi kontrol — 23 Oktober 2026

- Heading Pengukuran terbaru dan Pembacaan sensor terakhir memakai jarak judul–waktu dan ukuran keterangan yang sama. Nama serta makna kedua kartu dipertahankan.
- Form kontrol memakai kelompok lebih rapat: input tetap berurutan di atas checkbox, tombol dekat dengan pengaturan. Countdown memakai permukaan lembut dan satu indikator denyut dekoratif; tooltip tetap melekat pada teksnya tanpa ikon tambahan.
- Feedback penghentian/pembatalan berada pada footer di bawah tombol pada kedua panel, bersama Detail teknis. Footer tidak menyediakan ruang kosong ketika belum ada feedback atau respons teknis. Pesan panjang dapat membungkus pada layar sempit.
- Request yang masih diproses menampilkan spinner tombol; disabled tetap mencegah pengiriman berulang. Denyut countdown berhenti ketika perkiraan waktu habis. Reduced motion menonaktifkan animasi/transisi; indikator bukan klaim kemajuan atau konfirmasi fisik perangkat.
- Aksi di panel pemantauan/pengukuran dan ringkasan perangkat menampilkan antrean, hasil, kegagalan serta gangguan pengecekan melalui feedback lokal. Toast tidak mengulangnya. Area aplikasi lain mempertahankan notifikasinya.
- Validasi: 34 test PHP / 403 assertions DashboardPagesTest, 35 test JavaScript Windows/WSL, build Vite, fixture Laravel 1 test / 10 assertions, dan sembilan kombinasi Chrome headless lulus. Reduced motion, tooltip, posisi feedback, jarak heading, form dan overflow diperiksa. Pengujian menggunakan data buatan, tanpa command perangkat.

## Kartu kontrol ringkas sesuai review pengguna — 22 Oktober 2026

- Sebelum aktif, satu tooltip pada judul menjelaskan pengaturan. Saat aktif, penjelasan estimasi berada langsung pada teks countdown tanpa ikon tambahan; bantuan judul tersembunyi. Pemicu mendukung hover, fokus keyboard dan klik/ketukan, serta Escape untuk menutup.
- Kartu kontrol tidak mengulang badge/status Berlangsung dari kartu hasil. Sebelum acceptance tampil Menunggu konfirmasi perangkat; setelah acceptance tampil countdown. Saat nol, Menunggu hasil akhir tetap menunggu respons terminal perangkat. Feedback kegagalan dan penghentian/pembatalan tetap ditampilkan.
- Dua input pengukuran berada di atas checkbox Tampilkan sampel selama pengukuran. Interval tetap terlihat tetapi disabled ketika checkbox tidak dipilih; nilai tidak dihapus. Jarak input, kelompok form, tombol dan Detail teknis konsisten pada kontrol Pemantauan dan Pengukuran, tanpa paragraf penjelasan di antaranya.
- Validasi: 34 test PHP / 403 assertions DashboardPagesTest, 32 test JavaScript Windows/WSL, build Vite dan fixture Laravel 1 test / 10 assertions lulus. Delapan kombinasi browser fixture memeriksa hover/fokus/klik/Escape, overflow, countdown, urutan form dan tidak ada pergeseran ketika interval disabled. Bukan pengujian hardware aktif.

## Penyempurnaan Pengukuran sesuai catatan pengguna — 22 Oktober 2026

- Rincian pada riwayat membuka popup bergaya Detail teknis, memuat hasil untuk ID yang dipilih dan tombol Salin ID. Kolom tabel tetap pada posisi semula. Popup menampilkan snapshot data saat dibuka; tutup/buka kembali untuk pembaruan. Escape menutup tooltip yang terbuka terlebih dahulu; dialog memakai perilaku modal native dan fokus kembali ke baris terkait jika masih tersedia.
- Kontrol pengukuran menampilkan Sisa waktu ± m:ss, seperti pola stream, tanpa ringkasan batas waktu/interval tambahan. Angka nol menampilkan Menunggu hasil akhir. Estimasi memakai timeout command yang diterima; firmware tetap otoritas deadline dan hasil terminal. Tanpa konfirmasi acceptance, tidak menebak countdown dari form atau waktu antrean.
- Feedback Diterima perangkat tersembunyi ketika projection sudah memberikan status proses. Pembatalan tidak dinyatakan selesai hanya karena tombol ditekan; selama request/polling, klik berulang dicegah dan error tersedia di kontrol. Hasil respons terminal tetap terpisah dari footer snapshot/sensor.
- Status dan mutu hasil dipisah; saat pending, field terminal belum ditampilkan. Rincian dipadatkan, nol desimal tambahan dihapus tanpa mengubah data tersimpan, serta durasi detik dilengkapi ms. Nilai kosong tetap tidak diasumsikan nol. Hasil stabil bukan penilaian pencapaian target kemurnian.
- Tooltip statistik menggunakan xᵢ = O₂ terkalibrasi, N = jumlah sampel jendela, tᵢ = waktu dalam detik: R = max(xᵢ) − min(xᵢ); σ = √(Σ(xᵢ − x̄)² / N); b = Σ((tᵢ − t̄)(xᵢ − x̄)) / Σ(tᵢ − t̄)². Definisi sesuai Role Project Bab 18.3 dan implementasi stability_window.cpp. Tidak mengungkap merek/jenis sensor atau mengubah perhitungan firmware.
- Tetap mempertahankan kartu kondisi tanpa timestamp tambahan, gaya tombol, ukuran/warna N₂ dan O₂, gaya badge, tautan riwayat, header tabel serta susunan/lebar kartu sesuai anotasi pengguna. Tidak menambah tooltip tekanan/suhu. Penjelasan proses tetap ada, dengan tautan ke Pembacaan sensor terakhir.

Validasi: 100 test PHP / 1.075 assertions pada SQLite in-memory, 32 test JavaScript, build aset, dan fixture Laravel 1 test / 7 assertions lulus. Fixture browser terang/gelap dan layar sempit mencakup popup, tooltip, fokus, kegagalan pemuatan, kestabilan kolom dan countdown. Clipboard pada browser fixture dimock; kompatibilitas clipboard/browser operasional dan uji hardware tidak dinyatakan lulus oleh hasil ini.

## Pengukuran mengikuti bahasa desain Pemantauan — 21 Oktober 2026

- Susunan tetap: ringkasan perangkat, Pengukuran terbaru di kiri dan Kontrol pengukuran di kanan, pembacaan sensor, kondisi perangkat/keselamatan tekanan, detail kondisi, lalu riwayat selebar halaman. Tidak memindahkan riwayat ke kolom sempit.
- Feedback dan Detail teknis pengukuran berada di kontrol pengukuran. Aksi mulai/batal tidak mengganti hasil Perbarui kondisi/Baca sensor di footer atas. Form beralih menjadi status dan tombol pembatalan selama operasi aktif, lalu kembali dengan pengaturan sebelumnya. Interval pengiriman hanya tersedia ketika Tampilkan sampel dipilih; interval ini bukan laju pembacaan sensor internal.
- Badge Stabil, Berlangsung, Gagal, Dibatalkan dan status lainnya memiliki tooltip sesuai konteks. Mendukung hover mouse, fokus keyboard, klik/ketukan dan Escape/klik luar. Gaya mengikuti tooltip bantuan Pemantauan dan dipasang kembali setelah pembaruan panel.
- Hasil stabil menampilkan N₂ calculated dan O₂ terkalibrasi, diikuti tekanan satu desimal, suhu satu desimal, jumlah sampel dan sumber pengukuran. Tidak menampilkan versi spesifikasi, merek atau jenis sensor. Waktu selesai cukup pada baris sumber/waktu; timestamp mengikuti zona browser.
- Identitas & rincian pengukuran memuat ID, status, mutu, waktu mulai/selesai dengan pecahan detik, durasi yang dilaporkan, jumlah sampel, solenoid saat respons akhir, nilai O₂ mentah/terkalibrasi, faktor kalibrasi, asumsi gas lain, N₂ calculated, parsial O₂, tekanan, suhu dan statistik rentang/simpangan baku/laju perubahan. Nilai berasal dari pengukuran dan respons terminal yang sama, bukan konfigurasi atau snapshot terbaru. Nilai tidak tersedia ditandai jelas; durasi tidak ditebak dari selisih timestamp. Solenoid adalah keluaran yang dilaporkan, bukan sensor posisi fisik.
- Animasi proses berupa lima batang bergerak yang berhenti pada reduced motion. Penjelasan aliran gas sampel dan kestabilan tetap tersedia; antrean/precheck/finalizing serta pilihan emit_samples mendapat konteks yang sesuai. Tidak menampilkan persentase kemajuan buatan.
- Gagal memakai keterangan singkat yang sesuai sebab, sementara kode kegagalan berada dalam rincian. Pembatalan dikenali juga dari failed/MEASUREMENT_CANCELLED. Tidak mengubah sampel sementara menjadi hasil resmi atau menampilkan hasil stabil lama sebagai hasil pengukuran terbaru yang gagal.
- Pembacaan sensor terakhir memiliki label sampel sementara ketika bersumber dari measurement.sample. Riwayat menampilkan lima pengukuran terakhir, status berbahasa Indonesia dan tautan ke riwayat lainnya. Kolom aksi hanya muncul pada riwayat terpisah ketika ada operasi yang dapat dibatalkan oleh pengguna berwenang.

Validasi: 99 test PHP / 1.048 assertions (Unit/Feature/Contract, SQLite in-memory), 27 test JavaScript dan build Vite lulus. Render fixture tambahan 1 test / 6 assertions lulus. Chrome headless memeriksa keadaan kosong/stabil/aktif/gagal/dibatalkan, tema terang/gelap, viewport 1378/518 px, tooltip, pergantian kontrol, pengaturan form, overflow dan reduced motion. Ini merupakan fixture data buatan, bukan uji perangkat nyata; review dashboard operasional dan ponsel fisik tetap diperlukan.

## Zona waktu lokal, jarak kartu, dan pemulihan tombol Pengukuran — 20 Oktober 2026

Label ringkasan menjadi Pesan terakhir. Timestamp pada halaman detail perangkat (status, sensor/metadata, snapshot, histori, konfigurasi) memakai elemen time dengan instant UTC dan diformat mengikuti zona browser, termasuk DST; WIB/WITA/WIT tetap dikenali. Label zona pada footer halaman perangkat ikut menyesuaikan. Konversi dijalankan saat halaman dibuka, panel diperbarui dan jendela kembali fokus, tanpa request tambahan. Fallback tanpa JavaScript tetap WIB. Timestamp API/storage tetap UTC; agregasi hari pada halaman ringkasan dan timezone jadwal tidak diubah.

Jarak judul ke isi kartu workbench Pemantauan/Pengukuran dan aktivitas pemantauan dipadatkan dengan menghilangkan margin yang bertumpuk. Audit terhadap backup revisi sebelumnya menemukan perubahan template dan CSS bersama dari pekerjaan lanjutan Pengukuran; service kalkulasi N₂, projection readings dan handler JavaScript revisi sebelumnya tetap sama. Susunan Pengukuran terbaru di atas sensor serta desain proses/hasil dipertahankan. Copy kosong tidak lagi menyimpulkan Mesin baru hanya karena histori kosong.

Penyebab tombol Mulai pengukuran loading terus: wrapper Pengukuran memakai kelas visual stream-card, sementara handler memakainya sebagai identitas perilaku streaming. Pencarian data-stream-feedback menghasilkan null dan error terjadi sebelum try/finally serta sebelum HTTP request. Perilaku streaming sekarang memakai data-stream-card khusus, dan feedback awal masuk ke try/finally. Fixture hasil pengukuran tambahan juga dilengkapi owner/outlet wajib; tidak mengubah schema atau aturan tenancy.

Validasi dari backend/ melalui Bash WSL Ubuntu-24.04 dengan dependency tersedia: php artisan test --compact --testsuite=Unit,Feature,Contract **97 test / 1.001 assertions lulus** (SQLite in-memory), npm test **25 test lulus**, npm run build lulus, view cache dibersihkan. Regresi mencakup WIB/WITA/WIT, pergantian hari, DST, UTC tidak termutasi, render halaman serta submit pengukuran berhasil/gagal tanpa busy tersangkut. Chrome headless fixture lokal memakai CSS dan handler aktual, request dimock: viewport 1378/518 px, terang/gelap, jarak heading 8,25–9,75 px dan tanpa overflow horizontal; submit serta pemulihan error lulus. Ini bukan uji perangkat nyata atau browser dashboard operasional.

Source revisi dan dua dokumen progres/UX diselaraskan Windows–WSL dengan backup serta hash. Perubahan pengguna pada docs/dashboard-hardware-checklist.md dipertahankan di Windows, tidak ditimpa/disinkronkan otomatis. Tidak menjalankan command perangkat, migration, broker/HIL, staging, commit atau push. Review pengguna pada perangkat fisik tetap diperlukan untuk penerimaan UI akhir.


## Informasi operasional pada kartu kondisi — 17 Oktober 2026

Kartu Kondisi perangkat memuat perintah valve, SSID, profil Wi-Fi berbahasa Indonesia, kekuatan sinyal, versi firmware dan jumlah alarm aktif. Wi-Fi/firmware memakai snapshot boot aktif; nilai belum tersedia ditandai, RSSI 0 pada Wi-Fi tidak terhubung tidak ditampilkan sebagai sinyal. Jumlah alarm memakai query perangkat dengan cleared_at null tanpa limit riwayat 20; snapshot tanpa fault tidak menghapus ringkasan alarm. Tautan Alarm & keselamatan mengikuti akses submenu. Tooltip valve digabung dengan tooltip kartu, tetap menjelaskan sumber keluaran dan waktu laporan. Waktu snapshot berada di footer, dengan keterangan data tersimpan saat offline. Tinggi kartu mengikuti isi; tiga nilai sensor pendukung memakai kolom berjarak seragam.

Validasi WSL: **30 test / 299 assertions DashboardPagesTest**, build Vite, dan whitespace lulus. Regresi baru memeriksa 21 alarm aktif di luar batas riwayat, pengecualian alarm cleared/perangkat lain, escaping SSID, kondisi offline/disconnected, serta snapshot boot lama. Tidak menjalankan command hardware atau mengubah lifecycle firmware. Source diselaraskan dengan hash/backup dan view cache dibersihkan. Review visual browser serta HIL belum diverifikasi langsung; muat ulang browser untuk review.


## Indikator pembacaan sensor baru — 17 Oktober 2026

Tooltip hasil sensor menjelaskan Perbarui kondisi, Baca sensor dan pemantauan langsung. Kotak O₂/tekanan pada mode gelap memakai latar slate dan angka mint lembut; warna statis mode terang dipertahankan. Kilau CSS 700 ms dipicu ketika identitas pembacaan yang ditampilkan berubah, termasuk angka yang identik. Pembukaan halaman, polling identik, perubahan status tanpa pembacaan baru, serta data kosong tidak memicu kilau. Preferensi reduced motion menonaktifkan animasi. Efek menunjukkan penerimaan pembacaan yang ditampilkan, bukan keberhasilan pengukuran atau jaminan sampel sensor baru secara fisik; tidak mengubah API, freshness, atau lifecycle perangkat.

Validasi WSL: **29 test / 277 assertions DashboardPagesTest**, **20 test JavaScript**, build Vite dan whitespace lulus. Source diselaraskan dengan backup/hash. Pengujian unit mencakup pembacaan baru dengan angka sama, polling identik dan kondisi tanpa data; browser/render animasi serta hardware belum diverifikasi langsung. Muat ulang browser untuk memuat aset terbaru.


## Kartu ringkasan Pemantauan desktop/ponsel — 17 Oktober 2026

Review screenshot pengguna menunjukkan ruang kosong feedback dan ikon bantuan yang terpisah mengganggu kesejajaran, terutama pada Samsung A55. Revisi dibatasi pada kartu paling atas: grid status teratur, dua tombol sama lebar dengan tinggi sentuh minimal 44 px, waktu pesan satu baris penuh pada layout sempit, serta indikator sinkronisasi kecil tanpa kedua ikon bantuan. Feedback disembunyikan dari layout saat belum ada respons; error dan detail teknis tetap dapat tampil. Tidak mengubah handler command, data perangkat, atau kartu lainnya.

Validasi WSL: DashboardPagesTest **29 test / 277 assertions**, build Vite, dan whitespace lulus. Aset dibangun dan view cache dibersihkan; source diselaraskan dengan verifikasi hash dan backup. Browser otomatis tidak tersedia, sehingga belum ada verifikasi render langsung pada Samsung A55. Muat ulang halaman desktop dengan Ctrl+F5 dan reload halaman ponsel untuk review jarak, tombol, serta feedback setelah aksi.


## Penyempurnaan Pemantauan — 17 Oktober 2026

Berdasarkan screenshot review pengguna, status dan tombol baca sekarang berada dalam satu panel tanpa posisi mengambang. Pesan sinkronisasi serta feedback pembacaan ditempatkan pada baris bawah panel. Kartu **Pantau sensor langsung** memakai satu bingkai dan satu area status; start/stop, countdown, error dan detail teknis tetap berada dekat kontrol tersebut. Respons teknis stream dan aksi baca disimpan terpisah untuk dialog masing-masing.

Kartu kondisi pada halaman Pemantauan hanya memuat informasi tambahan seperti valve, Wi-Fi dan waktu snapshot. FSM, operasi aktif dan waktu pesan tetap berada di ringkasan atas. Pratinjau aktivitas menampilkan lima command pemantauan terbaru termasuk kegagalan, dengan identitas yang dapat dibuka dan tautan ke Riwayat aktivitas. Data historis tidak dihapus. Proporsi kolom dan jarak angka sensor dirapikan untuk layar lebar maupun sempit.

Pemeriksaan: **29 test / 277 assertions DashboardPagesTest**, **19 test JavaScript**, build Vite dan whitespace lulus. Pengujian Laravel memakai SQLite in-memory. Source terkait telah diselaraskan ke WSL dengan pemeriksaan hash dan backup. Browser otomatis tidak tersedia; hasil belum diklaim lulus review visual atau HIL.

Review berikutnya: setelah dashboard lokal berjalan, tekan **Ctrl+F5**. Periksa keselarasan panel, mode terang/gelap, tampilan sempit, status saat start/stop serta error, dan tautan riwayat. Countdown tetap perkiraan; mencapai nol bukan bukti sukses. Keselamatan dan terminal command tetap ditentukan firmware sesuai V2.4.

## Draft desain menyeluruh — 16 Oktober 2026

Pengguna memberikan keleluasaan memperbaiki dashboard secara menyeluruh dengan screenshot Nitromax Bridge sebagai acuan visual. Implementasi tetap Blade/Vite/Tailwind; tidak mengganti stack atau memasang template/dependency baru. Source Bridge tidak diperiksa dan tidak disalin.

- `backend/resources/css/dashboard.css` menyatukan warna tema, jarak, ukuran kontrol, kartu, tabel, sidebar, tooltip dan breakpoint. `app.css` menjadi entry stylesheet. Login mempertahankan susunan yang telah disetujui dan mengikuti palet bersama.
- Ringkasan, seluruh submenu perangkat, riwayat pengukuran, jadwal, owner/outlet, firmware, alarm/audit, serta pengguna/akses menggunakan komponen visual yang sama. Form pendaftaran, jadwal baru, owner baru dan unggahan firmware dibuka ketika diperlukan. Pilihan zona outlet memakai dropdown; nilai API tidak berubah.
- Heading perangkat tetap owner · outlet, nama perangkat, dan submenu tebal. Ringkasan kondisi berada dalam alur halaman biasa. Tidak ada toolbar/kartu mengambang. Angka sensor diprioritaskan; metadata, identitas dan penjelasan tambahan dibuka melalui detail atau bantuan kecil.
- Aksi pembacaan berada pada toolbar **Aksi perangkat**. Feedback hanya muncul setelah tindakan. JSON hasil yang sudah disensor berada pada dialog **Detail teknis**, dapat ditutup dengan tombol atau Escape. Waktu tampilan tetap WIB, sedangkan timestamp JSON tetap UTC.
- Indikator **Dashboard tersinkron** berarti browser berhasil membaca backend, bukan bukti perangkat online atau pembacaan sensor baru. Waktu sensor dan pesan perangkat tetap terpisah. Tombol dengan request aktif menampilkan spinner; fokus keyboard pada panel dipertahankan saat projection diganti.
- Kontrol stream menampilkan tombol berhenti dekat form dan perkiraan sisa durasi setelah acceptance. Input awal dipertahankan saat tersembunyi. Perkiraan memakai durasi request dan waktu acceptance backend; dapat berbeda dari clock monotonic firmware atau selesai lebih cepat karena batas sampel. Nol tidak mengubah status menjadi completed, tidak mengirim stop otomatis, dan tidak membuka operasi baru sebelum lifecycle yang tersimpan selesai.
- Alarm tekanan berlebih yang belum cleared ditampilkan pada semua submenu perangkat, termasuk offline. Durasi aman tampil dari `faults.active[].details` snapshot boot aktif dengan waktu asal; tidak dihitung maju oleh browser. Data belum tersedia ditandai jelas. API dan firmware tetap menentukan kelayakan reset.
- Submenu OTA menampilkan riwayat deployment perangkat yang ikut diperbarui dari backend. Unduhan 100% tetap bukan keberhasilan setelah reboot. Konfirmasi deployment, checksum, warning downgrade, scope dan permission dipertahankan.

Validasi: suite Unit/Feature/Contract lulus **85 test / 854 assertions** sebelum penambahan satu regresi safety snapshot. Setelah penyempurnaan akhir, DashboardPagesTest lulus **28 test / 259 assertions**. **18 test JavaScript**, build Vite final, dan `git diff --check` lulus. Database tes SQLite in-memory; halaman login service lokal merespons HTTP 200. Source terkait diselaraskan ke WSL dengan pemeriksaan hash dan backup, lalu aset dibangun dan kompilasi Blade lama dibersihkan.

Browser otomatis tidak tersedia, sehingga screenshot/render visual nyata, fokus dialog di browser, layout pada ukuran layar pengguna, dan interaksi hardware baru belum diverifikasi. Pengujian HTTP tidak menjalankan CSS/DOM JavaScript. Tidak ada migration, seed operasional, perintah MQTT, flash, atau restart consumer/queue pada pekerjaan ini. Perubahan ini tidak menutup seluruh gap fungsional Bab 28 atau gate production.

Untuk meninjau: buka dashboard yang biasa digunakan dan tekan **Ctrl+F5**, periksa mode terang/gelap, ringkasan, semua submenu perangkat, serta halaman pengelolaan. Uji tooltip dengan Tab/Enter/Escape, dialog respons, dan navigasi pada layar sempit. Pengujian stream/measurement tetap mengikuti pemeriksaan rig dan prosedur hardware yang ada. Tidak perlu memindahkan perangkat ke simulator hanya untuk melihat tampilan. Tidak perlu memulai ulang consumer/queue khusus untuk revisi desain ini.

## Dasar desain

Pengguna melaporkan status operasi, valve dan sensor yang tidak selalu mengikuti perubahan hardware; navigasi perangkat terlalu panjang; serta formulir terlalu teknis. Belum ada pengukuran latensi browser/jaringan yang membuktikan laptop sebagai penyebab.

Riset mengarah pada desain berdasarkan tugas operator:

- [Nielsen Norman Group: Visibility of System Status](https://www.nngroup.com/articles/visibility-system-status/) menekankan umpan balik yang membuat pengguna memahami keadaan sistem. Penerapan: ringkasan operasi, waktu data, status koneksi dashboard dan umpan balik permintaan dipisahkan.
- [Carbon: Dashboards](https://www.carbondesignsystem.com/building-blocks/data-visualization/dashboards) menjadi rujukan hierarki informasi dashboard. Penerapan proyek: prioritaskan pembacaan dan hasil, lalu sediakan rincian tambahan ketika dibutuhkan.
- [Carbon: Tabs usage](https://v10.carbondesignsystem.com/components/tabs/usage/) menyarankan navigasi samping ketika jumlah bagian banyak. Penerapan: halaman tugas perangkat di sidebar, bukan deretan panjang panel dalam satu halaman.

Ini adalah keputusan desain untuk proyek, bukan hasil usability study dengan operator. Tidak memasang framework UI atau dependency baru.

## Yang berubah

| Temuan | Perubahan dan batas bukti |
|---|---|
| FSM/operasi/sensor perlu refresh | Halaman perangkat membaca ulang projection database dengan request pendek, berurutan, sekitar dua detik setelah request sebelumnya selesai. Tab tersembunyi berhenti membaca. Gangguan ditandai dan dicoba kembali. Tidak mengirim MQTT read otomatis. Production tetap menerima notifikasi SSE; local memakai request pendek agar stream tidak menahan worker web |
| Valve terlihat closed saat mengukur | Mengutamakan laporan output terakhir pada boot aktif. Jika transisi FSM lebih baru, menampilkan kondisi menurut tabel Bab 17.1 dengan label asalnya. Posisi fisik valve tidak diklaim terukur. Snapshot terlambat tidak boleh mengganti FSM/operasi yang lebih baru |
| Faktor/status/usia hilang saat sampel masuk | Memisahkan sampel terbaru dari metadata pembacaan lengkap. Metadata lama diberi waktu asal; field yang tidak dikirim tidak dibuat-buat. Streaming membawa status sensor, sedangkan measurement sample tidak membawa seluruh metadata |
| Terlalu banyak scroll | Sidebar perangkat menyediakan Pemantauan, Pengukuran, Konfigurasi, Wi-Fi, Kalibrasi, Alarm & keselamatan, Riwayat aktivitas, serta Pembaruan firmware sesuai izin. Kontrol stream/measurement berdampingan dengan hasil pada desktop dan berada di atasnya pada layar kecil |
| Istilah/JSON/ID terlalu teknis | Nama operasi digunakan pada tampilan utama; ID dan JSON tetap tersedia dalam detail untuk penelusuran. Profil Wi-Fi tersimpan dan editor tetap terstruktur. Reveal password hanya melalui aksi eksplisit berizin, tujuan audit, dan tampilan sementara |
| Jadwal raw cron/timezone | Pembuatan jadwal harian/mingguan, pilihan hari, jam lokal, dropdown zona waktu dan batas dalam detik. Backend tetap menerima cron sesuai kontrak. Jadwal khusus yang sudah ada tetap ditampilkan dengan detail aturan; pembuatan pola khusus lain belum disediakan UI ini |
| Reset fault manual | Memilih kode dari alarm latched yang belum cleared. Reset bisa diminta pada idle/error tanpa operasi aktif, dengan pemeriksaan fisik dan alasan dari operator. API tetap menjaga izin/idempotency/admission; firmware menentukan apakah reset aman |
| Riwayat sulit dibaca | Kartu outlet, jumlah hasil stabil dan belum berhasil, serta grafik titik purity stabil dengan penanda kegagalan. Ringkasan mengikuti 50 record pada halaman tabel, bukan agregasi seluruh periode. Kegagalan tidak diberi purity nol/fiktif |
| Measurement kembali aktif | Sampel terlambat tetap disimpan sebagai histori, tetapi tidak membuka kembali measurement terminal atau mengganti hasil resminya |

### Keep-alive

Role Project V2.4 menetapkan `mqtt.keepalive_seconds` **15–120 detik**, default 30, pada tabel konfigurasi. Rentang ini dipertahankan. Nilai 2 detik bukan perubahan UI dan tidak sesuai spesifikasi saat ini. Interval sampel streaming 1–10 detik berbeda dari keep-alive dan dari interval pembaruan browser.

### Arti indikator

- **Dashboard tersinkron**: browser berhasil membaca backend. Bukan bukti MQTT consumer atau perangkat sedang terhubung.
- **Online/offline**: status koneksi terakhir yang tersimpan. Periksa juga heartbeat consumer dan waktu pesan terakhir.
- **Waktu pembacaan sensor**: waktu penerimaan pembacaan terpilih pada boot aktif. Nilai yang sama tetap bisa berasal dari pembacaan baru.
- **Usia sampel saat pembacaan lengkap**: nilai dari perangkat pada saat respons tersebut, bukan penghitung usia yang terus bertambah di browser.
- **Valve berdasarkan status operasi**: derivasi aturan FSM, bukan sensor posisi aktuator. Saat offline, seluruh informasi tetap merupakan keadaan terakhir yang diterima.

## Cara memeriksa hasil perubahan

Source telah diselaraskan ke repository WSL dan asset dibangun pada sesi agen. Tidak perlu migration, seed, membuat ulang APP_KEY, atau flash firmware untuk perubahan ini.

1. Jika terminal masih PowerShell, jalankan `wsl -d Ubuntu-24.04`, lalu `cd ~/projects/nitrogen-purity/backend`.
2. Jika server web belum berjalan, jalankan `php artisan serve --host=127.0.0.1 --port=8080` pada terminal khusus. Buka `http://127.0.0.1:8080`, login, lalu tekan **Ctrl+F5**.
3. Buka perangkat yang benar. Bagian **Perangkat ini** muncul di sidebar. Periksa Pemantauan, Pengukuran, Konfigurasi dan Wi-Fi; masing-masing harus membuka halaman tugas sendiri.
4. Jangan menghentikan worker/consumer ketika operasi fisik masih berjalan. Setelah perangkat aman dan tidak ada operasi aktif, hentikan proses lama dengan Ctrl+C pada terminalnya dan jalankan ulang menggunakan [panduan hardware](dashboard-hardware-checklist.md). Processor PHP lama harus dimulai ulang untuk memuat perubahan backend. Panduan itu juga memuat pemeriksaan antrean sebelum worker dinyalakan.
5. Uji pembacaan terlebih dahulu. Gunakan **Perbarui kondisi**, lalu **Baca sensor**. Status harus bergerak dari antrean menuju selesai; waktu pembacaan baru muncul tanpa F5. Nilai tidak wajib berubah jika kondisi sensor tetap sama.
6. Pada Pemantauan, pilih interval 1 detik dan durasi 30 detik. Jalankan stream saat idle. Amati waktu dan nilai sensor, lalu hentikan dengan **Hentikan pemantauan** jika diperlukan. Layar menampilkan sampel terakhir yang sudah sampai backend; tidak menjamin setiap sampel MQTT tampil satu per satu.
7. Pada Pengukuran, ikuti pemeriksaan rig pada panduan hardware sebelum memulai. Aktifkan live sample. Amati status bernama, sumber status valve, sampel sementara dan hasil akhir. Pastikan hasil completed/stable tidak kembali aktif setelah selesai.
8. Buka Konfigurasi dan pilih **Baca konfigurasi**. Buka Wi-Fi dan pilih **Baca profil Wi-Fi**. Pembacaan tidak menyimpan perubahan konfigurasi. Jangan melakukan perubahan safety/jaringan hanya untuk menguji tata letak.
9. Buka Jadwal pengukuran: periksa pengulangan, hari, jam dan zona waktu. Jangan menyimpan jadwal aktif pada hardware saat uji manual masih berjalan. Uji pembuatan jadwal memakai simulator terpisah.
10. Periksa Riwayat pengukuran. Kartu outlet hanya merangkum halaman aktif; penanda gagal tidak boleh memiliki nilai purity hasil resmi. Periksa mode terang/gelap dan layar sempit.
11. Untuk pemulihan UI, hentikan hanya server web pada sesi uji yang tidak menjalankan operasi fisik. Layar harus menandai pembaruan terputus, mempertahankan data lama, lalu pulih setelah server dinyalakan. Jangan memakai skenario ini untuk menguji keselamatan hardware.

Catat nama aksi, status akhir, waktu penerimaan, apakah perlu F5, dan pesan error yang telah disensor. ID command dapat diambil dari detail jika ada masalah. Jangan mengirim password, `.env`, credential firmware atau log HIL mentah ke repository.

## Bukti dan pekerjaan lanjutan

- Pembaruan 13 Oktober: 83 test / 800 assertions Unit/Contract/Feature pada SQLite in-memory, 13 test JavaScript dan build Vite lulus. Source sudah diselaraskan ke WSL. Belum diuji ulang pada MySQL/broker/hardware dan browser visual tidak tersedia.
- Agen menjalankan 72 test / 718 assertions Unit/Contract/Feature menggunakan SQLite in-memory; 11 test JavaScript lulus; build Vite lulus pada 10 Oktober 2026.
- Test mencakup pemilihan pembacaan terbaru, metadata, derivasi/laporan valve, snapshot terlambat, sample setelah terminal, halaman terpisah, reset fault, scope outlet, jadwal dan pemulihan loop pembaruan.
- Test HTTP tidak menjalankan CSS/JavaScript browser. Browser tidak tersedia pada sesi agen; review visual desktop/mobile, latensi aktual, integrasi MySQL/Redis/broker dan HIL ulang belum dinyatakan lulus.
- Per 16 Oktober, perkiraan countdown stream dan durasi aman dari snapshot telah ditambahkan dengan batas bukti di atas. Grafik perjalanan sampel/progress yang lebih lengkap, filter periode/agregasi histori lintas halaman, dan gap Bab 28 lainnya tetap tercatat sebagai lanjutan. Tampilan baru tidak menyatakan seluruh dashboard atau gate production selesai.

## Review pembaruan 13 Oktober 2026

1. Tekan **Ctrl+F5** pada dashboard. Periksa teks **Pemantauan & Kendali**, ikon bulan/matahari, dan judul **Ringkasan & perangkat**. Uji kedua tema.
2. Klik atau fokuskan dengan Tab lalu Enter ikon **?** pada empat metrik dan judul **Daftarkan perangkat**. Keterangan harus terbaca; Escape atau klik di luar menutupnya. Periksa juga pada layar sempit.
3. Pada kolom pencarian di atas navigasi, coba nama perangkat, sebagian hardware ID, `schedule`, dan typo `konfigrasi` saat membuka detail perangkat. Menu Konfigurasi hanya muncul untuk akun yang memiliki izin. Gunakan panah atas/bawah, Enter, Tab, atau Escape. Hasil perangkat memerlukan minimal dua karakter. Pencarian nama toleran terhadap typo sederhana; ID hardware memakai substring tepat untuk menghindari salah target.
4. Buka **Lihat perangkat**. Submenu **Perangkat ini** berada langsung di bawah **Ringkasan & perangkat**, menjorok ke dalam dengan nama perangkat terpilih. Periksa delapan menu sesuai izin dan kemampuan scroll sidebar pada laptop. Kembali ke ringkasan: submenu harus hilang.
5. Bandingkan ringkasan/detail setelah keduanya dimuat ulang: status operasi memakai label sama (termasuk **Idle**), valve **Terbuka/Tertutup**, atau **Belum diketahui** tanpa laporan yang dapat dipakai. Label perintah valve bukan bukti sensor posisi fisik.
6. Pada sesi aman tanpa operasi hardware aktif, mulai ulang consumer memakai langkah terminal consumer pada [panduan hardware](dashboard-hardware-checklist.md) atau [panduan simulator](dashboard-simulator-checklist.md). Consumer lama tidak otomatis memuat kode PHP baru. Tidak perlu migration atau flash firmware untuk perubahan ini.
7. Dengan consumer/worker/perangkat target aktif, gunakan **Baca konfigurasi**. Setelah respons diterima, **Pesan terakhir (WIB)** harus maju tanpa refresh manual meskipun tidak ada sampel sensor baru. Waktu ini adalah penerimaan backend untuk semua pesan valid, termasuk duplikat/pesan tertunda; tidak membuktikan sensor baru dibaca atau perangkat masih online.
8. Di **Pemantauan**, gunakan **Baca sensor** dan **Perbarui kondisi**, lalu uji start/stop stream sesuai checklist sesi. **Riwayat pemantauan sensor** menampilkan hingga 20 perintah terkait, tetap terlihat sesudah selesai/gagal, dengan waktu pengiriman/respons. Command konfigurasi berada di **Riwayat aktivitas**, bukan riwayat sensor. Saat kosong harus ada petunjuk, bukan tabel tanpa isi.

Pencarian rekomendasi memakai pencocokan lokal/server yang deterministik, bukan AI eksternal. Pencarian isi JSON, data log, atau entitas owner/outlet secara global belum disediakan. Hasil dan navigasi tetap mengikuti hak akses akun.

### Latar dialog modal — 19 Oktober 2026

Dialog modal memakai backdrop gelap dengan blur 6 px (4 px pada layar maksimal 600 px). Isi dialog tetap tajam. Berlaku juga pada Detail teknis aksi dan stream yang memakai dialog bersama; tooltip dan toast tidak memicu backdrop. Browser tanpa dukungan blur tetap menampilkan lapisan gelap, dan preferensi reduced transparency menonaktifkan blur. Tidak menambah polling, pesan MQTT, dependency, atau perubahan permission.

### N₂ calculated dan keseimbangan kartu Pemantauan — 19 Oktober 2026

N₂ calculated menjadi metrik utama bersama O₂ terkalibrasi. Kalkulasi mengikuti Role Project V2.4: `100 − oxygen_calibrated_percent − measurement.other_gases_percent`; hanya tampilan di-clamp 0–100, tanpa menulis measurement resmi. Gas lain adalah asumsi konfigurasi, bukan gas yang diukur LuminOx. Nilai dan revisi konfirmasi ada di Informasi sensor & kalibrasi. Tanpa konfirmasi yang sesuai, N₂ menampilkan tanda kosong dan alasan, sementara pembacaan O₂ tetap tersedia.

Pembukaan dashboard tidak mengirim config.read. Bila konfigurasi gas lain belum tersedia untuk boot ini, pengguna berwenang memakai Konfigurasi → Baca konfigurasi, kemudian menerima pembacaan sensor berikutnya. Perbarui kondisi sendiri tidak membawa konfigurasi gas lain lengkap. Konfirmasi config.update baru digunakan setelah response completed yang cocok; applied_paths harus mencantumkan gas lain dan nilai berasal dari command yang dikonfirmasi. Urutan menggunakan uptime pada boot yang sama, dikurangi usia sampel bila tersedia. Setelah konfirmasi lebih baru, sampel lama tidak dihitung ulang menggunakan asumsi baru; tunggu pembacaan berikutnya. Config.read yang hanya memuat bagian lain tidak menggantikan dasar gas lain. Pengukuran resmi tetap mengikuti terminal completed/stable perangkat.

Empat nilai pendukung sensor berada dalam satu panel netral, empat kolom desktop dan 2×2 pada ponsel. Sumber dan waktu penerimaan berada dalam satu baris yang dapat membungkus. Kartu Kondisi perangkat dan Keselamatan tekanan sejajar mengikuti isi tertinggi ketika berdampingan, tanpa tinggi piksel tetap. Label Solenoid valve tetap menjelaskan keluaran perangkat, bukan sensor posisi fisik. Profil Wi-Fi memakai primary/backup/factory. Teks Tidak ada alarm mengacu pada nol alarm backend yang belum cleared, tidak membatalkan fault karena snapshot kosong. Tautan alarm dan footer kondisi dihapus; waktu snapshot tetap pada Detail kondisi perangkat/tooltip. Durasi clear tetap dalam ms dan bukan timer otomatis penghapusan fault.

Ringkasan sinkronisasi dan hasil aksi memakai satu footer; pesan gagal serta Detail teknis tetap tersedia. Toast sukses untuk tombol ringkasan dihilangkan agar hasil tidak ditampilkan dua kali. Tidak mengubah lifecycle maupun mekanisme penerimaan pembacaan.

Validasi: 41 test PHP / 351 assertions, 20 test JavaScript, build Vite dan whitespace lulus. Belum ada uji beban production, review visual browser langsung atau verifikasi Samsung A55/HIL.

### Penyelesaian teks Pemantauan — 19 Oktober 2026

Feedback tombol snapshot/sensor memakai awalan Aksi terakhir agar tidak dianggap status stream yang sedang berjalan. Penjelasan di Informasi sensor & kalibrasi dipadatkan; rumus, sifat gas lain sebagai asumsi, pemisahan hasil pemantauan dari hasil stable, waktu metadata, sumber faktor/usia/status dan ID pembacaan tetap tersedia. Keterangan status mengikuti metadata hanya ditampilkan jika sampel tidak membawa sensor_status. Tidak mengubah sumber data atau lifecycle.

### Koreksi pemisah footer dan render metadata — 19 Oktober 2026

Rangkaian hasil aksi memakai titik tengah: Aksi terakhir · Perbarui kondisi · Selesai. Status sinkronisasi dan hasil aksi memakai font 0,75 rem serta line-height sama; garis vertikal tipis memisahkan kedua kelompok pada desktop. Pada lebar maksimal 800 px kelompok disusun ke bawah tanpa garis vertikal. Directive Blade yang menempel pada kata usia sebelumnya tampil literal; kini klausa metadata memakai interpolasi ternary. Regresi memeriksa HTML halaman dan projection dengan maupun tanpa sensor_status.

Validasi penutupan 20 Oktober 2026: 94 test PHP Unit/Feature/Contract (950 assertions), 20 test JavaScript, dan build Vite lulus di WSL. Regresi metadata memeriksa dua sumber status sensor tanpa directive Blade tampil sebagai teks. Belum ada pengujian render otomatis Samsung A55 atau HIL tambahan.

## Tooltip sinkronisasi dan bantuan N₂ — 20 Oktober 2026

- Dashboard tersinkron menjadi pemicu tooltip bergaya sama dengan ikon tanda tanya: hover mouse, fokus keyboard, klik/ketukan; Escape/klik luar menutupnya. Tidak menambahkan ikon baru. Popup tidak mengubah tinggi footer.
- Footer desktop menyamakan tinggi baris sinkronisasi, hasil aksi dan Detail teknis. Pada layar sempit/error panjang, konten tetap boleh membungkus; target sentuh pointer kasar minimal 44 px.
- Metadata gas lain/revisi mengikuti konfirmasi relevan terbaru dari perangkat pada boot aktif, terpisah dari kesiapan sampel N₂. Jangan memasangkan asumsi baru dengan sampel lama. Revisi ini tetap bukan klaim revisi seluruh konfigurasi bila konfirmasi hanya menyangkut gas lain.
- Bantuan Baca konfigurasi muncul di samping Belum tersedia hanya saat konfigurasi diperlukan, sesuai config.view. Jika konfigurasi tersedia tetapi sampel belum cocok, bantuan menjadi Baca sensor sesuai devices.view_live. Pending memakai Membaca… dan tombol nonaktif. Respons konfigurasi memperbarui metadata; N₂ menunggu sampel yang sesuai. Tidak mengirim command otomatis atau menambah polling perangkat.

Validasi: 44 test PHP / 411 assertions, 20 test JavaScript, build Vite lulus. Fixture Chrome desktop terang/gelap membuktikan tinggi footer tetap dan font konsisten; hover/fokus/klik/Escape serta batas popup lulus. Fixture viewport 512 px tidak overflow. Review Samsung A55 fisik dan interaksi perangkat tetap belum diuji pada revisi ini.

## Kontrol konfigurasi dan pemulihan default — 26 Oktober 2026

- **Buka semua / Tutup semua** mengatur delapan kategori konfigurasi. Menutup kategori mempertahankan mode edit, nilai draf, dan penanda Belum disimpan. Validasi input membuka kategori yang bermasalah.
- **Pulihkan ke default** memakai `ConfigurationDefaults::profile()` dengan acuan Role Project V2.4. Tooltip menjelaskan acuan, default sementara TBD, dan pengecualian faktor/metode kalibrasi serta Wi-Fi. Pembaruan acuan berikutnya harus memperbarui profil dan pengujiannya sesuai revisi produk yang disahkan.
- Tinjauan membandingkan nilai terakhir tersimpan di database dengan default, hanya menampilkan parameter berbeda, dan meminta alasan. Tinjauan dapat dibaca offline; pengiriman memerlukan perangkat online/idle, revisi tersedia, serta izin config.update dan safety.configure. Draf lokal harus diselesaikan atau dibatalkan sebelum pemulihan.
- Pemulihan memakai command config.update berurutan per kategori, tanpa mengubah kontrak batas 20 perubahan per command. Tahap berikutnya menunggu terminal completed dan verifikasi revisi/nilai terbaru. Kegagalan atau hasil tidak pasti menghentikan tahapan; hasil sebagian tetap ditampilkan dan tidak di-rollback otomatis. Selama proses, editor dikunci dan navigasi diberi perlindungan beforeunload.
- Dialog teknis, rincian pengukuran/aktivitas, tinjauan, dan konfirmasi pembuangan mendukung klik area luar serta Escape. Gesture harus dimulai dan diakhiri di luar dialog; seleksi teks dari dalam ke luar tidak menutup. Menutup tinjauan mempertahankan draf/alasan, dan menutup konfirmasi pembuangan berarti melanjutkan edit. Escape pada tooltip terbuka di rincian pengukuran menutup tooltip terlebih dahulu.
- Bukti pengujian: 53 test JavaScript, 46 test PHP / 713 assertions, build Vite, fixture render 1 test / 11 assertions, dan 28 pemeriksaan Chrome headless dengan API mock. Desktop gelap dan layar sempit terang diperiksa. Belum merupakan pengujian perangkat/HIL.

## Tata letak bersama submenu perangkat - 26 Oktober 2026

- Nama submenu tampil pada navigasi atas; pengulangan di bawah nama perangkat dihapus pada seluruh delapan submenu Perangkat ini.
- Nama perangkat boleh membungkus dalam kolom fleksibel. Badge memiliki kolom kanan tersendiri sehingga ONLINE/OFFLINE tidak memindahkan posisi vertikalnya ketika teks berubah.
- Ringkasan operasi, area aksi perangkat, dan footer memakai struktur bersama pada Pemantauan, Pengukuran, Riwayat aktivitas, Konfigurasi, Wi-Fi, Kalibrasi, Alarm & keselamatan, serta Pembaruan firmware. Copy dan fungsi aksi dipertahankan. Hasil detail Wi-Fi tidak ikut disembunyikan ketika belum ada feedback command.
- Pada HP, jarak antarelemen ringkasan dan footer dirapatkan. Sinkronisasi dan feedback command ditumpuk tanpa gap tambahan; bantuan teks footer memakai tinggi minimum 32 px. Ukuran teks tetap.
- Buka semua/Tutup semua memakai chevron ganda turun/naik, tooltip title, dan aria-label. Tombol ikon 44 x 44 px berpasangan di kiri; Pulihkan ke default tetap di kanan dalam satu baris.
- Validasi: 40 test PHP / 636 assertions, build Vite, fixture render delapan submenu 1 test / 27 assertions. 85 pemeriksaan browser lokal/API mock lulus, mencakup desktop 1440 px, HP 390 px dengan emulasi sentuh, dan 320 px. Verifikasi perangkat fisik tetap terpisah.

## Penyempurnaan responsif dan kontrol sentuh (26 Oktober 2026)

- Ringkasan Status operasi, Operasi aktif, dan Pesan terakhir tetap tiga kolom dalam satu baris pada HP; kolom waktu lebih lebar dan isinya boleh membungkus. Aksi perangkat berada di bawah pada layar kecil, tetap di samping pada desktop.
- Sidebar menghapus label Perangkat ini dan nama perangkat di atas delapan submenu. Hanya submenu aktif mendapat penekanan aktif; kelompok tidak dilipat.
- Input angka memakai minus/plus berdampingan dengan target 44 px pada pointer sentuh, sementara desktop mempertahankan panah. Increment, wheel pada input aktif, keyboard, dan repeat hold tetap sama.
- Fokus bersama diperingan menjadi outline 2 px dengan offset 1 px. Indikator keyboard tetap terlihat.
- Buka semua/Tutup semua memakai tooltip bergaya pemulihan default. Hover/fokus desktop menampilkan bantuan; tahan sentuhan 500 ms menampilkan bantuan tanpa menjalankan aksi saat dilepas. Ketukan singkat menjalankan aksi; menyentuh area luar menutup bantuan. Draf tetap dipertahankan.
- Susunan form desktop dua kolom, copy status, dan lokasi aksi perangkat dipertahankan. Checklist hardware tidak diubah.

### Koreksi fokus field

Textbox, dropdown, dan textarea menggunakan border yang sudah ada (1 px) dengan warna accent saat fokus; tanpa outline luar atau box-shadow. Aturan bayangan khusus panel kontrol dihapus agar Konfigurasi, Kontrol pengukuran, dan Pantau sensor konsisten. Fokus tombol, checkbox/radio, dan navigasi keyboard tetap memakai indikator terpisah. Tidak mengubah ukuran field, nilai, atau perilaku input.

### Pencarian sidebar ringkas

Pencarian tidak aktif menampilkan ikon kaca pembesar dan Cari di dalam textbox tanpa judul visual di atasnya; nama aksesibel tetap Cari menu atau perangkat. Hover memberikan penjelasan pencarian nama/hardware ID/menu. Saat aktif, tooltip ditutup dan petunjuk serta hasil pencarian tetap lengkap. Keluar dari textbox tidak menghapus kueri pengguna.

## Workbench Wi-Fi (26 Oktober 2026)

- Baca profil Wi-Fi tetap di ringkasan perangkat. Header Profil Wi-Fi mengikuti Konfigurasi perangkat: Terakhir dibaca di bawah judul dan revisi bersama di kanan atas.
- Primary, Backup, Factory menggunakan kategori buka/tutup dan baris label-nilai seperti Konfigurasi. Diaktifkan adalah status profil; badge Sedang digunakan berasal dari active_slot pada respons Wi-Fi terakhir tersimpan, dengan tooltip konteks pembacaan. Factory hanya baca.
- Ubah membuka editor di profil terkait. Draf dilindungi saat berpindah/batal dan meninggalkan halaman; hasil tersimpan baru dinyatakan setelah terminal completed.
- Password wajib diketik ketika mengaktifkan/memperbarui profil enabled. Kosong tidak berarti mempertahankan password lama. Penonaktifan tidak mengirim SSID/password.
- Editor memakai grid dan jarak Konfigurasi, dengan ikon mata di dalam input password. Alasan perubahan diisi di dialog tinjauan, bukan di editor; alasan tetap tersedia saat kembali mengedit.
- Tinjauan hanya menampilkan perubahan status/SSID serta keterangan penggantian password tanpa nilainya, jumlah parameter, revisi dasar, dan batas verifikasi. Offline boleh meninjau, tidak boleh mengirim. Buang perubahan memakai tombol danger dan fokus awal Lanjut mengedit; Escape/klik luar mempertahankan draf.
- Ikon mata per profil meminta hanya password slot terkait melalui parameter API slot. Backend mengisi purpose audit otomatis; permission wifi.view_secret, scope owner/perangkat, dan respons no-store tetap berlaku. Akses lama tanpa slot tetap memerlukan purpose eksplisit.
- Tidak ada penghitung 60 detik. Ikon mata menyembunyikan kembali password; melipat profil, mengganti tampilan profil, atau meninggalkan halaman membersihkan nilai dan membatalkan pembacaan yang masih berjalan. Tidak menyimpan password ke localStorage.
- Metadata berasal dari respons completed yang sudah tersimpan: last_read_at memakai waktu penerimaan backend dari pembacaan Wi-Fi terakhir, active_slot memakai respons read/update terakhir. verified_at tidak digunakan sebagai waktu pembacaan. Jika metadata historis belum ada, profil tersimpan tetap ditampilkan tanpa membuat waktu atau slot aktif fiktif. Tidak memerlukan migration.
- Pada pemuatan awal hanya profil yang sedang digunakan terbuka; jika slot aktif belum tersedia, Primary menjadi tampilan awal. Pilihan buka/tutup pengguna dipertahankan selama sesi tampilan.
- Baris profil dirapatkan dan ikon mata memakai tampilan ringan tanpa tooltip visual, dengan nama aksesibel tetap tersedia. Target sentuh tetap 44 px. Gaya field nonaktif mengikuti Kontrol pengukuran.
- Editor menampilkan batas SSID 1–32 karakter dan password 8–64 karakter di bawah input sesuai V2.4. Ketentuan password wajib saat profil diaktifkan dipindah ke bantuan hover pada label Password jaringan. Label batas verifikasi memakai bantuan hover bersama, dengan rentang 10–120 detik tetap terlihat. Kesalahan field dan alasan perubahan tampil inline dalam bahasa Indonesia.
- Tinjau perubahan tidak menjalankan tinjauan ketika tidak ada perubahan profil. Tombol memakai aria-disabled agar percobaan klik/keyboard masih dapat menjelaskan alasannya: keterangan netral Belum ada perubahan profil baru muncul setelah dicoba dan dibersihkan ketika input berubah. Saat proses berjalan atau data belum tersedia, tombol memakai disabled native. Perubahan batas verifikasi saja tidak dihitung sebagai perubahan profil tersimpan.
- Feedback validasi lokal dipisahkan dari hasil command. Saat menunggu, badge dan tombol menyebut Menunggu verifikasi; pesan penerimaan memakai gaya netral tanpa toast antrean ganda. Hasil gagal tetap tersedia ketika draf dikoreksi, termasuk penjelasan WIFI_VERIFY_TIMEOUT. Sukses hanya mengikuti completed; hasil belum terkonfirmasi tidak dinyatakan sukses. Label Terakhir dibaca tetap mengacu pada pembacaan terakhir, meskipun revisi berubah setelah penyimpanan.

## Konsistensi komponen pengaturan (27 Oktober 2026)

Ketentuan berikut memperbarui perilaku feedback dan tahap proses pada catatan sebelumnya:

- Feedback mempunyai jenis eksplisit: informasi/proses netral, berhasil hijau, peringatan kuning, gagal merah. Default feedback tidak lagi berarti berhasil. Hasil akhir belum diterima ditampilkan sebagai peringatan, terpisah dari failed yang telah dilaporkan perangkat.
- Wi-Fi dan Konfigurasi memakai footer hasil pada profil/kategori terkait, baik saat mengedit maupun membaca. Detail teknis menampilkan respons percobaan pada profil/kategori tersebut dan tetap teredaksi. Kegagalan membuka password ditampilkan dekat password, tanpa mengganti hasil command; kegagalan membaca profil ditampilkan sebagai error pada area profil.
- Badge dan tombol mengikuti tahap Mengirim, Dalam antrean, Menunggu perangkat, lalu Memverifikasi untuk Wi-Fi atau Menunggu hasil perangkat untuk Konfigurasi. Completed mengakhiri proses; tidak ada persentase kemajuan perangkat yang dibuat dari waktu tunggu browser.
- Pesan gagal diawali konteks Percobaan terakhir gagal. Koreksi input membersihkan validasi lokal yang tidak relevan, tetapi mempertahankan hasil percobaan sebelumnya. Pengiriman baru menggantikan hasil sebelumnya dengan proses terbaru.
- Konfigurasi dan Wi-Fi menggunakan aria-disabled pada Tinjau perubahan ketika tidak ada perubahan. Percobaan klik/keyboard menampilkan keterangan netral di dekat tombol tanpa mengirim atau membuka dialog. Saat busy/data belum tersedia, native disabled tetap berlaku.
- Validasi angka dan alasan perubahan Konfigurasi, alasan pemulihan default, serta kontrol Pengukuran tampil inline dalam bahasa Indonesia, dengan aria-invalid, keterangan terhubung ke field, dan fokus ke field pertama yang bermasalah. Validasi server tetap berlaku.
- Label Terakhir dibaca berarti waktu penerimaan respons pembacaan completed terakhir pada kedua submenu. Penyimpanan memperbarui revisi/nilai tetapi tidak mengganti waktu pembacaan. Tanpa respons historis, waktu tidak ditebak dari synced_at atau verified_at.
- Konflik revisi Wi-Fi mempertahankan draf. Muat nilai terakhir dibaca menyediakan konfirmasi sebelum mengganti draf dengan data tersimpan terbaru; aksi ini tidak mengirim command perangkat.
- Lebar area nilai/editor, jarak label/input/bantuan, footer, serta gaya disabled memakai aturan bersama. Field hanya baca tetap berbeda dari field yang sementara terkunci. Form tetap dua kolom pada desktop dan satu kolom pada layar kecil.
- Isian Wi-Fi terkunci selama pengiriman, tetapi password yang sudah terlihat masih dapat disembunyikan. Setelah disembunyikan, reveal input terkunci sampai proses selesai. Aksi tampilan ini tidak mengubah payload, audit password tersimpan, atau menambahkan timer.

## Validasi online: hasil aksi dan status koneksi (3 November 2026)

Badge koneksi mengikuti projection perangkat; footer Kontrol perangkat menunjukkan hasil permintaan terakhir dalam sesi. Setelah ping selesai, perubahan badge menjadi Offline tidak mengubah pesan "Perangkat merespons." Hasil terminal historis tidak dimunculkan kembali saat reload; command yang masih pending dipulihkan.

Ping tetap memakai acceptance window 15 detik. Footer memakai `expires_at`, `published_at`, dan waktu server (`meta.server_time` pada API command, `serverTime` pada projection, serta `NP_SERVER_TIME` saat halaman dimuat). Browser memakai elapsed monotonic agar perbedaan jam HP/laptop tidak menyebabkan peringatan palsu. Satu timer lokal mengubah pesan ketika batas tercapai; tidak ada tambahan polling atau publish MQTT. Status resmi expired tetap berasal dari backend.

| Kondisi | Pesan setelah awalan Validasi online |
|---|---|
| Queued | Menunggu pengiriman. |
| Published | Menunggu respons perangkat… |
| Published, status terakhir offline saat memulai | Status terakhir offline. Menunggu respons… |
| Published tanpa respons setelah batas penerimaan | Belum ada respons perangkat. |
| Batas lewat tanpa bukti pengiriman | Pengiriman belum terkonfirmasi. |
| Expired, pernah published | Tidak ada respons hingga batas waktu. |
| Publish failed | Permintaan gagal dikirim. |
| Completed | Perangkat merespons. |
| Rejected | Permintaan ditolak perangkat. |
| Failed | Validasi gagal. |
| Terminal timeout | Hasil validasi belum diterima. |
| Pemeriksaan backend terputus saat menunggu | Pemeriksaan respons terputus. |

Pesan peringatan bukan terminal command: loading dan pencegahan klik berulang tetap mengikuti status pending. Respons sah yang terlambat dapat memperbarui expired menjadi hasil perangkat. Pembaruan command yang lebih lama tidak boleh menimpa hasil lebih baru. Pembaruan projection yang berhasil dapat memulihkan pesan setelah polling terputus.

Pengujian pengguna: jalankan satu ping ketika perangkat offline; periksa pesan menunggu, peringatan setelah batas penerimaan, lalu expiry dari scheduler dan tombol kembali tersedia. Uji terpisah saat online untuk hasil sukses. Jangan menganggap pesan tanpa respons sebagai bukti pasti perangkat mati: antrean, broker, consumer, dan jaringan juga memengaruhi respons.


## Firmware & OTA: revisi 12 November 2026

Pustaka firmware dan submenu pembaruan perangkat mengikuti [rancangan dan status workbench OTA](firmware-ota-workbench.md). Lingkungan hanya staging/production sebagai administrasi; identitas upload komposit dipertahankan, promosi dicatat, dan archived dapat kembali ke draft. Tooltip, waktu, dialog, feedback serta layout HP memakai pola dashboard bersama. Pengaturan role khusus ditunda. Setelah WSL pulih, 11 test OTA dan 47 regresi backend lulus; migration dan sinkronisasi source/asset runtime telah diterapkan dengan backup. Preview dinyatakan sementara sesuai secara UI oleh pengguna. Pengujian upload nyata dan OTA perangkat belum dilakukan.
