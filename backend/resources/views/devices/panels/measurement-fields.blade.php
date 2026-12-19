@php
    $pendingDetail = \App\Support\MeasurementPresentation::pending($m);
    $stableDetail = \App\Support\MeasurementPresentation::stable($m);
    $values = $measurementDetails['data'];
    $value = fn($key, $unit = '') => \App\Support\MeasurementPresentation::number($values[$key] ?? null, $unit);
    $helpPrefix = ($detailContext ?? 'latest').'-'.$m->id;
@endphp
<div class="measurement-details-content">
    <dl>
        <dt>ID pengukuran</dt><dd class="measurement-id"><code>{{ $m->id }}</code><button type="button" class="technical-toggle" data-copy-measurement="{{ $m->id }}">Salin ID</button><span class="hint" data-copy-feedback role="status"></span></dd>
        <dt>Status</dt><dd>{{ $m->status === 'completed' ? 'Selesai' : \App\Support\MeasurementPresentation::label($m) }}</dd>
        <dt>Waktu mulai</dt><dd>{{ \App\Support\DashboardTime::display($values['started_at'] ?? null, $pendingDetail ? 'Menunggu perangkat' : 'Tidak tersedia', milliseconds: true) }}</dd>
        <dt>Jumlah sampel</dt><dd>{{ $value('sample_count', ' sampel') }}</dd>
        @unless($pendingDetail)
        <dt>Mutu hasil</dt><dd>{{ ($values['quality'] ?? null) === 'stable' ? 'Stabil' : 'Tanpa hasil stabil' }}</dd>
        <dt>Waktu selesai</dt><dd>{{ \App\Support\DashboardTime::display($values['completed_at'] ?? null, 'Tidak tersedia', milliseconds: true) }}</dd>
        <dt>Durasi pengukuran</dt><dd>{{ isset($values['duration_ms']) ? \App\Support\MeasurementPresentation::number($values['duration_ms'] / 1000, ' detik') : 'Tidak tersedia' }}@isset($values['duration_ms']) <small>({{ $value('duration_ms', ' ms') }})</small>@endisset</dd>
        <dt>Solenoid valve saat respons akhir</dt><dd>{{ isset($values['solenoid_open']) && is_bool($values['solenoid_open']) ? ($values['solenoid_open'] ? 'Terbuka' : 'Tertutup') : 'Tidak tersedia' }}</dd>
        @endunless
    </dl>
    @if($pendingDetail)<p class="hint">Rincian hasil tersedia setelah pengukuran berakhir.</p>
    @elseif(!$stableDetail)<p class="hint">{{ \App\Support\MeasurementPresentation::description($m) }}</p>@endif
    @if($stableDetail)
    <h3>Nilai hasil pengukuran</h3><dl>
        @foreach(['nitrogen_percent_calculated'=>['N₂ calculated',' %'],'oxygen_calibrated_percent'=>['O₂ terkalibrasi',' %'],'oxygen_raw_percent'=>['O₂ mentah',' %'],'calibration_factor'=>['Faktor kalibrasi',''],'other_gases_percent'=>['Gas lain untuk kalkulasi N₂',' %'],'pp_o2_mbar'=>['Parsial O₂',' mbar'],'pressure_mbar'=>['Tekanan chamber',' mbar abs'],'temperature_celsius'=>['Suhu',' °C']] as $key => [$title, $unit])
        <dt>{{ $title }}</dt><dd>{{ $value($key, $unit) }}</dd>
        @endforeach
    </dl>
    <details class="measurement-statistics" data-detail-key="{{ $helpPrefix }}-statistics"><summary>Statistik kestabilan</summary>
        <dl>
        @foreach([
            'window_range_percent'=>['Rentang dalam jendela',' %','Selisih pembacaan O₂ terkalibrasi tertinggi dan terendah dalam jendela sampel.','R = max(xᵢ) − min(xᵢ)'],
            'window_stddev_percent'=>['Simpangan baku',' %','Sebaran pembacaan O₂ terkalibrasi terhadap rata-rata jendela. Pembagi yang digunakan adalah N.','σ = √(Σ(xᵢ − x̄)² / N)'],
            'window_slope_percent_per_s'=>['Laju perubahan',' %/s','Kemiringan regresi linear O₂ terkalibrasi terhadap waktu. Positif berarti meningkat; negatif berarti menurun.','b = Σ((tᵢ − t̄)(xᵢ − x̄)) / Σ(tᵢ − t̄)²']
        ] as $key => [$title, $unit, $explanation, $formula])
        <dt class="statistic-label">{{ $title }}<details class="help-tip" data-hover-help><summary aria-label="Penjelasan {{ $title }}" aria-describedby="{{ $helpPrefix }}-{{ $key }}"><span aria-hidden="true">?</span></summary><span class="help-tip-content" id="{{ $helpPrefix }}-{{ $key }}" role="tooltip">{{ $explanation }}<span class="statistic-formula">{{ $formula }}</span>xᵢ = O₂ terkalibrasi (%); N = jumlah sampel dalam jendela; x̄ = Σxᵢ / N.@if($key === 'window_slope_percent_per_s') tᵢ = waktu sampel dalam detik; t̄ = Σtᵢ / N.@endif</span></details></dt><dd>{{ $value($key, $unit) }}</dd>
        @endforeach
        </dl>
    </details>
    <p class="hint">Nilai dan asumsi gas lain berasal dari pengukuran ini. Solenoid valve menunjukkan keluaran yang dilaporkan perangkat, bukan sensor posisi fisik.</p>
    @endif
    @if($m->terminal_error_code)<dl><dt>Kode kegagalan</dt><dd><code>{{ $m->terminal_error_code }}</code></dd></dl>@endif
</div>
