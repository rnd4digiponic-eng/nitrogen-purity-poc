@props(['title'])
<!doctype html>
<html lang="id">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{{ $title }} · Nitrogen Purity</title><x-theme-script />@vite(['resources/css/app.css', 'resources/js/auth.js'])</head>
<body class="auth-body">
<div class="auth-shell">
    <aside class="auth-brand"><div class="brand"><span class="brand-mark">N₂</span><span><strong>Nitrogen Purity</strong><small>Pemantauan & Kendali</small></span></div><div><p class="eyebrow">Dashboard operasional</p><h2>Kendali Terpusat<br>Kemurnian Nitrogen.</h2><p>Pantau hasil pengukuran sensor, status perangkat, dan operasional outlet secara real-time dengan tingkat keamanan akses berbasis peran.</p></div><small>Nitrogen Purity V1</small></aside>
    <main class="login"><div class="auth-theme"><x-theme-toggle :icon-only="true" /></div>{{ $slot }}</main>
</div>
</body>
</html>
