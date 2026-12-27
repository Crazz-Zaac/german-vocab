import { isDue } from './srs';
import { headword, type Word } from './words';

export interface Choice { query: string; type: string; status: string; added: string; sort: string }
export const ALL: Omit<Choice, 'sort'> = { query: '', type: 'all', status: 'all', added: 'all' };

export const TYPES: [string, string][] = [['all', 'All types'], ['noun', 'Nomen (all)'], ['der', 'Nomen: der'], ['die', 'Nomen: die'], ['das', 'Nomen: das'], ['verb', 'Verben'], ['adjective', 'Adjektive'], ['other', 'Other']];
export const STATUSES: [string, string][] = [['all', 'All status'], ['due', 'Needs practice'], ['learned', 'Learned'], ['unchecked', 'Unchecked']];
export const ADDED: [string, string][] = [['all', 'Any date'], ['0', 'Added today'], ['6', 'Last 7 days'], ['29', 'Last 30 days']];
export const SORTS: [string, string][] = [['newest', 'Newest first'], ['oldest', 'Oldest first'], ['az', 'German A–Z'], ['za', 'German Z–A'], ['due', 'Needs practice first'], ['type', 'By type']];

const low = (s: string) => s.normalize('NFC').toLocaleLowerCase('de');
const alphabet = new Intl.Collator('de', { sensitivity: 'base', numeric: true });
const TYPE_ORDER = ['noun', 'verb', 'adjective', 'other'];

/** How many filters are on, not counting search or sorting. */
export const activeFilters = (c: Choice): number => [c.type, c.status, c.added].filter((v) => v !== 'all').length;

export function arrange(words: Word[], c: Choice, now = new Date()): Word[] {
  const q = low(c.query).trim();
  const since = new Date(now);
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - Number(c.added));
  const kept = words.map((w, i) => ({ w, i, at: Date.parse(w.added) || 0 })).filter(({ w, at }) =>
    (c.type === 'all' || w.type === c.type || w.article === c.type) &&
    (c.status === 'all' || (c.status === 'unchecked' ? !w.checked : (c.status === 'due') === isDue(w, now))) &&
    (c.added === 'all' || at >= since.getTime()) &&
    (!q || [headword(w), w.de, w.en, w.ne].some((s) => low(s).includes(q))));
  type Row = (typeof kept)[number];
  const newest = (a: Row, b: Row) => b.at - a.at || b.i - a.i;
  const az = (a: Row, b: Row) => alphabet.compare(a.w.german, b.w.german) || newest(a, b);
  const orders: Record<string, (a: Row, b: Row) => number> = {
    oldest: (a, b) => -newest(a, b), az, za: (a, b) => -az(a, b),
    due: (a, b) => Number(isDue(b.w, now)) - Number(isDue(a.w, now)) || a.w.due.localeCompare(b.w.due) || newest(a, b),
    type: (a, b) => TYPE_ORDER.indexOf(a.w.type) - TYPE_ORDER.indexOf(b.w.type) || az(a, b),
  };
  return kept.sort(orders[c.sort] ?? newest).map(({ w }) => w);
}
