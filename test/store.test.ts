import { describe, expect, it } from 'vitest';
import { newWord } from '../src/shared/words';
import { DriveStore, fromRow, SignInExpired, toRow } from '../src/client/store';

/** A small stand-in for the Drive and Sheets APIs. */
function fakeGoogle() {
  const g = { files: 0, tab: false, rows: [] as string[][], expired: false, raw: true };
  const http = (async (input: string, init: RequestInit = {}) => {
    if (g.expired) return new Response('{}', { status: 401 });
    const url = decodeURIComponent(input), body = init.body ? JSON.parse(init.body as string) : null;
    if (init.method !== 'GET' && url.includes('/values/') && !url.includes('valueInputOption=RAW')) g.raw = false;
    if (url.includes('/drive/v3/files')) {
      if (init.method === 'POST') { g.files++; return Response.json({ id: 'F' }); }
      return Response.json({ files: g.files ? [{ id: 'F' }] : [] });
    }
    if (url.includes('fields=sheets')) return Response.json({ sheets: g.tab ? [{ properties: { title: 'Words', sheetId: 7 } }] : [] });
    if (url.includes('/values:batchUpdate')) { for (const d of body.data) g.rows[+/A(\d+)$/.exec(d.range)![1] - 1][0] = d.values[0][0]; return Response.json({}); }
    if (url.includes(':batchUpdate')) {
      const r = body.requests[0];
      if (r.addSheet) g.tab = true; else g.rows.splice(r.deleteDimension.range.startIndex, 1);
      return Response.json({});
    }
    if (url.includes(':append')) { g.rows.push(...body.values); return Response.json({}); }
    if (init.method === 'PUT') { g.rows[+/!A(\d+)/.exec(url)![1] - 1] = [...body.values[0]]; return Response.json({}); }
    return Response.json({ values: url.endsWith('A:A') ? g.rows.map((r) => [r[0]]) : g.rows });
  }) as unknown as typeof fetch;
  return { g, store: new DriveStore(() => 't', http) };
}

describe('DriveStore', () => {
  it('creates the sheet once and round-trips a word', async () => {
    const { g, store } = fakeGoogle();
    expect(await store.load()).toEqual([]);
    const w = newWord({ german: 'die Prüfung', ne: 'परीक्षा', checked: true });
    await store.add([w]);
    expect(await store.load()).toEqual([w]);
    expect(g.files).toBe(1);
  });
  it('writes formula-like text raw', async () => {
    const { g, store } = fakeGoogle();
    await store.load(); await store.add([newWord({ german: '=1+1' })]);
    expect(g.raw).toBe(true);
    expect((await store.load())[0].german).toBe('=1+1');
  });
  it('finds the right row after the user sorts the sheet', async () => {
    const { g, store } = fakeGoogle();
    const [a, b, c] = ['a', 'b', 'c'].map((german) => newWord({ german }));
    await store.load(); await store.add([a, b, c]);
    g.rows = [g.rows[0], g.rows[3], g.rows[1], g.rows[2]];
    await store.update({ ...a, en: 'edited' }); await store.remove(b.id);
    expect((await store.load()).map((w) => w.german + w.en)).toEqual(['c', 'aedited']);
  });
  it('gives hand-typed rows an id and skips blank rows', async () => {
    const { g, store } = fakeGoogle();
    await store.load(); g.rows.push([], ['', 'noun', 'das', 'Haus']);
    const [w] = await store.load();
    expect(w).toMatchObject({ german: 'Haus', article: 'das', interval: 0 });
    expect(g.rows[2][0]).toBe(w.id);
  });
  it('refuses to write when columns were rearranged', async () => {
    const { g, store } = fakeGoogle();
    await store.load(); g.rows[0] = [...g.rows[0]].reverse();
    await expect(store.load()).rejects.toThrow(/columns/);
  });
  it('upgrades a sheet from the first version', async () => {
    const { g, store } = fakeGoogle();
    await store.load(); g.rows[0].pop(); g.rows.push(['1', 'noun', 'das', 'Haus']);
    expect((await store.load())[0]).toMatchObject({ german: 'Haus', example: '' });
    expect(g.rows[0].at(-1)).toBe('example');
  });
  it('reports expired access distinctly', async () => {
    const { g, store } = fakeGoogle();
    await store.load(); g.expired = true;
    await expect(store.add([newWord({ german: 'x' })])).rejects.toBeInstanceOf(SignInExpired);
  });
  it('row mapping is lossless', () => { const w = newWord({ german: 'gehen', type: 'verb' }); expect(fromRow(toRow(w))).toEqual(w); });
});
