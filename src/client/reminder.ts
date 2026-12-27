export type Frequency = 'daily' | 'weekdays' | 'weekly';
export const DEFAULT_NOTE = 'Time to review German words!';

const RULES: Record<Frequency, string> = {
  daily: 'RRULE:FREQ=DAILY', weekdays: 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', weekly: 'RRULE:FREQ=WEEKLY',
};
const pad = (n: number) => String(n).padStart(2, '0');
const stamp = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;

/** Next local occurrence of "HH:MM" that fits the frequency, lasting ten minutes. */
function nextSlot(time: string, now: Date, freq: Frequency) {
  const [h, m] = time.split(':').map(Number);
  const start = new Date(now);
  start.setHours(h, m, 0, 0);
  if (start <= now) start.setDate(start.getDate() + 1);
  while (freq === 'weekdays' && (start.getDay() === 0 || start.getDay() === 6)) start.setDate(start.getDate() + 1);
  return { start, end: new Date(start.getTime() + 600_000) };
}

export function calendarUrl(time: string, appUrl: string, tz: string, now = new Date(), freq: Frequency = 'daily', note = DEFAULT_NOTE): string {
  const { start, end } = nextSlot(time, now, freq);
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: 'TEMPLATE', text: note, details: appUrl, dates: `${stamp(start)}/${stamp(end)}`, ctz: tz, recur: RULES[freq],
  })}`;
}

export function icsFile(time: string, appUrl: string, now = new Date(), freq: Frequency = 'daily', note = DEFAULT_NOTE): string {
  const { start, end } = nextSlot(time, now, freq);
  const safe = note.replace(/\s+/g, ' ').replace(/[\\;,]/g, '\\$&');
  // Times without a zone are "floating": they follow the phone's own clock.
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//WortWelt//EN', 'BEGIN:VEVENT',
    `UID:${crypto.randomUUID()}@wortwelt`, `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, '')}`,
    `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`, RULES[freq],
    `SUMMARY:${safe}`, `DESCRIPTION:${appUrl}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${safe}`, 'TRIGGER:PT0M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}
