@if($section === 'ota' && auth()->user()->hasPermission('firmware.deploy', $device->current_owner_id))
@php($latestOta = \App\Domain\Firmware\FirmwareDeployment::with('command')->where('device_id',$device->id)->latest()->first())
<div data-ota-snapshot data-version="{{ $device->firmware_version }}" data-ota-pending="{{ $latestOta && in_array(\App\Support\FirmwarePresentation::status($latestOta),['created','queued','published','accepted','downloading','downloaded']) ? 'true':'false' }}">
@if($latestOta && in_array(\App\Support\FirmwarePresentation::status($latestOta),['completed','failed','rejected','expired','publish_failed','terminal_timeout']))
<div hidden data-ota-result-id="{{ $latestOta->id }}" data-ota-result-kind="{{ \App\Support\FirmwarePresentation::kind(\App\Support\FirmwarePresentation::status($latestOta)) }}" data-ota-result-text="{{ \App\Support\FirmwarePresentation::label(\App\Support\FirmwarePresentation::status($latestOta)) }} · {{ \App\Support\FirmwarePresentation::explanation($latestOta) }}"></div>
@endif
@if($latestOta && in_array(\App\Support\FirmwarePresentation::status($latestOta),['created','queued','published','accepted','downloading','downloaded','terminal_timeout']))
@php($otaStatus = \App\Support\FirmwarePresentation::status($latestOta))
<section><div class="section-title"><h2>Proses pembaruan</h2><span class="badge badge-{{ \App\Support\FirmwarePresentation::kind($otaStatus) }}">{{ \App\Support\FirmwarePresentation::label($otaStatus) }}</span></div><p class="hint">{{ $latestOta->from_version ?? 'Belum diketahui' }} → {{ $latestOta->target_version }} · Diminta {{ \App\Support\DashboardTime::display($latestOta->created_at) }}</p><div class="ota-progress-label"><span>Unduhan</span><strong>{{ $latestOta->progress }}%</strong></div><progress class="ota-progress" value="{{ $latestOta->progress }}" max="100" aria-label="Progres unduhan"></progress><div class="ota-result"><p>{{ \App\Support\FirmwarePresentation::explanation($latestOta) }}</p><button class="secondary" data-ota-deployment="{{ $latestOta->id }}">Rincian pembaruan</button></div></section>@endif
@include('firmware.history', ['global'=>false])
</div>@endif
