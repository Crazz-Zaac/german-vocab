import type { EnrichedDetails, Pair } from '../shared/words';
import { accessToken } from './google';
import { SignInExpired } from './store';

async function post<T>(path: string, body: string): Promise<T[]> {
  const res = await fetch(`${import.meta.env.VITE_API_URL ?? ''}${path}`, { method: 'POST', body, headers: { authorization: `Bearer ${accessToken()}` } })
    .catch(() => { throw new Error('No connection. Check your internet and try again.'); });
  const data = await res.json().catch(() => ({})) as { items?: T[]; error?: string };
  if (res.status === 401) throw new SignInExpired(data.error);
  if (!res.ok) throw new Error(data.error ?? 'Something went wrong. Please try again.');
  return data.items ?? [];
}

export const extract = (image: string) => post<Pair>('/api/extract', image);
export const enrich = (words: Pair[]) => post<EnrichedDetails>('/api/enrich', JSON.stringify({ words }));

export async function shrink(file: Blob, max = 1800): Promise<string> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    .catch(() => { throw new Error('This picture could not be opened. Try a JPG or PNG, or take a screenshot of it.'); });
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); // transparent screenshots would turn black
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c.toDataURL('image/jpeg', 0.85);
}
