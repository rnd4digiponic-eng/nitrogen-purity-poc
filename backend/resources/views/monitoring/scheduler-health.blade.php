<section>
    <h2>Scheduler</h2>
    <p><strong class="{{ $health['scheduler']['status'] === 'healthy' ? 'ok' : 'bad' }}">{{ match ($health['scheduler']['status']) { 'healthy' => 'Aktif', 'degraded' => 'Perlu diperiksa', default => 'Tidak tersedia' } }}</strong>
        · Pemeriksaan terakhir {{ \App\Support\DashboardTime::format($health['scheduler']['last_tick_at']) }}</p>
    <div class="table-wrap"><table>
        <thead><tr><th>Tugas</th><th>Status</th><th>Selesai terakhir (WIB)</th></tr></thead>
        <tbody>@foreach(['commands:reconcile-timeouts' => 'Batas waktu command', 'schedules:dispatch-due' => 'Penjadwalan pengukuran'] as $task => $label)
            @php($result = $health['scheduler']['tasks'][$task] ?? ['status' => 'unknown', 'finished_at' => null])
            <tr><td>{{ $label }}</td><td>{{ match ($result['status']) { 'ok' => 'Berhasil', 'failed' => 'Gagal', 'stale' => 'Belum diperbarui', default => 'Belum teramati' } }}</td><td>{{ \App\Support\DashboardTime::format($result['finished_at']) }}</td></tr>
        @endforeach</tbody>
    </table></div>
    <p class="muted">Diperiksa setiap menit. Status perlu diperiksa jika hasil tidak diperbarui selama 3 menit. Keberhasilan tugas penjadwalan belum berarti pengukuran perangkat berhasil.</p>
</section>
