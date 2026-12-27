import type { Word } from './words';

const STEPS = [1, 3, 7, 14, 30, 60, 120];

/** "again" returns the card today; "got" moves it one step further out. */
export function review(w: Word, answer: 'again' | 'got', now = new Date()): Word {
  if (answer === 'again') return { ...w, interval: 0, due: now.toISOString() };
  const interval = STEPS.find((s) => s > w.interval) ?? STEPS[STEPS.length - 1];
  const due = new Date(now);
  due.setDate(due.getDate() + interval);
  due.setHours(0, 0, 0, 0);
  return { ...w, interval, due: due.toISOString() };
}

export const isDue = (w: Word, now = new Date()): boolean => !(new Date(w.due).getTime() > now.getTime());
