@if($calibration)
@php
    $c = $calibration;
    $time = fn($v) => \App\Support\DashboardTime::display($v, 'Belum tersedia');
    $number = fn($v, $digits = 4) => is_numeric($v) ? number_format($v, $digits, '.', '') : '—';
@endphp
<div class="section-title"><h2>Kondisi kalibrasi</h2><span class="hint">Revisi {{ $c['revision'] ?? '—' }}</span></div>
@if($device->state?->online_status !== 'online')<p class="hint">Perangkat offline · menampilkan data terakhir tersimpan.</p>@endif
<dl class="calibration-metrics" data-sensor-reading="{{ $c['sensor_id'] }}">
    <div class="reading-metric"><dt>O₂ mentah</dt><dd>{{ $number($c['sensor']['oxygen_raw_percent'] ?? null) }}<small> %</small></dd></div>
    <div class="reading-metric"><dt>O₂ terkalibrasi</dt><dd>{{ $number($c['sensor']['oxygen_calibrated_percent'] ?? null) }}<small> %</small></dd></div>
    <div class="reading-metric"><dt>Faktor kalibrasi</dt><dd>{{ $number($c['factor'], 6) }}</dd></div>
</dl>
<div class="calibration-reading-meta hint">
    <span>Pembacaan · {{ $time($c['sensor_at']) }}</span>
    <span>Status sensor · {{ $c['sensor']['sensor_status'] ?? '—' }}</span>
    <span>Metode kalibrasi · {{ ['factory'=>'Pabrik','auto'=>'Otomatis','manual'=>'Manual'][$c['method'] ?? ''] ?? '—' }}</span>
    @if($c['sample_factor'] !== null && $c['sample_factor'] != $c['factor'])<span>Faktor saat pembacaan · {{ $number($c['sample_factor'], 6) }}</span>@endif
</div>
@if($c['sensor_before_calibration'])<p class="hint calibration-stale">Pembacaan sensor belum diperbarui setelah kalibrasi.</p>@endif
<div class="calibration-context-bottom">
    <div class="calibration-rules">
        <h3>Aturan kalibrasi otomatis</h3>
        <dl class="calibration-values">
            <div><dt>Waktu idle minimum</dt><dd>{{ $c['settings']['min_idle_hours'] ?? '—' }} jam</dd></div>
            <div><dt>Rentang O₂ mentah ambien</dt><dd>{{ $c['settings']['ambient_min_percent'] ?? '—' }}–{{ $c['settings']['ambient_max_percent'] ?? '—' }} %</dd></div>
            <div><dt>Referensi O₂</dt><dd>20.95 %</dd></div>
        </dl>
    </div>
    <div class="calibration-elapsed">
        <h3>Sejak pengukuran terakhir selesai</h3>
        <p class="calibration-duration" data-calibration-elapsed>—</p>
        <progress data-calibration-progress max="100" value="0" aria-label="Waktu sejak pengukuran terhadap waktu idle minimum" hidden></progress>
        <p class="hint" data-calibration-remaining>Belum tersedia</p>
        <p class="hint calibration-measurement-time">Selesai · {{ $time($c['last_measurement_at']) }}</p>
    </div>
</div>
<div class="calibration-context-actions"><button type="button" class="secondary" data-calibration-calculate aria-haspopup="dialog">Hitung faktor</button></div>
@endif
