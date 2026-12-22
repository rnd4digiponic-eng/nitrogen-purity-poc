<x-layout title="Jadwal pengukuran"><div class="page-heading"><div><p class="eyebrow">Operasional</p><h1>Jadwal pengukuran</h1><p>Atur pengukuran otomatis sesuai zona waktu outlet. Periksa perangkat dan jadwal sebelum mengaktifkannya.</p></div></div>
@if(auth()->user()->hasPermission('schedules.manage'))<section><details class="creation-panel"><summary>Buat jadwal pengukuran</summary><form class="api-form form-grid" data-kind="schedule" data-endpoint="/api/v1/schedules" data-method="post"><label>Perangkat<select name="device_id" required><option value="">Pilih perangkat</option>@foreach($devices as $device)<option value="{{ $device->id }}" data-timezone="{{ $device->outlet?->timezone ?? 'Asia/Jakarta' }}" data-owner="{{ $device->current_owner_id }}" data-outlet="{{ $device->current_outlet_id }}">{{ $device->name }} — {{ $device->outlet?->name }}</option>@endforeach</select></label><label>Pengulangan<select name="frequency"><option value="daily">Setiap hari</option><option value="weekly">Setiap minggu</option></select></label><label data-weekly hidden>Hari<select name="weekday">@foreach(['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'] as $day => $label)<option value="{{ $day }}">{{ $label }}</option>@endforeach</select></label><label>Pukul (waktu outlet)<input name="schedule_time" type="time" value="08:00" required></label><label>Zona waktu<select name="timezone" required>@foreach(timezone_identifiers_list() as $timezone)<option value="{{ $timezone }}" @selected($timezone === 'Asia/Jakarta')>{{ $timezone }}{{ $timezone === 'Asia/Jakarta' ? ' (WIB)' : ($timezone === 'Asia/Makassar' ? ' (WITA)' : ($timezone === 'Asia/Jayapura' ? ' (WIT)' : '')) }}</option>@endforeach</select></label><label>Batas pengukuran (detik)<input name="timeout_seconds" type="number" min="10" max="600" value="120" required></label><label class="inline"><input name="emit_samples" type="checkbox"> Sertakan sampel pengukuran</label><button>Simpan jadwal</button></form></details></section>@endif
<section><h2>Jadwal tersimpan</h2><div class="table-wrap"><table><thead><tr><th>Target</th><th>Pengulangan</th><th>Zona waktu</th><th>Jadwal berikutnya (zona jadwal)</th><th>Status</th><th>ID</th><th>Aksi</th></tr></thead><tbody>@forelse($schedules as $schedule)<tr><td>{{ $devices->firstWhere('id', $schedule->device_id)?->name ?? 'Jadwal outlet' }}</td><td>{{ \App\Support\ScheduleLabel::describe($schedule->cron_rule) }}<details><summary>Detail aturan</summary><code>{{ $schedule->cron_rule }}</code></details></td><td>{{ $schedule->timezone }}</td><td>{{ \App\Support\DashboardTime::format($schedule->next_run_at, timezone: $schedule->timezone) }}</td><td>{{ $schedule->enabled?'Aktif':'Nonaktif' }}</td><td><details><summary>Identitas</summary><code>{{ $schedule->id }}</code></details></td><td>@if(auth()->user()->hasPermission('schedules.manage',$schedule->owner_id))<button class="api-command secondary" data-method="patch" data-endpoint="/api/v1/schedules/{{ $schedule->id }}" data-payload='{"enabled":{{ $schedule->enabled?'false':'true' }}}'>{{ $schedule->enabled?'Nonaktifkan':'Aktifkan' }}</button> <button class="api-command danger" data-method="delete" data-endpoint="/api/v1/schedules/{{ $schedule->id }}" data-payload='{}' data-confirm="Hapus jadwal ini?">Hapus</button>@endif</td></tr>@empty<tr><td colspan="7" class="table-empty">Belum ada jadwal pengukuran. Gunakan Buat jadwal pengukuran untuk menambahkan jadwal.</td></tr>@endforelse</tbody></table></div><pre class="api-result" id="action-result">Hasil aksi schedule.</pre></section>
<section>
    <h2>Riwayat eksekusi jadwal</h2>
    <p class="hint">Menampilkan 30 eksekusi jadwal terbaru beserta status pengiriman perintah ke perangkat.</p>
    <div class="table-wrap">
        <table>
            <thead>
                <tr>
                    <th>Waktu terjadwal</th>
                    <th>Perangkat</th>
                    <th>Status pemicu</th>
                    <th>Hasil perintah / pengukuran</th>
                    <th>ID perintah</th>
                </tr>
            </thead>
            <tbody>
                @forelse($scheduleRuns as $run)
                    @php
                        $runDeviceName = $run->schedule_device_name ?? $run->command_device_name ?? 'Jadwal outlet';
                        $runHardwareId = $run->schedule_hardware_id ?? $run->command_hardware_id;
                        $runStatusLabel = match ($run->status) {
                            'created' => 'Perintah dibuat',
                            'dispatching' => 'Sedang memicu',
                            'failed' => 'Gagal dipicu',
                            default => $run->status,
                        };
                        $runStatusTone = $run->status === 'created' ? 'ok' : ($run->status === 'failed' ? 'bad' : 'warn');
                    @endphp
                    <tr>
                        <td>{{ \App\Support\DashboardTime::format($run->scheduled_for, timezone: $run->schedule_timezone) }}</td>
                        <td>{{ $runDeviceName }}@if($runHardwareId)<br><small><code>{{ $runHardwareId }}</code></small>@endif</td>
                        <td>
                            <span class="badge badge-{{ $runStatusTone }}">{{ $runStatusLabel }}</span>
                            @if($run->status === 'failed' && $run->command_id === null)
                                <br><small class="hint">Tidak dikirim — perangkat sedang gangguan aktif, sibuk, atau offline saat jadwal jatuh tempo.</small>
                            @endif
                        </td>
                        <td>
                            @if($run->command_id === null)
                                —
                            @else
                                @php
                                    $cmdTone = $run->command_status === 'completed' ? 'ok' : (in_array($run->command_status, ['failed', 'rejected', 'expired', 'terminal_timeout', 'publish_failed'], true) ? 'bad' : 'warn');
                                @endphp
                                <span class="badge badge-{{ $cmdTone }}">{{ \App\Support\OperatorLabels::commandStatus($run->command_status ?? 'queued') }}</span>
                                @if($run->measurement_status === 'completed' && $run->measurement_quality === 'stable' && $run->measurement_nitrogen !== null)
                                    <br><small>N₂ {{ number_format((float) $run->measurement_nitrogen, 4) }} %</small>
                                @elseif($run->command_error_code)
                                    <br><small>{{ \App\Support\ActivityHistory::description($run->command_error_code) }} (<code>{{ \App\Support\ActivityHistory::safeCode($run->command_error_code) }}</code>)</small>
                                @endif
                            @endif
                        </td>
                        <td>
                            @if($run->command_id)
                                <code>{{ $run->command_id }}</code>
                                @if(auth()->user()->hasPermission('audit.view', $run->schedule_owner_id))
                                    <br><a href="{{ route('audit.commands', ['id' => $run->command_id]) }}">Audit perintah &rarr;</a>
                                @endif
                            @else
                                —
                            @endif
                        </td>
                    </tr>
                @empty
                    <tr><td colspan="5" class="table-empty">Belum ada riwayat eksekusi jadwal tercatat.</td></tr>
                @endforelse
            </tbody>
        </table>
    </div>
</section></x-layout>
