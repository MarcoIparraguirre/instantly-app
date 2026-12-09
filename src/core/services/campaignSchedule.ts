export function isWithinCampaignSchedule(schedule?: {
  days: number[];
  timing: { from: string; to: string };
  timezone: string;
}, now = new Date()): boolean {
  if (!schedule) return true;
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!time.test(schedule.timing?.from || '') || !time.test(schedule.timing?.to || '')) return false;
  try {
    const tz = schedule.timezone || 'America/Buenos_Aires';
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour12: false,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
    const parts = formatter.formatToParts(now);
    const weekdayStr = parts.find(p => p.type === 'weekday')?.value || 'Mon';
    const hourStr = parts.find(p => p.type === 'hour')?.value || '00';
    const minuteStr = parts.find(p => p.type === 'minute')?.value || '00';

    const dayMap: Record<string, number> = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6
    };
    const currentDay = dayMap[weekdayStr] ?? now.getDay();
    if (Array.isArray(schedule.days) && schedule.days.length > 0 && !schedule.days.includes(currentDay)) {
      return false;
    }

    const currentMinutes = (parseInt(hourStr, 10) % 24) * 60 + parseInt(minuteStr, 10);
    const [fromH, fromM] = schedule.timing.from.split(':').map(n => parseInt(n, 10) || 0);
    const [toH, toM] = schedule.timing.to.split(':').map(n => parseInt(n, 10) || 0);
    const fromMinutes = fromH * 60 + fromM;
    const toMinutes = toH * 60 + toM;

    if (fromMinutes <= toMinutes) {
      return currentMinutes >= fromMinutes && currentMinutes <= toMinutes;
    } else {
      // Window crosses midnight (e.g. 22:00 to 04:00)
      return currentMinutes >= fromMinutes || currentMinutes <= toMinutes;
    }
  } catch {
    return false;
  }
}
