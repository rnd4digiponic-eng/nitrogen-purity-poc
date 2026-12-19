# Arsitektur

## Aliran sistem

```mermaid
flowchart TB
    Dashboard --> API[Laravel API]
    POS --> API
    API <--> DB[(MySQL)]
    API --> Redis[(Redis queue)]
    Redis --> Publisher[Command publisher]
    Publisher --> Broker[MQTT broker]
    Broker <--> ESP32[ESP32 + LuminOx]
    Broker --> Consumer[MQTT consumer]
    Consumer --> DB
    Consumer --> Realtime[Realtime projection]
    Realtime --> Dashboard
```

Dashboard dan POS tidak mempunyai credential broker. Backend mengotorisasi aksi, menyimpan lifecycle command, lalu worker melakukan transport MQTT. Firmware tetap menjadi pemilik state fisik dan keselamatan.

## Process backend

- Web/API: HTTP, dashboard, authorization, POS.
- Queue worker: publish command dan pekerjaan asynchronous.
- MQTT consumer: response/event, deduplikasi, projection.
- Scheduler: membuat measurement terjadwal.
- Realtime: menyampaikan projection kepada browser.

Semua process menggunakan codebase Laravel yang sama, tetapi dijalankan terpisah agar kegagalan satu process tidak menghentikan process lain.

## Task firmware

| Core 0 | Core 1 |
|---|---|
| SensorTask: UART/parser | ControlTask: FSM, pressure, solenoid |
| NetworkTask: Wi-Fi/MQTT/NTP | ApplicationTask: JSON/command/storage |
| OtaTask: HTTPS/flash, on-demand | BuzzerTask dan LcdDebugTask |

Komunikasi antartask memakai queue typed. MQTT callback tidak melakukan JSON parsing. Hanya ControlTask yang menulis GPIO25.

## Sumber kebenaran

- ESP32: state fisik, FSM, aktuator, active operation.
- MySQL: identitas bisnis, histori, command lifecycle, projection terakhir.
- NVS/LittleFS: konfigurasi efektif, terminal replay, outbox mandatory.
- Private storage: bytes BIN; MySQL hanya menyimpan metadata.
