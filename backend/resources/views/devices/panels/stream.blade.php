@if($section === 'live' && auth()->user()->hasPermission('devices.stream', $device->current_owner_id))
<div data-stream-state="{{ $stream ? 'pending' : 'idle' }}" data-stream-label="{{ $stream ? \App\Support\OperatorLabels::commandStatus($stream['status']) : '' }}" class="stream-state">
    @if($stream)
    @if($stream['remaining_ms'] !== null)
    <details class="help-tip help-tip-text countdown-help" data-hover-help>
        <summary aria-describedby="stream-countdown-help"><span class="stream-countdown" data-stream-remaining="{{ $stream['remaining_ms'] }}">Menghitung sisa durasi…</span></summary>
        <span class="help-tip-content" id="stream-countdown-help" role="tooltip">Perkiraan sisa durasi. Pemantauan dapat selesai lebih cepat saat batas sampel tercapai. Jika waktu habis, dashboard menunggu hasil akhir dari perangkat.</span>
    </details>
    @else
    <p class="control-waiting">Menunggu konfirmasi perangkat</p>
    @endif
    <button data-device-action class="api-command danger full-width" data-method="delete" data-endpoint="/api/v1/devices/{{ $device->id }}/sensor-stream" data-payload='{"data":{"stream_id":"{{ $stream['id'] }}"},"ttl_seconds":30}'>Hentikan pemantauan</button>
    @endif
</div>
@endif
