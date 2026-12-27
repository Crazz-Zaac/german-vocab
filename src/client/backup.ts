import type { Word } from '../shared/words';

const COLS: [keyof Word, string][] = [['type', 'Type'], ['article', 'Artikel'], ['german', 'German'], ['plural', 'Plural'],
  ['de', 'Deutsch meaning'], ['en', 'English'], ['ne', 'Nepali'], ['present', 'Present'], ['preterite', 'Präteritum'],
  ['participle', 'Partizip II'], ['auxiliary', 'Perfekt with'], ['example', 'Example']];

const cell = (s: string) => `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;

/** Starts with a byte-order mark so Excel shows umlauts and Devanagari correctly. */
export const toCsv = (words: Word[]): string =>
  '\uFEFF' + [COLS.map(([, t]) => cell(t)), ...words.map((w) => COLS.map(([k]) => cell(String(w[k]))))].map((r) => r.join(',')).join('\r\n');
