<div class="section-title"><h2>Hasil per outlet</h2><p>Ringkasan {{ $measurements->count() }} hasil pada halaman {{ $measurements->currentPage() }}. Tabel lengkap tersedia di bawah.</p></div>
<div class="outlet-results">
@foreach($measurements->getCollection()->groupBy(fn($m) => $m->owner_id.':'.$m->outlet_id) as $group)
@php
    $ordered = $group->sortBy(fn($m) => ($m->completed_at ?? $m->created_at)->timestamp)->values();
    $stable = $ordered->filter(fn($m) => $m->status === 'completed' && $m->quality === 'stable' && $m->nitrogen_percent_calculated !== null);
    $failed = $ordered->filter(fn($m) => in_array($m->status, ['failed','rejected','expired','publish_failed','terminal_timeout']));
    $last = $stable->last();
    $minimum = $stable->isEmpty() ? 0 : max(0, floor((float)$stable->min('nitrogen_percent_calculated')) - 1);
    $maximum = $stable->isEmpty() ? 100 : min(100, ceil((float)$stable->max('nitrogen_percent_calculated')) + 1);
@endphp
<article class="outlet-result">
    <h3>{{ $outletNames[$group->first()->outlet_id] ?? 'Tanpa outlet' }}</h3>
    <div class="sensor-metrics"><div><span>N&sub2; hasil stabil terakhir pada halaman ini</span><strong>{{ $last ? number_format($last->nitrogen_percent_calculated, 4).' %' : 'Belum ada' }}</strong></div></div>
    <p><span class="badge badge-ok">{{ $stable->count() }} stabil</span> <span class="badge badge-bad">{{ $failed->count() }} gagal / belum berhasil</span> <span class="badge">{{ $group->count() - $stable->count() - $failed->count() }} lainnya</span></p>
    <figure>
        <svg viewBox="0 0 480 170" role="img" aria-label="Hasil nitrogen stabil dan penanda pengukuran belum berhasil, dari paling lama ke terbaru" class="measurement-chart">
            <text x="2" y="22">{{ $maximum }}%</text><text x="2" y="119">{{ $minimum }}%</text>
            <path d="M 48 18 H 465 M 48 115 H 465" class="chart-grid"/>
            @foreach($ordered as $index => $point)
            @php($x = 58 + ($ordered->count() === 1 ? 190 : $index * 390 / ($ordered->count() - 1)))
            @if($point->status === 'completed' && $point->quality === 'stable' && $point->nitrogen_percent_calculated !== null)
                @php($y = 115 - ((float)$point->nitrogen_percent_calculated - $minimum) * 97 / max(1, $maximum - $minimum))
                <circle cx="{{ $x }}" cy="{{ $y }}" r="5" class="chart-stable"><title>{{ \App\Support\DashboardTime::format($point->completed_at) }}: {{ number_format($point->nitrogen_percent_calculated, 4) }}% stabil</title></circle>
            @elseif(in_array($point->status, ['failed','rejected','expired','publish_failed','terminal_timeout']))
                <path d="M {{ $x-4 }} 131 l 8 8 m -8 0 l 8 -8" class="chart-failed"><title>{{ \App\Support\DashboardTime::format($point->created_at) }}: {{ $point->status }} {{ $point->terminal_error_code }}</title></path>
            @endif
            @endforeach
            <text x="48" y="164">Lebih lama</text><text x="405" y="164">Terbaru</text>
        </svg>
        <figcaption class="hint">Titik: N&sub2; stabil. Tanda silang: belum berhasil, tanpa nilai purity. Urutan hasil, bukan jarak waktu. Skala mengikuti rentang hasil.</figcaption>
    </figure>
</article>
@endforeach
</div>
