# Kontrak MQTT

## Topik

| Path | Arah | QoS | Retained |
|---|---|---:|---|
| `nitropurity/{hardware_id}/command` | Backend → device | 1 | Tidak |
| `nitropurity/{hardware_id}/response` | Device → backend | 1 | Tidak |
| `nitropurity/{hardware_id}/event` | Device/LWT → backend | 1 penting, 0 live sample | Hanya `device.connection` |

`hardware_id` harus cocok `^[0-9a-f]{12}$`. Parser worker menolak slash tambahan, suffix lain, uppercase, dan command pada subscriber response/event.

## Lifecycle

- Command cepat: satu terminal `completed`, `rejected`, atau `failed`.
- Command asynchronous: `accepted`, lalu tepat satu `completed` atau `failed`.
- Semua response memakai `message_id` dan `name` command.
- Event tidak menggandakan terminal response.
- Duplicate command tidak mengulang aksi; firmware mereplay terminal tersimpan.

## Counter event

- `sequence` bertambah saat event baru dibuat per boot; retry tidak mengubahnya.
- `connection_seq` bertambah sebelum setiap MQTT CONNECT attempt.
- LWT memakai `sequence=0` dan `connection_seq` attempt tersebut.
- `device.booted` dibuat sekali per physical boot dan diretry immutable sampai PUBACK.

## Katalog

Command: `device.ping`, `device.snapshot.read`, `device.restart`, `measurement.start`, `measurement.cancel`, `sensor.read`, `sensor.stream.start`, `sensor.stream.stop`, `config.read`, `config.update`, `wifi.config.read`, `wifi.config.update`, `calibration.auto.start`, `calibration.manual.apply`, `fault.reset`, `firmware.update`.

Event: `device.connection`, `device.booted`, `wifi.connected`, `wifi.disconnected`, `mqtt.connected`, `mqtt.disconnected`, `fsm.changed`, `measurement.sample`, `sensor.stream.sample`, `sensor.connection_lost`, `sensor.connection_restored`, `sensor.error`, `alarm.raised`, `alarm.cleared`, `firmware.update.progress`, `firmware.update.downloaded`.

Schema executable berada pada `contracts/mqtt`. Batas payload adalah 4096 byte.
