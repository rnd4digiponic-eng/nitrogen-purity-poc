@php($toolAccess = app(\App\Application\DeviceAccessService::class))
@if($toolAccess->allows(auth()->user(),$device,'devices.control') || $toolAccess->allows(auth()->user(),$device,'devices.restart'))
<section class="device-tools-card" aria-labelledby="device-tools-title">
    <h2 id="device-tools-title">Kontrol perangkat</h2>
    @if($toolAccess->allows(auth()->user(),$device,'devices.control'))
    <div class="device-tool" data-device-tool="ping">
        <button type="button" class="secondary full-width" data-tool-action="ping">Validasi online</button>
    </div>
    @endif
    @if($toolAccess->allows(auth()->user(),$device,'devices.restart'))
    <div class="device-tool" data-device-tool="restart">
        <button type="button" class="secondary full-width" data-tool-action="restart" aria-haspopup="dialog">Mulai ulang perangkat</button>
    </div>
    @endif
    <div class="control-footer tool-result" data-tool-result="controls" hidden></div>
</section>
@endif
