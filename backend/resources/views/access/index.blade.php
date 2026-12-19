<x-layout title="Pengguna & akses">
<div class="page-heading"><div><p class="eyebrow">Pengelolaan</p><h1>Pengguna & akses</h1><p>Kelola akun tim, role, dan integrasi POS sesuai cakupan izin Anda.</p></div></div>
<nav class="subnav" aria-label="Bagian pengelolaan akses">
@if($canManageUsers)<a href="#users">Pengguna</a>@endif
@if($canManageUsers||$canManageRoles)<a href="#roles">Peran & izin</a>@endif
@if($canManageClients)<a href="#pos-clients">Integrasi POS</a>@endif
</nav>
@if($canManageUsers)
<section id="users">
    <div class="section-title"><div><h2>Pengguna dashboard</h2><p>Akun manusia untuk mengakses dashboard. Password yang tersimpan tidak dapat ditampilkan kembali.</p></div></div>
    <div class="table-wrap"><table><thead><tr><th>Pengguna</th><th>Status</th><th>Cakupan owner</th><th>Cakupan perangkat</th><th>Password awal</th></tr></thead><tbody>
    @forelse($users as $user)<tr><td><strong>{{ $user->name }}</strong><br><small>{{ $user->email }}</small></td><td><span class="badge {{ $user->status==='active'?'badge-ok':'' }}">{{ $user->status }}</span></td><td>{{ $user->owners->pluck('name')->join(', ') ?: 'Global / belum ditetapkan' }}</td><td>{{ $user->devices->count() ? $user->devices->pluck('name')->join(', ') : 'Mengikuti cakupan owner' }}</td><td>{{ $user->must_change_password?'Wajib diganti':'Sudah diganti' }}</td></tr>
    @empty<tr><td colspan="5" class="table-empty">Belum ada pengguna dalam cakupan ini.</td></tr>@endforelse
    </tbody></table></div>
    <details class="creation-panel"><summary>Tambah pengguna</summary>
    <form class="api-form" data-kind="user" data-endpoint="/api/v1/users" data-method="post">
        <div class="form-grid"><label>Nama<input name="name" maxlength="255" required></label><label>Email<input name="email" type="email" autocomplete="off" required></label><label>Password awal<input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="128" required><small>Minimal 12 karakter. Wajib diganti saat login pertama.</small></label></div>
        <div class="form-grid"><label>Owner<select name="owner_id" required><option value="">Pilih owner</option>@foreach($owners as $owner)<option value="{{ $owner->id }}">{{ $owner->name }}</option>@endforeach</select></label><label>Peran<select name="role_id" required>@foreach($roles->where('scope_type','owner') as $role)<option value="{{ $role->id }}">{{ $role->name }}</option>@endforeach</select></label><label>Cakupan perangkat opsional<select name="device_id"><option value="">Semua perangkat dalam owner</option>@foreach($devices as $device)<option value="{{ $device->id }}" data-owner="{{ $device->current_owner_id }}">{{ $device->name }}</option>@endforeach</select></label></div>
        <button>Buat akun pengguna</button>
    </form></details>
</section>
@endif
@if($canManageUsers||$canManageRoles)
<section id="roles"><h2>Peran & izin</h2><p class="hint">Role menentukan aksi yang diizinkan. Cakupan owner dan perangkat tetap membatasi akses.</p>
    <div class="chip-list">@foreach($roles as $role)<span class="chip">{{ $role->name }} · {{ $role->scope_type }}</span>@endforeach</div>
    @if($canManageRoles)<details class="creation-panel"><summary>Tambah peran khusus</summary>
    <form class="api-form" data-kind="role" data-endpoint="/api/v1/roles" data-method="post">
        <div class="form-grid"><label>Nama peran<input name="name" maxlength="64" required placeholder="Contoh: teknisi_kalibrasi"></label><label>Cakupan<select name="scope_type"><option value="owner">Owner tertentu</option><option value="global">Global</option></select></label><label>Deskripsi<input name="description" maxlength="255" placeholder="Tanggung jawab role ini"></label></div>
        <div class="permission-grid">@foreach($permissions->reject(fn($permission)=>$permission->key==='pos.measurements.read')->groupBy('menu_key') as $group=>$items)<fieldset><legend>{{ ucfirst($group) }}</legend>@foreach($items as $permission)<label class="inline"><input type="checkbox" name="permission_keys[]" value="{{ $permission->key }}">{{ $permission->key }}</label>@endforeach</fieldset>@endforeach</div>
        <p class="hint">Permission POS khusus untuk service client dan tidak dapat diberikan kepada role manusia.</p><button>Simpan peran</button>
    </form></details>@endif
</section>
@endif
@if($canManageClients)
<section id="pos-clients">
    <div class="section-title"><div><h2>Integrasi POS</h2><p>Token aplikasi terpisah dari akun pengguna. Token rahasia hanya ditampilkan saat dibuat atau dirotasi.</p></div></div>
    <div class="table-wrap"><table><thead><tr><th>Integrasi</th><th>Status</th><th>Outlet</th><th>Kedaluwarsa</th><th>Terakhir dipakai</th><th>Aksi</th></tr></thead><tbody>
    @forelse($clients as $client)<tr><td><strong>{{ $client->name }}</strong><br><code>{{ $client->token_prefix }}</code></td><td><span class="badge {{ $client->status==='active'?'badge-ok':'' }}">{{ $client->status }}</span></td><td>{{ $client->outlets->pluck('name')->join(', ') }}</td><td>@if($client->expires_at){{ \App\Support\DashboardTime::format($client->expires_at) }} @else<span class="badge badge-warn">Tanpa kedaluwarsa</span><br><small>Tinjau dan rotasi token secara berkala.</small>@endif</td><td>{{ \App\Support\DashboardTime::format($client->last_used_at, 'Belum digunakan') }}</td><td><div class="row-actions">@if($client->status!=='revoked')<button class="api-command secondary" data-method="post" data-endpoint="/api/v1/api-clients/{{ $client->id }}/rotate-token" data-payload='{}' data-confirm="Rotasi token {{ $client->name }}? Token lama langsung tidak berlaku. Perbarui konfigurasi POS setelahnya.">Rotasi</button><button class="api-command danger" data-method="delete" data-endpoint="/api/v1/api-clients/{{ $client->id }}" data-payload='{}' data-confirm="Cabut akses {{ $client->name }}? POS tidak dapat menggunakan token ini lagi.">Cabut</button>@endif</div></td></tr>
    @empty<tr><td colspan="6" class="table-empty">Belum ada integrasi POS.</td></tr>@endforelse
    </tbody></table></div>
    <details class="creation-panel"><summary>Tambah integrasi POS</summary>
    <form class="api-form" data-kind="pos-client" data-endpoint="/api/v1/api-clients" data-method="post">
        <div class="form-grid"><label>Nama integrasi<input name="name" maxlength="120" required></label><label>Berlaku sampai (zona waktu browser)<input name="expires_at" type="datetime-local"><small>Kosongkan hanya untuk integrasi legacy.</small></label><label>Outlet yang diizinkan<select name="outlet_ids" multiple size="5" required>@foreach($owners as $owner)@foreach($owner->outlets as $outlet)<option value="{{ $outlet->id }}">{{ $owner->name }} / {{ $outlet->name }}</option>@endforeach @endforeach</select><small>Gunakan Ctrl untuk memilih beberapa outlet.</small></label></div>
        <p class="notice warning">Tanpa tanggal kedaluwarsa, token tetap berlaku sampai dinonaktifkan atau dicabut. Tetapkan tanggal bila memungkinkan.</p><button>Buat token POS</button>
    </form></details>
</section>
<div id="pos-token-panel" class="notice warning" hidden><strong>Simpan token baru ini sekarang.</strong><p>Token tidak dapat ditampilkan kembali. Pasang hanya pada konfigurasi POS yang berwenang.</p><pre class="secret-panel" id="pos-token-value"></pre><button type="button" class="secondary" id="dismiss-pos-token">Sembunyikan token</button></div>
@endif
</x-layout>
