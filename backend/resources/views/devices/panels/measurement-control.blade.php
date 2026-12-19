@if($section === 'measurement')
@php($activeMeasurement = $measurements->first())
@php($measurementPending = \App\Support\MeasurementPresentation::pending($activeMeasurement))
<div data-measurement-state="{{ $measurementPending ? 'pending' : 'idle' }}" data-measurement-id="{{ $activeMeasurement?->id }}" data-measurement-status="{{ $activeMeasurement?->status }}" data-measurement-label="{{ \App\Support\MeasurementPresentation::label($activeMeasurement) }}">
    @if($measurementPending)
    @if(isset($measurementDetails['remaining_ms']))
    <details class="help-tip help-tip-text countdown-help" data-hover-help>
        <summary aria-describedby="measurement-countdown-help"><span class="stream-countdown" data-measurement-remaining="{{ $measurementDetails['remaining_ms'] }}">Menghitung sisa waktu…</span></summary>
        <span class="help-tip-content" id="measurement-countdown-help" role="tooltip">Perkiraan sisa batas waktu. Pengukuran dapat selesai lebih cepat jika pembacaan sudah stabil. Jika waktu habis, dashboard menunggu hasil akhir dari perangkat.</span>
    </details>
    @else<p class="control-waiting">Menunggu konfirmasi perangkat</p>@endif
    @if(auth()->user()->hasPermission('measurements.cancel', $device->current_owner_id))
    <button type="button" data-device-action data-measurement-action data-loading-label="Mengirim pembatalan…" class="api-command danger full-width" data-method="post" data-endpoint="/api/v1/devices/{{ $device->id }}/measurements/{{ $activeMeasurement->id }}/cancel" data-payload='{"data":{"reason":"Dibatalkan operator dari dashboard"},"ttl_seconds":30}'>Batalkan pengukuran</button>
    @endif
    @endif
</div>
@endif
