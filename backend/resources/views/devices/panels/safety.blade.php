<section class="safety-card" aria-labelledby="safety-title">
    <div class="safety-heading">
        <h2 id="safety-title">Kondisi keselamatan</h2>
        <div class="safety-source"><span>Perbarui kondisi · Diterima</span><span>{{ \App\Support\DashboardTime::display($safety['at'], 'Belum ada snapshot') }}</span></div>
    </div>
<div class="safety-faults" aria-label="Gangguan aktif">
    @if($safety['fault_update_at'])
    <p class="hint safety-event-time">{{ $safety['valve_shares_fault_update'] ? 'Event alarm dan valve' : 'Event alarm' }} · Diterima {{ \App\Support\DashboardTime::display($safety['fault_update_at']) }}</p>
    @endif
    @forelse($safety['faults'] as $fault)
        @php([$severity, $tone] = \App\Support\ActivityHistory::severity($fault['severity']))
        <article class="safety-fault">
            <div class="safety-fault-heading"><strong>{{ $fault['label'] }}</strong><span class="badge badge-{{ $tone }}">{{ $severity }}</span></div>
            <p class="hint">{{ $fault['latched'] ? 'Memerlukan reset' : 'Mengikuti kondisi perangkat' }} · {{ \App\Support\DashboardTime::display($fault['raised_at'], 'Waktu muncul belum tersedia') }}</p>
            @if(!empty($fault['cause_note']))
                <p class="hint">{{ $fault['cause_note'] }}</p>
            @endif
            @if($fault['latched'])
                <p class="hint">{{ $fault['eligible'] === true ? 'Perangkat mengizinkan permintaan reset pada laporan terakhir.' : ($fault['eligible'] === false ? 'Syarat reset belum terpenuhi.' : 'Perbarui kondisi untuk memeriksa syarat reset.') }}</p>
                @if(is_numeric($fault['safe_ms']) && is_numeric($fault['required_ms']) && $fault['required_ms'] > 0)
                <progress value="{{ max(0, min($fault['safe_ms'], $fault['required_ms'])) }}" max="{{ $fault['required_ms'] }}" aria-label="Durasi clear terakhir dilaporkan"></progress>
                <p class="hint">Durasi clear · {{ $fault['safe_ms'] / 1000 }} / {{ $fault['required_ms'] / 1000 }} detik</p>
                @endif
                @if(app(\App\Application\DeviceAccessService::class)->allows(auth()->user(),$device,'faults.reset'))
                <button type="button" class="secondary" data-tool-action="reset" data-fault-code="{{ $fault['code'] }}" @disabled($fault['eligible'] !== true) aria-haspopup="dialog">Tinjau reset gangguan</button>
                @endif
            @endif
            <details class="safety-fault-code"><summary>Detail teknis</summary><code>{{ $fault['code'] }}</code>@if(!empty($fault['alarm_id']) && auth()->user()->hasPermission('audit.view', $device->current_owner_id)) · <a href="{{ route('audit.commands', ['id' => $fault['alarm_id']]) }}">Audit bukti alarm &rarr;</a>@endif</details>
        </article>
    @empty
        <p class="hint">{{ $safety['known'] ? 'Tidak ada gangguan aktif yang tercatat.' : 'Kondisi gangguan belum terkonfirmasi. Gunakan Perbarui kondisi.' }}</p>
    @endforelse
    <div class="control-footer tool-result" data-tool-result="reset" hidden></div>
</div>
<div class="safety-columns">
    <div class="safety-reading">
        <h3>Kondisi perangkat</h3>
        <div class="safety-metrics">
            <div class="reading-metric"><p>Tekanan chamber</p><div class="safety-pressure-value"><strong>{{ $safety['sensor']['pressure_mbar'] ?? '—' }}</strong><span>mbar absolute</span></div></div>
            <div class="reading-metric"><p>Solenoid valve</p><strong class="safety-valve-value">{{ $safety['valve'] ? ($safety['valve']['open'] ? 'Terbuka' : 'Tertutup') : 'Belum diketahui' }}</strong>
                @if(($safety['valve']['basis'] ?? null) === 'fsm')<small>Berdasarkan status operasi</small>@endif
                @if($safety['valve_separate_source'] && ! $safety['valve_shares_fault_update'])<small class="safety-valve-source">{{ ($safety['valve']['source_kind'] ?? null) === 'event' ? 'Event' : 'Respons' }} valve · Diterima {{ \App\Support\DashboardTime::display($safety['valve']['at']) }}</small>@endif
            </div>
        </div>
        <p class="safety-pressure-help">Absolute memakai acuan vakum; gauge memakai tekanan atmosfer setempat.<br>
            @if($safety['gauge_estimate_psi'] !== null)
            Dengan asumsi atmosfer 1013.25 mbar, {{ $safety['sensor']['pressure_mbar'] }} mbar absolute ≈ {{ $safety['gauge_estimate_psi'] }} psi gauge (perkiraan).
            @else
            Nilai gauge dihitung dari tekanan absolute dikurangi tekanan atmosfer.
            @endif
        </p>
    </div>
    <div class="safety-config">
    <h3>Konfigurasi keselamatan tekanan</h3>
    <dl class="safety-values">
        @foreach(['warning_mbar'=>'Batas peringatan','trip_mbar'=>'Batas trip','clear_mbar'=>'Batas clear'] as $key => $label)
        <div><dt>{{ $label }}</dt><dd>{{ $safety['pressure'][$key] ?? '—' }} mbar absolute</dd></div>
        @endforeach
    </dl>
    </div>
    <details class="safety-sensor-detail" data-detail-key="safety-sensor"><summary>Detail pembacaan</summary><dl class="safety-values">
        <div><dt>Usia sampel saat laporan</dt><dd>{{ $safety['sensor']['age_ms'] ?? '—' }} ms</dd></div>
        <div><dt>Status sensor</dt><dd>{{ $safety['sensor']['sensor_status'] ?? '—' }}</dd></div>
    </dl></details>
    <details class="safety-config-detail" data-detail-key="safety-config"><summary>Parameter tambahan</summary><dl class="safety-values">
        <div><dt>Sampel pemicu</dt><dd>{{ $safety['pressure']['trip_consecutive_samples'] ?? '—' }}</dd></div>
        <div><dt>Durasi clear</dt><dd>{{ $safety['pressure']['clear_duration_ms'] ?? '—' }} ms</dd></div>
    </dl></details>
</div>
</section>
