# Device simulator

Simulator Node.js ini memakai tiga topik final yang sama dengan firmware dan sengaja menerapkan lifecycle `accepted → completed/failed`, ID operasi dari `message_id`, deduplikasi sederhana, urutan event per boot, `connection_seq`, LWT retained, serta skenario pressure trip.

Salin `.env.example`, export variabelnya, jalankan `npm ci`, lalu `npm start`. Gunakan `npm test` untuk test tanpa broker. Skenario dapat dipilih melalui `SIM_SCENARIO`.
