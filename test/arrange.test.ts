import { describe, expect, it } from 'vitest';
import { activeFilters, ALL, arrange, type Choice } from '../src/shared/arrange';
import { review } from '../src/shared/srs';
import { newWord } from '../src/shared/words';

const now = new Date(2026, 11, 27, 15);
const on = (day: number, h = 10) => new Date(2026, 11, day, h);
const words = [
  newWord({ german: 'der Zug' }, on(1)),
  newWord({ german: 'öffnen', type: 'verb', checked: true }, on(21, 0)),
  review(newWord({ german: 'die Oma', en: 'grandma' }, on(26)), 'got', now),
  newWord({ german: 'das Obst' }, on(27, 0)),
];
const list = (c: Partial<Choice>) => arrange(words, { ...ALL, sort: 'newest', ...c }, now).map((w) => w.german);

describe('sorting', () => {
  it('newest and oldest', () => { expect(list({})).toEqual(['Obst', 'Oma', 'öffnen', 'Zug']); expect(list({ sort: 'oldest' })).toEqual(['Zug', 'öffnen', 'Oma', 'Obst']); });
  it('puts ö with o, as German dictionaries do', () => expect(list({ sort: 'az' })).toEqual(['Obst', 'öffnen', 'Oma', 'Zug']));
  it('Z to A', () => expect(list({ sort: 'za' })[0]).toBe('Zug'));
  it('learned words come last', () => expect(list({ sort: 'due' }).at(-1)).toBe('Oma'));
  it('groups by type', () => expect(list({ sort: 'type' }).at(-1)).toBe('öffnen'));
  it('falls back to newest for an unknown choice', () => expect(list({ sort: 'x' })[0]).toBe('Obst'));
  it('leaves the original list alone', () => { list({ sort: 'az' }); expect(words[0].german).toBe('Zug'); });
});
describe('filters', () => {
  it('by article', () => expect(list({ type: 'die' })).toEqual(['Oma']));
  it('by all nouns', () => expect(list({ type: 'noun' })).toHaveLength(3));
  it('by date, including the first minute of the day', () => { expect(list({ added: '0' })).toEqual(['Obst']); expect(list({ added: '6' })).toEqual(['Obst', 'Oma', 'öffnen']); });
  it('combined with search', () => { expect(list({ status: 'learned', query: 'GRAND' })).toEqual(['Oma']); expect(list({ status: 'due', query: 'grand' })).toEqual([]); });
  it('counts active filters', () => expect(activeFilters({ ...ALL, type: 'der', added: '0', sort: 'az' })).toBe(2));
});
