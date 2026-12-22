@php
    $activity = \App\Support\ActivityHistory::class;
@endphp
@if($section === 'history')
@php
    $alarms = $history['alarms']->getCollection();
    $measurements = $history['measurements']->getCollection();
    $commands = $history['commands']->getCollection();
@endphp
<div class="activity-history" data-history-snapshot="{{ hash('sha256', json_encode([$alarms, $measurements, $commands, $history['alarms']->total(), $history['measurements']->total(), $history['commands']->total()])) }}">
@endif
@if(in_array($section, ['history','safety']))
@php
    $alarmCauseNotes = \App\Support\SensorErrorInspector::notesForAlarms($device->id, $alarms);
@endphp
<section id="alarm-history">
    <div class="section-title"><h2>{{ $section === 'history' ? 'Riwayat alarm' : 'Alarm terakhir' }}</h2></div>
    <div class="table-wrap"><table><thead><tr><th>Rincian</th><th>Waktu muncul</th><th><details class="help-tip help-tip-text alarm-level-help" data-hover-help><summary aria-describedby="alarm-level-help">Tingkat</summary><span class="help-tip-content" id="alarm-level-help" role="tooltip">warning: kondisi perlu diperhatikan. error: gangguan fungsi atau pembacaan. critical: gangguan kritis, termasuk proteksi keselamatan.</span></details></th><th>Pesan</th><th>Kondisi</th></tr></thead><tbody>
    @forelse($alarms as $alarm)
        @php
            [$severity, $tone] = $activity::severity($alarm->severity);
        @endphp
        <tr><td><a class="technical-toggle" href="{{ url('/devices/'.$device->id).'?activity_kind=alarm&activity_detail='.$alarm->alarm_id }}" data-activity-detail="{{ $alarm->alarm_id }}" data-activity-kind="alarm" aria-haspopup="dialog">Rincian</a>@if(auth()->user()->hasPermission('audit.view', $device->current_owner_id)) · <a href="{{ route('audit.commands', ['id' => $alarm->alarm_id]) }}">Audit</a>@endif</td>
            <td class="history-time">{{ \App\Support\DashboardTime::display($alarm->raised_at) }}</td>
            <td><span class="badge badge-{{ $tone }}">{{ $severity }}</span></td>
            <td>{{ $activity::description($alarm->code) }}@if(!empty($alarmCauseNotes[$alarm->alarm_id]))<br><small class="hint">{{ $alarmCauseNotes[$alarm->alarm_id] }}</small>@endif</td>
            <td><span class="badge badge-{{ $alarm->cleared_at ? 'ok' : 'bad' }}">{{ $alarm->cleared_at ? 'Pulih' : 'Aktif' }}</span></td>
        </tr>
    @empty<tr><td colspan="5">{{ $section === 'history' ? 'Tidak ada alarm yang sesuai dengan filter.' : 'Tidak ada alarm.' }}</td></tr>@endforelse
    </tbody></table></div>
    @if($section === 'history')@include('devices.history-pagination', ['pages'=>$history['alarms'], 'label'=>'alarm'])@endif
</section>
@endif
@if(in_array($section, ['history','measurement']))
@php
    $measurementRows = $section === 'measurement' ? $measurements->take(5) : $measurements;
    $showMeasurementActions = $section === 'history' && auth()->user()->hasPermission('measurements.cancel', $device->current_owner_id) && $measurementRows->contains(fn($m) => \App\Support\MeasurementPresentation::pending($m));
@endphp
<section id="measurement-history" class="recent-measurements">
    <div class="section-title"><h2>Riwayat pengukuran</h2>@if($section === 'measurement')<a href="{{ url('/devices/'.$device->id).'?section=history#measurement-history' }}">Lihat riwayat lainnya &rarr;</a>@endif</div>
    <p class="hint">{{ $section === 'measurement' ? 'Lima pengukuran terbaru. ' : '' }}Nilai hasil hanya ditampilkan untuk pengukuran stabil.</p>
    <div class="table-wrap"><table><thead><tr><th>Rincian</th><th>Status</th><th>N₂</th><th>O₂</th><th>Tekanan chamber</th><th>Waktu</th>@if($showMeasurementActions)<th>Aksi</th>@endif</tr></thead><tbody>
    @forelse($measurementRows as $m)
    @php
        $endedAt = $m->completed_at ?? $m->history_terminal_at;
    @endphp
    <tr><td><a class="technical-toggle" href="{{ url('/devices/'.$device->id).'?measurement_detail='.$m->id }}" data-measurement-detail="{{ $m->id }}" aria-haspopup="dialog">Rincian</a></td>
        <td><span class="badge badge-{{ \App\Support\MeasurementPresentation::tone($m) }}">{{ \App\Support\MeasurementPresentation::stable($m) ? 'Selesai · Stabil' : \App\Support\MeasurementPresentation::label($m) }}</span></td>
        <td>{{ \App\Support\MeasurementPresentation::stable($m) && $m->nitrogen_percent_calculated !== null ? number_format($m->nitrogen_percent_calculated,4).' %' : '—' }}</td>
        <td>{{ \App\Support\MeasurementPresentation::stable($m) && $m->oxygen_calibrated_percent !== null ? number_format($m->oxygen_calibrated_percent,4).' %' : '—' }}</td>
        <td>{{ \App\Support\MeasurementPresentation::stable($m) && $m->pressure_mbar !== null ? number_format($m->pressure_mbar,1).' mbar abs' : '—' }}</td>
        <td class="history-time"><small>{{ $m->completed_at ? 'Selesai' : ($endedAt ? 'Status terakhir' : 'Diminta') }}</small>{{ \App\Support\DashboardTime::display($endedAt ?? $m->created_at) }}</td>
        @if($showMeasurementActions)<td>@if(\App\Support\MeasurementPresentation::pending($m))<button data-device-action class="api-command danger" data-method="post" data-endpoint="/api/v1/devices/{{ $device->id }}/measurements/{{ $m->id }}/cancel" data-payload='{"data":{"reason":"Dibatalkan operator dari dashboard"},"ttl_seconds":30}' data-confirm="Batalkan pengukuran aktif?">Batalkan</button>@endif</td>@endif
    </tr>
    @empty<tr><td colspan="{{ $showMeasurementActions ? 7 : 6 }}">{{ $section === 'history' ? 'Tidak ada pengukuran yang sesuai dengan filter.' : 'Belum ada pengukuran.' }}</td></tr>@endforelse
    </tbody></table></div>
    @if($section === 'history')@include('devices.history-pagination', ['pages'=>$history['measurements'], 'label'=>'pengukuran'])@endif
</section>
@endif
@if($section === 'live')
<section id="command-history" class="recent-monitoring">
    <div class="section-title"><h2>Aktivitas pemantauan terbaru</h2><a href="{{ url('/devices/'.$device->id).'?section=history' }}">Lihat riwayat aktivitas &rarr;</a></div>
    <p class="hint">Lima perintah pemantauan terbaru. Status mengikuti respons perangkat.</p>
    <ul class="recent-command-list">
    @forelse($commands->take(5) as $command)
        <li><details><summary>{{ \App\Support\OperatorLabels::operation($command->name) }}</summary><small>ID perintah: <code>{{ $command->message_id }}</code>@if(auth()->user()->hasPermission('audit.view', $device->current_owner_id)) · <a href="{{ route('audit.commands', ['id' => $command->message_id]) }}">Audit</a>@endif</small></details>{{ \App\Support\DashboardTime::display($command->terminal_at ?? $command->issued_at) }}<span class="badge {{ $command->status === 'completed' ? 'badge-ok' : (in_array($command->status, ['failed','rejected','expired','terminal_timeout','publish_failed']) ? 'badge-bad' : 'badge-warn') }}">{{ \App\Support\OperatorLabels::commandStatus($command->status) }}</span>
        @if($command->error_code)<small class="recent-command-error">{{ $command->error_code }}</small>@endif</li>
    @empty<li>Belum ada perintah pemantauan sensor.</li>@endforelse
    </ul>
</section>
@endif
@if($section === 'history')
@php
    $showCommandActions = auth()->user()->hasPermission('devices.stream', $device->current_owner_id) && $commands->contains(fn($c) => $c->name === 'sensor.stream.start' && in_array($c->status, ['queued','published','accepted']));
@endphp
<section id="command-history">
    <div class="section-title"><h2>Riwayat perintah</h2></div>
    <p class="hint">Status permintaan dan respons perangkat. Hasil pengukuran tersedia pada tabel pengukuran.</p>
    <div class="table-wrap"><table><thead><tr><th>Rincian</th><th>Perintah</th><th>Status</th><th>Waktu</th><th>Keterangan</th>@if($showCommandActions)<th>Aksi</th>@endif</tr></thead><tbody>
    @forelse($commands as $command)
        <tr><td><a class="technical-toggle" href="{{ url('/devices/'.$device->id).'?activity_kind=command&activity_detail='.$command->message_id }}" data-activity-detail="{{ $command->message_id }}" data-activity-kind="command" aria-haspopup="dialog">Rincian</a></td>
            <td>{{ \App\Support\OperatorLabels::operation($command->name) }}</td>
            <td><span class="badge badge-{{ $activity::commandTone($command) }}">{{ $activity::commandLabel($command) }}</span></td>
            <td class="history-time"><small>{{ $activity::commandTimeLabel($command) }}</small>{{ \App\Support\DashboardTime::display($command->terminal_at ?? $command->issued_at) }}</td>
            <td>{{ $activity::description($command->error_code) }}</td>
            @if($showCommandActions)<td>@if($command->name === 'sensor.stream.start' && in_array($command->status, ['queued','published','accepted']))<button data-device-action class="api-command danger" data-method="delete" data-endpoint="/api/v1/devices/{{ $device->id }}/sensor-stream" data-payload='{"data":{"stream_id":"{{ $command->message_id }}"},"ttl_seconds":30}'>Hentikan pemantauan</button>@endif</td>@endif
        </tr>
    @empty<tr><td colspan="{{ $showCommandActions ? 6 : 5 }}">Tidak ada perintah yang sesuai dengan filter.</td></tr>@endforelse
    </tbody></table></div>
    @include('devices.history-pagination', ['pages'=>$history['commands'], 'label'=>'perintah'])
</section>
</div>
@endif
