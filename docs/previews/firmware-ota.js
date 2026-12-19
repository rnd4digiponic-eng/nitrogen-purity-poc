/* Standalone UI prototype: in-memory fixtures only, no API, MQTT or file upload. */
'use strict';
const $ = selector => document.querySelector(selector);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const checksum = '7a9b2d40c518e6038fb11d70c9a245ee63b014d7f8ac0932e5106dba78f4c921';
let page = 'library', scenario = 'ready', files = [], history = [], chosen = 'next', selectedFiles = {}, feedback = '';
let dialogOrigin, processTarget = '1.1.0', processFrom = '1.0.0';
const activeStates = ['downloading', 'downloaded', 'timeout'];
const processStates = [...activeStates, 'completed', 'failed'];
const labels = {
  downloading:['Mengunduh firmware', 'progress', '45%', 'Mengunduh firmware ke perangkat.'],
  downloaded:['Menunggu hasil setelah restart', 'progress', '100%', 'Unduhan terverifikasi. Menunggu hasil akhir setelah perangkat menyala kembali.'],
  completed:['Pembaruan berhasil', 'ok', '100%', 'Perangkat mengonfirmasi pembaruan berhasil setelah menyala kembali.'],
  failed:['Pembaruan gagal', 'bad', '100%', 'Checksum unduhan tidak cocok. Versi baru belum diaktifkan.'],
  timeout:['Hasil akhir belum diterima', 'warn', '100%', 'Batas tunggu hasil terlewati. Status firmware belum dapat dipastikan. Periksa kondisi perangkat sebelum mencoba kembali.'],
};
function badge(text, kind = '') { return `<span class="badge ${kind ? 'badge-'+kind : ''}">${escapeHtml(text)}</span>`; }
function fileStatus(status) { return badge(status, status === 'released' ? 'ok' : ''); }
function libraryHelp(kind) {
  const environment = kind === 'environment';
  return `<details class="help-tip ota-help" data-hover-help><summary>${environment ? 'Lingkungan rilis' : 'Status'}</summary><span class="help-tip-content" role="tooltip">${environment ? '<strong>staging:</strong> kategori untuk pengujian.<br><strong>production:</strong> kategori untuk operasional.<br>Keduanya administrasi; tidak membatasi perangkat tujuan.' : '<strong>draft:</strong> tersimpan, belum dapat dipasang.<br><strong>released:</strong> tersedia untuk pembaruan.<br><strong>archived:</strong> ditarik dari pembaruan baru; berkas dan riwayat tetap disimpan.'}</span></details>`;
}
function reviewLibraryChange(id, mode) {
  const file = files.find(item => item.id === id);
  const title = mode === 'promote' ? 'Promosikan ke production' : 'Pulihkan ke draft';
  openDialog(title, `<form id="library-change" data-id="${id}" data-mode="${mode}"><p>${mode === 'promote' ? 'BIN, checksum, versi, dan ID tetap sama. Tindakan ini tidak memulai OTA.' : 'Rilis kembali diperlukan sebelum firmware dapat dipilih untuk OTA.'}</p><p><strong>${file.version} · ${file.environment}</strong></p><label>${mode === 'promote' ? 'Catatan promosi' : 'Alasan pemulihan'}<textarea name="reason" rows="2" maxlength="1000" required></textarea></label><p id="change-error" class="error" role="status"></p><div class="actions"><button type="button" class="secondary" data-detail="${id}">Kembali</button><button>${title}</button></div></form>`);
}
function resetData() {
  processTarget = '1.1.0'; processFrom = '1.0.0';
  selectedFiles = {}; feedback = ''; chosen = scenario === 'downgrade' ? 'older' : 'next';
  files = scenario === 'empty' ? [] : [
    {id:'next',version:'1.1.0',environment:'staging',status:scenario === 'draft' ? 'draft' : 'released',size:'1.642 KiB',count:0,notes:'Perbaikan pelaporan status perangkat dan penanganan koneksi.'},
    ...(scenario === 'draft' ? [] : [
      {id:'current',version:'1.0.0',environment:'production',status:'released',size:'1.608 KiB',count:12,notes:'Rilis awal Nitrogen Purity V1.'},
      {id:'older',version:'0.9.0',environment:'staging',status:'released',size:'1.590 KiB',count:2,notes:'Versi uji sebelum rilis 1.0.0.'},
      {id:'archived',version:'0.8.0',environment:'staging',status:'archived',size:'1.574 KiB',count:1,notes:'Versi pengembangan yang telah diarsipkan.'},
    ]),
  ];
  if (scenario === 'completed') files[0].count = 1;
  history = ['empty','draft'].includes(scenario) ? [] : [
    {device:'Nitrogen Purity Outlet Contoh 02',outlet:'Outlet Contoh 02',from:'0.9.0',target:'1.0.0',state:'completed',time:'02-11-2026 14:20:00 WIB'},
    {device:'Nitrogen Purity Outlet Contoh 01',outlet:'Outlet Contoh 01',from:'1.0.0',target:'1.1.0',state:'failed',time:'01-11-2026 09:15:00 WIB'},
  ];
  if (processStates.includes(scenario)) history.unshift({device:'Nitrogen Purity Outlet Contoh 01',outlet:'Outlet Contoh 01',from:'1.0.0',target:'1.1.0',state:scenario,time:'03-11-2026 09:10:00 WIB'});
}
function render() {
  $('#crumb').textContent = page === 'library' ? 'Firmware & OTA' : 'Pembaruan firmware';
  $('#page').value = page; $('#scenario').value = scenario;
  document.querySelectorAll('[data-page]').forEach(button => { button.classList.toggle('active',button.dataset.page === page); button.setAttribute('aria-current',button.dataset.page === page ? 'page' : 'false'); });
  $('#main').innerHTML = page === 'library' ? libraryPage() : devicePage();
}
function emptyBlock(title, description, action = '') { return `<div class="empty"><strong>${title}</strong><p>${description}</p>${action}</div>`; }
function libraryPage() {
  return `<div class="page-heading"><div><p class="eyebrow">Pengelolaan</p><h1>Firmware & OTA</h1><p>Kelola berkas firmware dan pantau pembaruan perangkat.</p></div></div>
  <section><details class="creation-panel" id="upload-panel" ${files.length ? '' : 'open'}><summary>Unggah firmware baru</summary>
  <form id="upload-form" class="ota-upload" novalidate>
    <div class="ota-grid">${filePicker('bin','Berkas firmware (.bin)')}${filePicker('manifest','Manifest (.json)')}</div>
    <div class="ota-grid"><div><label id="version-label">Versi firmware</label><div class="read-value" id="manifest-version" aria-labelledby="version-label">Pilih manifest terlebih dahulu</div><small>Dibaca dari manifest, diperiksa kembali saat validasi.</small></div><label>Lingkungan rilis<select name="environment"><option value="staging">staging</option><option value="production">production</option></select><small>Pengelompokan rilis; berbeda dari target build pada manifest.</small></label></div>
    <label>Catatan rilis<textarea name="notes" rows="3" placeholder="Ringkasan perubahan dan hal yang perlu diketahui sebelum pembaruan." required></textarea></label>
    <div class="actions"><button type="submit" id="upload-submit">Unggah & validasi</button><span class="hint">Disimpan sebagai draft. Rilis dilakukan setelah pemeriksaan.</span></div>
    <div class="inline-feedback" id="upload-feedback" role="status"></div>
    <div class="actions"><button type="button" class="quiet-button" data-action="sample-files">Isi contoh unggahan</button><small>Khusus preview · tidak memakai berkas asli</small></div>
  </form></details></section>
  <section id="library"><div class="section-title"><h2>Pustaka firmware</h2><small>${files.length} berkas</small></div>
  ${files.length ? `<div class="ota-mobile-help">${libraryHelp("environment")}${libraryHelp("status")}</div><div class="table-wrap"><table class="ota-table"><thead><tr><th scope="col">Versi</th><th scope="col">${libraryHelp("environment")}</th><th scope="col">${libraryHelp("status")}</th><th scope="col">Ukuran</th><th scope="col">Penggunaan</th><th scope="col">Diunggah</th><th scope="col">Aksi</th></tr></thead><tbody>${files.map(fileRow).join('')}</tbody></table></div>` : emptyBlock('Belum ada firmware dalam pustaka.','Unggah BIN beserta manifest dari build yang sama untuk memulai.', '<div class="actions"><button class="secondary" data-action="open-upload">Unggah firmware baru</button></div>')}
  <div class="inline-feedback" role="status">${escapeHtml(feedback)}</div></section>
  ${historyPanel(true)}`;
}
function filePicker(name, label) { return `<div><label id="${name}-label">${label}</label><div class="file-picker"><button type="button" class="secondary" data-pick="${name}" aria-labelledby="${name}-label ${name}-button" id="${name}-button">Pilih berkas</button><span class="file-name" id="${name}-name">Belum ada berkas dipilih</span><input type="file" id="${name}-file" accept=".${name === 'bin' ? 'bin' : 'json'}" aria-labelledby="${name}-label"></div></div>`; }
function fileRow(file) { return `<tr><td data-label="Versi"><strong>${file.version}</strong></td><td data-label="Lingkungan rilis">${file.environment}</td><td data-label="Status">${fileStatus(file.status)}</td><td data-label="Ukuran">${file.size}</td><td data-label="Penggunaan">${file.count} pembaruan</td><td data-label="Diunggah"><time>03-11-2026<small>08:30 WIB</small></time></td><td class="wide" data-label="Aksi"><div class="row-actions"><button class="secondary" data-detail="${file.id}">Rincian</button>${file.status === 'draft' ? `<button class="quiet-button" data-release="${file.id}">Rilis</button>` : ''}</div></td></tr>`; }
function historyPanel(global) {
  const records = global ? history : history.filter(row => row.outlet === 'Outlet Contoh 01');
  return `<section id="history"><div class="section-title"><h2>${global ? 'Riwayat pembaruan' : 'Riwayat pembaruan perangkat'}</h2></div>
  ${records.length ? `<form class="filter-row" id="history-filters">${global ? '<label>Perangkat atau outlet<input name="query" type="search" placeholder="Cari nama perangkat atau outlet"></label>' : ''}<label>Status<select name="state"><option value="">Semua status</option><option value="downloading">Mengunduh</option><option value="downloaded">Menunggu hasil setelah restart</option><option value="completed">Berhasil</option><option value="failed">Gagal</option><option value="timeout">Hasil akhir belum diterima</option></select></label><div class="filter-actions"><button type="submit">Terapkan</button><button type="reset" class="secondary">Reset filter</button></div></form><div class="table-wrap"><table class="ota-table"><thead><tr>${global ? '<th scope="col">Perangkat</th>' : ''}<th scope="col">Versi</th><th scope="col">Diminta</th><th scope="col">Status</th><th scope="col">Unduhan</th><th scope="col">Aksi</th></tr></thead><tbody id="history-body">${records.map((row) => historyRow(row, global)).join('')}</tbody></table></div><p id="no-results" class="hint" hidden>Tidak ada pembaruan yang cocok dengan filter.</p><div class="table-note"><span id="history-count">${records.length} pembaruan</span><span>Halaman 1 dari 1</span></div>` : emptyBlock('Belum ada pembaruan firmware tercatat.',global ? 'Riwayat akan muncul ketika pembaruan diajukan dari halaman perangkat.' : 'Pembaruan yang diajukan untuk perangkat ini akan tercatat di sini.')}</section>`;
}
function historyRow(row, global) {
  const status = labels[row.state];
  return `<tr data-history-row data-query="${escapeHtml(row.device.toLowerCase())}" data-state="${row.state}">${global ? `<td class="wide" data-label="Perangkat"><button class="quiet-button" data-action="device">${escapeHtml(row.device)}</button><small>Owner Contoh · ${row.outlet}</small></td>` : ''}<td data-label="Versi">${row.from} → <strong>${row.target}</strong></td><td data-label="Diminta">${row.time}</td><td data-label="Status">${badge(status[0],status[1] === 'progress' ? '' : status[1])}</td><td data-label="Unduhan">${status[2]}</td><td class="wide" data-label="Aksi"><button class="secondary" data-record="${history.indexOf(row)}">Rincian</button></td></tr>`;
}
function devicePage() {
  const online = scenario !== 'offline', busy = scenario === 'busy', active = activeStates.includes(scenario);
  const released = files.filter(file => file.status === 'released');
  return `<div class="page-heading"><div><p class="eyebrow">Owner Contoh · Outlet Contoh 01</p><h1>Nitrogen Purity Outlet Contoh 01</h1></div>${badge(online ? 'Online' : 'Offline', online ? 'ok' : '')}</div>
  <section><div class="status-row"><div><span>Status operasi</span><strong>${busy ? 'Mengukur' : scenario === 'timeout' ? 'Belum diketahui' : active ? 'Pembaruan firmware' : 'Idle'}</strong></div><div><span>Operasi aktif</span><strong>${busy ? 'Pengukuran' : scenario === 'timeout' ? 'Belum terkonfirmasi' : active ? 'Pembaruan firmware' : 'Tidak ada'}</strong></div><div><span>Pesan terakhir</span><strong>03-11-2026 09:10:00 WIB</strong></div></div><div class="status-footer">Dashboard tersinkron</div></section>
  <section><div class="section-title"><h2>Pembaruan firmware perangkat</h2><button class="secondary" data-action="library">Pustaka firmware</button></div>
  ${released.length ? `<form id="update-form" class="update-form"><div class="ota-grid"><div class="version-current"><span>Versi terakhir dilaporkan</span><strong>${scenario === 'completed' ? '1.1.0' : '1.0.0'}</strong><small>Berasal dari laporan perangkat yang tersimpan.</small></div><div><label>Versi tujuan<select name="target" id="target" ${active ? 'disabled' : ''}><option value="">Pilih firmware yang dirilis</option>${released.map(file => `<option value="${file.id}" ${chosen === file.id ? 'selected' : ''}>${file.version} · ${file.environment}</option>`).join('')}</select></label><div id="target-info">${targetInfo()}</div></div></div>
  <div class="actions"><button type="submit" id="review-button" ${!online || busy || active ? 'disabled' : ''}>Tinjau pembaruan</button><span class="hint">${!online ? 'Perangkat offline. Hubungkan perangkat sebelum memulai pembaruan.' : busy ? 'Pengukuran sedang berjalan. Tunggu hingga perangkat idle.' : active ? 'Periksa hasil proses yang sedang berlangsung sebelum memulai pembaruan lain.' : 'Perangkat akan restart selama pembaruan.'}</span></div><p id="target-error" class="form-error" role="status"></p></form>` : `<div class="version-current"><span>Versi terakhir dilaporkan</span><strong>1.0.0</strong></div>${emptyBlock('Belum ada firmware yang tersedia untuk pembaruan.', 'Unggah dan rilis firmware melalui Firmware & OTA.', '<div class="actions"><button class="secondary" data-action="library">Buka pustaka firmware</button></div>')}`}</section>
  ${processStates.includes(scenario) ? processCard() : ''}${historyPanel(false)}`;
}
function targetInfo() { const file = files.find(file => file.id === chosen); return file ? `<div class="target-notes">${fileStatus(file.status)} <span> · ${file.size}</span><p>${escapeHtml(file.notes)}</p><button type="button" class="quiet-button" data-detail="${file.id}">Rincian firmware</button></div>` : ''; }
function processCard() { const status = labels[scenario]; return `<section id="process"><div class="process-heading"><div><h2>${scenario === 'completed' || scenario === 'failed' ? 'Hasil pembaruan' : 'Proses pembaruan'}</h2><p>${processFrom} → <strong>${processTarget}</strong> · Diminta 03-11-2026 09:10:00 WIB</p></div>${badge(status[0],status[1] === 'progress' ? '' : status[1])}</div><div class="progress-line"><span>Unduhan</span><strong>${status[2]}</strong></div><progress value="${parseInt(status[2])}" max="100" aria-label="Progres unduhan">${status[2]}</progress><div class="result-footer"><p class="${scenario === 'failed' ? 'error' : ''}">${status[3]}</p><button class="secondary" data-record="0">Rincian pembaruan</button></div></section>`; }
function openDialog(title, body) {
  if (!$('#dialog').open) dialogOrigin = document.activeElement;
  $('#dialog-title').textContent = title; $('#dialog-body').innerHTML = body;
  if (!$('#dialog').open) $('#dialog').showModal();
}
function closeDialog() { $('#dialog').close(); if (dialogOrigin?.isConnected) dialogOrigin.focus(); else $('#page').focus(); }
function detailFile(id) {
  const file = files.find(item => item.id === id); if (!file) return;
  openDialog(`Firmware ${file.version}`, `<div>${fileStatus(file.status)}</div><dl><dt>Lingkungan rilis</dt><dd>${file.environment}</dd><dt>Target build</dt><dd>Contoh target dari manifest</dd><dt>Ukuran</dt><dd>${file.size}</dd><dt>Diunggah</dt><dd>03-11-2026 08:30 WIB</dd><dt>Pengunggah</dt><dd>Admin Contoh</dd><dt>Penggunaan</dt><dd>${file.count} pembaruan</dd><dt>SHA-256</dt><dd><code class="hash">${escapeHtml(file.sha256 || checksum)}</code></dd></dl><div class="note"><b>Catatan rilis</b><p>${escapeHtml(file.notes)}</p></div><p class="hint">${file.status === 'draft' ? 'Berkas tervalidasi dan tersimpan. Belum tersedia untuk pembaruan perangkat.' : file.status === 'released' ? 'Tersedia untuk pembaruan perangkat. Status rilis tidak menyatakan hasil pengujian perangkat.' : 'Tidak tersedia untuk pembaruan baru. Riwayat tetap tersimpan.'}</p><details><summary>Riwayat perubahan</summary>${(file.changes || []).length ? '<ul>'+file.changes.map(item => `<li>${escapeHtml(item.time)} · Admin Contoh<br>${escapeHtml(item.before)} → ${escapeHtml(item.after)}<br>${escapeHtml(item.reason)}</li>`).join('')+'</ul>' : '<p class="hint">Belum ada perubahan dalam sesi preview ini.</p>'}</details><div id="dialog-feedback" role="status"></div><div class="actions"><button class="secondary" data-edit="${id}">Edit catatan</button><button class="secondary" data-action="download-info">Unduh BIN</button>${file.status === 'draft' ? `<button data-release="${id}">Rilis firmware</button>` : ''}${file.status !== 'archived' ? `<button class="secondary" data-archive="${id}">Arsipkan</button>` : ''}${file.status === 'archived' ? `<button class="secondary" data-restore="${id}">Pulihkan ke draft</button>` : ''}${file.status === 'released' && file.environment === 'staging' ? `<button class="secondary" data-promote="${id}">Promosikan ke production</button>` : ''}${file.status === 'draft' && !file.count ? `<button class="secondary" data-delete="${id}">Hapus draft</button>` : ''}</div>`);
}
function releaseFile(id) { const file = files.find(item => item.id === id); openDialog('Rilis firmware', `<p>Firmware <strong>${file.version} · ${file.environment}</strong> akan tersedia untuk dipilih pada pembaruan perangkat.</p><p class="hint">Tindakan ini tidak memulai pembaruan perangkat.</p><div class="actions"><button class="secondary" data-detail="${id}">Kembali</button><button data-confirm-release="${id}">Rilis firmware</button></div>`); }
function recordDetail(index) {
  const row = history[index]; if (!row) return; const status = labels[row.state];
  openDialog('Rincian pembaruan', `${badge(status[0],status[1] === 'progress' ? '' : status[1])}<dl><dt>Perangkat</dt><dd>${row.device}</dd><dt>Owner / outlet</dt><dd>Owner Contoh / ${row.outlet}</dd><dt>Versi</dt><dd>${row.from} → ${row.target}</dd><dt>Diminta</dt><dd>${row.time}</dd><dt>Pelaku</dt><dd>Admin Contoh</dd><dt>Unduhan</dt><dd>${status[2]}</dd>${['completed','failed'].includes(row.state) ? '<dt>Hasil diterima</dt><dd>'+row.time.replace(':00 WIB',':40 WIB')+'</dd>' : ''}</dl><div class="note">${status[3]}</div><details><summary>Detail teknis</summary><dl><dt>Status</dt><dd>${({completed:'completed',failed:'failed',downloading:'accepted',downloaded:'downloaded',timeout:'terminal_timeout'})[row.state]}</dd><dt>Kode</dt><dd>${row.state === 'failed' ? 'OTA_SHA256_MISMATCH' : row.state === 'timeout' ? 'COMMAND_TERMINAL_TIMEOUT' : '—'}</dd><dt>ID perintah</dt><dd><code>00000000-0000-4000-8000-000000000001</code></dd></dl></details>`);
}
function reviewUpdate() {
  const file = files.find(item => item.id === chosen); if (!file) { $('#target-error').textContent = 'Pilih versi tujuan terlebih dahulu.'; $('#target').focus(); return; }
  const current = scenario === 'completed' ? '1.1.0' : '1.0.0';
  const downgrade = file.id === 'older' || (current === '1.1.0' && file.id === 'current');
  openDialog('Tinjau pembaruan firmware', `<div class="review-versions"><div><small>Terakhir dilaporkan</small><strong>${current}</strong></div><span>→</span><div><small>Versi tujuan</small><strong>${file.version}</strong></div></div><dl><dt>Perangkat</dt><dd>Nitrogen Purity Outlet Contoh 01</dd><dt>Owner / outlet</dt><dd>Owner Contoh / Outlet Contoh 01</dd><dt>Koneksi / operasi</dt><dd>Online / Idle</dd><dt>Lingkungan rilis</dt><dd>${file.environment}</dd><dt>Ukuran</dt><dd>${file.size}</dd><dt>SHA-256</dt><dd><code class="hash">${escapeHtml(file.sha256 || checksum)}</code></dd></dl><p class="notice warning">Perangkat akan restart. Keberhasilan dikonfirmasi setelah perangkat menyala kembali dan mengirim hasil akhir.</p>${downgrade ? '<p class="notice warning">Versi tujuan lebih rendah dari versi terakhir yang dilaporkan.</p><label class="inline"><input type="checkbox" id="downgrade-ack">Saya mengizinkan pemasangan versi yang lebih rendah.</label>' : file.version === current ? '<p class="hint">Versi tujuan sama dengan versi terakhir yang dilaporkan.</p>' : ''}<div class="actions"><button class="secondary" data-close>Batal</button><button class="${downgrade ? 'danger' : ''}" id="confirm-update" ${downgrade ? 'disabled' : ''}>Mulai pembaruan</button></div>`);
}
document.addEventListener('click', event => {
  const button = event.target.closest('button'); if (!button || button.disabled) return;
  if (button.matches('[data-close]')) return closeDialog();
  if (button.dataset.page) { page = button.dataset.page; render(); return; }
  if (button.dataset.pick) return $('#'+button.dataset.pick+'-file').click();
  if (button.dataset.detail) return detailFile(button.dataset.detail);
  if (button.dataset.release) return releaseFile(button.dataset.release);
  if (button.dataset.record) return recordDetail(Number(button.dataset.record));
  if (button.dataset.confirmRelease) {
    files.find(file => file.id === button.dataset.confirmRelease).status = 'released';
    feedback = 'Firmware dirilis dan tersedia untuk pembaruan perangkat.'; render(); closeDialog(); return;
  }
  if (button.dataset.promote || button.dataset.restore) { reviewLibraryChange(button.dataset.promote || button.dataset.restore, button.dataset.promote ? 'promote' : 'restore'); return; }
  if (button.dataset.edit) { const file = files.find(item => item.id === button.dataset.edit); openDialog('Edit catatan rilis', `<form id="edit-notes" data-id="${file.id}"><label>Catatan rilis<textarea name="notes" required>${escapeHtml(file.notes)}</textarea></label><div class="actions"><button type="button" class="secondary" data-detail="${file.id}">Batal</button><button type="submit">Simpan catatan</button></div></form>`); return; }
  if (button.dataset.archive || button.dataset.delete) {
    const id = button.dataset.archive || button.dataset.delete, file = files.find(item => item.id === id), deleting = Boolean(button.dataset.delete), blocked = !deleting && file.id === 'next' && activeStates.includes(scenario);
    openDialog(deleting ? 'Hapus draft firmware' : 'Arsipkan firmware', `<p>${blocked ? 'Firmware ini masih terkait pembaruan yang belum memiliki hasil pasti. Selesaikan pemeriksaan pembaruan sebelum mengarsipkannya.' : deleting ? `Draft ${file.version} belum pernah digunakan. Berkas dan catatan draft akan dihapus.` : `Firmware ${file.version} tidak akan tersedia untuk pembaruan baru. Riwayat tetap tersimpan.`}</p><div class="actions"><button class="secondary" data-detail="${id}">Kembali</button>${blocked ? '' : `<button class="${deleting ? 'danger' : 'secondary'}" data-confirm-change="${id}" data-mode="${deleting ? 'delete' : 'archive'}">${deleting ? 'Hapus draft' : 'Arsipkan'}</button>`}</div>`); return;
  }
  if (button.dataset.confirmChange) { const id = button.dataset.confirmChange; if (button.dataset.mode === 'delete') files = files.filter(item => item.id !== id); else files.find(item => item.id === id).status = 'archived'; feedback = button.dataset.mode === 'delete' ? 'Draft firmware dihapus.' : 'Firmware diarsipkan. Riwayat tetap tersedia.'; render(); closeDialog(); return; }
  if (button.id === 'confirm-update') {
    processTarget = files.find(file => file.id === chosen).version;
    processFrom = scenario === 'completed' ? '1.1.0' : '1.0.0';
    closeDialog(); scenario = 'downloading';
    history.unshift({device:'Nitrogen Purity Outlet Contoh 01',outlet:'Outlet Contoh 01',from:processFrom,target:processTarget,state:'downloading',time:'03-11-2026 09:10:00 WIB'});
    page = 'device'; render(); $('#process').scrollIntoView({block:'center'}); return;
  }
  switch (button.dataset.action) {
    case 'library': page = 'library'; render(); break;
    case 'device': page = 'device'; render(); break;
    case 'open-upload': $('#upload-panel').open = true; $('#upload-panel').scrollIntoView({block:'start'}); $('[data-pick=bin]').focus(); break;
    case 'sample-files': selectedFiles = {bin:'nitropurity_1.2.0.bin',manifest:'nitropurity_1.2.0.json',version:'1.2.0'}; $('#bin-name').textContent=selectedFiles.bin; $('#manifest-name').textContent=selectedFiles.manifest; $('#manifest-version').textContent='1.2.0'; $('#upload-form [name=notes]').value='Perbaikan stabilitas koneksi dan pelaporan hasil pembaruan.'; break;
    case 'download-info': $('#dialog-feedback').innerHTML='<p class="notice">Pada aplikasi, aksi ini mengunduh BIN sesuai izin pengguna. Preview tidak menyertakan berkas firmware.</p>'; break;
  }
});
document.addEventListener('change', async event => {
  if (event.target.id === 'page') { page = event.target.value; render(); }
  if (event.target.id === 'scenario') { scenario = event.target.value; resetData(); render(); }
  if (event.target.id === 'target') { chosen = event.target.value; $('#target-info').innerHTML = targetInfo(); $('#target-error').textContent = ''; }
  if (event.target.id === 'downgrade-ack') $('#confirm-update').disabled = !event.target.checked;
  if (event.target.type === 'file') {
    const kind = event.target.id.startsWith('bin') ? 'bin' : 'manifest', file = event.target.files[0];
    selectedFiles[kind] = file?.name; $('#'+kind+'-name').textContent = file?.name || 'Belum ada berkas dipilih';
    if (kind === 'manifest') {
      delete selectedFiles.version;
      try { if (!file || file.size > 65536) throw Error(); const data = JSON.parse(await file.text()); if (typeof data.version !== 'string' || !/^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(data.version)) throw Error(); selectedFiles.version = data.version; selectedFiles.sha256 = data.sha256; $('#manifest-version').textContent = data.version; $('#upload-feedback').textContent=''; }
      catch { $('#manifest-version').textContent='Versi belum tersedia'; $('#upload-feedback').textContent='Manifest belum dapat dibaca. Pilih JSON dengan versi yang valid (maksimal 64 KiB untuk preview).'; }
    }
  }
});
document.addEventListener('submit', event => {
  event.preventDefault(); const form = event.target;
  if (form.id === 'update-form') return reviewUpdate();
  if (form.id === 'library-change') {
    const file=files.find(item=>item.id===form.dataset.id), mode=form.dataset.mode, reason=form.elements.reason.value.trim();
    if (!reason) return;
    if (mode==='promote' && files.some(item=>item.id!==file.id && item.version===file.version && item.environment==='production' && (item.sha256||checksum)===(file.sha256||checksum))) { $('#change-error').textContent='BIN yang sama sudah mempunyai record production. Gunakan record tersebut; histori tidak digabungkan.'; return; }
    const before=mode==='promote'?file.environment:file.status;
    if(mode==='promote')file.environment='production';else file.status='draft';
    (file.changes ||= []).unshift({before,after:mode==='promote'?file.environment:file.status,reason,time:new Date().toLocaleString('id-ID')});
    feedback=mode==='promote'?'Firmware dipromosikan ke production.':'Firmware dipulihkan ke draft.';
    closeDialog();render();return;
  }
  if (form.id === 'edit-notes') { if (!form.elements.notes.value.trim()) return; files.find(file => file.id === form.dataset.id).notes=form.elements.notes.value.trim(); detailFile(form.dataset.id); render(); return; }
  if (form.id === 'history-filters') return filterHistory(form);
  if (form.id === 'upload-form') {
    const output = $('#upload-feedback'), notes = form.elements.notes.value.trim();
    if (!selectedFiles.bin || !selectedFiles.manifest || !selectedFiles.version || !notes) { output.textContent='Pilih BIN, manifest yang valid, dan isi catatan rilis.'; output.classList.add('error'); return; }
    if (files.some(file => file.version === selectedFiles.version && file.environment === form.elements.environment.value && (file.sha256 || checksum) === (selectedFiles.sha256 || checksum))) { output.textContent='BIN dengan versi, lingkungan, dan checksum yang sama sudah ada dalam pustaka.'; output.classList.add('error'); return; }
    files.unshift({id:'uploaded-'+files.length,sha256:selectedFiles.sha256||checksum,version:selectedFiles.version,environment:form.elements.environment.value,status:'draft',size:'1.650 KiB',count:0,notes});
    feedback='Firmware berhasil divalidasi dan disimpan sebagai draft. (Simulasi tampilan; validasi BIN sebenarnya dilakukan server.)'; selectedFiles={}; render(); $('#library').scrollIntoView({block:'center'});
  }
});
function filterHistory(form) { const query = (form.elements.query?.value || '').trim().toLowerCase(), state = form.elements.state.value; let count = 0; document.querySelectorAll('[data-history-row]').forEach(row => { row.hidden = !row.dataset.query.includes(query) || Boolean(state && row.dataset.state !== state); if (!row.hidden) count++; }); $('#no-results').hidden = count !== 0; $('#history-count').textContent=count+' pembaruan'; }
document.addEventListener('reset', event => { if (event.target.id === 'history-filters') setTimeout(() => filterHistory(event.target), 0); });
$('#theme').addEventListener('click', () => { const dark = document.documentElement.dataset.theme === 'dark'; document.documentElement.dataset.theme=dark ? 'light' : 'dark'; $('#theme').textContent=dark ? 'Tema gelap' : 'Tema terang'; });
$('#dialog').addEventListener('cancel', event => { event.preventDefault(); closeDialog(); });
$('#dialog').addEventListener('click', event => { if (event.target === $('#dialog')) { const box = $('#dialog').getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) closeDialog(); } });
resetData(); render();

document.addEventListener('pointerover', event => { const tip=event.target.closest('[data-hover-help]'); if(tip && event.pointerType==='mouse')tip.open=true; });
document.addEventListener('pointerout', event => { const tip=event.target.closest('[data-hover-help]'); if(tip && event.pointerType==='mouse' && !tip.contains(event.relatedTarget))tip.open=false; });
document.addEventListener('toggle', event => {
  const tip=event.target;
  if(!tip.matches?.('.help-tip[open]'))return;
  const content=tip.querySelector('.help-tip-content');content.removeAttribute('style');
  if(innerWidth<=600)return;
  const anchor=tip.querySelector('summary').getBoundingClientRect(), box=content.getBoundingClientRect();
  content.style.left=Math.max(12,Math.min(anchor.left,innerWidth-box.width-12))+'px';
  content.style.right='auto';
  content.style.top=(anchor.bottom+box.height+18>innerHeight?Math.max(12,anchor.top-box.height-8):anchor.bottom+8)+'px';
},true);
document.addEventListener('keydown',event=>{if(event.key==='Escape')document.querySelectorAll('.help-tip[open]').forEach(tip=>tip.open=false);});
