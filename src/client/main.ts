import '@fontsource-variable/inter';
import '@fontsource/noto-sans-devanagari/400.css';
import '@fontsource/noto-sans-devanagari/600.css';
import './style.css';
import { headword, newWord, PRONOUNS, splitArticle, wordKey, type Word } from '../shared/words';
import { activeFilters, ADDED, ALL, arrange, SORTS, STATUSES, TYPES, type Choice } from '../shared/arrange';
import { isDue, review } from '../shared/srs';
import { enrich, extract, shrink } from './api';
import { toCsv } from './backup';
import { accessToken, prepare, renew, returnFromGoogle, signInOnPage, signOut } from './google';
import { icon } from './icons';
import { calendarUrl, DEFAULT_NOTE, icsFile, type Frequency } from './reminder';
import { sampleScan, sampleWords } from './sample';
import { DemoStore, DriveStore, SignInExpired, type Store } from './store';

type View = 'list' | 'cards' | 'flip';
interface Draft { word: Word; keep: boolean; filled: boolean }

const APP_URL = location.origin + import.meta.env.BASE_URL;
const app = document.querySelector<HTMLDivElement>('#app')!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const $ = <T extends Element = HTMLElement>(s: string) => document.querySelector<T>(s);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

let store: Store | null = null;
let demo = false, googleReady = false;
let view: View = 'list';
let words: Word[] = [];
let drafts: Draft[] = [];
let choice: Choice = { ...ALL, sort: 'newest' };
try { choice.sort = localStorage.getItem('sort') ?? 'newest'; } catch { /* storage can be blocked */ }
let showFilters = false;
let deck: string[] = [], at = 0, flipped = false, hint = true;
let results = new Map<string, 'again' | 'got'>();
let busy = '';

/* ---------- small helpers ---------- */

function toast(message: string, bad = false) {
  $('#toast')?.remove();
  const t = document.createElement('div');
  t.id = 'toast'; t.className = bad ? 'bad' : ''; t.setAttribute('role', bad ? 'alert' : 'status'); t.textContent = message;
  // Inside an open dialog, so the dialog cannot cover it.
  ($('dialog[open]') ?? document.body).append(t);
  setTimeout(() => t.remove(), bad ? 8000 : 3000);
}

function dialog(title: string, body: string, foot: string, cls = ''): HTMLDialogElement {
  const d = document.createElement('dialog');
  d.className = cls;
  d.setAttribute('aria-label', title);
  d.innerHTML = `<form method="dialog"><div class="dhead"><h2>${title}</h2><button type="button" class="icon" data-d="close" aria-label="Close">${icon('close')}</button></div>
    <div class="dbody">${body}</div><div class="dfoot">${foot}</div></form>`;
  d.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('[data-d=close]')) d.close(); });
  d.addEventListener('close', () => d.remove());
  document.body.append(d); d.showModal();
  return d;
}
const onAct = (d: HTMLElement, name: string, run: () => void) =>
  d.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest(`[data-d=${name}]`)) run(); });

function download(name: string, content: string, mime: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: mime })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Carries unsaved words across the trip to Google and back. */
let leaving = false;
function keepDrafts() { leaving = true; if (drafts.length) sessionStorage.setItem('drafts', JSON.stringify(drafts)); }
function restoreDrafts() {
  try { drafts = JSON.parse(sessionStorage.getItem('drafts') ?? '[]'); } catch { drafts = []; }
  sessionStorage.removeItem('drafts');
}

function reconnect(): Promise<boolean> {
  return new Promise((resolve) => {
    let ok = false;
    const d = dialog('Reconnect to Google', '<p>Google signs apps out after about an hour. Nothing you typed is lost.</p><p class="error" role="alert"></p><button type="button" data-d="page" hidden>Sign in on a full page instead</button>',
      '<button type="button" class="quiet" data-d="close">Not now</button><button type="button" class="primary" data-d="yes">Reconnect</button>', 'narrow');
    d.addEventListener('close', () => resolve(ok));
    onAct(d, 'yes', () => renew().then(() => { ok = true; d.close(); }, (err) => { d.querySelector('.error')!.textContent = err.message; d.querySelector<HTMLElement>('[data-d=page]')!.hidden = false; }));
    onAct(d, 'page', () => { keepDrafts(); signInOnPage(APP_URL); });
  });
}

async function withGoogle<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (e) {
    if (e instanceof SignInExpired && await reconnect()) return work();
    throw e;
  }
}

async function attempt(work: () => Promise<void>, label = '') {
  if (busy) return;
  busy = label || 'Working…'; if (label) render();
  try { await work(); } catch (e) { toast(e instanceof Error ? e.message : 'Something went wrong.', true); } finally { busy = ''; if (label) render(); }
}

/* ---------- word pieces ---------- */

const TYPE = { noun: 'Nomen', verb: 'Verb', adjective: 'Adjektiv', other: 'Wort' };
const term = (w: Word) => (w.article ? `<span class="tag ${w.article}" lang="de">${w.article}</span> ` : '') +
  `<b class="term" lang="de">${esc(w.german)}</b>` + (w.article ? '' : ` <span class="tag type" lang="de">${TYPE[w.type]}</span>`);
const state = (w: Word) => (isDue(w) ? '<span class="state due">Needs practice</span>' : '<span class="state ok">Learned</span>');
const unchecked = (w: Word) => (w.checked ? '' : `<button class="unchecked" data-do="confirm" data-id="${w.id}" title="Filled in by AI. Press once you have checked it.">Unchecked</button>`);
const perfect = (w: Word) => [w.auxiliary && (/haben.*sein|sein.*haben/.test(w.auxiliary) ? 'hat/ist' : /sein/.test(w.auxiliary) ? 'ist' : 'hat'), w.participle].filter(Boolean).join(' ');
const keyForm = (w: Word) => esc(w.type === 'noun' ? (w.plural && `die ${w.plural}`) : w.type === 'verb' ? perfect(w) : '');
const tools = (w: Word) => `<span class="tools"><button class="icon" data-do="edit" data-id="${w.id}" aria-label="Edit ${esc(w.german)}">${icon('edit')}</button><button class="icon" data-do="delete" data-id="${w.id}" aria-label="Delete ${esc(w.german)}">${icon('trash')}</button></span>`;
const meanings = (w: Word) => `<div class="box de" lang="de">${esc(w.de) || '–'}</div><div class="pair"><div class="box en"><small>English</small>${esc(w.en) || '–'}</div><div class="box ne"><small lang="ne">नेपाली</small><span lang="ne">${esc(w.ne) || '–'}</span></div></div>`;

function verbForms(w: Word): string {
  const present = w.present.split(',').map((s) => s.trim()).filter(Boolean);
  const row = (k: string, v: string) => (v ? `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>` : '');
  return `<dl class="forms" lang="de">${present.length === 6 ? present.map((p, i) => row(PRONOUNS[i], p)).join('') : row('Präsens', w.present)}${row('Präteritum', w.preterite)}${row('Perfekt', perfect(w))}</dl>`;
}

function fields(w: Word): string {
  const input = (k: keyof Word, label: string, eg = '', lang = '') =>
    `<label class="f-${k}">${label}<input name="${k}" value="${esc(String(w[k]))}" placeholder="${eg && `e.g. ${eg}`}" ${lang && `lang="${lang}"`} autocomplete="off"></label>`;
  const select = (k: keyof Word, label: string, opts: [string, string][]) =>
    `<label class="f-${k}">${label}<select name="${k}">${opts.map(([v, t]) => `<option value="${v}" ${w[k] === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
  return `<div class="fields" data-type="${w.type}">
    ${input('german', 'German word', 'Bahnhof or gehen', 'de')}
    ${select('type', 'Part of speech', [['noun', 'Nomen (noun)'], ['verb', 'Verb'], ['adjective', 'Adjektiv'], ['other', 'Other']])}
    ${input('de', 'Deutsch meaning', 'Ort, an dem Züge halten', 'de')}${input('en', 'English meaning', 'train station')}${input('ne', 'Nepali meaning (नेपाली)', 'रेल स्टेशन', 'ne')}
    <div class="sub noun">${select('article', 'Artikel', [['', '–'], ['der', 'der (maskulin)'], ['die', 'die (feminin)'], ['das', 'das (neutrum)']])}${input('plural', 'Plural', 'Bahnhöfe', 'de')}</div>
    <div class="sub verb">${input('present', 'Präsens: ich, du, er, wir, ihr, sie', 'gehe, gehst, geht, gehen, geht, gehen', 'de')}${input('preterite', 'Präteritum', 'ging', 'de')}${input('participle', 'Partizip II', 'gegangen', 'de')}${select('auxiliary', 'Perfekt with', [['', '–'], ['haben', 'haben'], ['sein', 'sein'], ['haben/sein', 'haben/sein']])}</div>
    ${input('example', 'Example sentence', 'Ich gehe zum Bahnhof.', 'de')}
    <label class="tick"><input type="checkbox" name="checked" ${w.checked ? 'checked' : ''}> I checked this word</label></div>`;
}

function setField(w: Word, el: HTMLInputElement | HTMLSelectElement) {
  if (el.name === 'checked') w.checked = (el as HTMLInputElement).checked;
  else (w as any)[el.name] = el.value;
  if (el.name === 'type') el.closest<HTMLElement>('.fields')!.dataset.type = el.value;
}

/** Blank out forms that do not belong to the chosen type and tidy spaces. */
function tidy(w: Word): Word {
  const t: Word = { ...w };
  for (const k of ['german', 'plural', 'present', 'preterite', 'participle', 'de', 'en', 'ne', 'example'] as const) t[k] = t[k].trim();
  t.plural = t.plural.replace(/^die\s+/i, '');
  const s = splitArticle(t.german);
  if (s.article) { t.german = s.word; t.article = s.article; t.type = 'noun'; }
  if (t.type !== 'noun') { t.article = ''; t.plural = ''; }
  if (t.type !== 'verb') { t.present = ''; t.preterite = ''; t.participle = ''; t.auxiliary = ''; }
  return t;
}

/* ---------- views ---------- */

const shown = (): Word[] => arrange(words, choice);

const NO_MATCH = '<section class="blank"><h2>No words match</h2><p>Try a different search or filter.</p><button data-do="clear">Clear search and filters</button></section>';

function results_(): string {
  if (!words.length) return `<section class="blank"><h2>No words yet</h2><p>Take a photo of a word list, or add a word yourself.</p></section>`;
  if (view === 'flip') return flipView();
  const list = shown();
  if (!list.length) return NO_MATCH;
  if (view === 'cards') return `<div class="grid">${list.map((w) => `<article class="panel"><div class="top"><h3>${term(w)}</h3>${tools(w)}</div>${meanings(w)}
      ${w.type === 'noun' && w.plural ? `<p class="line"><b>Plural:</b> <span lang="de">die ${esc(w.plural)}</span></p>` : ''}
      ${w.type === 'verb' && (w.present || w.participle) ? `<details class="verb"><summary>Verb forms${perfect(w) ? ` (${esc(perfect(w))})` : ''}</summary>${verbForms(w)}</details>` : ''}
      ${w.example ? `<p class="eg" lang="de">„${esc(w.example)}“</p>` : ''}<div class="bottom">${state(w)}${unchecked(w)}</div></article>`).join('')}</div>`;
  return `<div class="panel tablewrap"><table><thead><tr><th>Word &amp; type</th><th>Deutsch meaning</th><th>English</th><th>नेपाली (Nepali)</th><th>Key form</th><th><span class="sr">Actions</span></th></tr></thead>
    <tbody>${list.map((w) => `<tr><td class="w">${term(w)} ${unchecked(w)}</td><td class="d" lang="de">${esc(w.de)}</td><td class="e">${esc(w.en)}</td><td class="n" lang="ne">${esc(w.ne)}</td><td class="k" lang="de">${keyForm(w)}</td><td class="a">${tools(w)}</td></tr>`).join('')}</tbody></table></div>`;
}

function flipView(): string {
  if (!deck.length) return NO_MATCH;
  if (at >= deck.length) {
    const again = deck.filter((id) => results.get(id) === 'again').length;
    const got = deck.filter((id) => results.get(id) === 'got').length;
    return `<section class="blank panel done"><h2>Round finished</h2><p>${got} learned, ${again} to practise again.</p><div class="row">
      ${again ? `<button class="primary" data-do="retry">Practise ${plural(again, 'word')} again</button>` : ''}<button data-do="restart">Start over</button></div></section>`;
  }
  const w = words.find((x) => x.id === deck[at])!;
  return `<div class="study"><div class="panel progress"><div><b>Card ${at + 1} of ${deck.length}</b><label class="tick"><input type="checkbox" id="hint" ${hint ? 'checked' : ''}> Show Artikel hint</label></div>
      <div class="bar"><i style="width:${((at + 1) / deck.length) * 100}%"></i></div></div>
    <button class="card ${flipped ? 'flipped' : ''}" data-do="flip" aria-label="${flipped ? 'Turn back' : `${esc(w.german)}. Turn over`}">
      ${flipped ? `<span class="face back"><span class="cardhead"><b lang="de">${esc(headword(w))}</b><span class="tag type">${TYPE[w.type]}</span><span class="muted">Tap to turn back</span></span>${meanings(w).replace(/<(\/?)div/g, '<$1span')}
        <span class="box extra" lang="de">${w.type === 'noun' ? `<span><b>Artikel:</b> ${w.article || '–'} &nbsp;|&nbsp; <b>Plural:</b> ${w.plural ? `die ${esc(w.plural)}` : '–'}</span>` : ''}${w.type === 'verb' ? `<span><b>Präsens:</b> ${esc(w.present) || '–'}</span><span><b>Präteritum:</b> ${esc(w.preterite) || '–'} &nbsp;|&nbsp; <b>Perfekt:</b> ${esc(perfect(w)) || '–'}</span>` : ''}${w.example ? `<em>„${esc(w.example)}“</em>` : ''}</span></span>`
      : `<span class="face front"><span class="cardhead"><span class="tag type">${TYPE[w.type]}</span>${state(w)}</span>${hint && w.article ? `<span class="art ${w.article}">${w.article}</span>` : ''}<span class="big" lang="de">${esc(w.german)}</span><span class="muted">Tap to turn over</span></span>`}</button>
    <div class="controls"><button class="sq" data-do="prev" aria-label="Previous card" ${at ? '' : 'disabled'}>${icon('prev')}</button><button data-do="shuffle">${icon('shuffle')} Shuffle</button><button class="sq" data-do="next" aria-label="Next card">${icon('next')}</button>
      <span class="gap"></span><button class="again" data-do="again">${icon('again')} Needs practice</button><button class="got" data-do="got">${icon('check')} Learned</button></div></div>`;
}

function reviewView(): string {
  const have = new Set(words.map((w) => wordKey(w.german)));
  const n = drafts.filter((d) => d.keep).length, missing = drafts.filter((d) => !d.filled).length;
  return `<h1>Check before saving</h1><p>The AI can misread words or get meanings wrong. Correct anything that looks off, then save.</p>
    ${missing ? `<p class="notice">${plural(missing, 'word')} without details yet. <button data-do="fill">${icon('spark')} Fill in details</button></p>` : ''}
    <ol class="drafts">${drafts.map((d, i) => `<li data-i="${i}" class="panel ${d.keep ? '' : 'skip'}"><div class="keep"><label class="tick"><input type="checkbox" name="keep" ${d.keep ? 'checked' : ''}> <span>Save this word</span></label>
      ${have.has(wordKey(d.word.german)) ? `<span class="state due">Already in your list: ${esc(d.word.german)}</span>` : ''}</div>${fields(d.word)}</li>`).join('')}</ol>
    <div class="savebar"><button class="quiet" data-do="discard">Discard</button><button data-do="tick-all">Tick all as checked</button><button class="primary" id="save" data-do="save" ${n ? '' : 'disabled'}>Save ${plural(n, 'word')}</button></div>`;
}

function stats(): string {
  const due = words.filter((w) => isDue(w)).length;
  return `<b>${words.length}</b> word${words.length === 1 ? '' : 's'} <i>•</i> <span class="ok"><b>${words.length - due}</b> learned</span> <i>•</i> <span class="due"><b>${due}</b> to practise</span>`;
}

const countLabel = () => { const n = activeFilters(choice); return n ? `Sort and filter (${n})` : 'Sort and filter'; };
const shownLabel = () => (choice.query.trim() || activeFilters(choice)) && words.length ? `Showing ${shown().length} of ${words.length} words <button class="link" data-do="clear">Clear</button>` : '';

function mainView(): string {
  const tab = (v: View, i: 'list' | 'grid' | 'layers', t: string) => `<button data-view="${v}" aria-pressed="${view === v}">${icon(i)} ${t}</button>`;
  const pick = (k: 'type' | 'status' | 'added' | 'sort', label: string, o: [string, string][]) => `<select id="${k}" aria-label="${label}" class="${k !== 'sort' && choice[k] !== 'all' ? 'on' : ''}">${o.map(([v, t]) => `<option value="${v}" ${choice[k] === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
  return `<div class="title"><div><h1>My Vocabulary</h1><p class="stats" id="stats">${stats()}</p></div>
      <div class="row"><button class="primary" data-do="scan">${icon('camera')} Scan photo</button><button data-do="manual">${icon('plus')} Add word</button></div></div>
    <div class="panel toolbar"><div class="tabs" role="group" aria-label="View">${tab('list', 'list', 'List')}${tab('cards', 'grid', 'Cards')}${tab('flip', 'layers', 'Flip cards')}</div>
      <label class="search">${icon('search')}<input type="search" id="q" placeholder="German, English, नेपाली" aria-label="Search words" value="${esc(choice.query)}"></label>
      <button class="more" data-do="filters" aria-expanded="${showFilters}">${icon('filter')} <span id="count">${countLabel()}</span></button>
      <div class="picks ${showFilters ? 'open' : ''}">${pick('type', 'Filter by type', TYPES)}${pick('status', 'Filter by status', STATUSES)}${pick('added', 'Filter by date added', ADDED)}<label class="sort">${icon('sort')}${pick('sort', 'Sort by', SORTS)}</label></div></div>
    <p class="shown" id="shown">${shownLabel()}</p>
    <div id="results">${results_()}</div>`;
}

const isDark = () => document.documentElement.dataset.theme === 'dark';
const themeButton = () => `<button class="theme" data-do="theme" title="${isDark() ? 'Light' : 'Dark'} background">${icon(isDark() ? 'sun' : 'moon')}<span>${isDark() ? 'Light' : 'Dark'}</span></button>`;

const logo = `<span class="logo">${icon('book')}</span>`;

function render() {
  if (!store) {
    app.innerHTML = `<div class="flag"></div><main class="welcome">${themeButton()}<div class="brand">${logo} WortWelt</div><h1>Learn the words on your page</h1>
      <p class="lead">Photograph a German word list. Get flip cards with German, English and Nepali meanings.</p>
      <div class="row"><button class="primary" data-do="signin" ${googleReady && !busy ? '' : 'disabled'}>${busy || 'Continue with Google'}</button><button data-do="demo">Try the demo</button></div>
      <p class="muted">${googleReady ? 'Your words are saved in a sheet in your own Google Drive. The app can only see files it creates.' : 'Google sign-in is not set up or could not be reached. You can still try the demo.'} <a href="privacy.html">Privacy</a></p></main>`;
    return;
  }
  app.innerHTML = `<div class="flag"></div><header><div><div class="brand">${logo} <span>WortWelt</span></div><span class="sync ${demo ? 'demo' : ''}">${demo ? 'Demo' : 'Saved to Drive'}</span>
      <nav>${themeButton()}<button data-do="reminders">${icon('bell')}<span>Reminders</span></button><button data-do="backup">${icon('save')}<span>Backup</span></button><button data-do="signout">${icon('out')}<span>${demo ? 'Leave demo' : 'Sign out'}</span></button></nav></div></header>
    <main class="${view}">${busy ? `<section class="blank" role="status"><div class="spin"></div><p>${esc(busy)}</p></section>` : drafts.length ? reviewView() : mainView()}</main>`;
}

function refresh() {
  const r = $('#results');
  if (!r) return render();
  r.innerHTML = results_(); $('#stats')!.innerHTML = stats();
  $('#shown')!.innerHTML = shownLabel(); $('#count')!.textContent = countLabel();
}

function deal(ids = shown().map((w) => w.id)) { deck = ids; at = 0; flipped = false; results = new Map(); }

/* ---------- actions ---------- */

async function openStore(s: Store) { words = await s.load(); store = s; view = 'list'; }

async function fillDetails() {
  const todo = drafts.filter((d) => !d.filled);
  for (let n = 0; n < todo.length; n += 10) {
    busy = `Adding meanings and word forms: ${n} of ${todo.length}`; render();
    const batch = todo.slice(n, n + 10);
    const items = await withGoogle(() => enrich(batch.map(({ word: w }) => ({ german: headword(w), de: w.de, en: w.en }))));
    for (const { i, ...x } of items) {
      const d = batch[i];
      if (!d || d.filled) continue;
      const w = d.word;
      // What was printed on the page, or typed by the user, wins over the AI.
      d.word = { ...w, ...x, german: x.german ? splitArticle(x.german).word : w.german, article: w.article || x.article, type: w.article ? 'noun' : x.type, de: w.de || x.de, en: w.en || x.en, ne: w.ne || x.ne, example: w.example || x.example || '' };
      d.filled = true;
    }
  }
}

const readPhotos = (files: File[]) => attempt(async () => {
  for (const [i, f] of files.entries()) {
    busy = files.length > 1 ? `Reading photo ${i + 1} of ${files.length}` : 'Reading your photo'; render();
    const image = await shrink(f);
    const have = new Set([...words.map((w) => wordKey(w.german)), ...drafts.map((d) => wordKey(d.word.german))]);
    for (const p of await withGoogle(() => extract(image))) drafts.push({ word: newWord(p), keep: !have.has(wordKey(p.german)), filled: false });
  }
  if (!drafts.length) throw new Error('No words were found. Try a sharper, straighter photo with good light.');
  await fillDetails();
}, 'Reading your photo');

function scanDialog(start: File[] = []) {
  if (demo) {
    const d = dialog('Scan photo', '<p><b>Reading a real photo needs a Google sign-in.</b> In this demo you can see what the result looks like.</p>',
      '<button type="button" class="quiet" data-d="close">Cancel</button><button type="button" class="primary" data-d="go">Show a sample result</button>', 'narrow');
    onAct(d, 'go', () => { d.close(); drafts = sampleScan().map((word) => ({ word, keep: !words.some((w) => wordKey(w.german) === wordKey(word.german)), filled: true })); render(); scrollTo(0, 0); });
    return;
  }
  let files: File[] = [];
  const d = dialog('Scan photo', `<div class="pair tiles"><label class="tile up">${icon('upload')}<b>Upload image or screenshot</b><small>JPG, PNG, WebP. You can also paste.</small><input type="file" accept="image/*" multiple></label>
      <label class="tile cam">${icon('camera')}<b>Take photo</b><small>Opens your phone's camera</small><input type="file" accept="image/*" capture="environment"></label></div><div class="thumbs"></div>
      <p class="muted">The photo is sent to Cloudflare's AI to be read. This app does not store it. <a href="privacy.html" target="_blank">Privacy</a></p>`,
    `<button type="button" class="quiet" data-d="close">Cancel</button><button type="button" class="primary" data-d="go" disabled>${icon('spark')} Read words</button>`);
  const add = (more: File[]) => {
    files = [...files, ...more.filter((f) => !f.type || f.type.startsWith('image/'))];
    const box = d.querySelector('.thumbs')!; box.innerHTML = '';
    for (const f of files) {
      const img = new Image(); img.alt = f.name; img.src = URL.createObjectURL(f); img.onload = () => URL.revokeObjectURL(img.src); box.append(img);
    }
    d.querySelector<HTMLButtonElement>('[data-d=go]')!.disabled = !files.length;
  };
  d.addEventListener('change', (e) => { const el = e.target as HTMLInputElement; add([...(el.files ?? [])]); el.value = ''; });
  d.addEventListener('paste', (e) => add([...((e as ClipboardEvent).clipboardData?.files ?? [])]));
  onAct(d, 'go', () => { d.close(); void readPhotos(files); });
  add(start);
}

function editDialog(w: Word, isNew: boolean) {
  const copy = { ...w };
  const d = dialog(isNew ? 'Add word' : 'Edit word', fields(copy), `${isNew && !demo ? `<button type="button" class="soft left" data-d="ai">${icon('spark')} Fill in with AI</button>` : ''}
    <button type="button" class="quiet" data-d="close">Cancel</button><button class="primary">Save word</button>`);
  d.querySelector<HTMLInputElement>('[name=german]')!.focus();
  d.addEventListener('input', (e) => setField(copy, e.target as HTMLInputElement));
  onAct(d, 'ai', () => {
    if (!copy.german.trim()) return toast('Type the German word first.', true);
    d.close(); drafts = [{ word: { ...tidy(copy), checked: false }, keep: true, filled: false }];
    void attempt(fillDetails, 'Adding meanings and word forms');
  });
  d.addEventListener('submit', (e) => {
    e.preventDefault();
    const t = tidy(copy);
    if (!t.german) return toast('Type the German word first.', true);
    void attempt(async () => {
      await withGoogle(() => (isNew ? store!.add([t]) : store!.update(t)));
      words = isNew ? [...words, t] : words.map((x) => (x.id === t.id ? t : x));
      if (isNew) deal();
      d.close(); refresh(); toast('Saved');
    });
  });
}

function remindersDialog() {
  let s = { time: '19:00', freq: 'daily' as Frequency, note: DEFAULT_NOTE };
  try { s = { ...s, ...JSON.parse(localStorage.getItem('reminder') ?? '{}') }; } catch { /* storage can be blocked */ }
  const d = dialog('Study reminders', `<div class="pair"><label>Time<input type="time" name="time" value="${esc(s.time)}"></label>
      <label>Frequency<select name="freq">${[['daily', 'Daily'], ['weekdays', 'Weekdays'], ['weekly', 'Weekly']].map(([v, t]) => `<option value="${v}" ${s.freq === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
      <label>Note<input name="note" maxlength="100" value="${esc(s.note)}"></label>
      <p class="muted">Your calendar sends the reminder, so it works when this app is closed. In Google Calendar, press Save on the page that opens.</p>`,
    '<button type="button" data-d="ics">Apple or Outlook file</button><button type="button" class="primary" data-d="gcal">Add to Google Calendar</button>', 'narrow');
  const read = () => {
    const v = (n: string) => d.querySelector<HTMLInputElement>(`[name=${n}]`)!.value.trim();
    if (!v('time')) { toast('Choose a time first.', true); return null; }
    s = { time: v('time'), freq: v('freq') as Frequency, note: v('note') || DEFAULT_NOTE };
    try { localStorage.setItem('reminder', JSON.stringify(s)); } catch { /* optional */ }
    return s;
  };
  onAct(d, 'gcal', () => { const r = read(); if (r) open(calendarUrl(r.time, APP_URL, Intl.DateTimeFormat().resolvedOptions().timeZone, new Date(), r.freq, r.note), '_blank', 'noopener'); });
  onAct(d, 'ics', () => { const r = read(); if (r) download('wortwelt-reminder.ics', icsFile(r.time, APP_URL, new Date(), r.freq, r.note), 'text/calendar'); });
}

function backupDialog() {
  const d = dialog('Backup', `<p>${demo ? 'After you sign in, your words are kept in your own Google Drive.' : 'Your words are already in your Google Drive, in a sheet called "German Vocab". Google keeps earlier versions of it.'}</p>
      ${store?.link ? `<p><a href="${store.link}" target="_blank" rel="noopener">Open the sheet in Google Drive</a></p>` : ''}<p>You can also download a copy for Excel or Anki.</p>`,
    `<button type="button" class="quiet" data-d="close">Close</button><button type="button" class="primary" data-d="csv" ${words.length ? '' : 'disabled'}>${icon('save')} Download CSV</button>`, 'narrow');
  onAct(d, 'csv', () => download('wortwelt-words.csv', toCsv(words), 'text/csv;charset=utf-8'));
}

let saving: Promise<void> = Promise.resolve();
function answer(kind: 'again' | 'got') {
  const w = words.find((x) => x.id === deck[at]);
  if (!w) return;
  // A word already moved forward in this round must not climb a second step.
  const next = kind === 'got' && results.get(w.id) === 'got' ? w : review(w, kind);
  results.set(w.id, kind);
  words = words.map((x) => (x.id === w.id ? next : x));
  at++; flipped = false; refresh(); $('.card')?.focus({ preventScroll: true });
  // Saved behind the scenes so the next card appears at once; writes keep their order.
  if (next !== w) saving = saving.then(() => withGoogle(() => store!.update(next))).catch((e) => toast(`Your last answer was not saved. ${e.message}`, true));
}
const move = (to: number) => { at = to; flipped = false; refresh(); };

const actions: Record<string, (el: HTMLElement) => void> = {
  signin: () => signInOnPage(APP_URL),
  demo: () => { demo = true; void attempt(() => openStore(new DemoStore(sampleWords())), 'Opening…'); },
  signout: () => {
    if (drafts.length && !confirm('You have unsaved words. Leave anyway?')) return;
    signOut(); store = null; demo = false; words = []; drafts = []; choice = { ...choice, ...ALL }; render();
  },
  theme: () => {
    if (isDark()) delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = 'dark';
    try { localStorage.setItem('theme', isDark() ? 'dark' : 'light'); } catch { /* optional */ }
    // Only the buttons change, so nothing being typed or read is redrawn.
    document.querySelectorAll('.theme').forEach((b) => { b.outerHTML = themeButton(); });
    $('.theme')?.focus();
  },
  filters: (el) => { showFilters = !showFilters; el.setAttribute('aria-expanded', String(showFilters)); $('.picks')!.classList.toggle('open', showFilters); },
  clear: () => { choice = { ...choice, ...ALL }; if (view === 'flip') deal(); render(); },
  scan: () => scanDialog(), manual: () => editDialog(newWord({ german: '', checked: true, type: 'noun' }), true),
  reminders: remindersDialog, backup: backupDialog,
  edit: (el) => { const w = words.find((x) => x.id === el.dataset.id); if (w) editDialog(w, false); },
  delete: (el) => {
    const w = words.find((x) => x.id === el.dataset.id)!;
    if (confirm(`Delete "${headword(w)}" from your list?`)) void attempt(async () => {
      await withGoogle(() => store!.remove(w.id)); words = words.filter((x) => x.id !== w.id); refresh(); toast('Deleted');
    });
  },
  confirm: (el) => void attempt(async () => {
    const t = { ...words.find((x) => x.id === el.dataset.id)!, checked: true };
    await withGoogle(() => store!.update(t)); words = words.map((x) => (x.id === t.id ? t : x)); refresh(); toast('Marked as checked');
  }),
  fill: () => void attempt(fillDetails, 'Adding meanings and word forms'),
  discard: () => { if (confirm('Discard these words?')) { drafts = []; render(); } },
  'tick-all': () => { for (const d of drafts) d.word.checked = true; render(); },
  save: () => {
    const keep = drafts.filter((d) => d.keep).map((d) => tidy(d.word));
    if (keep.some((w) => !w.german)) return toast('One word has no German text. Fill it in or untick it.', true);
    void attempt(async () => {
      await withGoogle(() => store!.add(keep));
      words = [...words, ...keep]; drafts = []; choice = { ...choice, ...ALL }; if (view === 'flip') deal();
      toast(`Saved ${plural(keep.length, 'word')}`); scrollTo(0, 0);
    }, 'Saving…');
  },
  flip: () => { flipped = !flipped; refresh(); $('.card')?.focus({ preventScroll: true }); },
  prev: () => move(Math.max(0, at - 1)), next: () => move(at + 1),
  shuffle: () => { const a = [...deck]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } deal(a); refresh(); },
  retry: () => { deal(deck.filter((id) => results.get(id) === 'again')); refresh(); }, restart: () => { deal(deck); refresh(); },
  again: () => answer('again'), got: () => answer('got'),
};

app.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-do],[data-view]');
  if (!el) return;
  if (el.dataset.view) { view = el.dataset.view as View; if (view === 'flip') deal(); render(); } else actions[el.dataset.do!]?.(el);
});
app.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  if (['q', 'type', 'status', 'added', 'sort'].includes(el.id)) {
    const key = (el.id === 'q' ? 'query' : el.id) as keyof Choice;
    choice[key] = el.value;
    if (key === 'sort') { try { localStorage.setItem('sort', el.value); } catch { /* optional */ } }
    else if (key !== 'query') el.classList.toggle('on', el.value !== 'all');
    if (view === 'flip') deal();
    return refresh();
  }
  if (el.id === 'hint') { hint = el.checked; return refresh(); }
  const li = el.closest<HTMLElement>('.drafts > li');
  if (!li) return;
  const d = drafts[Number(li.dataset.i)];
  if (el.name === 'keep') {
    d.keep = el.checked; li.classList.toggle('skip', !el.checked);
    const n = drafts.filter((x) => x.keep).length, b = $<HTMLButtonElement>('#save')!;
    b.disabled = !n; b.textContent = `Save ${plural(n, 'word')}`;
  } else setField(d.word, el);
});
document.addEventListener('paste', (e) => {
  if (!store || demo || busy || drafts.length || $('dialog')) return;
  const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
  if (files.length) scanDialog(files);
});
document.addEventListener('keydown', (e) => {
  if (!store || view !== 'flip' || drafts.length || $('dialog') || (e.target as HTMLElement).matches('input, select') || at >= deck.length) return;
  if (e.key === 'ArrowLeft') actions.prev(app);
  if (e.key === 'ArrowRight') actions.next(app);
  if (e.key === '1') answer('again');
  if (e.key === '2') answer('got');
});
addEventListener('beforeunload', (e) => { if (drafts.length && !leaving) e.preventDefault(); });
// Pressing Back from Google's page can revive this one from memory.
addEventListener('pageshow', () => { leaving = false; });

const back = returnFromGoogle();
if (back === 'signed-in') {
  // Kept ready in case renewing is needed later; opening the words does not wait for it.
  void prepare().then((ok) => { googleReady = ok; if (!store && !busy) render(); });
  void attempt(async () => { await openStore(new DriveStore(accessToken)); restoreDrafts(); }, 'Opening your words…');
} else {
  if (back !== 'none') toast(back.error, true);
  render();
  void prepare().then((ok) => { googleReady = ok; if (!store) render(); });
}
