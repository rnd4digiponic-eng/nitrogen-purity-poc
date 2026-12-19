<x-auth-layout title="Masuk">
<p class="eyebrow">Selamat datang</p><h1>Masuk ke Dashboard</h1><p>Masukkan kredensial akun yang telah diberikan oleh administrator sistem.</p>
<form method="post" action="{{ route('login') }}" data-login-form>
    @csrf
    <label>Email<input name="email" type="email" value="{{ old('email') }}" autocomplete="username" required autofocus placeholder="nama@perusahaan.com"></label>
    <div>
        <label for="login-password">Password</label>
        <div class="password-field">
            <input id="login-password" name="password" type="password" autocomplete="current-password" required>
            <button type="button" class="password-toggle secondary" data-password-toggle aria-controls="login-password" aria-label="Tampilkan sandi" title="Tampilkan sandi" hidden>
                <span data-password-hidden><x-icon name="eye-off" /></span>
                <span data-password-visible hidden><x-icon name="eye" /></span>
            </button>
        </div>
    </div>
    <label class="inline"><input name="remember" type="checkbox" value="1" @checked(old('remember'))> Ingat sesi di perangkat ini</label>
    @if($errors->any())<div class="notice error" role="alert">{{ $errors->first() }}</div>@endif
    <button type="submit" data-login-submit><span class="login-spinner" data-login-spinner aria-hidden="true" hidden></span><span data-login-label role="status" aria-live="polite">Masuk</span></button>
</form>
</x-auth-layout>
