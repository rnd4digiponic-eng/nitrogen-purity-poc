# Panduan HIL Trigger Seluruh Command MQTT — Role Project V2.4

Dokumen ini adalah panduan eksekusi dan pencatatan hasil pengujian *hardware-in-the-loop* (HIL) untuk 16 command MQTT Nitrogen Purity. Acuan kontraknya adalah **Nitrogen Purity Role Project V2.4** dan implementasi firmware sampai **Stage 8.2 Cadence & Retry Policy**.

Dokumen ini tidak mengubah Role Project, boot display, carousel LCD, atau perilaku Stage 7.4 R1.

## 1. Tujuan dan aturan kelulusan

Untuk setiap command, simpan:

1. JSON command yang dipublish;
2. semua message pada topik `response` dengan `message_id` yang sama;
3. event yang terjadi selama skenario;
4. log serial dan observasi LCD/buzzer/valve jika relevan;
5. hasil akhir: `PASS`, `FAIL`, atau `BLOCKED` beserta alasan.

Aturan lifecycle:

- command cepat menghasilkan tepat satu terminal response: `completed`, `rejected`, atau `failed`;
- command asynchronous yang lolos admission menghasilkan `accepted`, lalu tepat satu terminal `completed` atau `failed` dengan `message_id` dan `name` yang sama;
- `accepted` belum berarti operasi selesai;
- event tidak boleh menggantikan atau menduplikasi terminal response;
- duplicate command tidak boleh mengeksekusi ulang aksi fisik; firmware harus mereplay terminal yang tersimpan;
- `measurement_id`, `stream_id`, dan `calibration_id` adalah `message_id` command pemulainya.

## 2. Peringatan keselamatan dan kerahasiaan

Jangan menjalankan skenario yang membuka valve, menaikkan pressure, mengubah Wi-Fi, kalibrasi, restart, atau OTA sebelum rig berada pada kondisi aman.

- Pastikan solenoid/relay dapat ditutup secara fail-safe dan operator dapat memutus daya.
- Uji pressure hanya pada rig terkendali dengan regulator, restrictor, relief, dan instrumen referensi yang sesuai.
- Jangan menggunakan batas sensor 1200 mbar sebagai izin memberi tekanan sebesar itu pada sistem.
- `wifi.config.read` mengembalikan password plaintext. Jangan mengunggah atau membagikan log mentahnya. Ganti nilai `password` dengan `***REDACTED***` sebelum mengirim log untuk analisis.
- URL OTA bertanda tangan, token, username, dan password MQTT juga harus disamarkan.
- `calibration.manual.apply` mengubah provenance kalibrasi menjadi `manual`, walaupun angka faktornya sama. Jalankan hanya bila perubahan itu disetujui.

## 3. Persiapan PowerShell

Gunakan PowerShell dan pastikan `mosquitto_pub` serta `mosquitto_sub` dapat dipanggil dari terminal.

### 3.1 Konfigurasi dan helper

Salin seluruh blok ini ke satu terminal PowerShell. Helper membuat UUID v4 lowercase, `issued_at`, dan `expires_at` secara otomatis. Payload dikirim melalui stdin (`-l`) agar tanda petik JSON tidak rusak oleh parsing command line Windows.

```powershell
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

# Sesuaikan nilai berikut.
$Broker     = "46.250.238.159"
$Port       = 1884
$HardwareId = "489d312fa224"

# Kosongkan bila broker tidak memakai autentikasi.
$MqttUser = ""
$MqttPassword = $env:NITRO_MQTT_PASSWORD

$CommandTopic  = "nitropurity/$HardwareId/command"
$ResponseTopic = "nitropurity/$HardwareId/response"
$EventTopic    = "nitropurity/$HardwareId/event"

function Get-NitroMqttArgs {
    $argsList = @("-h", $Broker, "-p", "$Port")
    if (-not [string]::IsNullOrWhiteSpace($MqttUser)) {
        $argsList += @("-u", $MqttUser)
        if (-not [string]::IsNullOrEmpty($MqttPassword)) {
            $argsList += @("-P", $MqttPassword)
        }
    }
    return $argsList
}

function New-NitroCommand {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [Parameter(Mandatory = $true)][AllowEmptyCollection()][object]$Data,
        [ValidateRange(1, 600)][int]$TtlSeconds = 60,
        [string]$MessageId = ""
    )

    $issued = [DateTime]::UtcNow
    if ([string]::IsNullOrWhiteSpace($MessageId)) {
        $MessageId = [Guid]::NewGuid().ToString().ToLowerInvariant()
    }

    return [ordered]@{
        message_id = $MessageId
        name       = $Name
        issued_at  = $issued.ToString("yyyy-MM-ddTHH:mm:ss.fffZ")
        expires_at = $issued.AddSeconds($TtlSeconds).ToString("yyyy-MM-ddTHH:mm:ss.fffZ")
        data       = $Data
    }
}

function Publish-NitroCommand {
    param([Parameter(Mandatory = $true)][object]$Command)

    $json = $Command | ConvertTo-Json -Depth 12 -Compress
    $length = [Text.Encoding]::UTF8.GetByteCount($json)
    if ($length -gt 4096) {
        throw "Payload $length byte melebihi batas 4096 byte."
    }

    $mqttArgs = Get-NitroMqttArgs
    Write-Host "COMMAND message_id=$($Command.message_id) name=$($Command.name) bytes=$length"
    Write-Host $json
    $json | & mosquitto_pub @mqttArgs -t $CommandTopic -q 1 -l
    if ($LASTEXITCODE -ne 0) {
        throw "mosquitto_pub gagal dengan exit code $LASTEXITCODE"
    }
    return $Command
}

function Send-NitroCommand {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [Parameter(Mandatory = $true)][AllowEmptyCollection()][object]$Data,
        [ValidateRange(1, 600)][int]$TtlSeconds = 60,
        [string]$MessageId = ""
    )

    $command = New-NitroCommand -Name $Name -Data $Data -TtlSeconds $TtlSeconds -MessageId $MessageId
    return Publish-NitroCommand -Command $command
}

function Send-NitroRaw {
    param([Parameter(Mandatory = $true)][string]$Payload)
    $mqttArgs = Get-NitroMqttArgs
    $Payload | & mosquitto_pub @mqttArgs -t $CommandTopic -q 1 -l
    if ($LASTEXITCODE -ne 0) {
        throw "mosquitto_pub gagal dengan exit code $LASTEXITCODE"
    }
}

function Get-NitroCadenceReport {
    param(
        [Parameter(Mandatory = $true)][string]$LogFile,
        [Parameter(Mandatory = $true)][ValidateSet("sensor.stream.sample", "measurement.sample")][string]$EventName,
        [Parameter(Mandatory = $true)][ValidateSet("stream_id", "measurement_id")][string]$IdField,
        [Parameter(Mandatory = $true)][string]$OperationId
    )

    $events = @(
        Get-Content -Path $LogFile | ForEach-Object {
            $jsonStart = $_.IndexOf("{")
            if ($jsonStart -ge 0) {
                try { $_.Substring($jsonStart) | ConvertFrom-Json } catch { }
            }
        } | Where-Object {
            $_.name -eq $EventName -and $_.data.$IdField -eq $OperationId
        } | Sort-Object uptime_ms
    )

    $gaps = @()
    for ($i = 1; $i -lt $events.Count; $i++) {
        $gaps += [uint32]($events[$i].uptime_ms - $events[$i - 1].uptime_ms)
    }
    $stats = if ($gaps.Count -gt 0) { $gaps | Measure-Object -Minimum -Maximum -Average } else { $null }

    [pscustomobject]@{
        event_name    = $EventName
        operation_id = $OperationId
        event_count   = $events.Count
        first_uptime  = if ($events.Count) { $events[0].uptime_ms } else { $null }
        last_uptime   = if ($events.Count) { $events[-1].uptime_ms } else { $null }
        min_gap_ms    = if ($stats) { [math]::Round($stats.Minimum, 1) } else { $null }
        average_gap_ms= if ($stats) { [math]::Round($stats.Average, 1) } else { $null }
        max_gap_ms    = if ($stats) { [math]::Round($stats.Maximum, 1) } else { $null }
        gaps_ms       = $gaps -join ","
    }
}
```

Semua contoh dalam dokumen memakai TTL 60 detik. Nilai ini sesuai window default V2.4: mutating/start harus 30–600 detik, sedangkan read-only/safe-stop harus lebih dari 0 sampai 600 detik.

### 3.2 Monitor response dan event

Buka terminal PowerShell kedua:

```powershell
$Broker     = "46.250.238.159"
$Port       = 1884
$HardwareId = "489d312fa224"
$ResponseTopic = "nitropurity/$HardwareId/response"
$EventTopic    = "nitropurity/$HardwareId/event"

mosquitto_sub -h $Broker -p $Port `
  -t $ResponseTopic `
  -t $EventTopic `
  -q 1 -v
```

Jika memakai autentikasi, tambahkan `-u USERNAME -P PASSWORD`. Untuk menyimpan log:

```powershell
$LogFile = ".\hil-command-$((Get-Date).ToUniversalTime().ToString('yyyyMMdd-HHmmssZ')).log"
mosquitto_sub -h $Broker -p $Port -t $ResponseTopic -t $EventTopic -q 1 -v |
  Tee-Object -FilePath $LogFile
```

Jangan memakai file log yang berisi hasil `wifi.config.read` sebelum password disensor.

### 3.3 Monitor serial

Buka terminal ketiga:

```powershell
pio device monitor -p COM3 -b 115200 -f time
```

### 3.4 Baseline sebelum setiap kelompok uji

Pastikan:

- LCD menunjukkan `W+ M+`;
- snapshot menunjukkan `time_valid:true` pada response;
- FSM `idle`, `solenoid_open:false`, dan tidak ada operasi aktif;
- sensor valid/fresh untuk uji measurement atau kalibrasi;
- tidak ada fault yang belum ditangani;
- jam PC benar karena helper memakai UTC dari PC.

Ambil baseline:

```powershell
$BaselinePing = Send-NitroCommand -Name "device.ping" -Data ([ordered]@{})

$BaselineSnapshot = Send-NitroCommand -Name "device.snapshot.read" -Data ([ordered]@{
    sections = @("identity", "connectivity", "fsm", "sensor", "last_measurement", "calibration", "config", "firmware", "memory", "faults")
})

$BaselineConfig = Send-NitroCommand -Name "config.read" -Data ([ordered]@{
    sections = @("all")
})
```

## 4. Ringkasan 16 command

| No. | Command | Jenis | Sukses normal | Event yang mungkin terkait |
|---:|---|---|---|---|
| 1 | `device.ping` | read-only cepat | `completed` | Tidak ada event wajib |
| 2 | `device.snapshot.read` | read-only cepat | `completed` | Tidak ada event wajib |
| 3 | `device.restart` | mutating async | `accepted` → reboot → `completed` | `fsm.changed`, koneksi offline/online, `wifi.connected`, `mqtt.connected`, `device.booted` |
| 4 | `measurement.start` | mutating async | `accepted` → `completed` atau `failed` | `fsm.changed`; `measurement.sample` bila diminta; alarm/sensor event bila fault |
| 5 | `measurement.cancel` | safe-stop cepat | cancel `completed`; starter `failed/MEASUREMENT_CANCELLED` | `fsm.changed`; tidak ada event `measurement.cancelled` |
| 6 | `sensor.read` | read-only cepat | `completed` atau `failed` | Tidak ada event wajib; event sensor dapat terjadi independen |
| 7 | `sensor.stream.start` | mutating async | `accepted` → `completed` atau `failed` | `sensor.stream.sample`; sensor/alarm event bila fault |
| 8 | `sensor.stream.stop` | safe-stop cepat | stop `completed`; starter `completed` | Tidak ada event `sensor.stream.stopped` |
| 9 | `config.read` | read-only cepat | `completed` | Tidak ada event wajib |
| 10 | `config.update` | mutating cepat | `completed` | Tidak ada event `config.changed` |
| 11 | `wifi.config.read` | read-only cepat | `completed` | Tidak ada event wajib |
| 12 | `wifi.config.update` | mutating async | `accepted` → `completed` atau `failed` | `wifi.disconnected/connected`, `mqtt.disconnected/connected`, `device.connection` bila transport berpindah |
| 13 | `calibration.auto.start` | mutating async | `accepted` → `completed` atau `failed` | `fsm.changed`; tidak ada event calibration terminal |
| 14 | `calibration.manual.apply` | mutating cepat | `completed` | Tidak ada event calibration terminal |
| 15 | `fault.reset` | mutating cepat | `completed` atau `rejected` | `fsm.changed` dan `alarm.cleared` bila latch benar-benar dibersihkan |
| 16 | `firmware.update` | mutating async | `accepted` → progress → reboot → `completed`/`failed` | `firmware.update.progress`, `firmware.update.downloaded`, koneksi/boot events |

## 5. Pengujian command satu per satu

### 5.1 `device.ping`

```powershell
$Ping = Send-NitroCommand -Name "device.ping" -Data ([ordered]@{})
```

Lulus bila menerima satu response:

- `name:"device.ping"` dan `message_id` sama;
- `status:"completed"`;
- `data.pong:true` dan `data.processing_ms` numerik;
- `error:null`;
- tidak ada event khusus akibat ping.

### 5.2 `device.snapshot.read`

Semua section:

```powershell
$Snapshot = Send-NitroCommand -Name "device.snapshot.read" -Data ([ordered]@{
    sections = @("identity", "connectivity", "fsm", "sensor", "last_measurement", "calibration", "config", "firmware", "memory", "faults")
})
```

Array `sections=@()` atau field `sections` yang dihilangkan juga berarti semua section.

Lulus bila `completed`, `error:null`, dan hanya section yang diminta muncul. Periksa terutama:

- hardware ID sesuai topic;
- konektivitas, `connection_seq`, FSM, valve, dan active operation sesuai keadaan nyata;
- sample sensor dan `age_ms` masuk akal, atau `valid:false` ketika sensor tidak tersedia;
- firmware version benar;
- `faults.active` cocok dengan kondisi latch;
- tidak ada event khusus akibat snapshot.

Kemungkinan terminal: `completed`, atau `rejected/SCHEMA_VALIDATION_FAILED` untuk section salah/duplikat.

### 5.3 `sensor.read`

```powershell
$SensorRead = Send-NitroCommand -Name "sensor.read" -Data ([ordered]@{
    max_age_ms = 2000
})
```

Lulus bila:

- cached sample yang masih fresh langsung menghasilkan `completed`; atau
- firmware menunggu frame baru maksimal `sensor.read_timeout_ms`, lalu `completed`;
- response berisi `sampled_at`, `age_ms`, O2 raw/calibrated, calibration factor, ppO2, pressure, temperature, dan `sensor_status`;
- ketika tidak ada frame baru, terminal adalah `failed/SENSOR_FRAME_TIMEOUT`.

Tidak ada event yang wajib dibuat oleh command ini. `sensor.connection_lost`, `alarm.raised`, atau event sensor lain boleh muncul karena keadaan hardware yang sama, bukan sebagai salinan response.

### 5.4 `config.read`

```powershell
$ConfigRead = Send-NitroCommand -Name "config.read" -Data ([ordered]@{
    sections = @("measurement", "stability", "calibration", "sensor", "pressure", "buzzer", "time", "mqtt")
})
```

Alternatif semua section: `sections=@("all")` atau hilangkan field `sections`.

Lulus bila `completed`, `config_revision` numerik, section sesuai permintaan, dan tidak ada event `config.changed`.

Kemungkinan terminal: `rejected/SCHEMA_VALIDATION_FAILED` bila section duplikat, `all` digabung dengan section lain, atau nama section salah.

### 5.5 `wifi.config.read`

```powershell
$WifiRead = Send-NitroCommand -Name "wifi.config.read" -Data ([ordered]@{
    include_passwords = $true
})
```

Lulus bila `completed` dan response memuat:

- `wifi_revision`;
- `active_slot`;
- profile `primary`, `backup`, dan `factory`;
- priority 1/2/3 dan `factory.immutable:true`.

Firmware V2.4 mewajibkan `include_passwords:true`; nilai false ditolak schema. Tidak ada event wajib.

**Sebelum membagikan log, sensor semua password.**

### 5.6 `sensor.stream.start` — selesai alami

```powershell
$StreamNatural = Send-NitroCommand -Name "sensor.stream.start" -Data ([ordered]@{
    interval_ms = 1000
    duration_ms = 10000
    max_samples = 10
})
```

Lulus bila:

1. menerima `accepted` dengan `stream_id` sama dengan `$StreamNatural.message_id`;
2. menerima event `sensor.stream.sample` QoS 0 dengan `stream_id` tersebut;
3. menerima tepat satu terminal starter `completed`;
4. `stop_reason` adalah `max_samples_reached` atau `duration_reached`, sesuai kondisi yang tercapai lebih dahulu;
5. `sent_samples` masuk akal;
6. tidak ada event `sensor.stream.started` atau `sensor.stream.stopped`.

Jika sensor fault, terminal starter boleh `failed`, disertai event sensor/alarm yang relevan.

### 5.7 `sensor.stream.stop` — stop eksplisit

Mulai stream panjang:

```powershell
$StreamToStop = Send-NitroCommand -Name "sensor.stream.start" -Data ([ordered]@{
    interval_ms = 1000
    duration_ms = 120000
    max_samples = 120
})
```

Setelah response `accepted` dan beberapa sample muncul:

```powershell
$StreamStop = Send-NitroCommand -Name "sensor.stream.stop" -Data ([ordered]@{
    stream_id = $StreamToStop.message_id
})
```

Lulus bila ada dua terminal, tanpa bergantung pada urutan kedatangannya:

- `sensor.stream.stop/completed`: target `stream_id`, `sent_samples`, `stop_reason:"command"`;
- `sensor.stream.start/completed`: ID starter, `stop_reason:"command"`, dan `stopped_by_message_id` sama dengan `$StreamStop.message_id`.

Tidak ada event `sensor.stream.stopped`.

Uji mismatch ketika stream aktif:

```powershell
$WrongStreamStop = Send-NitroCommand -Name "sensor.stream.stop" -Data ([ordered]@{
    stream_id = [Guid]::NewGuid().ToString().ToLowerInvariant()
})
```

Harus `rejected/OPERATION_ID_MISMATCH` dan stream tetap berjalan. Setelah stream tidak aktif, stop baru dengan UUID valid harus `rejected/OPERATION_NOT_ACTIVE`.

### 5.8 `measurement.start` — hasil alami

Pastikan jalur gas dan pressure aman. Command ini dapat membuka valve.

```powershell
$MeasurementNatural = Send-NitroCommand -Name "measurement.start" -Data ([ordered]@{
    trigger            = "maintenance"
    timeout_ms         = 120000
    emit_samples       = $true
    sample_interval_ms = 1000
    request_context    = "hil-v24-natural"
})
```

Lulus bila:

1. response `accepted` memakai ID yang sama dan `fsm:"measurement_precheck"`;
2. event `fsm.changed` mengikuti state nyata;
3. ketika `emit_samples:true`, event `measurement.sample` membawa measurement ID yang sama;
4. valve ditutup sebelum terminal;
5. terminal tepat satu:
   - `completed` dengan hasil O2/N2, pressure, temperature, sample count, bukti stability, dan `quality:"stable"`; atau
   - `failed` dengan error yang sesuai kondisi nyata, misalnya `MEASUREMENT_STABILITY_TIMEOUT`, `MEASUREMENT_PRECHECK_FAILED`, `SENSOR_FRAME_TIMEOUT`, `PRESSURE_OVER_LIMIT`, atau `PRESSURE_SENSOR_INVALID_DURING_FLOW`;
6. tidak ada event `measurement.completed` atau `measurement.failed`.

Jika pressure tidak strictly di bawah warning atau sample tidak aman/fresh saat precheck, command boleh langsung `rejected/PRESSURE_NOT_SAFE_TO_START` tanpa membuka valve.

### 5.9 `measurement.cancel`

Mulai measurement dengan timeout cukup panjang, kemudian kirim cancel segera setelah `accepted`:

```powershell
$MeasurementToCancel = Send-NitroCommand -Name "measurement.start" -Data ([ordered]@{
    trigger         = "maintenance"
    timeout_ms      = 600000
    emit_samples    = $false
    request_context = "hil-v24-cancel"
})
```

```powershell
$MeasurementCancel = Send-NitroCommand -Name "measurement.cancel" -Data ([ordered]@{
    measurement_id = $MeasurementToCancel.message_id
    reason          = "hil_operator_cancel"
})
```

Lulus bila valve ditutup dan ada dua terminal, tanpa bergantung pada urutan jaringan:

- cancel: `measurement.cancel/completed`, `cancelled:true`, `solenoid_open:false`, `fsm:"idle"`;
- starter: `measurement.start/failed`, error `MEASUREMENT_CANCELLED`, `cancelled_by_message_id` sama dengan ID cancel, dan `solenoid_open:false`.

Tidak boleh ada event `measurement.cancelled`.

Target UUID yang salah ketika measurement aktif harus `rejected/OPERATION_ID_MISMATCH` tanpa menghentikan measurement. Cancel ketika tidak ada measurement harus `rejected/OPERATION_NOT_ACTIVE`.

### 5.10 `config.update` — perubahan reversible

Gunakan `config.read` untuk mencatat `config_revision` dan nilai asli. Contoh aman relatif berikut mengubah `stability.window_samples`; tetap lakukan audit before/after.

```powershell
# GANTI dari response config.read terbaru.
$ConfigRevision = 7
$OriginalWindowSamples = 10
$TemporaryWindowSamples = if ($OriginalWindowSamples -eq 10) { 11 } else { 10 }

$ConfigUpdate = Send-NitroCommand -Name "config.update" -Data ([ordered]@{
    expected_revision = $ConfigRevision
    changes = @(
        [ordered]@{
            path  = "stability.window_samples"
            value = $TemporaryWindowSamples
        }
    )
    reason = "hil_v24_reversible_config_test"
})
```

Lulus bila satu terminal `completed` berisi:

- `previous_revision` sama dengan nilai yang dikirim;
- `config_revision` naik satu;
- `applied_paths` hanya memuat path yang diminta;
- `persisted_to_nvs:true` dan `restart_required:false`;
- tidak ada event `config.changed`.

Baca ulang config, reboot bila diperlukan untuk verifikasi persistensi, lalu restore nilai asli memakai revision terbaru:

```powershell
# GANTI dengan config_revision dari response update yang berhasil.
$RestoreRevision = 8

$ConfigRestore = Send-NitroCommand -Name "config.update" -Data ([ordered]@{
    expected_revision = $RestoreRevision
    changes = @(
        [ordered]@{
            path  = "stability.window_samples"
            value = $OriginalWindowSamples
        }
    )
    reason = "hil_v24_restore_original_config"
})
```

Kemungkinan terminal penting:

- `rejected/CONFIG_REVISION_CONFLICT` bila revision stale;
- `rejected/CONFIG_VALUE_OUT_OF_RANGE` bila path/value/relasi tidak valid;
- `rejected/DEVICE_BUSY` bila operasi aktif/FSM tidak idle;
- `failed/NVS_WRITE_FAILED` bila transaksi persist gagal.

Jangan mengubah `pressure.*` pada smoke test biasa. Perubahan safety membutuhkan izin, audit before/after, sample fresh, FSM idle, valve closed, tidak ada pressure fault, dan pressure di bawah warning baru.

### 5.11 `calibration.manual.apply`

Command ini mengubah faktor dan method kalibrasi menjadi `manual`. Catat faktor/method awal dan jalankan hanya dengan persetujuan.

```powershell
# GANTI dengan faktor yang disetujui, 0.5 sampai 1.5.
$ApprovedManualFactor = 1.000000

$ManualCalibration = Send-NitroCommand -Name "calibration.manual.apply" -Data ([ordered]@{
    factor = $ApprovedManualFactor
    reason = "hil_v24_approved_reference_factor"
})
```

Lulus bila satu terminal `completed` memuat:

- `calibration_id` sama dengan message ID command;
- `method:"manual"`;
- `previous_factor`, `new_factor`, `persisted_to_nvs:true`, dan revision;
- tidak ada event calibration terminal.

Kemungkinan terminal: `rejected/CALIBRATION_FACTOR_OUT_OF_RANGE`, `rejected/DEVICE_BUSY`, atau `failed/CALIBRATION_NVS_WRITE_FAILED`.

Catatan: menerapkan angka lama tidak mengembalikan method lama. Method `auto` hanya kembali melalui auto-calibration yang valid.

### 5.12 `calibration.auto.start`

Jalankan hanya setelah idle alami minimal `calibration.min_idle_hours`, chamber benar-benar ambient, dan operator menerima asumsi ambient.

```powershell
$AutoCalibration = Send-NitroCommand -Name "calibration.auto.start" -Data ([ordered]@{
    target_oxygen_percent          = 20.95
    timeout_ms                    = 120000
    acknowledge_ambient_assumption = $true
    reason                        = "hil_v24_ambient_verified"
})
```

Lulus bila:

1. `accepted` berisi calibration ID yang sama, FSM calibration, dan `last_measurement_age_hours`;
2. event `fsm.changed` mengikuti precheck/sampling dan kembali ke idle;
3. terminal `completed` memuat stable raw, previous/new factor, formula, `persisted_to_nvs:true`, dan revision; atau terminal `failed` sesuai keadaan nyata;
4. tidak ada event `calibration.completed`/`failed`.

Kemungkinan hasil sebelum/selama operasi:

- `rejected/CALIBRATION_IDLE_TIME_NOT_MET`;
- `failed/CALIBRATION_AMBIENT_OUT_OF_RANGE`;
- `failed/CALIBRATION_NOT_STABLE`;
- `failed/CALIBRATION_FACTOR_OUT_OF_RANGE`;
- `failed/CALIBRATION_NVS_WRITE_FAILED`;
- `rejected/DEVICE_BUSY` atau `TIME_NOT_VALID`.

#### Override teknisi sementara `min_idle_hours = 0` untuk HIL

Bagian ini **bukan perubahan kontrak V2.4** dan tidak boleh masuk firmware
release. Gunakan hanya pada unit HIL, setelah chamber dipastikan ambient melalui
purging manual dan teknisi bertanggung jawab atas kondisi gas tersebut.

Source resmi tetap membatasi `10–720`. Paket Stage 8.2 menyediakan script
opsional yang hanya mengubah dua validator firmware menjadi `0–720`. Jalankan
dari direktori `firmware`, dengan `$PatchDir` masih menunjuk hasil ekstraksi ZIP
Stage 8.2:

```powershell
& "$PatchDir\stage8.2-cadence-retry-policy\optional-testing\Set-TemporaryMinIdleZero.ps1" `
  -Mode Enable `
  -FirmwareRoot (Get-Location).Path

pio test -e native
pio run -e nitropurity_esp32
pio run -e nitropurity_esp32 -t upload
```

Setelah firmware HIL aktif, baca revision terbaru lalu ubah nilai melalui MQTT:

```powershell
$CalibrationConfig = Send-NitroCommand -Name "config.read" -Data ([ordered]@{
    sections = @("calibration")
})

# GANTI dengan config_revision dari response command di atas.
$ConfigRevision = 1

$EnableImmediateAutoCalibration = Send-NitroCommand -Name "config.update" -Data ([ordered]@{
    expected_revision = $ConfigRevision
    changes = @(
        [ordered]@{
            path  = "calibration.min_idle_hours"
            value = 0
        }
    )
    reason = "hil_temporary_ambient_override"
})
```

Pastikan sudah pernah ada measurement selesai karena firmware tetap mewajibkan
record last measurement. Purging chamber dengan udara ambient, pastikan raw O2
berada dalam `ambient_min_percent`–`ambient_max_percent`, lalu jalankan command
`calibration.auto.start` pada bagian utama di atas.

Setelah pengujian, **pulihkan nilai device terlebih dahulu** menggunakan revision
terbaru. Contoh mengembalikan default 72 jam:

```powershell
# GANTI dengan config_revision terbaru setelah perubahan ke 0/auto calibration.
$RestoreConfigRevision = 1

$RestoreMinIdle = Send-NitroCommand -Name "config.update" -Data ([ordered]@{
    expected_revision = $RestoreConfigRevision
    changes = @(
        [ordered]@{
            path  = "calibration.min_idle_hours"
            value = 72
        }
    )
    reason = "restore_role_project_v24_after_hil"
})
```

Verifikasi `config.read` menunjukkan `72`, baru kembalikan source resmi dan
build/upload ulang:

```powershell
& "$PatchDir\stage8.2-cadence-retry-policy\optional-testing\Set-TemporaryMinIdleZero.ps1" `
  -Mode Restore `
  -FirmwareRoot (Get-Location).Path

pio test -e native
pio run -e nitropurity_esp32
pio run -e nitropurity_esp32 -t upload
```

Jangan membalik urutan tersebut. Firmware resmi V2.4 dapat menganggap record
config bernilai `0` tidak valid dan memilih slot lama/default ketika boot.

### 5.13 `fault.reset` — fault sensor

Skenario yang sebelumnya sudah berhasil memunculkan fault LuminOx dapat dipakai:

1. cabut sensor saat kondisi aman;
2. tunggu `sensor.connection_lost`, `alarm.raised` code `SENSOR_FRAME_TIMEOUT`, dan FSM error;
3. pasang kembali sensor;
4. tunggu `sensor.connection_restored` serta sample valid/fresh;
5. kirim reset.

```powershell
$SensorFaultReset = Send-NitroCommand -Name "fault.reset" -Data ([ordered]@{
    fault_codes = @("SENSOR_FRAME_TIMEOUT")
    reason      = "hil_sensor_reconnected_and_fresh"
})
```

Lulus bila:

- response `completed` berisi `cleared:["SENSOR_FRAME_TIMEOUT"]`, `remaining:[]`, dan `fsm:"idle"`;
- event `alarm.cleared` memakai `alarm_id` yang sama dengan `alarm.raised` sebelumnya;
- event `fsm.changed` error → idle muncul bila tidak ada fault lain;
- valve tetap closed.

Jika sensor belum valid/fresh, harus `rejected/SENSOR_FRAME_TIMEOUT`. Jika fault tidak aktif, harus `rejected/OPERATION_NOT_ACTIVE`.

Array kosong berarti mencoba reset semua fault yang resettable:

```powershell
$AllFaultReset = Send-NitroCommand -Name "fault.reset" -Data ([ordered]@{
    fault_codes = @()
    reason      = "hil_reset_all_resettable_faults"
})
```

### 5.14 `fault.reset` — pressure fault

Hanya jalankan pada rig pressure yang disetujui. Setelah trip, valve harus sudah closed. Pressure harus valid/fresh dan `<= clear_mbar` secara kontinu minimal `clear_duration_ms` sebelum reset.

```powershell
$PressureFaultReset = Send-NitroCommand -Name "fault.reset" -Data ([ordered]@{
    fault_codes = @("PRESSURE_OVER_LIMIT")
    reason      = "hil_pressure_safe_after_inspection"
})
```

Sebelum clear window terpenuhi, hasil wajib `rejected/PRESSURE_NOT_SAFE_TO_RESET` dan latch tetap aktif. Setelah syarat aman terpenuhi, hasil wajib `completed`; response memuat pressure, clear threshold/duration, `solenoid_open:false`, dan event `alarm.cleared` terkait.

Untuk `PRESSURE_SENSOR_INVALID_DURING_FLOW`, firmware memerlukan tiga frame pressure valid/fresh berturut-turut sebelum reset.

### 5.15 `wifi.config.update`

Ini skenario berisiko putus koneksi. Gunakan slot `backup`, siapkan akses factory/fisik, dan jangan mengubah profile aktif tanpa rencana pemulihan.

Pertama jalankan `wifi.config.read`, catat `wifi_revision`, lalu sensor password pada log. Siapkan SSID/password test yang benar:

```powershell
# GANTI semuanya dari lingkungan uji.
$WifiRevision = 3
$TestSsid = "NITRO-HIL-BACKUP"
$TestPassword = "replace-with-test-password"

$WifiUpdate = Send-NitroCommand -Name "wifi.config.update" -Data ([ordered]@{
    expected_revision = $WifiRevision
    slot              = "backup"
    enabled           = $true
    ssid              = $TestSsid
    password          = $TestPassword
    verify_timeout_ms = 45000
    reason            = "hil_v24_backup_profile_verify"
})
```

Lulus bila:

1. menerima `accepted` dengan `slot:"backup"`, `phase:"staged"`, dan previous revision;
2. candidate diverifikasi sebelum commit;
3. sukses menghasilkan terminal `completed`, `verified:true`, `committed:true`, revision naik, dan active slot benar;
4. gagal verifikasi menghasilkan terminal `failed`, profile lama tetap/di-rollback, dan konektivitas pulih melalui old/factory profile;
5. event Wi-Fi/MQTT/device connection yang muncul sesuai transisi nyata;
6. tidak ada event `wifi.config.changed`.

Kemungkinan error: `WIFI_REVISION_CONFLICT`, `WIFI_INVALID_CREDENTIALS`, `WIFI_VERIFY_TIMEOUT`, `WIFI_ROLLBACK_FAILED`, `DEVICE_BUSY`, `TIME_NOT_VALID`, atau storage error.

Untuk menonaktifkan satu slot, `ssid` dan `password` justru harus dihilangkan:

```powershell
# Jangan lakukan jika ini membuat primary dan backup sama-sama disabled.
$WifiDisable = Send-NitroCommand -Name "wifi.config.update" -Data ([ordered]@{
    expected_revision = 4
    slot              = "backup"
    enabled           = $false
    verify_timeout_ms = 45000
    reason            = "hil_disable_backup_with_recovery_ready"
})
```

### 5.16 `device.restart`

Jalankan ketika idle dan semua hasil sebelumnya sudah disimpan.

```powershell
$Restart = Send-NitroCommand -Name "device.restart" -Data ([ordered]@{
    delay_ms = 1500
    reason   = "hil_v24_controlled_restart"
})
```

Lulus bila:

1. sebelum reboot menerima `accepted` dengan `restart_in_ms:1500` dan `solenoid_open:false`;
2. valve tetap closed;
3. boot ID berubah setelah reboot;
4. terminal `device.restart/completed` memakai originating message ID dan boot ID baru;
5. terminal recovery muncul sebelum event `device.booted` boot baru;
6. koneksi kembali normal dan hanya satu `device.booted` dibuat untuk physical boot tersebut.

Event koneksi yang mungkin muncul: retained `device.connection offline`, `wifi.connected`, `mqtt.connected`, retained `device.connection online`, dan `device.booted`. `fsm.changed` menuju restarting juga diharapkan.

Jika power loss/watchdog terjadi sebelum restart benar-benar di-arm, terminal dapat `failed/DEVICE_REBOOTED_DURING_OPERATION`.

### 5.17 `firmware.update`

Skenario ini paling akhir dan harus memakai BIN serta server HTTPS yang benar. Siapkan:

```powershell
$FirmwarePath = ".\.pio\build\nitropurity_esp32\firmware.bin"
$FirmwareSha256 = (Get-FileHash -Algorithm SHA256 $FirmwarePath).Hash.ToLowerInvariant()
$FirmwareSize = (Get-Item $FirmwarePath).Length
$FirmwareId = [Guid]::NewGuid().ToString().ToLowerInvariant()

# GANTI dengan versi target dan HTTPS URL yang dapat diakses ESP32.
$TargetVersion = "1.1.0"
$FirmwareUrl = "https://example.invalid/signed/firmware.bin"

$FirmwareUpdate = Send-NitroCommand -Name "firmware.update" -Data ([ordered]@{
    firmware_id     = $FirmwareId
    version         = $TargetVersion
    url             = $FirmwareUrl
    sha256          = $FirmwareSha256
    size_bytes      = $FirmwareSize
    allow_downgrade = $false
    reboot_delay_ms = 3000
})
```

Jangan menjalankan contoh sampai `.invalid` diganti dengan endpoint HTTPS nyata.

Lulus pada jalur sukses bila:

1. `accepted` berisi firmware ID, from/target version, dan `ota_state:"ota_precheck"`;
2. event `firmware.update.progress` muncul terbatas, bukan flood;
3. event `firmware.update.downloaded` muncul setelah SHA-256 terverifikasi dan sebelum reboot;
4. device reboot, boot ID berubah, koneksi pulih;
5. firmware baru mengirim terminal `completed` untuk originating message ID dengan `sha256_verified:true`, `boot_validated:true`, `rollback:false`;
6. terminal recovery dikirim sebelum `device.booted`.

Kemungkinan error: `OTA_DEVICE_BUSY`, `OTA_INSUFFICIENT_MEMORY`, `OTA_URL_NOT_HTTPS`, `OTA_TLS_VERIFY_FAILED`, `OTA_HTTP_STATUS`, `OTA_SIZE_MISMATCH`, `OTA_PARTITION_TOO_SMALL`, `OTA_WRITE_FAILED`, `OTA_SHA256_MISMATCH`, `OTA_IMAGE_INVALID`, `OTA_VERSION_DOWNGRADE_DENIED`, `OTA_BOOT_VALIDATION_FAILED`, dan `OTA_ROLLED_BACK`.

Uji negatif OTA yang aman relatif adalah URL non-HTTPS atau ukuran melebihi slot; keduanya harus ditolak sebelum download. Uji checksum salah, putus server, power loss, crash app baru, dan rollback hanya dilakukan dalam rencana HIL OTA terkontrol.

## 6. Pengujian protokol lintas-command

### 6.1 Invalid JSON — tidak boleh ada response

```powershell
Send-NitroRaw -Payload '{"message_id":"broken-json"'
```

Harapan: tidak ada response; hanya diagnostic lokal/pattern buzzer invalid. Firmware tidak boleh membuat correlation ID dari JSON rusak.

### 6.2 Correlation field hilang/invalid — tidak boleh ada response

```powershell
$issued = [DateTime]::UtcNow
$NoCorrelation = [ordered]@{
    name       = "device.ping"
    issued_at  = $issued.ToString("yyyy-MM-ddTHH:mm:ss.fffZ")
    expires_at = $issued.AddSeconds(60).ToString("yyyy-MM-ddTHH:mm:ss.fffZ")
    data       = [ordered]@{}
} | ConvertTo-Json -Depth 6 -Compress
Send-NitroRaw -Payload $NoCorrelation
```

Harapan: tidak ada response karena `message_id` tidak dapat dipercaya untuk korelasi.

### 6.3 Unknown command

```powershell
$Unknown = Send-NitroCommand -Name "device.unknown" -Data ([ordered]@{})
```

Harapan: `rejected/UNKNOWN_COMMAND`.

### 6.4 Schema salah dengan correlation valid

```powershell
$BadSchema = Send-NitroCommand -Name "sensor.read" -Data ([ordered]@{
    max_age_ms = 999
})
```

Harapan: `rejected/SCHEMA_VALIDATION_FAILED` karena minimum 1000 ms.

### 6.5 Expired command

```powershell
$Expired = New-NitroCommand -Name "device.ping" -Data ([ordered]@{})
$past = [DateTime]::UtcNow.AddMinutes(-2)
$Expired["issued_at"]  = $past.ToString("yyyy-MM-ddTHH:mm:ss.fffZ")
$Expired["expires_at"] = $past.AddSeconds(60).ToString("yyyy-MM-ddTHH:mm:ss.fffZ")
Publish-NitroCommand -Command $Expired
```

Harapan: `rejected/COMMAND_EXPIRED`; command lama tidak dijalankan ulang setelah waktu berubah.

### 6.6 `issued_at` terlalu jauh di masa depan

```powershell
$Future = New-NitroCommand -Name "device.ping" -Data ([ordered]@{})
$futureIssued = [DateTime]::UtcNow.AddMinutes(2)
$Future["issued_at"]  = $futureIssued.ToString("yyyy-MM-ddTHH:mm:ss.fffZ")
$Future["expires_at"] = $futureIssued.AddSeconds(60).ToString("yyyy-MM-ddTHH:mm:ss.fffZ")
Publish-NitroCommand -Command $Future
```

Harapan: `rejected/COMMAND_ISSUED_IN_FUTURE`.

### 6.7 Exact duplicate — replay, bukan eksekusi ulang

```powershell
$Duplicate = New-NitroCommand -Name "device.ping" -Data ([ordered]@{})
Publish-NitroCommand -Command $Duplicate
# Tunggu terminal pertama, lalu kirim object identik.
Publish-NitroCommand -Command $Duplicate
```

Harapan: terminal disajikan ulang secara immutable; tidak ada lifecycle atau aksi kedua. `occurred_at`, `uptime_ms`, dan `boot_id` pada replay terminal seharusnya tetap sama dengan payload terminal tersimpan.

### 6.8 Message ID conflict

```powershell
$ConflictId = [Guid]::NewGuid().ToString().ToLowerInvariant()
$Original = New-NitroCommand -Name "device.ping" -Data ([ordered]@{}) -MessageId $ConflictId
Publish-NitroCommand -Command $Original
# Tunggu terminal original.
$Conflict = New-NitroCommand -Name "device.snapshot.read" -Data ([ordered]@{ sections = @("fsm") }) -MessageId $ConflictId
Publish-NitroCommand -Command $Conflict
```

Harapan: packet kedua `rejected/MESSAGE_ID_CONFLICT`; lifecycle original tidak diganti dan snapshot tidak dieksekusi sebagai command baru.

### 6.9 `DEVICE_BUSY`

Mulai stream panjang, lalu kirim mutating command lain:

```powershell
$BusyStream = Send-NitroCommand -Name "sensor.stream.start" -Data ([ordered]@{
    interval_ms = 1000
    duration_ms = 120000
    max_samples = 120
})

$BusyProbe = Send-NitroCommand -Name "calibration.manual.apply" -Data ([ordered]@{
    factor = 1.000000
    reason = "must_be_rejected_while_stream_active"
})
```

Harapan: `BusyProbe` mendapat `rejected/DEVICE_BUSY`, tidak mengubah kalibrasi. Akhiri stream dengan `sensor.stream.stop` memakai `$BusyStream.message_id`.

### 6.10 Waktu invalid

Lakukan cold boot tanpa internet/NTP sampai response menunjukkan `time_valid:false`.

- `device.ping`, `device.snapshot.read`, `sensor.read`, `config.read`, dan `wifi.config.read` tetap boleh diproses;
- `measurement.cancel`/`sensor.stream.stop` tetap boleh diproses jika target aktif karena safe-stop;
- mutating/start seperti `measurement.start`, `config.update`, `fault.reset`, dan restart harus `rejected/TIME_NOT_VALID`;
- firmware boleh meminta urgent NTP sync secara non-blocking;
- command yang sudah ditolak tidak boleh otomatis dieksekusi setelah NTP pulih.

### 6.11 Stage 8.2 — cadence sensor stream 1000 ms

Mulai perekaman response/event dengan `Tee-Object` seperti Bagian 3.2 dan catat
path pada `$LogFile`. Pastikan jaringan stabil dan health log tidak menunjukkan
outbound/queue drop, lalu kirim stream 30 detik:

```powershell
$CadenceStream = Send-NitroCommand -Name "sensor.stream.start" -Data ([ordered]@{
    interval_ms = 1000
    duration_ms = 30000
    max_samples = 30
})
```

Setelah terminal diterima, hitung gap langsung dari `uptime_ms` device:

```powershell
# Jika analisis dijalankan pada terminal berbeda dari monitor, isi path lognya.
$LogFile = ".\hil-command-GANTI_TIMESTAMP.log"

$StreamCadenceReport = Get-NitroCadenceReport `
  -LogFile $LogFile `
  -EventName "sensor.stream.sample" `
  -IdField "stream_id" `
  -OperationId $CadenceStream.message_id

$StreamCadenceReport | Format-List
```

Kriteria lulus:

1. terminal starter tepat satu dan `sent_samples:30` dengan
   `stop_reason:"max_samples_reached"` atau kondisi duration yang terjadi pada
   boundary yang sama;
2. pada koneksi stabil, event diterima mendekati 30; QoS 0 boleh kehilangan
   event jika outbound tidak tersedia, tetapi tidak boleh direplay/burst;
3. gap normal berpusat sekitar 1000 ms. Toleransi observasi HIL
   `900–1100 ms`; satu outlier harus dikorelasikan dengan queue/network log;
4. tidak ada pola berulang `1700–2000 ms` seperti defect sebelum Stage 8.2;
5. `sample_index` naik dan tidak ada event stream setelah terminal.

### 6.12 Stage 8.2 — cadence measurement

Pastikan pneumatic aman karena command ini membuka valve:

```powershell
$CadenceMeasurement = Send-NitroCommand -Name "measurement.start" -Data ([ordered]@{
    trigger            = "maintenance"
    timeout_ms         = 120000
    emit_samples       = $true
    sample_interval_ms = 1000
    request_context    = "hil-stage8-2-cadence"
})
```

Setelah terminal, jalankan:

```powershell
$MeasurementCadenceReport = Get-NitroCadenceReport `
  -LogFile $LogFile `
  -EventName "measurement.sample" `
  -IdField "measurement_id" `
  -OperationId $CadenceMeasurement.message_id

$MeasurementCadenceReport | Format-List
```

Kriteria cadence sama: gap normal `900–1100 ms`, tidak drift menjadi sekitar
dua detik, tidak ada burst replay, dan tidak ada `measurement.sample` setelah
terminal. Banyaknya event bergantung pada waktu stability tercapai dan bukan
harus 30.

### 6.13 Stage 8.2 — retryability stop stream

Mulai stream panjang, kirim stop dengan target salah, lalu hentikan memakai ID
yang benar:

```powershell
$RetryPolicyStream = Send-NitroCommand -Name "sensor.stream.start" -Data ([ordered]@{
    interval_ms = 1000
    duration_ms = 120000
    max_samples = 120
})

$MismatchStop = Send-NitroCommand -Name "sensor.stream.stop" -Data ([ordered]@{
    stream_id = [Guid]::NewGuid().ToString().ToLowerInvariant()
})

$CorrectStop = Send-NitroCommand -Name "sensor.stream.stop" -Data ([ordered]@{
    stream_id = $RetryPolicyStream.message_id
})
```

Expected untuk `$MismatchStop`:

```text
status: rejected
error.code: OPERATION_ID_MISMATCH
error.retryable: false
```

Stream harus tetap berjalan sampai `$CorrectStop`. Sesudah terminal stream,
kirim stop baru dengan ID acak:

```powershell
$NoActiveStop = Send-NitroCommand -Name "sensor.stream.stop" -Data ([ordered]@{
    stream_id = [Guid]::NewGuid().ToString().ToLowerInvariant()
})
```

Expected: `rejected/OPERATION_NOT_ACTIVE` dengan `error.retryable:true`.

## 7. Event yang perlu dikorelasikan

| Event | Field korelasi utama | Catatan validasi |
|---|---|---|
| `fsm.changed` | `data.command_id` | UUID command pemicu atau null untuk kejadian lokal |
| `measurement.sample` | `data.measurement_id` | Sama dengan ID `measurement.start`; hanya bila `emit_samples:true` |
| `sensor.stream.sample` | `data.stream_id` | Sama dengan ID `sensor.stream.start` |
| `firmware.update.progress` | `data.command_id`, `data.firmware_id` | QoS 0; gap diperbolehkan |
| `firmware.update.downloaded` | command dan firmware ID | QoS 1; setelah hash verified |
| `alarm.raised/cleared` | `data.alarm_id`, `data.code` | Raised dan cleared untuk satu alarm memakai alarm ID yang sama |
| event koneksi | `boot_id`, `connection_seq`, `sequence` | Reconnect menaikkan connection sequence; reboot mengganti boot ID |

Aturan counter:

- `sequence` naik ketika event baru dibuat; response tidak memakai counter ini;
- `connection_seq` naik sebelum setiap MQTT CONNECT attempt;
- replay event mempertahankan UUID, sequence, connection sequence, dan payload;
- LWT memakai `sequence:0`;
- satu physical boot hanya membuat satu `device.booted`.

## 8. Matriks kemungkinan response/error

| Kelompok | Kemungkinan utama |
|---|---|
| Semua command dengan korelasi valid | `SCHEMA_VALIDATION_FAILED`, `UNKNOWN_COMMAND`, `COMMAND_EXPIRED`, `COMMAND_ISSUED_IN_FUTURE`, `MESSAGE_ID_CONFLICT` |
| Mutating/start | `TIME_NOT_VALID`, `DEVICE_BUSY`, `OUTBOX_FULL`, `OUTBOX_STORAGE_ERROR` |
| Cancel/stop | `OPERATION_ID_MISMATCH`, `OPERATION_NOT_ACTIVE` |
| Sensor/measurement | `SENSOR_FRAME_TIMEOUT`, `SENSOR_SAMPLE_STALE`, `MEASUREMENT_PRECHECK_FAILED`, `MEASUREMENT_STABILITY_TIMEOUT`, `MEASUREMENT_CANCELLED`, `PRESSURE_NOT_SAFE_TO_START`, `PRESSURE_OVER_LIMIT`, `PRESSURE_SENSOR_INVALID_DURING_FLOW` |
| Calibration | `CALIBRATION_IDLE_TIME_NOT_MET`, `CALIBRATION_AMBIENT_OUT_OF_RANGE`, `CALIBRATION_NOT_STABLE`, `CALIBRATION_FACTOR_OUT_OF_RANGE`, `CALIBRATION_NVS_WRITE_FAILED` |
| Config | `CONFIG_REVISION_CONFLICT`, `CONFIG_VALUE_OUT_OF_RANGE`, `NVS_WRITE_FAILED` |
| Wi-Fi | `WIFI_REVISION_CONFLICT`, `WIFI_INVALID_CREDENTIALS`, `WIFI_VERIFY_TIMEOUT`, `WIFI_ROLLBACK_FAILED` |
| Fault reset | `OPERATION_NOT_ACTIVE`, `SENSOR_FRAME_TIMEOUT`, `PRESSURE_NOT_SAFE_TO_RESET` |
| OTA | Seluruh kode `OTA_*` yang dirinci pada bagian firmware update |
| Recovery setelah reboot tak terduga | `DEVICE_REBOOTED_DURING_OPERATION` |

`INVALID_JSON`, `PAYLOAD_TOO_LARGE`, correlation field hilang/invalid, atau inbound payload yang tidak berhasil disalin tidak mempunyai response yang dapat dipercaya; validasinya melalui timeout backend dan diagnostic lokal.

## 9. Urutan HIL yang direkomendasikan

1. Monitor response/event dan serial.
2. Baseline ping, snapshot, config read.
3. Read-only: ping, snapshot, sensor read, config read.
4. Stream selesai alami; stream stop; mismatch/not-active.
5. Measurement selesai alami; measurement cancel; mismatch/not-active.
6. Protocol negative suite: invalid JSON, bad schema, expired/future, duplicate/conflict, busy.
7. Config update reversible dan restore.
8. Sensor fault/reset.
9. Kalibrasi hanya jika syarat lapangan dan approval terpenuhi.
10. Wi-Fi update dengan recovery path siap.
11. Restart terkontrol.
12. Pressure trip/reset hanya pada rig safety yang disetujui.
13. OTA paling akhir dengan artifact dan rollback plan yang benar.

Jangan melanjutkan kelompok berisiko jika baseline terakhir tidak menunjukkan FSM idle, valve closed, dan tidak ada terminal lifecycle yang masih tertunda.

## 10. Template laporan hasil

Duplikasi blok ini untuk setiap skenario:

```text
TEST ID          :
WAKTU UTC        :
FIRMWARE VERSION :
BOOT ID AWAL     :
COMMAND NAME     :
COMMAND MESSAGE ID:
PRECONDITION     :

JSON COMMAND:

RESPONSE DITERIMA:
- accepted:
- terminal:

EVENT DITERIMA:

SERIAL/LCD/BUZZER/VALVE:

EXPECTED:

ACTUAL:

HASIL: PASS / FAIL / BLOCKED
CATATAN:
```

Saat mengirim hasil untuk diperiksa, sertakan command JSON, seluruh response dengan message ID itu, event pada rentang waktu yang sama, dan log serial relevan. Sensor semua password, token, URL bertanda tangan, dan credential terlebih dahulu.

## 11. Checklist kelulusan akhir

- [ ] Seluruh 16 command telah mendapat hasil atau status `BLOCKED` dengan alasan jelas.
- [ ] Semua async command mempunyai `accepted` dan tepat satu terminal.
- [ ] Cancel dan stop masing-masing menutup dua lifecycle yang benar.
- [ ] Tidak ada event terminal duplikat yang dilarang Role Project.
- [ ] Duplicate tidak mengeksekusi ulang operasi.
- [ ] Message ID conflict ditolak.
- [ ] Read-only/safe-stop dan mutating mengikuti aturan `time_valid`.
- [ ] Valve selalu closed pada cancel, timeout, sensor fault, pressure trip, restart, dan recovery.
- [ ] Fault/alarm ID serta raised/cleared dapat dikorelasikan.
- [ ] Reconnect dan reboot mengikuti `boot_id`, `sequence`, dan `connection_seq`.
- [ ] Gap stream/measurement Stage 8.2 berpusat sekitar 1000 ms dan tidak kembali ke pola 1700–2000 ms.
- [ ] `OPERATION_ID_MISMATCH` bernilai `retryable:false`; `OPERATION_NOT_ACTIVE` tetap `retryable:true`.
- [ ] Perubahan config/Wi-Fi/calibration telah diverifikasi dan, bila perlu, direstore.
- [ ] Jika override kalibrasi sementara dipakai, config device dan source sudah dikembalikan ke batas V2.4.
- [ ] Semua log yang dibagikan sudah disensor dari password/token/URL rahasia.
