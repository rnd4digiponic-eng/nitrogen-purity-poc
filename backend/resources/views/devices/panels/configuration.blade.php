@if(auth()->user()->hasPermission('config.view', $device->current_owner_id))
@php($configFields = \App\Support\ConfigurationPresentation::fields())
<div class="configuration-heading" data-config-meta>
    <div><h2>Konfigurasi perangkat</h2><p class="hint">
        @if($configLastReadAt ?? null)
            Terakhir dibaca · {{ \App\Support\DashboardTime::display($configLastReadAt) }}
        @elseif($config)
            Terakhir dibaca · Belum tersedia
        @else
            Belum ada konfigurasi. Gunakan Baca konfigurasi untuk membaca dari perangkat.
        @endif
    </p></div>
    <details class="help-tip help-tip-text" data-hover-help><summary aria-describedby="config-revision-help">Revisi {{ $config->revision ?? '—' }}</summary><span class="help-tip-content" id="config-revision-help" role="tooltip">Baca konfigurasi untuk meminta nilai terbaru dari perangkat. Revisi melindungi perubahan Anda agar tidak menimpa konfigurasi yang sudah berubah. Nilai mengikuti respons perangkat terakhir yang berhasil dibaca atau disimpan.</span></details>
</div>
<div id="config-editor" data-can-edit="{{ auth()->user()->hasPermission('config.update', $device->current_owner_id) ? 'true' : 'false' }}" data-safety="{{ auth()->user()->hasPermission('safety.configure', $device->current_owner_id) ? 'true' : 'false' }}">
<div class="configuration-toolbar">
    <div class="config-form-actions"><span class="config-button-help config-disclosure-help"><button type="button" class="secondary config-disclosure-button" data-config-expand="true" aria-label="Buka semua" aria-describedby="config-down-help"><x-icon name="chevrons-down" /></button><span id="config-down-help" role="tooltip">Buka seluruh bagian konfigurasi.</span></span><span class="config-button-help config-disclosure-help"><button type="button" class="secondary config-disclosure-button" data-config-expand="false" aria-label="Tutup semua" aria-describedby="config-up-help"><x-icon name="chevrons-up" /></button><span id="config-up-help" role="tooltip">Tutup seluruh bagian konfigurasi. Perubahan yang belum disimpan tetap dipertahankan.</span></span></div>
    @if(auth()->user()->hasPermission('config.update', $device->current_owner_id) && auth()->user()->hasPermission('safety.configure', $device->current_owner_id))
    <span class="config-button-help"><button type="button" class="secondary" data-restore-defaults aria-describedby="restore-default-help" aria-haspopup="dialog">Pulihkan ke default</button><span id="restore-default-help" role="tooltip">Mengembalikan pengaturan yang dapat diubah ke nilai default Role Project {{ \App\Support\ConfigurationDefaults::profile()['version'] }}, termasuk nilai sementara yang masih berstatus TBD. Faktor dan metode kalibrasi serta pengaturan Wi-Fi tetap dipertahankan. Anda dapat meninjau perubahan sebelum menerapkannya ke perangkat.</span></span>
    @endif
</div>
<div data-config-restore data-config-form data-device-action data-exclusive="true">
    <ol data-restore-progress aria-live="polite" hidden></ol>
    <div class="config-feedback-row" hidden><p class="form-feedback" role="status" tabindex="-1"></p><button type="button" class="technical-toggle" data-config-technical aria-haspopup="dialog" hidden>Detail teknis</button></div>
</div>
@foreach(\App\Support\ConfigurationPresentation::groups() as $group => $groupLabel)
<details class="config-group configuration-group" id="config-{{ $group }}" data-config-group="{{ $group }}" data-detail-key="config-{{ $group }}" @if($group === 'measurement') open @endif>
    <summary><span>{{ $groupLabel }}</span><span class="config-draft" data-config-draft hidden>Belum disimpan</span></summary>
    <div class="configuration-body">
        <div data-config-read>
            <dl class="configuration-values" data-config-values>
            @foreach($configFields as $path => $field)
            @if(str_starts_with($path, $group.'.'))
            <div><dt>@if($field['help'])<details class="help-tip help-tip-text config-label-help" data-hover-help><summary aria-describedby="config-help-{{ str_replace('.', '-', $path) }}">{{ $field['label'] }}</summary><span class="help-tip-content" id="config-help-{{ str_replace('.', '-', $path) }}" role="tooltip">{{ $field['help'] }}</span></details>@else{{ $field['label'] }}@endif</dt><dd>{{ \App\Support\ConfigurationPresentation::value(data_get($configData, $path), $field) }}</dd></div>
            @endif
            @endforeach
            </dl>
        </div>
        <div data-config-edit hidden></div>
        <div class="config-feedback-row" hidden><p class="form-feedback" role="status"></p><button type="button" class="technical-toggle" data-config-technical aria-haspopup="dialog" hidden>Detail teknis</button></div>
    </div>
</details>
@endforeach
</div>
@endif
