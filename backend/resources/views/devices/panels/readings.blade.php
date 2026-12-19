@php
    $state = $device->state;
    $snapshot = $readings['snapshot'];
    $sensorReading = $readings['sensor'];
    $activePressureAlarm = $alarms->first(fn($a) => $a->code === 'PRESSURE_OVER_LIMIT' && $a->cleared_at === null);
    $valve = $readings['valve'];
    $metadataReading = $readings['metadata'];
    $metadata = $metadataReading ? ($metadataReading->name === 'device.snapshot.read' ? $metadataReading->payload['data']['sensor'] : $metadataReading->payload['data']) : [];
    $sensor = $sensorReading ? ($sensorReading->name === 'device.snapshot.read' ? $sensorReading->payload['data']['sensor'] : $sensorReading->payload['data']) : [];
    $time = fn($value) => \App\Support\DashboardTime::display($value, 'Belum tersedia');
    $pressureFault = collect(data_get($snapshot?->payload, 'data.faults.active', []))->firstWhere('code', 'PRESSURE_OVER_LIMIT');
    $safeDuration = data_get($pressureFault, 'details.safe_duration_ms');
    $connectivity = data_get($snapshot?->payload, 'data.connectivity', []);
    $wifiProfile = data_get($connectivity, 'active_profile');
    $wifiProfiles = ['primary' => 'primary', 'backup' => 'backup', 'factory' => 'factory', 'none' => 'Tidak ada'];
    $wifiConnected = data_get($connectivity, 'wifi_status') === 'connected';
    $wifiSignal = data_get($connectivity, 'rssi_dbm');
    $nitrogen = $readings['nitrogen'] ?? ['value' => null, 'other_gases' => null, 'revision' => null, 'reason' => 'Pembacaan belum tersedia.', 'action' => 'config'];
    $readingSource = match ($sensorReading?->name) {
        'device.snapshot.read' => 'Perbarui kondisi',
        'sensor.read' => 'Baca sensor',
        'sensor.stream.sample' => 'Pemantauan langsung',
        'measurement.sample' => $section === 'measurement' ? 'Sampel pengukuran sementara' : 'Sampel pengukuran sementara · bukan hasil resmi',
        default => 'Belum ada pembacaan',
    };
    $requiredDuration = data_get($pressureFault, 'details.required_duration_ms');
@endphp
<section id="live-state" class="detail-grid">
    @if($section === 'measurement')
        @include('devices.panels.measurement-result')
    @endif
    <article class="sensor-card" @if($section === 'measurement') id="measurement-sensor-reading" tabindex="-1" @endif>
        <div class="section-title reading-heading"><div><h2>{{ $section === 'measurement' ? 'Pembacaan sensor terakhir' : 'Hasil pembacaan sensor' }}</h2>
        <p class="reading-time">{{ $readingSource }}@if($sensorReading) · Diterima {{ $time($sensorReading->received_at) }}@endif</p></div>
        <x-help-tip label="Hasil pembacaan sensor">
            @if($section === 'measurement')
                Nilai pembacaan sensor pada card ini bukan hasil pengukuran stabil resmi atau hasil akhir pengukuran. Kilau singkat menandai pembacaan baru diterima, meskipun angkanya tetap sama. N₂ calculated = 100 − O₂ terkalibrasi − asumsi gas lain yang dikonfirmasi perangkat. Waktu di bawah menunjukkan penerimaan data terakhir.
            @else
                Perbarui kondisi meminta status dan informasi perangkat, termasuk data sensor. Baca sensor meminta satu pembacaan sensor. Pemantauan langsung mengirim sampel selama durasi yang dipilih. Kilau singkat menandai pembacaan baru diterima, meskipun angkanya tetap sama. N₂ calculated = 100 − O₂ terkalibrasi − asumsi gas lain yang dikonfirmasi perangkat. Nilai pemantauan bukan hasil pengukuran stabil resmi. Waktu di bawah menunjukkan penerimaan data terakhir.
            @endif
        </x-help-tip></div>
        @if($state?->online_status !== 'online')<p class="reading-source">Perangkat offline · menampilkan data terakhir.</p>@endif
        <div class="sensor-metrics" data-sensor-reading="{{ $sensorReading?->id }}">
            <div><span>N₂ calculated</span><strong>{{ $nitrogen['value'] !== null ? number_format($nitrogen['value'], 4).' %' : '—' }}</strong></div>
            <div><span>O₂ terkalibrasi</span><strong>{{ isset($sensor['oxygen_calibrated_percent']) ? number_format($sensor['oxygen_calibrated_percent'], 4).' %' : '—' }}</strong></div>
        </div>
        @if($nitrogen['reason'])
        <div class="nitrogen-unavailable hint"><span>{{ $nitrogen['reason'] }}</span>
            @if(in_array($section, ['live', 'measurement']) && $nitrogen['action'] === 'sensor' && auth()->user()->hasPermission('devices.view_live', $device->current_owner_id))
            <button type="button" class="api-command secondary reading-help" data-reading-help="sensor" data-loading-label="Membaca…" data-device-action data-method="post" data-endpoint="/api/v1/devices/{{ $device->id }}/sensor/read" data-payload='{"data":{"max_age_ms":1000},"ttl_seconds":15}'>Baca sensor</button>
            @endif
        </div>
        @endif
        <div class="sensor-extra">
            @foreach(['pressure_mbar'=>['Tekanan chamber',' mbar abs'], 'oxygen_raw_percent'=>['O₂ mentah',' %'], 'pp_o2_mbar'=>['Parsial O₂',' mbar'], 'temperature_celsius'=>['Suhu',' °C']] as $key => [$label, $unit])
            <div><small>{{ $label }}</small><strong>{{ isset($sensor[$key]) ? ($key === 'pressure_mbar' ? number_format($sensor[$key], 1) : $sensor[$key]) : '—' }}{{ isset($sensor[$key]) ? $unit : '' }}</strong></div>
            @endforeach
        </div>
        <details class="sensor-metadata"><summary>Informasi sensor & kalibrasi</summary><dl>
            <dt>Gas lain untuk kalkulasi N₂</dt><dd class="gas-assumption"><span>{{ $nitrogen['other_gases'] !== null ? number_format($nitrogen['other_gases'], 4).' %' : 'Belum tersedia' }}</span>
                @if(in_array($section, ['live', 'measurement']) && $nitrogen['action'] === 'config' && auth()->user()->hasPermission('config.view', $device->current_owner_id))
                <button type="button" class="api-command secondary reading-help" data-reading-help="config" data-loading-label="Membaca…" data-device-action data-method="post" data-endpoint="/api/v1/devices/{{ $device->id }}/config/refresh" data-payload='{"sections":["all"],"ttl_seconds":30}'>Baca konfigurasi</button>
                @endif
            </dd>
            <dt>Revisi konfirmasi gas lain</dt><dd>{{ $nitrogen['revision'] ?? '—' }}</dd>
            @foreach(['calibration_factor'=>['Faktor kalibrasi terakhir dibaca',''], 'sensor_status'=>[isset($sensor['sensor_status']) ? 'Status sensor' : 'Status sensor terakhir dibaca',''], 'age_ms'=>['Usia sampel saat pembacaan lengkap',' ms']] as $key => [$label, $unit])
            @php($value = in_array($key, ['calibration_factor','sensor_status','age_ms']) ? ($sensor[$key] ?? $metadata[$key] ?? null) : ($sensor[$key] ?? null))
            <dt>{{ $label }}</dt><dd>{{ $value ?? 'Tidak dikirim perangkat' }}{{ $value !== null ? $unit : '' }}</dd>
            @endforeach
        </dl>
        <p class="hint">N₂ calculated = 100 − O₂ terkalibrasi − asumsi gas lain. Nilai pemantauan, bukan hasil pengukuran stabil resmi.</p>
        <p class="hint">Metadata lengkap: {{ $time($metadataReading?->received_at) }}. {{ isset($sensor['sensor_status']) ? 'Faktor dan usia' : 'Faktor, usia, dan status' }} mengikuti metadata ini. Perbarui melalui Baca sensor.</p>
        @if($sensorReading)<p class="hint">ID pembacaan: <code>{{ $sensorReading->message_id }}</code></p>@endif
        </details>
    </article>
    <article class="device-condition-card">
        <div class="section-title"><h2>Kondisi perangkat</h2><x-help-tip label="Kondisi perangkat">Wi-Fi dan firmware mengikuti snapshot terakhir. Gangguan berasal dari alarm aktif yang tercatat di backend. Perbarui kondisi meminta snapshot baru. @if($snapshot)Snapshot diterima {{ $time($snapshot->received_at) }}.@else Snapshot belum tersedia.@endif Solenoid valve menunjukkan perintah keluaran, bukan sensor posisi fisik. @if($valve){{ $valve['basis'] === 'fsm' ? 'Perintah valve ditentukan berdasarkan status operasi V2.4.' : 'Perintah valve dilaporkan perangkat.' }} Diterima {{ $time($valve['at']) }}.@endif</x-help-tip></div>
        <dl>@if(!in_array($section, ['live', 'measurement']))<dt>Status operasi</dt><dd id="fsm-state">{{ \App\Support\OperatorLabels::state($state?->fsm) }}</dd>@endif
            <dt>Solenoid valve</dt><dd id="valve-state">{{ $valve === null ? 'Belum diketahui' : ($valve['open'] ? 'Terbuka' : 'Tertutup') }}</dd>
            @if(!in_array($section, ['live', 'measurement']))<dt>Operasi aktif</dt><dd>{{ $activeOperation }}</dd>@endif
            <dt>Jaringan Wi-Fi</dt><dd>{{ data_get($connectivity, 'ssid') ?: 'Belum tersedia' }}</dd>
            <dt>Profil Wi-Fi</dt><dd>{{ $wifiProfiles[$wifiProfile ?? ''] ?? 'Belum tersedia' }}</dd>
            <dt>Kekuatan sinyal</dt><dd>@if($wifiConnected && is_numeric($wifiSignal) && $wifiSignal < 0){{ $wifiSignal }} dBm @elseif(in_array(data_get($connectivity, 'wifi_status'), ['disconnected', 'connecting']))Tidak terhubung saat snapshot @else Belum tersedia @endif</dd>
            <dt>Versi firmware</dt><dd>{{ data_get($snapshot?->payload, 'data.firmware.version') ?: 'Belum tersedia' }}</dd>
            <dt>Gangguan aktif</dt><dd>@if($activeAlarmCount > 0)<span class="badge badge-warn">{{ $activeAlarmCount }} alarm aktif</span>@else Tidak ada alarm @endif
            </dd>
            @if(!in_array($section, ['live', 'measurement']))<dt>Pesan terakhir</dt><dd>{{ $time($state?->last_seen_at) }}</dd>@endif
        </dl>
    </article>
    <article class="safety-card">
        <div class="section-title"><h2>Keselamatan tekanan</h2><x-help-tip label="Keselamatan tekanan">Batas berasal dari konfigurasi terakhir dibaca. Durasi clear adalah waktu tekanan harus valid di bawah atau sama dengan batas clear secara terus-menerus. Untuk overpressure, terpenuhinya durasi mengizinkan reset, bukan otomatis menghapus fault. Firmware menentukan kondisi aman dan pelepasan fault. Semua tekanan pada panel ini memakai mbar absolute.</x-help-tip></div>
        <dl><dt>Tekanan chamber</dt><dd id="safety-current">{{ $sensor['pressure_mbar'] ?? '—' }} mbar absolute</dd>
        @foreach(['warning_mbar'=>'Batas peringatan','trip_mbar'=>'Batas trip','clear_mbar'=>'Batas clear'] as $key => $label)
        <dt>{{ $label }}</dt><dd>{{ data_get($configData, 'pressure.'.$key, '—') }} mbar absolute</dd>
        @endforeach
        <dt>Sampel pemicu</dt><dd>{{ data_get($configData,'pressure.trip_consecutive_samples','—') }}</dd>
        <dt>Durasi clear</dt><dd>{{ data_get($configData,'pressure.clear_duration_ms','—') }} ms</dd></dl>
        @if($section === 'safety')<p class="hint">{{ $activePressureAlarm ? 'Alarm tekanan masih aktif. Perangkat harus menyetujui reset.' : 'Tidak ada alarm tekanan aktif yang tercatat.' }}</p>@endif
        @if($activePressureAlarm)
        <div class="safety-progress"><h3>Durasi aman terakhir dilaporkan</h3>
            @if(is_numeric($safeDuration) && is_numeric($requiredDuration) && $requiredDuration > 0)
                <progress max="{{ $requiredDuration }}" value="{{ min($safeDuration, $requiredDuration) }}" aria-label="Durasi aman pada snapshot terakhir"></progress>
                <p class="hint">{{ number_format($safeDuration / 1000, 1) }} dari {{ number_format($requiredDuration / 1000, 1) }} detik · {{ $time($snapshot?->received_at) }}</p>
            @else
                <p class="hint">Belum tersedia. Gunakan Perbarui kondisi untuk meminta laporan keselamatan.</p>
            @endif
            <p class="hint">Tidak dihitung oleh browser. Firmware memeriksa kembali kondisi saat reset diminta.</p>
        </div>
        @endif
    </article>
</section>

@if($snapshot)
<section class="snapshot-details"><details><summary>Detail kondisi perangkat · {{ $time($snapshot->received_at) }}</summary>
    <p class="hint">Snapshot tersimpan dari perangkat. ID: <code>{{ $snapshot->message_id }}</code></p>
    <dl class="config-values">
    @foreach(\Illuminate\Support\Arr::dot(\Illuminate\Support\Arr::except($snapshot->payload['data'], ['sensor', 'config'])) as $key => $value)
        <dt>{{ str_replace(['.', '_'], [' / ', ' '], $key) }}</dt><dd>{{ str_ends_with($key, '_at') ? \App\Support\DashboardTime::display($value, 'Belum tersedia') : (is_bool($value) ? ($value ? 'Ya' : 'Tidak') : (is_scalar($value) ? $value : '—')) }}</dd>
    @endforeach
    </dl>
</details></section>
@endif
