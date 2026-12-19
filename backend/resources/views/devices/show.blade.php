<x-layout :title="$device->name" :device="$device" :device-sections="$sections" :device-section="$section">
<div class="page-heading device-page-heading"><div><p class="eyebrow">{{ $device->owner?->name ?? 'Belum ditetapkan' }} &middot; {{ $device->outlet?->name ?? 'Tanpa outlet' }}</p><h1>{{ $device->name }}</h1></div><span id="online-status" class="badge {{ $device->state?->online_status === 'online' ? 'badge-ok' : 'badge-bad' }}">{{ $device->state?->online_status ?? 'unknown' }}</span></div>
<div class="monitoring-console {{ $section === 'config' ? 'configuration-console' : '' }}">
<div class="device-status-strip" data-panel="status">
@include('devices.panels.status')</div>
@php($hasReadingActions = (in_array($section, ['live','measurement','safety','calibration']) && auth()->user()->hasPermission('devices.view_live',$device->current_owner_id)) || (in_array($section, ['config','calibration']) && auth()->user()->hasPermission('config.view',$device->current_owner_id)) || ($section === 'wifi' && auth()->user()->hasPermission('wifi.view_secret',$device->current_owner_id)))
<section id="device-controls" aria-label="Aksi perangkat" @unless($hasReadingActions) hidden @endunless><div class="device-actions"><div class="action-grid">

@if(in_array($section, ['live','measurement','safety','calibration']) && auth()->user()->hasPermission('devices.view_live',$device->current_owner_id))
@if($section !== 'calibration')
<button data-device-action class="api-command" data-method="post" data-endpoint="/api/v1/devices/{{ $device->id }}/snapshot" data-payload='{"data":{"sections":["identity","connectivity","fsm","sensor","last_measurement","calibration","config","firmware","memory","faults"]},"ttl_seconds":60}'>Perbarui kondisi</button>
@endif
@if($section !== 'safety')<button data-device-action class="api-command" data-method="post" data-endpoint="/api/v1/devices/{{ $device->id }}/sensor/read" data-payload='{"data":{"max_age_ms":1000},"ttl_seconds":15}'>Baca sensor</button>@endif

@endif

@if(in_array($section, ['config','calibration']) && auth()->user()->hasPermission('config.view',$device->current_owner_id))<button data-device-action class="api-command" data-method="post" data-endpoint="/api/v1/devices/{{ $device->id }}/config/refresh" data-payload='{"data":{"sections":["all"]},"ttl_seconds":30}'>Baca konfigurasi</button>
@endif

@if($section === 'wifi' && auth()->user()->hasPermission('wifi.view_secret',$device->current_owner_id))<button data-device-action class="api-command" data-method="post" data-endpoint="/api/v1/devices/{{ $device->id }}/wifi/refresh" data-payload='{"data":{"include_passwords":true},"ttl_seconds":30}'>Baca profil Wi-Fi</button>
@endif

</div></div></section><div class="monitoring-footer"><div id="device-action-feedback"><pre class="api-result" id="action-result">Belum ada aksi.</pre></div>
<div class="device-sync">
<details class="help-tip help-tip-text" data-sync-help>
    <summary aria-describedby="dashboard-sync-help"><span id="live-connection" role="status">Menghubungkan dashboard…</span></summary>
    <span class="help-tip-content" id="dashboard-sync-help" role="tooltip">Menunjukkan koneksi browser ke backend. Status ini tidak menandakan perangkat online atau sensor sedang dibaca. Waktu pesan perangkat tercantum pada ringkasan.</span>
</details>

</div>
</div></div>
<p id="device-availability" class="notice warning" hidden></p>

@if(in_array($section, ['live','measurement']))
<div class="device-workbench {{ ($section === 'live' && !auth()->user()->hasPermission('devices.stream',$device->current_owner_id) && !auth()->user()->hasPermission('devices.control',$device->current_owner_id) && !auth()->user()->hasPermission('devices.restart',$device->current_owner_id)) || ($section === 'measurement' && !auth()->user()->hasPermission('measurements.start',$device->current_owner_id) && !auth()->user()->hasPermission('measurements.cancel',$device->current_owner_id)) ? 'without-actions' : '' }}">
    <div data-panel="readings">@include('devices.panels.readings')</div>
    <aside class="operation-sidebar" aria-label="Tindakan perangkat">
@if($section === 'live')<section class="form-grid operation-forms">
@if(auth()->user()->hasPermission('devices.stream',$device->current_owner_id))<div class="stream-card" data-stream-card><div class="title-with-help control-heading"><h2>Pantau sensor langsung</h2><details class="help-tip" data-hover-help data-control-help><summary aria-label="Penjelasan pemantauan sensor" aria-describedby="stream-settings-help"><span aria-hidden="true">?</span></summary><span class="help-tip-content" id="stream-settings-help" role="tooltip">Pemantauan berhenti otomatis saat durasi atau batas sampel tercapai. Interval pembacaan menentukan jarak waktu antar sampel yang dikirim perangkat.</span></details></div><form data-device-action data-exclusive="true" class="api-form" data-kind="stream" data-endpoint="/api/v1/devices/{{ $device->id }}/sensor-stream" data-method="post"><fieldset class="stream-fields"><legend class="sr-only">Pengaturan pemantauan</legend><label>Interval pembacaan<select name="interval_ms"><option value="1000">Setiap 1 detik</option><option value="2000">Setiap 2 detik</option><option value="5000">Setiap 5 detik</option><option value="10000">Setiap 10 detik</option></select></label><label>Durasi<select name="duration_ms"><option value="30000">30 detik</option><option value="60000" selected>1 menit</option><option value="300000">5 menit</option><option value="600000">10 menit</option></select></label><label>Maksimal sampel<input name="max_samples" type="number" min="1" max="600" value="60"></label></fieldset><button type="submit">Mulai pemantauan</button></form><div class="stream-status-panel" data-panel="stream">@include('devices.panels.stream')</div><div class="control-footer"><p data-stream-feedback class="stream-feedback" role="status" hidden></p><button type="button" class="technical-toggle" data-stream-technical aria-haspopup="dialog" hidden>Detail teknis</button></div></div>
@endif
</section>
@endif

@if($section === 'measurement')<section class="form-grid operation-forms">
@if(auth()->user()->hasPermission('measurements.start',$device->current_owner_id) || auth()->user()->hasPermission('measurements.cancel',$device->current_owner_id))
<div class="stream-card measurement-form-card" data-measurement-card>
<div class="title-with-help control-heading"><h2>Kontrol pengukuran</h2><details class="help-tip" data-hover-help data-control-help><summary aria-label="Penjelasan kontrol pengukuran" aria-describedby="measurement-settings-help"><span aria-hidden="true">?</span></summary><span class="help-tip-content" id="measurement-settings-help" role="tooltip">Batas waktu adalah durasi maksimal proses. Pengukuran dapat selesai lebih cepat jika pembacaan sudah stabil. Interval sampel mengatur pengiriman sampel ke dashboard, hanya saat Tampilkan sampel selama pengukuran dipilih.</span></details></div>
@if(auth()->user()->hasPermission('measurements.start',$device->current_owner_id))
<form data-device-action data-exclusive="true" class="api-form" data-kind="measurement" data-endpoint="/api/v1/devices/{{ $device->id }}/measurements" data-method="post">
<fieldset class="stream-fields"><legend class="sr-only">Pengaturan pengukuran</legend>
<label>Batas waktu (detik)<input name="timeout_seconds" type="number" step="0.001" min="10" max="600" value="{{ $measurementDefaults['timeout_seconds'] ?? '' }}" data-increment="1" required></label>
<label data-measurement-interval>Interval sampel (detik)<input name="sample_interval_seconds" type="number" step="0.001" min="1" max="10" value="{{ $measurementDefaults['sample_interval_seconds'] ?? '' }}" data-increment="1" required></label>
<label class="inline"><input name="emit_samples" type="checkbox" checked> Tampilkan sampel selama pengukuran</label>
</fieldset><button type="submit">Mulai pengukuran</button></form>
@endif
<div data-panel="measurement-control">@include('devices.panels.measurement-control')</div>
<span class="sr-only" data-measurement-announcement role="status" aria-atomic="true"></span>
<div class="control-footer">
<p data-measurement-feedback class="stream-feedback" role="status" hidden></p>
<button type="button" class="technical-toggle" data-measurement-technical aria-haspopup="dialog" hidden>Detail teknis</button>
</div>
</div>
@endif
</section>
@endif

@if($section === 'live')@include('devices.device-tools')@endif
    </aside>
</div>
@elseif($section === 'safety')
<div data-device-tool="reset"><div data-panel="safety">@include('devices.panels.safety')</div></div>
@endif

@if($section === 'calibration')
@include('devices.calibration')
@endif

@if(in_array($section, ['config','wifi']))
@include('devices.editors')
@endif

@if($section === 'ota')
@include('devices.ota-control')
<div data-panel="deployments">@include('devices.panels.deployments')</div>
@endif

@if(in_array($section, ['history','measurement','live','safety']))@if($section === 'history')@include('devices.history-toolbar')@endif<div data-panel="history">
@include('devices.panels.history')</div>
@endif

<script>
window.NP_REALTIME_CURSOR=@json($cursor);
window.NP_REALTIME_ONCE=@json(app()->environment('local'));
window.NP_CONFIG_DEFAULTS={{ Illuminate\Support\Js::from(\App\Support\ConfigurationDefaults::profile()) }};
window.NP_CONFIG_FIELDS={{ Illuminate\Support\Js::from(\App\Support\ConfigurationPresentation::fields()) }};
window.NP_CONFIG_RULES={{ Illuminate\Support\Js::from($configRules) }};
window.NP_CONFIG={{ Illuminate\Support\Js::from($config ? ['revision'=>(int)$config->revision,'values'=>$configData] : null) }};
window.NP_SAFETY={{ Illuminate\Support\Js::from($safety) }};
window.NP_TOOL_COMMANDS={{ Illuminate\Support\Js::from($toolCommands) }};
window.NP_SERVER_TIME=@json(now('UTC')->toISOString());
window.NP_DEVICE_ID=@json($device->id);
window.NP_DEVICE_CONTEXT={{ Illuminate\Support\Js::from(['faults'=>$faultCodes,'status'=>$device->status,'online'=>$device->state?->online_status,'fsm'=>$device->state?->fsm,'operation'=>$device->state?->active_operation_id,'assigned'=>(bool)($device->current_owner_id&&$device->current_outlet_id)]) }};
</script>
</x-layout>
