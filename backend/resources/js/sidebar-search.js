const normalize = value => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const aliases = {
    '/': 'dashboard overview summary fleet device devices mesin alat ringkasan perangkat',
    '/measurements': 'history measurement measurements pengukuran hasil nitrogen purity',
    '/schedules': 'schedule scheduling cron jadwal penjadwalan',
    '/monitoring': 'alarm monitoring health audit pemantauan kesehatan gangguan',
    '/audit/commands': 'audit command alarm error frame log trace lacak perintah bukti id payload',
    '/organizations': 'owner outlet organization perusahaan cabang lokasi',
    '/firmware': 'firmware ota pembaruan update',
    '/access': 'user users role roles permission access pengguna peran akses akun',
    live: 'monitoring live sensor stream streaming pantau pemantauan pembacaan',
    measurement: 'measurement measure pengukuran ukur',
    history: 'history command log riwayat aktivitas perintah',
    config: 'configuration config konfigurasi pengaturan setting settings',
    wifi: 'wifi wi fi network jaringan', calibration: 'calibration kalibrasi',
    safety: 'safety fault alarm keselamatan gangguan', ota: 'firmware ota update pembaruan',
};
function distance(a, b) {
    let row = Array.from({length: b.length + 1}, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const next = [i];
        for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        row = next;
    }
    return row[b.length];
}
export function menuScore(query, label, key) {
    const q = normalize(query);
    if (!q) return 1;
    const name = normalize(label);
    if (name === q) return 100;
    if (name.includes(q)) return 90;
    const words = normalize(`${label} ${aliases[key] ?? ''}`).split(' ');
    let score = 80;
    for (const token of q.split(' ')) {
        if (words.some(word => word.startsWith(token))) continue;
        if (token.length < 3 || !words.some(word => distance(token, word) <= (token.length >= 6 ? 2 : 1))) return 0;
        score = 50;
    }
    return score;
}

export function setupSidebarSearch() {
    const root = document.querySelector('[data-sidebar-search]');
    if (!root) return;
    root.hidden = false;
    const input = root.querySelector('input');
    const results = root.querySelector('#sidebar-search-results');
    const status = root.querySelector('[role=status]');
    // Read only rendered links: hidden/unauthorized modules never enter recommendations.
    const menus = [...document.querySelectorAll('.sidebar nav a')].map(link => {
        const url = new URL(link.href);
        return {label: link.textContent.trim(), url: link.href, key: url.searchParams.get('section') ?? url.pathname};
    });
    let timer, pending, version = 0;
    function close() {
        clearTimeout(timer); pending?.abort(); version++;
        results.hidden = true; status.textContent = '';
    }
    function render(local, remote = []) {
        const commands = remote.filter(item => item.kind === 'command');
        const alarms = remote.filter(item => item.kind === 'alarm');
        const devices = remote.filter(item => !['command', 'alarm'].includes(item.kind));
        results.replaceChildren();
        for (const [heading, items] of [['Menu', local], ['Perintah', commands], ['Alarm', alarms], ['Perangkat', devices]]) {
            if (!items.length) continue;
            const title = document.createElement('p'); title.textContent = heading; results.append(title);
            for (const item of items) {
                const link = document.createElement('a'); link.href = item.url;
                link.textContent = item.label;
                if (item.detail) { const detail = document.createElement('small'); detail.textContent = item.detail; link.append(detail); }
                results.append(link);
            }
        }
        results.hidden = false;
        status.textContent = local.length || remote.length ? `${local.length + remote.length} hasil. Gunakan tombol panah atau Tab untuk memilih.` : 'Tidak ada hasil. Coba nama lain, hardware ID, atau ID perintah/alarm.';
    }
    function search() {
        clearTimeout(timer); pending?.abort();
        const ticket = ++version;
        const q = input.value.trim();
        const local = menus.map(item => ({...item, score: menuScore(q, item.label, item.key)}))
            .filter(item => item.score).sort((a, b) => b.score - a.score).slice(0, 5);
        render(local);
        if (q.length < 2) { status.textContent = 'Ketik minimal 2 karakter untuk mencari perangkat.'; return; }
        status.textContent = 'Mencari perangkat…';
        timer = setTimeout(async () => {
            pending = new AbortController();
            try {
                const url = new URL(root.dataset.endpoint, location.origin); url.searchParams.set('q', q);
                const response = await fetch(url, {signal: pending.signal, headers: {'Accept': 'application/json'}, cache: 'no-store'});
                if (!response.ok) throw new Error('Search unavailable');
                const body = await response.json();
                if (ticket === version) render(local, body.data);
            } catch (error) {
                if (error.name !== 'AbortError' && ticket === version) status.textContent = 'Pencarian perangkat belum tersedia. Hasil menu tetap dapat digunakan.';
            }
        }, 300);
    }
    input.addEventListener('input', search);
    input.addEventListener('focus', () => { input.placeholder = 'Nama, hardware ID, ID perintah/alarm...'; search(); });
    input.addEventListener('blur', () => { input.placeholder = 'Cari'; });
    root.addEventListener('keydown', event => {
        if (event.key === 'Escape') { input.focus(); close(); event.stopPropagation(); }
        const links = [...results.querySelectorAll('a')];
        if (!results.hidden && ['ArrowDown', 'ArrowUp'].includes(event.key) && links.length) {
            event.preventDefault();
            const index = links.indexOf(document.activeElement);
            links[(index + (event.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length].focus();
        }
        if (event.key === 'Enter' && event.target === input && !results.hidden && links.length) { event.preventDefault(); links[0].click(); }
    });
    document.addEventListener('click', event => { if (!root.contains(event.target)) close(); });
    root.addEventListener('focusout', () => { setTimeout(() => { if (!root.contains(document.activeElement)) close(); }, 0); });
}
