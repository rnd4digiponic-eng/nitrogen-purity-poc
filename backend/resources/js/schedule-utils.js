export function scheduleRule({frequency, time, weekday}) {
    if (!['daily', 'weekly'].includes(frequency) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time ?? '')) throw new Error('Pilih pengulangan dan waktu yang valid.');
    if (frequency === 'weekly' && !/^[0-6]$/.test(String(weekday))) throw new Error('Pilih hari pengukuran.');
    const [hour, minute] = time.split(':').map(Number);
    return `${minute} ${hour} * * ${frequency === 'weekly' ? weekday : '*'}`;
}
