<span><small>Status operasi</small><strong>{{ \App\Support\OperatorLabels::state($device->state?->fsm) }}</strong></span>
<span><small>Operasi aktif</small><strong>{{ $activeOperation }}</strong></span>
<span><small>Pesan terakhir</small><strong>{{ \App\Support\DashboardTime::display($device->state?->last_seen_at, 'Belum tersedia') }}</strong></span>
@if($alarms->contains(fn($alarm) => $alarm->code === 'PRESSURE_OVER_LIMIT' && $alarm->cleared_at === null))
<div id="pressure-alarm" class="critical"><strong>Tekanan berlebih · alarm masih aktif</strong><span>Periksa regulator dan jalur gas. Alarm tetap aktif sampai perangkat menyetujui reset, termasuk saat perangkat offline.</span></div>
@endif
