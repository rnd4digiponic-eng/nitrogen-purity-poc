<section id="device-configuration" @if($section === 'config') class="configuration-workbench" @endif>
    @if($section === 'config')
    <div data-panel="configuration">@include('devices.panels.configuration')</div>
    @endif
    @if($section === 'wifi' && auth()->user()->hasPermission('wifi.view_secret', $device->current_owner_id))
    <div class="wifi-workbench configuration-workbench">
        <div class="configuration-heading">
            <div><h2>Profil Wi-Fi</h2><p class="hint" data-wifi-read-time>Memuat profil tersimpan...</p></div>
            <details class="help-tip help-tip-text" data-hover-help><summary aria-describedby="wifi-revision-help" data-wifi-revision>Revisi —</summary><span class="help-tip-content" id="wifi-revision-help" role="tooltip">Revisi berlaku untuk seluruh profil Wi-Fi. Baca profil Wi-Fi untuk meminta data terbaru dari perangkat.</span></details>
        </div>
        <template data-wifi-eye-icon><x-icon name="eye" /></template>
        <template data-wifi-eye-off-icon><x-icon name="eye-off" /></template>
        <p class="form-feedback" data-wifi-feedback role="status"></p>
        <div id="wifi-profiles" aria-live="polite">Memuat profil tersimpan...</div>
        @if(auth()->user()->hasPermission('wifi.update', $device->current_owner_id))
        <form id="wifi-editor" data-wifi-form data-device-action data-exclusive="true" data-needs-reading="true" class="configuration-form" novalidate hidden>
            <input type="hidden" name="slot">
            <fieldset data-wifi-fields>
                <label class="inline"><input name="enabled" type="checkbox"> Aktifkan profil</label>
                <div class="field-grid">
                    <div class="config-field"><label for="wifi-ssid">Nama jaringan (SSID)</label><input id="wifi-ssid" name="ssid" maxlength="32" required autocomplete="off" aria-describedby="wifi-ssid-bounds wifi-ssid-error"><small class="config-bounds" id="wifi-ssid-bounds">1–32 karakter</small><small class="config-field-error" id="wifi-ssid-error" data-wifi-error="ssid" aria-live="polite"></small></div>
                    <div class="config-field"><details class="help-tip help-tip-text config-label-help" data-hover-help><summary id="wifi-password-label" aria-describedby="wifi-password-help">Password jaringan</summary><span class="help-tip-content" id="wifi-password-help" role="tooltip">Wajib diisi saat profil diaktifkan, termasuk jika password tidak berubah.</span></details><div class="wifi-password-field"><input id="wifi-new-password" name="password" type="password" minlength="8" maxlength="64" required autocomplete="new-password" aria-labelledby="wifi-password-label" aria-describedby="wifi-password-bounds wifi-password-error"><button type="button" class="secondary wifi-eye" data-wifi-eye aria-label="Tampilkan password yang diketik" aria-pressed="false"><x-icon name="eye-off" /></button></div><small class="config-bounds" id="wifi-password-bounds">8–64 karakter</small><small class="config-field-error" id="wifi-password-error" data-wifi-error="password" aria-live="polite"></small></div>
                    <div class="config-field"><details class="help-tip help-tip-text config-label-help" data-hover-help><summary id="wifi-verify-label" aria-describedby="wifi-verify-help">Batas verifikasi (detik)</summary><span class="help-tip-content" id="wifi-verify-help" role="tooltip">Waktu maksimum perangkat memverifikasi koneksi sebelum menyimpan perubahan.</span></details><input name="verify_seconds" type="number" min="10" max="120" value="60" required aria-labelledby="wifi-verify-label" aria-describedby="wifi-verify-bounds wifi-verify_seconds-error"><small class="config-bounds" id="wifi-verify-bounds">10–120 detik</small><small class="config-field-error" id="wifi-verify_seconds-error" data-wifi-error="verify_seconds" aria-live="polite"></small></div>
                </div>
            </fieldset>
            <p class="hint config-revision" data-revision></p>
            <div class="config-form-actions"><button type="submit" disabled aria-describedby="wifi-local-feedback">Tinjau perubahan</button><button type="button" class="secondary" data-wifi-cancel>Batal</button><button type="button" class="secondary" data-wifi-reload hidden>Muat nilai terakhir dibaca</button><span id="wifi-local-feedback" class="hint" data-wifi-local role="status"></span></div>
        </form>
        @endif
    </div>
    @endif
</section>
