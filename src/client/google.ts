const DRIVE = 'https://www.googleapis.com/auth/drive.file';
const SCOPE = `openid email ${DRIVE}`;
const API: string = import.meta.env.VITE_API_URL ?? '';
declare global { interface Window { google?: any } }

const NEEDS_DRIVE = 'The app needs the Google Drive box ticked, so it can save your words. It only sees files it creates.';
let clientId = '';
let token = '';

export const accessToken = () => token;
export const signOut = () => { token = ''; };

export async function prepare(): Promise<boolean> {
  const res = await fetch(`${API}/api/config`).catch(() => null);
  clientId = res?.ok ? ((await res.json().catch(() => ({}))) as { clientId?: string }).clientId ?? '' : '';
  if (clientId) {
    // Only used to renew access in a small window; signing in works without it.
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    document.head.append(s);
  }
  return Boolean(clientId);
}

/** Leaves for Google's own page and comes back, so no pop-up can be blocked. */
export function signInOnPage(returnTo: string) {
  const state = crypto.randomUUID();
  sessionStorage.setItem('sign-in', state);
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: clientId, redirect_uri: returnTo, response_type: 'token', scope: SCOPE, state, prompt: 'select_account',
  })}`);
}

/** Pure part of the return trip. Returns null when this is an ordinary visit. */
export function readReturn(hash: string, expected: string | null): { token: string } | { error: string } | null {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  if (!q.has('state')) return null;
  if (!expected || q.get('state') !== expected) return { error: 'That sign-in could not be confirmed. Please try again.' };
  if (q.get('error')) return { error: q.get('error') === 'access_denied' ? 'Google sign-in was cancelled.' : 'Google sign-in did not finish. Please try again.' };
  if (!(q.get('scope') ?? '').split(' ').includes(DRIVE)) return { error: NEEDS_DRIVE };
  return q.get('access_token') ? { token: q.get('access_token')! } : { error: 'Google sign-in did not finish. Please try again.' };
}

/** Picks up the result after coming back from Google, and removes it from the address bar. */
export function returnFromGoogle(): 'signed-in' | 'none' | { error: string } {
  let expected: string | null = null;
  try { expected = sessionStorage.getItem('sign-in'); } catch { /* storage can be blocked */ }
  const r = readReturn(location.hash, expected);
  if (!r) return 'none';
  history.replaceState(null, '', location.pathname);
  sessionStorage.removeItem('sign-in');
  if ('error' in r) return r;
  token = r.token;
  return 'signed-in';
}

/** Renews access in a small window, keeping the page. Must run straight from a click. */
export function renew(): Promise<void> {
  return new Promise((ok, fail) => {
    if (!window.google?.accounts?.oauth2) return fail(new Error('The Google window could not open.'));
    window.google.accounts.oauth2.initTokenClient({
      client_id: clientId, scope: SCOPE,
      callback: (r: any) => {
        if (r.error) return fail(new Error('Google sign-in did not finish.'));
        if (!String(r.scope).split(' ').includes(DRIVE)) return fail(new Error(NEEDS_DRIVE));
        token = r.access_token;
        ok();
      },
      error_callback: () => fail(new Error('The Google window was closed or blocked.')),
    }).requestAccessToken({ prompt: '' });
  });
}
