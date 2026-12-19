const localNames = {'Asia/Jakarta': 'WIB', 'Asia/Pontianak': 'WIB', 'Asia/Makassar': 'WITA', 'Asia/Ujung_Pandang': 'WITA', 'Asia/Jayapura': 'WIT'};

export function formatDashboardTime(instant, timezone, milliseconds = false) {
    const date = new Date(instant);
    if (!Number.isFinite(date.getTime())) return null;
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
        timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
        timeZoneName: 'longOffset',
    }).formatToParts(date).map(part => [part.type, part.value]));
    const zone = localNames[timezone] ?? `${timezone} (${parts.timeZoneName.replace('GMT', 'UTC')})`;
    const fraction = milliseconds ? `.${String(date.getUTCMilliseconds()).padStart(3, '0')}` : '';
    return `${parts.day}-${parts.month}-${parts.year} ${parts.hour}:${parts.minute}:${parts.second}${fraction} ${zone}`;
}

export function localizeDashboardTimes(root = document) {
    // Resolve again on projection refresh/focus so OS timezone changes are reflected.
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    for (const element of root.querySelectorAll('[data-dashboard-time]')) {
        try {
            const text = formatDashboardTime(element.dateTime, timezone, element.dataset.milliseconds === 'true');
            if (text) element.textContent = text;
        } catch { /* Preserve the explicit server fallback if Intl cannot resolve this zone. */ }
    }
    for (const element of root.querySelectorAll('[data-dashboard-zone]')) {
        element.textContent = localNames[timezone] ?? timezone;
    }
}
