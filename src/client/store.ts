import { newWord, type Word, type WordType } from '../shared/words';

export interface Store {
  readonly link: string | null;
  load(): Promise<Word[]>;
  add(words: Word[]): Promise<void>;
  update(word: Word): Promise<void>;
  remove(id: string): Promise<void>;
}

export class SignInExpired extends Error {}

const COLUMNS = ['id', 'type', 'article', 'german', 'plural', 'present', 'preterite', 'participle', 'auxiliary',
  'de', 'en', 'ne', 'checked', 'added', 'due', 'interval', 'example'] as const satisfies readonly (keyof Word)[];
const LAST = String.fromCharCode(64 + COLUMNS.length);
const TAB = 'Words';

export const toRow = (w: Word): string[] => COLUMNS.map((c) => (c === 'checked' ? (w.checked ? 'yes' : 'no') : String(w[c])));

export function fromRow(row: unknown[]): Word | null {
  const v = Object.fromEntries(COLUMNS.map((c, i) => [c, String(row[i] ?? '').trim()])) as Record<(typeof COLUMNS)[number], string>;
  if (!v.german) return null;
  const date = (s: string) => (Number.isNaN(Date.parse(s)) ? new Date(0).toISOString() : s);
  return {
    ...newWord({ german: v.german }), ...v, german: v.german,
    type: (['noun', 'verb', 'adjective'].includes(v.type) ? v.type : 'other') as WordType,
    article: (['der', 'die', 'das'].includes(v.article) ? v.article : '') as Word['article'],
    checked: v.checked.toLowerCase() === 'yes',
    added: date(v.added), due: date(v.due), interval: Number(v.interval) || 0,
  };
}

const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';

export class DriveStore implements Store {
  private fileId = '';
  private tabId = 0;
  constructor(private token: () => string, private http: typeof fetch = (...a) => fetch(...a)) {}

  get link() { return this.fileId ? `https://docs.google.com/spreadsheets/d/${this.fileId}/edit` : null; }

  private async call<T = any>(url: string, method = 'GET', body?: unknown): Promise<T> {
    const res = await this.http(url, {
      method,
      headers: { authorization: `Bearer ${this.token()}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401) throw new SignInExpired('Google access has expired.');
    if (!res.ok) {
      const detail = await res.json().catch(() => null) as { error?: { message?: string } } | null;
      throw new Error(`Google Drive said: ${detail?.error?.message ?? `error ${res.status}`}`);
    }
    return res.status === 204 ? (undefined as T) : res.json() as Promise<T>;
  }

  private range = (a1: string) => `${SHEETS}/${this.fileId}/values/${encodeURIComponent(`${TAB}!${a1}`)}`;

  private async open() {
    const q = encodeURIComponent("appProperties has { key='app' and value='german-vocab' } and trashed=false");
    const { files } = await this.call(`${DRIVE}?q=${q}&orderBy=createdTime&fields=files(id)`);
    this.fileId = files?.[0]?.id ?? (await this.call(`${DRIVE}?fields=id`, 'POST', {
      name: 'German Vocab', mimeType: 'application/vnd.google-apps.spreadsheet', appProperties: { app: 'german-vocab' },
    })).id;
    const find = async () => (await this.call(`${SHEETS}/${this.fileId}?fields=sheets.properties`)).sheets
      ?.find((s: any) => s.properties.title === TAB)?.properties.sheetId as number | undefined;
    let tab = await find();
    if (tab === undefined) {
      await this.call(`${SHEETS}/${this.fileId}:batchUpdate`, 'POST', {
        requests: [{ addSheet: { properties: { title: TAB, index: 0, gridProperties: { frozenRowCount: 1 } } } }],
      });
      tab = await find();
    }
    this.tabId = tab!;
  }

  async load(): Promise<Word[]> {
    if (!this.fileId) await this.open();
    const rows: unknown[][] = (await this.call(this.range(`A1:${LAST}`))).values ?? [];
    if (!rows.length) {
      await this.call(`${this.range(`A1:${LAST}1`)}?valueInputOption=RAW`, 'PUT', { values: [COLUMNS] });
      return [];
    }
    // Sheets made before example sentences existed lack only the last column.
    if (rows[0].length === COLUMNS.length - 1 && rows[0].every((h, i) => h === COLUMNS[i])) {
      await this.call(`${this.range(`A1:${LAST}1`)}?valueInputOption=RAW`, 'PUT', { values: [COLUMNS] });
      rows[0] = [...COLUMNS];
    }
    if (COLUMNS.some((c, i) => rows[0][i] !== c)) {
      throw new Error('The columns in your "German Vocab" sheet were changed. Undo that in Google Sheets (File > Version history), then reload.');
    }
    const missingIds: { range: string; values: string[][] }[] = [];
    const words = rows.slice(1).flatMap((r, i) => {
      const w = fromRow(r);
      if (!w) return [];
      // A row typed straight into the sheet has no id yet.
      if (!w.id) { w.id = crypto.randomUUID(); missingIds.push({ range: `${TAB}!A${i + 2}`, values: [[w.id]] }); }
      return [w];
    });
    if (missingIds.length) {
      await this.call(`${SHEETS}/${this.fileId}/values:batchUpdate`, 'POST', { valueInputOption: 'RAW', data: missingIds });
    }
    return words;
  }

  async add(words: Word[]) {
    if (!words.length) return;
    // RAW keeps "=..." and "+..." as text instead of running them as formulas.
    await this.call(`${this.range(`A1:${LAST}`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, 'POST', { values: words.map(toRow) });
  }

  /** Looked up every time, because the user may have sorted the sheet by hand. */
  private async rowOf(id: string): Promise<number> {
    const col: unknown[][] = (await this.call(this.range('A:A'))).values ?? [];
    const i = col.findIndex((r) => r[0] === id);
    if (i < 1) throw new Error('That word is no longer in your sheet. Reload to see the latest list.');
    return i + 1;
  }

  async update(w: Word) {
    const n = await this.rowOf(w.id);
    await this.call(`${this.range(`A${n}:${LAST}${n}`)}?valueInputOption=RAW`, 'PUT', { values: [toRow(w)] });
  }

  async remove(id: string) {
    const n = await this.rowOf(id);
    await this.call(`${SHEETS}/${this.fileId}:batchUpdate`, 'POST', {
      requests: [{ deleteDimension: { range: { sheetId: this.tabId, dimension: 'ROWS', startIndex: n - 1, endIndex: n } } }],
    });
  }
}

export class DemoStore implements Store {
  readonly link = null;
  constructor(private words: Word[]) {}
  async load() { return [...this.words]; }
  async add(w: Word[]) { this.words.push(...w); }
  async update(w: Word) { this.words = this.words.map((x) => (x.id === w.id ? w : x)); }
  async remove(id: string) { this.words = this.words.filter((x) => x.id !== id); }
}
