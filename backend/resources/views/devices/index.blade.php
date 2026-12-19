<x-layout title="Ringkasan & perangkat">
<div class="page-heading"><div><p class="eyebrow">Operasional</p><h1>Ringkasan & perangkat</h1><p>Pantau koneksi, kondisi, dan hasil pengukuran terakhir perangkat Anda.</p></div>@if(auth()->user()->hasGlobalPermission('devices.assign'))<a class="button-link" href="#register-device">+ Daftarkan perangkat</a>@endif</div>
<section class="stat-grid" aria-label="Ringkasan fleet">
    <article><div class="metric-label">Total perangkat <x-help-tip label="Total perangkat">Jumlah perangkat yang terdaftar dalam cakupan akses akun Anda, termasuk perangkat yang sedang offline.</x-help-tip></div><strong>{{ $stats['total'] }}</strong><small>Dalam cakupan akses Anda</small></article>
    <article><div class="metric-label">Perangkat online <x-help-tip label="Perangkat online">Jumlah perangkat dengan laporan koneksi terakhir berstatus online. Status tersimpan dapat tertinggal jika koneksi penerima pesan terputus.</x-help-tip></div><strong class="ok">{{ $stats['online'] }}</strong><small>Status koneksi terakhir</small></article>
    <article><div class="metric-label">Alarm aktif <x-help-tip label="Alarm aktif">Jumlah alarm yang belum dinyatakan selesai pada perangkat dalam cakupan Anda. Satu perangkat dapat memiliki lebih dari satu alarm.</x-help-tip></div><strong class="{{ $stats['active_alarms'] ? 'bad' : '' }}">{{ $stats['active_alarms'] }}</strong><small>Memerlukan perhatian</small></article>
    <article><div class="metric-label">Pengukuran stabil hari ini <x-help-tip label="Pengukuran stabil hari ini">Jumlah pengukuran selesai dengan hasil stabil sejak pukul 00.00 WIB hari ini. Pengukuran berjalan, gagal, atau dibatalkan tidak dihitung.</x-help-tip></div><strong>{{ $stats['measurements_today'] }}</strong><small>Berdasarkan hari WIB</small></article>
</section>
<div class="section-title"><div class="title-with-help"><h2>Daftar perangkat</h2><x-help-tip label="Daftar perangkat">Kondisi terakhir tersimpan. Buka perangkat untuk membaca sensor atau menjalankan pengukuran sesuai izin Anda.</x-help-tip></div><span class="hint">{{ $devices->total() }} perangkat</span></div>
<div class="card-grid">
@forelse($devices as $device)
<article class="device-card">
    <div class="card-title"><div><p class="eyebrow">{{ $device->owner?->name ?? 'Belum ditetapkan' }} &middot; {{ $device->outlet?->name ?? 'Tanpa outlet' }}</p><h2>{{ $device->name }}</h2></div><span class="badge {{ $device->state?->online_status === 'online' ? 'badge-ok' : '' }}">{{ $device->state?->online_status ?? 'unknown' }}</span></div>
    @php($valve = $valves[$device->id] ?? null)
    <dl><dt>Hardware ID</dt><dd><code>{{ $device->hardware_id }}</code></dd><dt>Owner</dt><dd>{{ $device->owner?->name ?? 'Belum ditetapkan' }}</dd><dt>Status operasi</dt><dd>{{ \App\Support\OperatorLabels::state($device->state?->fsm) }}</dd><dt>Perintah valve</dt><dd>{{ $valve === null ? 'Belum diketahui' : ($valve['open'] ? 'Terbuka' : 'Tertutup') }}</dd><dt>Firmware</dt><dd>{{ $device->firmware_version ?? 'Belum diketahui' }}</dd><dt>Pesan terakhir (WIB)</dt><dd>{{ \App\Support\DashboardTime::format($device->state?->last_seen_at, 'Belum ada data') }}</dd></dl>
    <a class="button-link secondary" href="{{ route('devices.show',$device) }}">Lihat perangkat →</a>
</article>
@empty
<article class="empty-state"><div class="empty-symbol"><x-icon name="chip" /></div><h2>Belum ada perangkat</h2><p>@if(auth()->user()->hasGlobalPermission('devices.assign'))Daftarkan hardware ID dan pilih outlet untuk mulai memantau perangkat.@elsePerangkat akan muncul setelah administrator memberikan akses kepada akun Anda.@endif</p></article>
@endforelse
</div>
{{ $devices->links() }}
@if(auth()->user()->hasGlobalPermission('devices.assign'))
<section id="register-device"><details class="creation-panel"><summary>Daftarkan perangkat</summary>
    <div class="section-title"><div class="title-with-help"><h2>Daftarkan perangkat</h2><x-help-tip label="Daftarkan perangkat">Daftarkan identitas perangkat dan tetapkan outlet untuk pengelolaan terpusat. Proses ini hanya menyimpan data administrasi tanpa mengaktifkan perangkat atau mengirim perintah operasional.</x-help-tip></div></div>
    <form class="api-form form-grid" data-kind="device" data-endpoint="/api/v1/devices" data-method="post">
        <label>Nama perangkat<input name="name" maxlength="120" required placeholder="Contoh: Nitrogen outlet utama"></label>
        <label>Hardware ID<input name="hardware_id" pattern="[0-9a-f]{12}" minlength="12" maxlength="12" required placeholder="12 karakter hex lowercase"><small>Base MAC eFuse, tanpa titik dua.</small></label>
        <label>Penempatan awal<select name="outlet_id"><option value="">Tetapkan nanti</option>@foreach($registrationOwners as $owner)<optgroup label="{{ $owner->name }}">@foreach($owner->outlets as $outlet)<option value="{{ $outlet->id }}" data-owner="{{ $owner->id }}">{{ $outlet->name }}</option>@endforeach</optgroup>@endforeach</select></label>
        <button>Daftarkan perangkat</button>
    </form>
</details></section>
@endif
</x-layout>
