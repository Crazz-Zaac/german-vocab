import { describe, expect, it } from 'vitest';
import { cleanDetails, cleanPairs, headword, newWord, parseAiJson, wordKey } from '../src/shared/words';
import { isDue, review } from '../src/shared/srs';
import { readReturn } from '../src/client/google';
import { toCsv } from '../src/client/backup';
import { calendarUrl, icsFile } from '../src/client/reminder';

describe('AI replies', () => {
  it('reads fenced JSON', () => expect(parseAiJson('```json\n{"items":[{"german":"Haus"}]}\n```')).toEqual([{ german: 'Haus' }]));
  it('keeps complete rows of a cut-off reply', () =>
    expect(parseAiJson('{"items":[{"german":"a","de":"mit } und \\" drin"},{"german":"b"')).toEqual([{ german: 'a', de: 'mit } und " drin' }]));
  it('survives nonsense', () => { for (const x of ['', 'sorry', null, 5, '[}{']) expect(parseAiJson(x)).toEqual([]); });
  it('drops empty and repeated words', () =>
    expect(cleanPairs([{ german: 'die Prüfung' }, { german: 'Prüfung' }, { german: ' ' }, { german: null }]).map((p) => p.german)).toEqual(['die Prüfung']));
  it('fixes types and ignores fields that do not belong', () => {
    const [n, v] = cleanDetails([
      { i: 0, type: 'Noun', article: 'DIE', plural: 'Prüfungen', participle: 'x' },
      { i: '1', type: 'verb', article: 'der', present: ['lerne', 'lernst'], auxiliary: 'haben' },
      { type: 'noun' },
    ]);
    expect(n).toMatchObject({ type: 'noun', article: 'die', participle: '' });
    expect(v).toMatchObject({ i: 1, article: '', present: 'lerne, lernst', auxiliary: 'haben' });
  });
  it('treats composed and decomposed umlauts as one word', () => expect(wordKey('Pru\u0308fung')).toBe(wordKey('die Prüfung')));
  it('splits the article off', () => expect(headword(newWord({ german: 'die Prüfung' }))).toBe('die Prüfung'));
});

describe('coming back from Google', () => {
  const scope = 'email openid https://www.googleapis.com/auth/drive.file';
  const hash = (o: object) => '#' + new URLSearchParams({ state: 's', access_token: 't', scope, ...o });
  it('accepts our own sign-in', () => expect(readReturn(hash({}), 's')).toEqual({ token: 't' }));
  it('ignores an ordinary visit', () => expect(readReturn('#top', null)).toBeNull());
  it.each([['someone else started it', {}, 'other'], ['nothing was started', {}, null], ['cancelled', { error: 'access_denied' }, 's'], ['Drive not ticked', { scope: 'email openid' }, 's']])(
    'refuses when %s', (_n, o, expected) => expect(readReturn(hash(o), expected)).toHaveProperty('error'));
});

describe('backup file', () => {
  it('quotes text and defuses formulas', () => {
    const csv = toCsv([newWord({ german: '=1+1', de: 'er sagt "ja", oder?' })]);
    expect(csv).toContain(`"'=1+1"`);
    expect(csv).toContain('"er sagt ""ja"", oder?"');
  });
});

describe('review', () => {
  const now = new Date(2026, 11, 27, 22, 0);
  it('climbs 1, 3, 7 and stays at 120', () => {
    let w = newWord({ german: 'x' }, now);
    const seen = Array.from({ length: 9 }, () => (w = review(w, 'got', now)).interval);
    expect(seen).toEqual([1, 3, 7, 14, 30, 60, 120, 120, 120]);
  });
  it('is due next morning, not next evening', () => {
    const w = review(newWord({ german: 'x' }, now), 'got', now);
    expect(isDue(w, now)).toBe(false);
    expect(isDue(w, new Date(2026, 11, 28, 7))).toBe(true);
  });
  it('again resets', () => expect(review({ ...newWord({ german: 'x' }), interval: 30 }, 'again', now)).toMatchObject({ interval: 0 }));
});

describe('reminder', () => {
  const now = new Date(2026, 11, 31, 20, 0);
  it('starts tomorrow when the time has passed, and repeats daily', () => {
    const q = new URL(calendarUrl('19:30', 'https://a.b', 'Europe/Berlin', now)).searchParams;
    expect(q.get('dates')).toBe('20270101T193000/20270101T194000');
    expect(q.get('recur')).toBe('RRULE:FREQ=DAILY');
  });
  it('weekdays never start on a weekend', () => {
    const q = new URL(calendarUrl('09:00', 'https://a.b', 'Europe/Berlin', new Date(2027, 0, 1, 12), 'weekdays', 'Lernen!')).searchParams;
    expect(q.get('dates')).toMatch(/^20270104T090000/);
    expect(q.get('recur')).toContain('BYDAY=MO,TU,WE,TH,FR');
    expect(q.get('text')).toBe('Lernen!');
  });
  it('escapes a custom note in the calendar file', () =>
    expect(icsFile('21:00', 'https://a.b', now, 'daily', 'a, b; c\nEND:VEVENT')).toContain('SUMMARY:a\\, b\\; c END:VEVENT\r\n'));
  it('writes an alarm', () => expect(icsFile('21:00', 'https://a.b', now)).toMatch(/DTSTART:20261231T210000[\s\S]*FREQ=DAILY[\s\S]*VALARM/));
});
