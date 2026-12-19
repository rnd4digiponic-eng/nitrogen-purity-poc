<details class="help-tip ota-help" data-hover-help><summary aria-label="Penjelasan {{ $type === 'environment' ? 'Lingkungan rilis' : 'Status' }}">{{ $type === 'environment' ? 'Lingkungan rilis' : 'Status' }}</summary><span class="help-tip-content" role="tooltip">
@if($type === 'environment')<strong>staging:</strong> kategori untuk pengujian.<br><strong>production:</strong> kategori untuk operasional.<br>Keduanya metadata administrasi; bukan bukti kelulusan uji atau pembatas perangkat tujuan.
@else<strong>draft:</strong> tersimpan, belum dapat dipasang.<br><strong>released:</strong> tersedia untuk pembaruan.<br><strong>archived:</strong> ditarik dari pembaruan baru; berkas dan riwayat tetap disimpan.@endif
</span></details>
