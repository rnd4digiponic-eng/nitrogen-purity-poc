export const escapeFirmwareText = value => String(value ?? '—').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const messages = {
    FIRMWARE_ARTIFACT_EXISTS:'BIN dengan versi, lingkungan, dan checksum yang sama sudah ada dalam pustaka.',
    FIRMWARE_PRODUCTION_EXISTS:'BIN yang sama sudah mempunyai record production. Gunakan record tersebut; histori tidak digabungkan.',
    FIRMWARE_DEPLOYMENT_PENDING:'Firmware masih digunakan oleh pembaruan yang belum selesai. Periksa hasilnya sebelum mengarsipkan.',
    FIRMWARE_PROMOTION_NOT_ALLOWED:'Promosi tersedia untuk firmware staging yang berstatus released.',
    FIRMWARE_STATUS_TRANSITION_INVALID:'Perubahan status tidak diizinkan. Muat ulang rincian firmware.',
    FIRMWARE_RESTORE_REASON_REQUIRED:'Isi alasan pemulihan arsip.',
    FIRMWARE_NOT_RELEASED:'Firmware sudah tidak tersedia untuk pembaruan. Muat ulang daftar.',
    FIRMWARE_DOWNGRADE_NOT_ALLOWED:'Versi tujuan lebih rendah. Tinjau ulang dan konfirmasikan downgrade.',
    DEVICE_OFFLINE:'Perangkat offline. Hubungkan perangkat sebelum memulai pembaruan.',
    DEVICE_BUSY:'Perangkat sedang menjalankan operasi lain. Tunggu hingga idle.',
};
export function firmwareError(error) {
    const data = error.response?.data;
    const detail = data?.error?.message || data?.message || data?.error?.code || '';
    for (const [code, text] of Object.entries(messages)) if (detail.includes(code) || data?.error?.code === code) return text;
    const fields = data?.errors || data?.error?.details?.errors || data?.error?.details;
    if (fields) return Object.values(fields).flat().join(' ');
    return detail || 'Permintaan belum dapat dikonfirmasi. Periksa koneksi dan status terbaru sebelum mencoba kembali.';
}
