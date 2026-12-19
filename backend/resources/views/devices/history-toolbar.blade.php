<section class="history-toolbar" aria-label="Navigasi dan filter riwayat">
    <div class="history-tools">
        <nav class="history-jumps" aria-label="Bagian riwayat"><a href="#alarm-history">Alarm</a><a href="#measurement-history">Pengukuran</a><a href="#command-history">Perintah</a></nav>
        <button type="button" class="secondary" data-history-apply hidden>Perbarui daftar</button>
        <span class="hint" data-history-feedback role="status"></span>
    </div>
    @php
        $filtered = collect($history['filters'])->except(['history_timezone','alarms_page','measurements_page','commands_page'])->filter()->isNotEmpty();
    @endphp
    <details class="history-filter" @if($filtered || $errors->any()) open @endif>
        <summary>Filter riwayat{{ $filtered ? ' · Aktif' : '' }}</summary>
        <form method="get" action="{{ url('/devices/'.$device->id) }}">
            <input type="hidden" name="section" value="history">
            <input type="hidden" name="history_timezone" value="{{ $history['timezone'] }}" data-history-timezone>
            <div class="history-filter-fields">
                <label>Dari tanggal<input type="date" name="from" value="{{ $history['filters']['from'] ?? '' }}"></label>
                <label>Sampai tanggal<input type="date" name="to" value="{{ $history['filters']['to'] ?? '' }}"></label>
                <label>Kondisi alarm<select name="alarm_state"><option value="">Semua kondisi</option>@foreach(['active'=>'Aktif','cleared'=>'Pulih'] as $value=>$label)<option value="{{ $value }}" @selected(($history['filters']['alarm_state'] ?? '') === $value)>{{ $label }}</option>@endforeach</select></label>
                <label>Hasil pengukuran<select name="measurement_status"><option value="">Semua hasil</option>@foreach(['stable'=>'Stabil','cancelled'=>'Dibatalkan','failed'=>'Gagal / tidak selesai','pending'=>'Masih diproses'] as $value=>$label)<option value="{{ $value }}" @selected(($history['filters']['measurement_status'] ?? '') === $value)>{{ $label }}</option>@endforeach</select></label>
                <label>Status perintah<select name="command_status"><option value="">Semua status</option>@foreach(['completed'=>'Selesai','cancelled'=>'Dibatalkan','failed'=>'Gagal / tidak selesai','pending'=>'Masih diproses'] as $value=>$label)<option value="{{ $value }}" @selected(($history['filters']['command_status'] ?? '') === $value)>{{ $label }}</option>@endforeach</select></label>
                <label>Jenis perintah<select name="command_name"><option value="">Semua perintah</option>@foreach(\App\Support\ActivityHistory::OPERATIONS as $name)<option value="{{ $name }}" @selected(($history['filters']['command_name'] ?? '') === $name)>{{ \App\Support\OperatorLabels::operation($name) }}</option>@endforeach</select></label>
            </div>
            <p class="hint">Tanggal mengikuti waktu alarm muncul atau permintaan dibuat · <span data-history-zone-label>{{ $history['timezone'] }}</span>.</p>
            @foreach($errors->all() as $error)<p class="notice error" role="alert">{{ $error }}</p>@endforeach
            <div class="history-filter-actions"><button type="submit">Terapkan filter</button><a class="button-link secondary" href="{{ url('/devices/'.$device->id).'?section=history' }}">Reset filter</a></div>
        </form>
    </details>
</section>
