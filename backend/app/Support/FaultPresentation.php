<?php

namespace App\Support;

final class FaultPresentation
{
    /** Role Project V2.4 chapter 30. Unknown codes remain visible without raw device messages. */
    public static function label(string $code): string
    {
        return [
            'PRESSURE_WARNING'=>'Tekanan mencapai batas peringatan',
            'PRESSURE_OVER_LIMIT'=>'Tekanan melewati batas trip',
            'PRESSURE_SENSOR_INVALID_DURING_FLOW'=>'Pembacaan tekanan tidak valid saat aliran aktif',
            'SENSOR_FRAME_TIMEOUT'=>'Data sensor tidak diterima dalam batas waktu',
            'SENSOR_SAMPLE_STALE'=>'Pembacaan sensor sudah terlalu lama',
            'LUMINOX_FRAME_OVERFLOW'=>'Frame sensor melebihi kapasitas',
            'LUMINOX_INVALID_FRAME'=>'Format data sensor tidak valid',
            'LUMINOX_STATUS_ERROR'=>'Sensor melaporkan gangguan',
            'LUMINOX_VALUE_OUT_OF_RANGE'=>'Nilai sensor di luar rentang',
            'SOLENOID_CONTROL_ERROR'=>'Gangguan kontrol solenoid valve',
            'CONFIG_CORRUPT'=>'Konfigurasi tersimpan tidak valid',
            'NVS_WRITE_FAILED'=>'Penyimpanan perangkat gagal',
            'CALIBRATION_NVS_WRITE_FAILED'=>'Penyimpanan faktor kalibrasi gagal',
            'OUTBOX_STORAGE_ERROR'=>'Penyimpanan pesan perangkat bermasalah',
            'OUTBOX_FULL'=>'Antrean pesan perangkat penuh',
            'ACTIVE_OPERATION_RECORD_CORRUPT'=>'Catatan pemulihan operasi tidak valid',
            'INBOUND_BUFFER_EXHAUSTED'=>'Buffer penerimaan perangkat penuh',
            'WIFI_ROLLBACK_FAILED'=>'Pemulihan profil Wi-Fi gagal',
            'MQTT_CONNECT_FAILED'=>'Koneksi MQTT gagal',
            'MQTT_PUBLISH_FAILED'=>'Pengiriman MQTT gagal',
            'MQTT_SUBSCRIBE_FAILED'=>'Langganan MQTT gagal',
        ][$code] ?? 'Gangguan perangkat';
    }
}
