export const terminalStatuses = new Set(['completed', 'rejected', 'failed', 'expired', 'terminal_timeout', 'publish_failed']);

export function statusLabel(status) {
    return ({queued: 'Dalam antrean', published: 'Dikirim, menunggu perangkat', accepted: 'Diterima perangkat',
        completed: 'Selesai', failed: 'Gagal', rejected: 'Ditolak perangkat', expired: 'Batas penerimaan habis',
        terminal_timeout: 'Hasil akhir belum diterima', publish_failed: 'Gagal dikirim',
        downloading: 'Mengunduh firmware', downloaded: 'Unduhan selesai, menunggu hasil setelah reboot'})[status] ?? status ?? 'Tersimpan';
}

export function redact(value) {
    if (Array.isArray(value)) return value.map(redact);
    if (value !== null && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key,
            /password|token|authorization|wire_payload|^url$/i.test(key) ? '[disembunyikan]' : redact(item)]));
    }
    return value;
}

export function actionDisabledReason(context, exclusive = false, measurement = false) {
    if (context.status !== 'active' || context.online !== 'online') return 'Perangkat belum online. Aksi belum tersedia.';
    if (exclusive && (context.fsm !== 'idle' || context.operation)) return 'Tunggu perangkat idle dan operasi sebelumnya selesai.';
    if (measurement && !context.assigned) return 'Tetapkan owner dan outlet sebelum melakukan pengukuran.';
    return '';
}

export function errorMessage(error) {
    if (error.code === 'BROWSER_CRYPTO_UNAVAILABLE') return 'Browser tidak mendukung pembuatan identitas permintaan. Gunakan browser terbaru atau akses melalui HTTPS. Permintaan belum dikirim.';
    if (error.code === 'ECONNABORTED') return 'Server belum merespons. Periksa riwayat perintah sebelum mencoba ulang; permintaan mungkin sudah diterima.';
    const data = error.response?.data;
    const errors = data?.errors ?? data?.error?.details?.errors;
    if (errors && typeof errors === 'object') return Object.values(errors).flat().join('\n');
    if (error.response?.status === 419) return 'Sesi telah kedaluwarsa. Muat ulang halaman lalu masuk kembali.';
    if (error.response?.status === 403) return 'Akun Anda tidak memiliki izin untuk tindakan ini.';
    return data?.error?.message ?? data?.message ?? data?.error?.code ?? 'Tidak dapat menyelesaikan permintaan. Periksa koneksi lalu coba kembali.';
}
