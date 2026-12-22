@props(['title' => 'Dashboard', 'device' => null, 'deviceSections' => [], 'deviceSection' => 'live'])
<!doctype html>
<html lang="id">
<head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="csrf-token" content="{{ csrf_token() }}">
    <title>{{ $title }} · Nitrogen Purity</title>
    <x-theme-script />
    @vite(['resources/css/app.css','resources/js/app.js'])
</head>
<body>
<a class="skip-link" href="#main-content">Lewati navigasi</a>
<aside class="sidebar" id="sidebar" aria-label="Navigasi utama">
    <a class="brand" href="{{ route('dashboard') }}"><span class="brand-mark">N₂</span><span><strong>Nitrogen Purity</strong><small>Pemantauan & Kendali</small></span></a>
    <div class="sidebar-search" data-sidebar-search data-endpoint="{{ route('dashboard.search') }}" hidden>
        <div class="sidebar-search-field config-button-help">
            <x-icon name="search" />
            <input id="sidebar-query" type="search" placeholder="Cari" aria-label="Cari menu atau perangkat" maxlength="80" autocomplete="off" aria-controls="sidebar-search-results" aria-describedby="sidebar-search-help sidebar-search-status">
            <span id="sidebar-search-help" role="tooltip">{{ auth()->user()->hasPermission('audit.view') ? 'Cari menu, perangkat (nama / hardware ID), atau tempel UUID ID perintah / alarm.' : 'Cari menu atau perangkat berdasarkan nama atau hardware ID.' }} Ketik minimal 2 karakter untuk mencari perangkat.</span>
        </div>
        <div class="sidebar-search-results" id="sidebar-search-results" hidden></div>
        <small id="sidebar-search-status" role="status" aria-live="polite"></small>
    </div>
    <nav>
        <p class="nav-heading">Operasional</p>
        @if(auth()->user()->hasPermission('devices.view'))<x-nav-link route="dashboard" :active="request()->routeIs('dashboard')" icon="grid">Ringkasan & perangkat</x-nav-link>@endif
        @if($device)
        <div class="device-subnav" aria-label="Menu perangkat terpilih">
            @foreach($deviceSections as $key => $label)
            <a class="device-nav-link {{ $deviceSection === $key ? 'active' : '' }}" href="{{ route('devices.show', $device) }}?section={{ $key }}" @if($deviceSection === $key) aria-current="page" @endif>{{ $label }}</a>
            @endforeach
        </div>
        @endif
        @if(auth()->user()->hasPermission('measurements.view'))<x-nav-link route="measurements" icon="chart">Riwayat pengukuran</x-nav-link>@endif
        @if(auth()->user()->hasPermission('schedules.view'))<x-nav-link route="schedules" icon="clock">Jadwal pengukuran</x-nav-link>@endif
        @if(auth()->user()->hasPermission('alarms.view')||auth()->user()->hasPermission('audit.view'))<x-nav-link route="monitoring" icon="pulse">Alarm & pemantauan</x-nav-link>@endif
        @if(auth()->user()->hasPermission('audit.view'))<x-nav-link route="audit.commands" icon="file-search">Audit perintah &amp; alarm</x-nav-link>@endif
        <p class="nav-heading">Pengelolaan</p>
        @if(auth()->user()->hasPermission('outlets.manage')||auth()->user()->hasGlobalPermission('owners.manage'))<x-nav-link route="organizations" icon="building">Owner & outlet</x-nav-link>@endif
        @if(auth()->user()->hasPermission('firmware.view'))<x-nav-link route="firmware" icon="chip">Firmware & OTA</x-nav-link>@endif
        @if(auth()->user()->hasPermission('users.manage_owner')||auth()->user()->hasGlobalPermission('users.manage_global')||auth()->user()->hasGlobalPermission('roles.manage')||auth()->user()->hasPermission('api_clients.manage'))<x-nav-link route="access" icon="shield">Pengguna & akses</x-nav-link>@endif
    </nav>
    <div class="sidebar-footer">Nitrogen Purity <strong>V1</strong><br>Dashboard operasional &middot; Waktu <span @if($device) data-dashboard-zone @endif>WIB</span></div>
</aside>
<button class="nav-overlay" type="button" aria-label="Tutup navigasi" tabindex="-1"></button>
<div class="workspace">
    <header class="topbar">
        <button class="nav-toggle secondary" type="button" aria-label="Buka navigasi" aria-controls="sidebar" aria-expanded="false"><x-icon name="menu" /></button>
        <div class="breadcrumb"><span><a href="{{ route('dashboard') }}">Dashboard</a></span><b aria-hidden="true">/</b><strong>{{ $device ? ($deviceSections[$deviceSection] ?? $title) : $title }}</strong></div>
        <div class="account"><x-theme-toggle :icon-only="true" /><span class="avatar" aria-hidden="true">{{ mb_strtoupper(mb_substr(auth()->user()->name,0,1)) }}</span><span class="account-name">{{ auth()->user()->name }}</span><form method="post" action="{{ route('logout') }}">@csrf<button class="secondary">Keluar</button></form></div>
    </header>
    <main class="content" id="main-content" tabindex="-1">
        @if(session('success'))<div class="notice" role="status">{{ session('success') }}</div>@endif
        @if($errors->any())<div class="notice error" role="alert">{{ $errors->first() }}</div>@endif
        {{ $slot }}
    </main>
</div>
<div id="toast" role="status" aria-live="polite"></div>
</body>
</html>
