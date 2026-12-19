<x-auth-layout title="Ganti password">
<p class="eyebrow">Keamanan akun</p><h1>Ganti password awal</h1><p>Buat password pribadi sebelum menggunakan dashboard. Gunakan sedikitnya 12 karakter.</p>
<form method="post" action="{{ route('password.change') }}">
    @csrf
    <label>Password saat ini<input name="current_password" type="password" autocomplete="current-password" required autofocus></label>
    <label>Password baru<input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="128" required></label>
    <label>Ulangi password baru<input name="password_confirmation" type="password" autocomplete="new-password" minlength="12" maxlength="128" required></label>
    @foreach($errors->all() as $error)<p class="notice error" role="alert">{{ $error }}</p>@endforeach
    <button>Simpan password baru</button>
</form>
</x-auth-layout>
