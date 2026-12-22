@php
    $presenter = \App\Support\ActivityHistory::class;
@endphp
@php
    $id = $kind === 'alarm' ? $entry->alarm_id : $entry->message_id;
@endphp
<div class="measurement-details-content activity-details-content">
    <div class="measurement-id"><span>{{ $kind === 'alarm' ? 'ID alarm' : 'ID perintah' }}</span><code>{{ $id }}</code><button type="button" class="technical-toggle" data-copy-activity="{{ $id }}">Salin ID</button><small data-copy-feedback role="status"></small></div>
    @if($kind === 'alarm')
        @php
            [$severity, $tone] = $presenter::severity($entry->severity);
        @endphp
        <dl><dt>Tingkat</dt><dd><span class="badge badge-{{ $tone }}">{{ $severity }}</span></dd>
            <dt>Kondisi</dt><dd>{{ $entry->cleared_at ? 'Pulih' : 'Aktif' }}</dd>
            <dt>Pesan</dt><dd>{{ $presenter::description($entry->code) }}</dd>
            @if(!empty($cause_note))<dt>Penyebab terdeteksi</dt><dd>{{ $cause_note }}</dd>@endif
            <dt>Kode</dt><dd><code>{{ $presenter::safeCode($entry->code) }}</code></dd>
            <dt>Muncul</dt><dd>{{ \App\Support\DashboardTime::display($entry->raised_at, milliseconds: true) }}</dd>
            <dt>Pulih</dt><dd>{{ \App\Support\DashboardTime::display($entry->cleared_at, 'Belum pulih', milliseconds: true) }}</dd>
        </dl>
        @if(auth()->user()->hasPermission('audit.view', $device->current_owner_id))
            <p><a href="{{ route('audit.commands', ['id' => $entry->alarm_id]) }}">Buka audit lengkap alarm &rarr;</a></p>
        @endif
    @else
        <dl><dt>Perintah</dt><dd>{{ \App\Support\OperatorLabels::operation($entry->name) }}</dd>
            <dt>Status</dt><dd><span class="badge badge-{{ $presenter::commandTone($entry) }}">{{ $presenter::commandLabel($entry) }}</span></dd>
            <dt>Keterangan</dt><dd>{{ $presenter::description($entry->error_code) }}</dd>
            <dt>Status protokol</dt><dd><code>{{ $entry->status }}</code></dd>
            <dt>Kode</dt><dd><code>{{ $entry->error_code ? $presenter::safeCode($entry->error_code) : '—' }}</code></dd>
        </dl>
        @if($change ?? null)
            <h3>Catatan perubahan</h3>
            <dl><dt>Pelaku</dt><dd>{{ $change['actor'] }}</dd>
                <dt>Alasan perubahan</dt><dd>{{ $change['reason'] }}</dd>
            </dl>
            @if($change['requested'])
                <h3>Parameter yang diminta</h3>
                <dl>@foreach($change['requested'] as [$label, $value])
                    <dt>{{ $label }}</dt><dd>{{ $value }}</dd>
                @endforeach</dl>
            @endif
            @if($change['result'])
                <h3>Hasil kalibrasi</h3>
                <dl>@foreach($change['result'] as [$label, $value])
                    <dt>{{ $label }}</dt><dd>{{ $value }}</dd>
                @endforeach</dl>
            @endif
        @endif
        <h3>Urutan waktu</h3>
        <dl>@foreach(['issued_at'=>'Diminta','published_at'=>'Dikirim ke broker','accepted_at'=>'Diterima perangkat','terminal_at'=>($entry->terminal_at ? $presenter::commandTimeLabel($entry) : 'Respons akhir')] as $field=>$label)
            <dt>{{ $label }}</dt><dd>{{ \App\Support\DashboardTime::display($entry->$field, 'Belum tersedia', milliseconds: true) }}</dd>
        @endforeach</dl>
        @if($related)
            <h3>Operasi terkait</h3>
            <a class="technical-toggle" href="{{ url('/devices/'.$device->id).'?activity_kind=command&activity_detail='.$related->message_id }}" data-activity-detail="{{ $related->message_id }}" data-activity-kind="command">{{ \App\Support\OperatorLabels::operation($related->name) }} · {{ $related->message_id }}</a>
        @endif
        @if(auth()->user()->hasPermission('audit.view', $device->current_owner_id))
            <p><a href="{{ route('audit.commands', ['id' => $entry->message_id]) }}">Buka audit lengkap perintah &rarr;</a></p>
        @endif
    @endif
</div>
