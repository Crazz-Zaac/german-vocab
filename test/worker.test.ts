import { describe, expect, it, vi } from 'vitest';
import { DAILY, handle, Quota, serve, type Env } from '../worker/index';

const google = (info: object | null) => (async () => (info ? Response.json(info) : new Response('{}', { status: 400 }))) as unknown as typeof fetch;
const ME = { aud: 'cid', email: 'Me@x.de', email_verified: 'true', sub: '1' };
const STRANGER = { ...ME, email: 'new@y.de', sub: '2' };
function quota() {
  const all = new Map<string, Quota>();
  return { idFromName: (n: string) => n, get: (n: string) => {
    const m = new Map<string, unknown>();
    if (!all.has(n)) all.set(n, new Quota({ storage: { get: async (k) => m.get(k) as any, put: async (k, v) => void m.set(k, v), setAlarm: async () => {}, deleteAll: async () => m.clear() } }));
    return all.get(n)!;
  } };
}
const JPEG = 'data:image/jpeg;base64,AAAA';
const env = (over: Partial<Env> = {}, reply: unknown = { choices: [{ message: { content: '{"items":[{"german":"das Haus","de":"Gebäude"}]}' } }] }) =>
  ({ GOOGLE_CLIENT_ID: 'cid', ALLOWED_EMAILS: 'me@x.de', AI_MODEL: 'm', QUOTA: quota(), ALLOWED_ORIGINS: 'https://rabinbk.com.np', AI: { run: vi.fn(async () => reply) }, ...over }) as Env;
const post = (path: string, body: string, auth = true) =>
  new Request(`https://a.b${path}`, { method: 'POST', body, headers: auth ? { authorization: 'Bearer t' } : {} });

describe('worker', () => {
  it('reads a photo', async () => {
    const r = await handle(post('/api/extract', JPEG), env(), google(ME));
    expect(await r.json()).toEqual({ items: [{ german: 'das Haus', de: 'Gebäude', en: '' }] });
  });
  it.each([
    ['no sign-in', false, ME, {}, 401], ['bad token', true, null, {}, 401], ['token for another app', true, { ...ME, aud: 'z' }, {}, 401],
    ['email not listed', true, { ...ME, email: 'a@x.de' }, {}, 403], ['unverified email', true, { ...ME, email_verified: 'false' }, {}, 403],
    ['empty list refuses all', true, ME, { ALLOWED_EMAILS: '' }, 403], ['app not configured', true, { ...ME, aud: '' }, { GOOGLE_CLIENT_ID: '' }, 401],
  ])('%s', async (_n, auth, info, over, status) => {
    const e = env(over);
    expect((await handle(post('/api/extract', JPEG, auth), e, google(info))).status).toBe(status);
    expect(e.AI.run).not.toHaveBeenCalled();
  });
  it('rejects large photos and other file types', async () => {
    expect((await handle(post('/api/extract', JPEG + 'A'.repeat(3e6)), env(), google(ME))).status).toBe(413);
    expect((await handle(post('/api/extract', 'hello'), env(), google(ME))).status).toBe(400);
  });
  it('explains a used-up allowance', async () => {
    const e = env({ AI: { run: async () => { throw new Error('4006: you have used up your daily free allocation of 10,000 neurons'); } } });
    expect((await handle(post('/api/extract', JPEG), e, google(ME))).status).toBe(429);
  });
  it('enriches by index and drops rows we did not ask for', async () => {
    const e = env({}, { choices: [{ message: { content: '{"items":[{"i":0,"type":"noun","article":"das"},{"i":5}]}' } }] });
    const r = await handle(post('/api/enrich', JSON.stringify({ words: [{ german: 'Haus' }] })), e, google(ME));
    expect(((await r.json()) as any).items).toHaveLength(1);
  });
  it('answers the browser check for our site only', async () => {
    const ask = (origin: string) => serve(new Request('https://a.b/api/extract', { method: 'OPTIONS', headers: { origin } }), env());
    expect((await ask('https://rabinbk.com.np')).headers.get('access-control-allow-origin')).toBe('https://rabinbk.com.np');
    expect((await ask('https://evil.example')).headers.get('access-control-allow-origin')).toBeNull();
  });
  it('lets our site read error messages too', async () => {
    const r = await serve(new Request('https://a.b/api/extract', { method: 'POST', body: JPEG, headers: { origin: 'https://rabinbk.com.np' } }), env(), google(ME));
    expect([r.status, r.headers.get('access-control-allow-origin')]).toEqual([401, 'https://rabinbk.com.np']);
  });
  it('lets anyone in when open, up to the daily limit, each person separately', async () => {
    const e = env({ OPEN_TO_EVERYONE: 'true' });
    const read = async (who: object) => (await handle(post('/api/extract', JPEG), e, google(who))).status;
    for (let i = 0; i < DAILY.extract; i++) expect(await read(STRANGER)).toBe(200);
    expect(await read(STRANGER)).toBe(429);
    expect(await read({ ...STRANGER, sub: '3' })).toBe(200);
    for (let i = 0; i < DAILY.extract + 2; i++) expect(await read(ME)).toBe(200);
  });
  it('limits batches', async () => {
    const r = await handle(post('/api/enrich', JSON.stringify({ words: Array(11).fill({}) })), env(), google(ME));
    expect(r.status).toBe(400);
  });
});
