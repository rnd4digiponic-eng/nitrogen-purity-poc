<section class="card calibration-context" data-panel="calibration-context">@include('devices.panels.calibration-context')</section>
<section class="calibration-controls" aria-label="Kontrol kalibrasi">
@foreach(['auto'=>'otomatis','manual'=>'manual'] as $mode => $label)
@if(auth()->user()->hasPermission('calibration.'.$mode, $device->current_owner_id))
<article class="stream-card calibration-control" data-calibration-card="{{ $mode }}">
    <div class="title-with-help control-heading"><h2>Kalibrasi {{ $label }}</h2><x-help-tip :label="'Kalibrasi '.$label">{{ $mode === 'auto' ? 'Perangkat mencari pembacaan O₂ mentah yang stabil, lalu menghitung faktor terhadap udara ambien 20.95%. Ruang sensor harus kembali ke udara ambien secara alami.' : 'Menerapkan faktor yang Anda tentukan. Perangkat tidak mencari pembacaan ambien stabil. Faktor baru menggantikan faktor lama.' }}</x-help-tip></div>
    <form data-calibration-form="{{ $mode }}" data-device-action data-exclusive="true" novalidate>
        <fieldset class="stream-fields"><legend class="sr-only">Pengaturan kalibrasi {{ $label }}</legend>
        @if($mode === 'auto')
            <label for="calibration-timeout">Batas waktu (detik)</label><input id="calibration-timeout" name="value" type="number" min="10" max="600" step="0.001" data-increment="1" required value="{{ $calibration['timeout_seconds'] ?? '' }}" aria-describedby="calibration-auto-bounds calibration-auto-error">
            <small class="config-bounds" id="calibration-auto-bounds">10–600 detik</small>
        @else
            <label for="calibration-factor">Faktor kalibrasi baru</label><input id="calibration-factor" name="value" type="number" min="0.5" max="1.5" step="0.000001" data-increment="0.000001" required aria-describedby="calibration-manual-bounds calibration-manual-error">
            <small class="config-bounds" id="calibration-manual-bounds">0.5–1.5</small>
        @endif
        <small class="config-field-error" id="calibration-{{ $mode }}-error" data-calibration-error aria-live="polite"></small>
        </fieldset>
        <button type="submit" aria-haspopup="dialog">{{ $mode === 'auto' ? 'Tinjau kalibrasi' : 'Tinjau perubahan faktor' }}</button>
    </form>
    <div class="control-footer" hidden><p class="form-feedback" data-calibration-feedback role="status" tabindex="-1"></p><button type="button" class="technical-toggle" data-calibration-technical aria-haspopup="dialog" hidden>Detail teknis</button></div>
</article>
@endif
@endforeach
</section>
<script>window.NP_CALIBRATION = @json($calibration);</script>
