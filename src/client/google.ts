const SCOPE = 'openid email https://www.googleapis.com/auth/drive.file';
const API: string = import.meta.env.VITE_API_URL ?? '';
declare global { interface Window { google?: any } }

let clientId = '';
let token = '';
let script: Promise<void> | null = null;

export const accessToken = () => token;

export async function prepare(): Promise<boolean> {
  if (!clientId) {
    const res = await fetch(`${API}/api/config`).catch(() => null);
    clientId = res?.ok ? ((await res.json().catch(() => ({}))) as { clientId?: string }).clientId ?? '' : '';
  }
  if (!clientId) return false;
  script ??= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = () => ok();
    s.onerror = () => { script = null; fail(new Error('Could not load Google sign-in. Check your connection or ad blocker.')); };
    document.head.append(s);
  });
  await script;
  return true;
}

/** Must be called straight from a click, or the browser blocks Google's window. */
export function signIn(): Promise<void> {
  return new Promise((ok, fail) => {
    window.google.accounts.oauth2.initTokenClient({
      client_id: clientId, scope: SCOPE,
      callback: (r: any) => {
        if (r.error) return fail(new Error('Google sign-in did not finish. Please try again.'));
        if (!window.google.accounts.oauth2.hasGrantedAllScopes(r, 'https://www.googleapis.com/auth/drive.file')) {
          return fail(new Error('The app needs the Google Drive box ticked, so it can save your words. It only sees files it creates.'));
        }
        token = r.access_token;
        ok();
      },
      error_callback: () => fail(new Error('The Google window was closed or blocked. Please try again.')),
    }).requestAccessToken({ prompt: '' });
  });
}

export function signOut() { token = ''; }
