# Preview Firmware & OTA

Buka `firmware-ota.html` langsung melalui browser. File menggunakan stylesheet dashboard dari `backend/resources/css/dashboard.css`; JavaScript dan CSS tambahan berada di direktori yang sama. Tidak memerlukan backend atau koneksi internet.

Preview ini merupakan rancangan UI untuk ditinjau, bukan implementasi OTA operasional. Semua data, identitas, versi, waktu, dan checksum adalah contoh. Aksi hanya mengubah data dalam memori browser; mengubah pilihan keadaan atau memuat ulang halaman mengembalikan fixture. Tidak ada request API, upload BIN, publish MQTT, atau perubahan data proyek.

## Cara meninjau

1. Gunakan pilihan **Halaman** untuk berpindah antara Firmware & OTA dan Pembaruan perangkat.
2. Gunakan pilihan **Keadaan** untuk melihat pustaka kosong, hanya draft, siap diperbarui, proses download, menunggu hasil setelah restart, berhasil, gagal, hasil belum diterima, offline, sibuk, dan downgrade.
3. Gunakan tombol tema serta ukuran browser desktop/HP untuk meninjau komposisi.
4. Buka Unggah firmware baru, pilih **Isi contoh unggahan**, kemudian **Unggah & validasi** untuk melihat alur draft. Validasi BIN server tidak disimulasikan sebagai pemeriksaan keamanan nyata. Pemilihan manifest lokal hanya membaca versi JSON di browser.
5. Buka Rincian untuk meninjau metadata, catatan rilis, rilis, arsip, pemulihan ke draft, promosi staging ke production, serta hapus draft. Promosi/pemulihan memerlukan catatan dan mencatat perubahan selama sesi preview. Tombol Unduh menjelaskan perilaku rancangan; preview tidak menyediakan BIN.
6. Pada halaman perangkat, pilih versi dan buka Tinjau pembaruan. Downgrade memerlukan checkbox. Konfirmasi hanya berpindah ke fixture proses download; hasil akhirnya dipilih lewat kontrol Keadaan, bukan timer keberhasilan buatan.

## Batas rancangan

- Preview diselaraskan dengan keputusan 11 November 2026: staging/production sebagai administrasi; identitas versi + lingkungan + checksum, promosi dan pemulihan arsip. Record firmware menggunakan project nitropurity yang sama. Validasi keamanan BIN tidak dilakukan oleh preview.
- Contoh histori hanya satu halaman. Pagination server, izin pengguna, pembaruan realtime, upload progress, dan lifecycle perangkat belum diimplementasikan dalam preview.
- Status hasil akhir belum diterima tidak menyatakan pembaruan gagal atau perangkat offline.
- Label fase mengikuti bukti yang tersedia: angka 100% hanya unduhan; keberhasilan memerlukan hasil terminal setelah boot sesuai Role Project V2.4.
- Source backend/dashboard sedang diterapkan terpisah; status pengujian dan hambatan runtime ada di [workbench OTA](../firmware-ota-workbench.md). Preview ini sendiri tidak mengubah backend, firmware, atau scheduler.
