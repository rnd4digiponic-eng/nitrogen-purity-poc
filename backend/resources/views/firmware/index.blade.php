<x-layout title="Firmware & OTA">
<div class="page-heading"><div><p class="eyebrow">Pengelolaan</p><h1>Firmware & OTA</h1><p>Kelola berkas firmware dan pantau pembaruan perangkat.</p></div><button class="secondary" data-ota-refresh>Perbarui daftar</button></div>
<div data-ota-library>
@if(auth()->user()->hasGlobalPermission('firmware.manage'))
<section><details class="creation-panel" @if($firmware->total() === 0) open @endif><summary>Unggah firmware baru</summary>
<form data-ota-upload class="ota-upload" novalidate><div class="ota-grid">
<label>Berkas firmware (.bin)<input type="file" name="bin" accept=".bin" required></label>
<label>Manifest (.json)<input type="file" name="manifest" accept=".json,application/json" required></label>
<div><label>Versi firmware</label><div class="ota-read-value" data-ota-manifest-version>Pilih manifest terlebih dahulu</div><small>Dibaca dari manifest dan diperiksa kembali oleh server.</small></div>
<label>Lingkungan rilis<select name="environment"><option value="staging">staging</option><option value="production">production</option></select><small>Kategori administrasi; tidak membatasi perangkat tujuan.</small></label></div>
<label>Catatan rilis<textarea name="release_notes" rows="3" maxlength="10000" required placeholder="Ringkasan perubahan dan hal yang perlu diketahui sebelum pembaruan."></textarea></label>
<div class="ota-actions"><button type="submit">Unggah & validasi</button><small>Disimpan sebagai draft. Rilis dilakukan setelah pemeriksaan.</small></div><p data-ota-feedback role="status"></p>
</form></details></section>
@endif
<section id="ota-library"><div class="section-title"><h2>Pustaka firmware</h2><small>{{ $firmware->total() }} berkas</small></div>
@if($firmware->isEmpty())<p class="hint">Belum ada firmware dalam pustaka. Unggah BIN beserta manifest dari build yang sama untuk memulai.</p>
@else
<div class="ota-mobile-help">@include('firmware.tooltip', ['type'=>'environment']) @include('firmware.tooltip', ['type'=>'status'])</div><div class="table-wrap"><table class="ota-table"><thead><tr><th>Versi</th><th>@include('firmware.tooltip', ['type'=>'environment'])</th><th>@include('firmware.tooltip', ['type'=>'status'])</th><th>Ukuran</th><th>Penggunaan</th><th>Diunggah</th><th>Aksi</th></tr></thead><tbody>
@foreach($firmware as $file)<tr><td data-label="Versi"><strong>{{ $file->version }}</strong><small>SHA-256 · {{ substr($file->sha256,0,8) }}</small></td><td data-label="Lingkungan rilis">{{ $file->environment }}</td><td data-label="Status"><span class="badge {{ $file->status === 'released' ? 'badge-ok' : '' }}">{{ $file->status }}</span></td><td data-label="Ukuran">{{ number_format($file->size_bytes/1024,1) }} KiB</td><td data-label="Penggunaan">{{ $file->deployments_count }} pembaruan</td><td data-label="Diunggah">{{ \App\Support\DashboardTime::display($file->created_at) }}</td><td class="ota-wide"><button class="secondary" data-ota-file="{{ $file->id }}">Rincian</button></td></tr>@endforeach
</tbody></table></div>@include('firmware.pagination', ['paginator'=>$firmware])
@endif</section>
@include('firmware.history', ['global'=>true])
</div>@include('firmware.dialog')
</x-layout>
