export type WordType = 'noun' | 'verb' | 'adjective' | 'other';

export interface Details {
  type: WordType;
  article: '' | 'der' | 'die' | 'das';
  plural: string;
  present: string;
  preterite: string;
  participle: string;
  auxiliary: string;
  en: string;
  ne: string;
  example: string;
}

export interface Word extends Details {
  id: string;
  german: string;
  de: string;
  checked: boolean;
  added: string;
  due: string;
  interval: number;
}

export interface Pair { german: string; de: string; en: string }
export type EnrichedDetails = Details & { i: number; german: string; de: string };

export const PRONOUNS = ['ich', 'du', 'er/sie/es', 'wir', 'ihr', 'sie/Sie'];

export const text = (v: unknown, max = 400): string =>
  typeof v === 'string' || typeof v === 'number' ? String(v).normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, max) : '';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Every complete {...} object inside an "items" array, even when the reply was cut off. */
export function parseAiJson(reply: unknown): Record<string, unknown>[] {
  if (isObject(reply)) return Array.isArray(reply.items) ? reply.items.filter(isObject) : [];
  if (Array.isArray(reply)) return reply.filter(isObject);
  if (typeof reply !== 'string') return [];
  const start = reply.indexOf('[');
  if (start < 0) return [];
  const found: Record<string, unknown>[] = [];
  let depth = 0, from = -1, inString = false;
  for (let i = start; i < reply.length; i++) {
    const c = reply[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') { if (depth++ === 0) from = i; }
    else if (c === '}' && depth > 0 && --depth === 0) {
      try {
        const o: unknown = JSON.parse(reply.slice(from, i + 1));
        if (isObject(o)) found.push(o);
      } catch { /* one malformed row must not lose the others */ }
    }
  }
  return found;
}

export function splitArticle(german: string): { article: Details['article']; word: string } {
  const m = /^(der|die|das)\s+(.+)$/i.exec(german.trim());
  return m ? { article: m[1].toLowerCase() as Details['article'], word: m[2] } : { article: '', word: german.trim() };
}

export const wordKey = (german: string): string =>
  splitArticle(german).word.normalize('NFC').toLocaleLowerCase('de');

export function cleanPairs(rows: Record<string, unknown>[]): Pair[] {
  const seen = new Set<string>();
  const out: Pair[] = [];
  for (const r of rows) {
    const german = text(r.german, 120);
    const key = wordKey(german);
    if (!german || seen.has(key)) continue;
    seen.add(key);
    out.push({ german, de: text(r.de), en: text(r.en) });
  }
  return out;
}

export function cleanDetails(rows: Record<string, unknown>[]): EnrichedDetails[] {
  return rows.flatMap((r) => {
    const i = Number(r.i);
    if (!Number.isInteger(i) || i < 0) return [];
    const rawType = text(r.type).toLowerCase();
    const type: WordType = rawType === 'noun' || rawType === 'verb' || rawType === 'adjective' ? rawType : 'other';
    const art = text(r.article).toLowerCase();
    const noun = type === 'noun', verb = type === 'verb';
    const present = Array.isArray(r.present) ? r.present.map((p) => text(p, 60)).filter(Boolean).join(', ') : text(r.present);
    const aux = text(r.auxiliary).toLowerCase();
    return [{
      i, type,
      german: text(r.german, 120),
      article: noun && (art === 'der' || art === 'die' || art === 'das') ? art : '',
      plural: noun ? text(r.plural, 120) : '',
      present: verb ? present : '',
      preterite: verb ? text(r.preterite, 120) : '',
      participle: verb ? text(r.participle, 120) : '',
      auxiliary: verb && /haben|sein/.test(aux) ? aux : '',
      de: text(r.de), en: text(r.en), ne: text(r.ne), example: text(r.example),
    } satisfies EnrichedDetails];
  });
}

export const headword = (w: Pick<Word, 'article' | 'german'>): string => (w.article ? `${w.article} ${w.german}` : w.german);

export function newWord(part: Partial<Word> & { german: string }, now = new Date()): Word {
  const { article, word } = splitArticle(part.german);
  return {
    id: crypto.randomUUID(), type: article ? 'noun' : 'other', plural: '', present: '', preterite: '',
    participle: '', auxiliary: '', de: '', en: '', ne: '', example: '', checked: false,
    added: now.toISOString(), due: now.toISOString(), interval: 0,
    ...part, german: word, article: article || part.article || '',
  };
}
