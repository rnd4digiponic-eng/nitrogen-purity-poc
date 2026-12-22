<x-layout title="Audit perintah">
<div class="page-heading">
    <div>
        <p class="eyebrow">Operasional</p>
        <h1>Audit perintah</h1>
        <p>Lacak jejak lengkap satu perintah berdasarkan UUID: pemicu, urutan waktu milidetik WIB, payload tersaring, hingga respons perangkat.</p>
    </div>
</div>

<section>
    <h2>Cari berdasarkan ID perintah</h2>
    <form class="audit-search-form" method="get" action="{{ route('audit.commands') }}">
        <label>ID perintah (UUID)
            <input type="text" name="id" value="{{ $queryId }}" placeholder="Tempel UUID perintah, contoh: 04407209-daca-4b6a-862d-a9268307bede" autocomplete="off" spellcheck="false">
        </label>
        <div class="row-actions">
            <button type="submit">Lacak perintah</button>
            @if($queryId !== '')
                <a class="button-link secondary" href="{{ route('audit.commands') }}">Reset</a>
            @endif
        </div>
    </form>
    @if($lookupError)
        <div class="notice error" role="alert">{{ $lookupError }}</div>
    @endif
</section>

@if($result)
    @php
        $cmd = $result['command'];
        $device = $result['device'];
        $presenter = \App\Support\ActivityHistory::class;
    @endphp
    <section>
        <div class="section-title">
            <h2>Ringkasan perintah</h2>
            <span class="badge badge-{{ $presenter::commandTone($cmd) }}">{{ $presenter::commandLabel($cmd) }}</span>
        </div>
        <div class="measurement-id">
            <span>ID perintah</span>
            <code>{{ $cmd->message_id }}</code>
        </div>
        <dl>
            <dt>Perangkat</dt>
            <dd><a href="{{ route('devices.show', $device) }}">{{ $device->name }}</a></dd>
            <dt>Hardware ID</dt>
            <dd><code>{{ $device->hardware_id }}</code></dd>
            <dt>Owner / Outlet</dt>
            <dd>{{ $device->owner?->name ?? '—' }} · {{ $device->outlet?->name ?? '—' }}</dd>
            <dt>Perintah</dt>
            <dd>{{ \App\Support\OperatorLabels::operation($cmd->name) }} (<code>{{ $cmd->name }}</code>)</dd>
            <dt>Pelaku</dt>
            <dd>{{ $result['actor_label'] }} (<code>{{ $cmd->actor_type }}</code>@if($cmd->actor_id) · <code>{{ $cmd->actor_id }}</code>@endif)</dd>
            <dt>Status protokol</dt>
            <dd><code>{{ $cmd->status }}</code></dd>
            <dt>Kode error</dt>
            <dd>@if($cmd->error_code)<code>{{ $presenter::safeCode($cmd->error_code) }}</code>@else — @endif</dd>
            <dt>Keterangan</dt>
            <dd>{{ $cmd->error_code ? $presenter::description($cmd->error_code) : '—' }}</dd>
            @if($result['cause_note'])
                <dt>Penyebab terdeteksi</dt>
                <dd>{{ $result['cause_note'] }}</dd>
            @endif
            @if($cmd->error_message)
                <dt>Pesan error perangkat</dt>
                <dd><code>{{ $cmd->error_message }}</code></dd>
            @endif
            <dt>Idempotency key</dt>
            <dd><code>{{ $cmd->idempotency_key ?? '—' }}</code></dd>
            <dt>SHA-256 payload</dt>
            <dd><code class="hash">{{ $cmd->payload_hash }}</code></dd>
        </dl>

        @if($result['measurement'])
            @php($m = $result['measurement'])
            <h3>Pengukuran terkait</h3>
            <dl>
                <dt>Status pengukuran</dt>
                <dd><span class="badge badge-{{ \App\Support\MeasurementPresentation::tone($m) }}">{{ \App\Support\MeasurementPresentation::stable($m) ? 'Selesai · Stabil' : \App\Support\MeasurementPresentation::label($m) }}</span></dd>
                <dt>N₂ / O₂</dt>
                <dd>{{ \App\Support\MeasurementPresentation::stable($m) && $m->nitrogen_percent_calculated !== null ? number_format((float) $m->nitrogen_percent_calculated, 4).' %' : '—' }} / {{ \App\Support\MeasurementPresentation::stable($m) && $m->oxygen_calibrated_percent !== null ? number_format((float) $m->oxygen_calibrated_percent, 4).' %' : '—' }}</dd>
                <dt>Sampel tersimpan</dt>
                <dd>{{ $result['measurement_sample_count'] ?? 0 }} sampel</dd>
                <dt>Halaman perangkat</dt>
                <dd><a href="{{ route('devices.show', $device) }}?section=measurement">Buka panel pengukuran &rarr;</a></dd>
            </dl>
        @endif

        @if($result['schedule_run'])
            <h3>Pemicu jadwal</h3>
            <dl>
                <dt>Waktu terjadwal</dt>
                <dd>{{ \App\Support\DashboardTime::display($result['schedule_run']->scheduled_for, milliseconds: true) }}</dd>
                <dt>Status pemicu</dt>
                <dd><code>{{ $result['schedule_run']->status }}</code></dd>
                <dt>Jadwal terkait</dt>
                <dd><a href="{{ route('schedules') }}">Lihat jadwal pengukuran &rarr;</a></dd>
            </dl>
        @endif

        @if($result['related_command'])
            <h3>Perintah terkait</h3>
            <p><a href="{{ route('audit.commands', ['id' => $result['related_command']->message_id]) }}">{{ \App\Support\OperatorLabels::operation($result['related_command']->name) }} · <code>{{ $result['related_command']->message_id }}</code></a></p>
        @endif

        @if($result['firmware_deployment'])
            <h3>Deployment firmware terkait</h3>
            <dl>
                <dt>Versi target</dt>
                <dd>{{ $result['firmware_deployment']->version ?? '—' }}</dd>
                <dt>Status deployment</dt>
                <dd><code>{{ $result['firmware_deployment']->status }}</code></dd>
                <dt>SHA-256 berkas</dt>
                <dd><code class="hash">{{ $result['firmware_deployment']->sha256 ?? '—' }}</code></dd>
            </dl>
        @endif
    </section>

    <section>
        <h2>Alur waktu perintah (WIB · milidetik)</h2>
        <div class="table-wrap">
            <table>
                <thead>
                    <tr>
                        <th>Tahap</th>
                        <th>Waktu</th>
                        <th>Jeda / Keterangan</th>
                    </tr>
                </thead>
                <tbody>
                    @foreach($result['timeline'] as $step)
                        <tr>
                            <td>{{ $step['label'] }}</td>
                            <td>{{ \App\Support\DashboardTime::display($step['time'], 'Belum tercatat', milliseconds: true) }}</td>
                            <td>{{ $step['note'] ?? '—' }}</td>
                        </tr>
                    @endforeach
                </tbody>
            </table>
        </div>
        @if($result['total_duration'])
            <p class="hint">Total waktu dari permintaan hingga respons akhir: <strong>{{ $result['total_duration'] }}</strong></p>
        @endif
    </section>

    <section>
        <h2>Payload perintah (tersaring)</h2>
        <p class="hint">Payload permintaan ke perangkat. Field sensitif (seperti password, token, authorization, dan URL unduhan) otomatis disamarkan menjadi <code>[REDACTED]</code>.</p>
        <pre class="api-result audit-json">{{ $result['request_payload_json'] }}</pre>
    </section>

    <section>
        <h2>Respons &amp; pesan perangkat ({{ $result['messages']->count() }})</h2>
        <p class="hint">Menampilkan pesan respons atau konfirmasi pada tabel <code>device_messages</code> yang memiliki ID perintah ini.</p>
        @forelse($result['messages'] as $msg)
            <article class="audit-message-card">
                <div class="section-title">
                    <h3><code>{{ $msg['topic_kind'] }}</code> · <code>{{ $msg['message_stage'] }}</code> · <code>{{ $msg['name'] }}</code></h3>
                    @if($msg['status'])
                        <span class="badge badge-{{ $msg['status'] === 'completed' ? 'ok' : (in_array($msg['status'], ['failed', 'rejected'], true) ? 'bad' : 'warn') }}">{{ $msg['status'] }}</span>
                    @endif
                </div>
                <dl>
                    <dt>Waktu perangkat (occurred_at)</dt>
                    <dd>{{ \App\Support\DashboardTime::display($msg['occurred_at'], 'Tidak tercatat', milliseconds: true) }}</dd>
                    <dt>Diterima server (received_at)</dt>
                    <dd>{{ \App\Support\DashboardTime::display($msg['received_at'], 'Tidak tercatat', milliseconds: true) }}</dd>
                    <dt>Boot ID</dt>
                    <dd><code>{{ $msg['boot_id'] ?? '—' }}</code></dd>
                    <dt>Uptime perangkat</dt>
                    <dd>{{ $msg['uptime_ms'] !== null ? number_format((int) $msg['uptime_ms']).' ms' : '—' }}</dd>
                    <dt>Sequence / Connection seq</dt>
                    <dd>{{ $msg['sequence'] ?? '—' }} / {{ $msg['connection_seq'] ?? '—' }}</dd>
                    <dt>SHA-256 pesan</dt>
                    <dd><code class="hash">{{ $msg['payload_hash'] }}</code></dd>
                </dl>
                <pre class="api-result audit-json">{{ $msg['payload_json'] }}</pre>
            </article>
        @empty
            <p class="hint">Belum ada pesan respons dari perangkat untuk ID perintah ini (misalnya gagal dikirim, ditolak antrean, atau kedaluwarsa sebelum perangkat menerimanya).</p>
        @endforelse
    </section>

    @if($result['audit_logs']->isNotEmpty())
        <section>
            <h2>Catatan audit terkait</h2>
            <div class="table-wrap">
                <table>
                    <thead>
                        <tr>
                            <th>Waktu (WIB)</th>
                            <th>Aksi</th>
                            <th>Pelaku</th>
                            <th>Sebelum / Sesudah</th>
                        </tr>
                    </thead>
                    <tbody>
                        @foreach($result['audit_logs'] as $log)
                            <tr>
                                <td>{{ \App\Support\DashboardTime::display($log->created_at, milliseconds: true) }}</td>
                                <td><code>{{ $log->action }}</code></td>
                                <td>{{ $log->actor_type }}@if($log->actor_id) · <code>{{ $log->actor_id }}</code>@endif</td>
                                <td>
                                    @if($log->before_json)<details><summary>Sebelum</summary><pre class="api-result audit-json">{{ $log->before_json }}</pre></details>@endif
                                    @if($log->after_json)<details><summary>Sesudah</summary><pre class="api-result audit-json">{{ $log->after_json }}</pre></details>@endif
                                    @if(!$log->before_json && !$log->after_json) — @endif
                                </td>
                            </tr>
                        @endforeach
                    </tbody>
                </table>
            </div>
        </section>
    @endif
@endif

<section>
    <h2>Perintah terbaru</h2>
    <form class="audit-filter-form" method="get" action="{{ route('audit.commands') }}">
        @if($queryId !== '')
            <input type="hidden" name="id" value="{{ $queryId }}">
        @endif
        <label>Perangkat
            <select name="device_id">
                <option value="">Semua perangkat</option>
                @foreach($visibleDevices as $dev)
                    <option value="{{ $dev->id }}" @selected($deviceId === $dev->id)>{{ $dev->name }} ({{ $dev->hardware_id }})</option>
                @endforeach
            </select>
        </label>
        <label>Status
            <select name="status">
                <option value="">Semua status</option>
                @foreach(\App\Support\CommandAuditLookup::VALID_STATUSES as $st)
                    <option value="{{ $st }}" @selected($status === $st)>{{ \App\Support\OperatorLabels::commandStatus($st) }}</option>
                @endforeach
            </select>
        </label>
        <div class="row-actions">
            <button type="submit" class="secondary">Filter</button>
            @if($deviceId !== '' || $status !== '')
                <a class="button-link secondary" href="{{ route('audit.commands', $queryId !== '' ? ['id' => $queryId] : []) }}">Reset filter</a>
            @endif
        </div>
    </form>

    <div class="table-wrap">
        <table>
            <thead>
                <tr>
                    <th>Aksi</th>
                    <th>Diminta (WIB)</th>
                    <th>Perangkat</th>
                    <th>Perintah</th>
                    <th>Status</th>
                    <th>Kode error</th>
                    <th>ID perintah</th>
                </tr>
            </thead>
            <tbody>
                @forelse($recentCommands as $item)
                    <tr @class(['audit-row-active' => $queryId !== '' && $item->message_id === $queryId])>
                        <td><a href="{{ route('audit.commands', ['id' => $item->message_id]) }}">Lacak</a></td>
                        <td>{{ \App\Support\DashboardTime::display($item->issued_at, milliseconds: true) }}</td>
                        <td>{{ $item->device_name }}<br><small><code>{{ $item->hardware_id }}</code></small></td>
                        <td>{{ \App\Support\OperatorLabels::operation($item->name) }}<br><small><code>{{ $item->name }}</code></small></td>
                        <td><span class="badge badge-{{ \App\Support\ActivityHistory::commandTone($item) }}">{{ \App\Support\ActivityHistory::commandLabel($item) }}</span></td>
                        <td>@if($item->error_code)<code>{{ \App\Support\ActivityHistory::safeCode($item->error_code) }}</code>@else — @endif</td>
                        <td><code>{{ $item->message_id }}</code></td>
                    </tr>
                @empty
                    <tr>
                        <td colspan="7" class="table-empty">Belum ada perintah tercatat dalam cakupan Anda.</td>
                    </tr>
                @endforelse
            </tbody>
        </table>
    </div>
</section>
</x-layout>

