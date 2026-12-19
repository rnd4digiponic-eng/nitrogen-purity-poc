# Manajemen Repository

- `main`: release yang sudah tervalidasi.
- `develop`: integrasi perubahan berikutnya.
- Feature branch pendek: `feature/<ringkas>` atau `fix/<ringkas>`.
- Kontrak, firmware, backend, simulator, dan test yang terdampak harus berubah dalam satu pull request.
- Jangan commit `.env`, factory credential, token, private key, Wi-Fi password, atau BIN production.
- Tag firmware mengikuti semantic version, misalnya `firmware-v1.0.0`.
- Perubahan behavior kontrak memerlukan revisi dokumen dan migration plan.
