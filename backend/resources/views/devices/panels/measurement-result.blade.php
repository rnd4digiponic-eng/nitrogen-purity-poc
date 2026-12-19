@php
    $latest = $measurements->first();
    $pending = \App\Support\MeasurementPresentation::pending($latest);
    $stable = \App\Support\MeasurementPresentation::stable($latest);
    $label = \App\Support\MeasurementPresentation::label($latest);
    $description = \App\Support\MeasurementPresentation::description($latest);
    $tone = \App\Support\MeasurementPresentation::tone($latest);
    $resultData = $measurementDetails['data'];
    $number = fn($key, $digits = 6, $unit = '') => isset($resultData[$key]) && is_numeric($resultData[$key]) ? number_format((float) $resultData[$key], $digits, '.', '').$unit : 'Tidak tersedia';
@endphp
<article class="latest-measurement-card {{ $pending ? 'is-measuring' : '' }}">
    <div class="section-title reading-heading">
        <div><h2>Pengukuran terbaru</h2>
            <p class="reading-time">@if(!$latest)Belum ada riwayat pengukuran
            @elseif($pending){{ $latest->started_at ? 'Dimulai' : 'Diminta' }} · {{ \App\Support\DashboardTime::display($latest->started_at ?? $latest->created_at) }}
            @elseif($measurementDetails['ended_at']){{ $stable ? 'Hasil akhir pengukuran · Selesai' : 'Berakhir' }} · {{ \App\Support\DashboardTime::display($measurementDetails['ended_at']) }}
            @else Waktu akhir belum tersedia @endif</p>
        </div>
        <details class="help-tip measurement-badge-help" data-hover-help>
            <summary aria-describedby="measurement-status-help"><span class="badge {{ $tone ? 'badge-'.$tone : '' }}">{{ $label }}</span></summary>
            <span class="help-tip-content" id="measurement-status-help" role="tooltip">{{ $description }}</span>
        </details>
    </div>
    @if(!$latest)
        <div class="measurement-empty-state"><p><strong>Belum ada siklus pengukuran yang tercatat pada perangkat ini.</strong></p><p class="hint">Gunakan tombol Mulai pengukuran pada panel Kontrol pengukuran. Hasil akan tampil setelah perangkat menyelesaikan pengukuran.</p></div>
    @elseif($stable)
        <div class="sensor-metrics"><div><span>N₂ calculated</span><strong>{{ $number('nitrogen_percent_calculated', 4, ' %') }}</strong></div><div><span>O₂ terkalibrasi</span><strong>{{ $number('oxygen_calibrated_percent', 4, ' %') }}</strong></div></div>
        <div class="measurement-meta-grid">
            <div><small>Tekanan chamber</small><strong>{{ $number('pressure_mbar', 1, ' mbar abs') }}</strong></div>
            <div><small>Suhu</small><strong>{{ $number('temperature_celsius', 1, ' °C') }}</strong></div>
            <div><small>Jumlah sampel</small><strong>{{ $number('sample_count', 0, ' sampel') }}</strong></div>
            <div><small>Sumber pengukuran</small><strong>{{ ['dashboard'=>'Dashboard','manual'=>'Operator','schedule'=>'Jadwal','api'=>'API','maintenance'=>'Pemeliharaan','remote'=>'Perintah jarak jauh'][$latest->trigger] ?? 'Tidak tersedia' }}</strong></div>
        </div>
    @elseif($pending)
        <div class="measuring-active-panel">
            <div class="measurement-motion" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>
            @if($latest->status === 'queued')<p class="hint">Menunggu konfirmasi perangkat sebelum pengukuran dimulai.</p>
            @else<p class="hint">@if($device->state?->fsm === 'measurement_precheck')Perangkat sedang memeriksa kesiapan pengukuran.
                @elseif($device->state?->fsm === 'measurement_finalizing')Perangkat sedang menyelesaikan pengukuran.
                @else Perangkat sedang mengalirkan gas sampel dan memantau kriteria kestabilan sensor.@endif
                @if($measurementDetails['emit_samples'] === true)Sampel langsung muncul pada kartu <a href="#measurement-sensor-reading">Pembacaan sensor terakhir</a> di bawah.
                @elseif($measurementDetails['emit_samples'] === false)Pengiriman sampel selama pengukuran tidak diaktifkan.
                @else Sampel muncul pada kartu <a href="#measurement-sensor-reading">Pembacaan sensor terakhir</a> jika pengiriman sampel diaktifkan.@endif
                Nilai sementara selama proses bukan merupakan hasil resmi.</p>@endif
        </div>
    @else
        <p class="measurement-outcome {{ $tone === 'bad' ? 'error' : '' }}">{{ $description }}</p>
    @endif
    @if($latest)
    <details class="measurement-details-toggle" data-detail-key="latest-{{ $latest->id }}"><summary>Identitas & rincian pengukuran</summary>
        @include('devices.panels.measurement-fields', ['m' => $latest, 'detailContext' => 'latest'])
        <p class="hint"><a href="#measurement-history">Lihat riwayat pengukuran &rarr;</a></p>
    </details>
    @endif
</article>
