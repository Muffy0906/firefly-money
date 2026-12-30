import { type Html, html, htmlList } from '../core/html';
import { App, S, el, isoDate, locale } from '../core/base';
import { type Account, isAsset, isCard, isLiab } from '../core/lists';
import { type Offer, nlComplete, nlParse, plainWords } from './nlparse';

/* ================= The Describe it box =================
   What was understood shows as chips in the text itself: a layer over the box holds the same line of text, unseen, with a
   tint around each word that was read, and after the cursor the rest of a name being typed. The box stays a plain text
   field, so the cursor, selecting and a phone's keyboard work as anywhere. Every chip can be changed: an account, payee,
   category or tag opens a list, a date or time its own picker, and an amount is selected to type another. */
export type MarkKind = 'Amount' | 'Date' | 'Time' | 'Type' | 'Account' | 'From' | 'To' | 'Payee' | 'Category' | 'Tag';
// s and e: where its words are in the text. is: what they were read as (an account's id, a name or a date). done: a whole
// name, a chip even with the cursor still at its end. near: payees with these words, cards: accounts that have one of them
export type Mark = { s: number, e: number, kind: MarkKind, is: string, done?: boolean, near?: string[], cards?: { id: string, s: number, e: number }[] };

const box = () => el<HTMLInputElement>('nlq');
const atEnd = (q: HTMLInputElement) => q.selectionStart === q.value.length && q.selectionEnd === q.value.length;
let offer: Offer | null = null;

/* ---------- The list behind a chip: a native one, unseen over it, so a phone shows its own picker and the keys work ---------- */
type Option = [value: string, label: string];
const group = (label: string, list: Option[]) => list.length ? html`<optgroup label="${label}">${htmlList(list.map(([v, l]) => html`<option value="${v}">${l}</option>`))}</optgroup>` : '';
const accounts = (ok: (a: Account) => boolean) => S.lists!.own.filter(ok).map((a): Option => ['acc:' + a.id, a.name]);
const named = (kind: string, list: { name: string }[]) => list.map((x): Option => [kind + ':' + x.name, x.name]);
function control(m: Mark, text: string): Html {
  const L = S.lists!, words = text.slice(m.s, m.e);
  const select = (now: string, groups: (Html | '')[]) => html`<select aria-label="${m.kind}" data-now="${now}" data-onchange="App.nlPick(this)">${htmlList(groups)}</select>`;
  switch (m.kind) {
    case 'Account': case 'From': case 'To':
      return select('acc:' + m.is, [group('Bank accounts', accounts(a => isAsset(a) && !isCard(a))), group('Credit cards', accounts(isCard)), group('Loans & debts', accounts(isLiab)),
        group('Store or person', [['shop:', words]])]);
    case 'Payee': {
      const near = m.near || [], rest = (S.form.type === 'deposit' ? L.revenue : L.expense).filter(a => !near.includes(a.name));
      return select('name:' + m.is, [group('Store or person', named('name', [...near.map(name => ({ name })), ...rest])), group('Account', (m.cards || []).map((c): Option => ['acc:' + c.id, L.byId[c.id]?.name || '']))]);
    }
    case 'Category': return select('cat:' + m.is, [group('Category', named('cat', L.categories.some(c => c.name === m.is) ? L.categories : [{ name: m.is }, ...L.categories]))]);
    case 'Tag': return select('tag:' + m.is, [group('Tag', named('tag', L.tags.some(t => t.name === m.is) ? L.tags : [{ name: m.is }, ...L.tags]))]);
    case 'Date': return html`<input type="date" aria-label="Date" value="${m.is}" required data-onchange="App.nlPick(this)">`;
    case 'Time': return html`<input type="time" aria-label="Time" value="${m.is}" required data-onchange="App.nlPick(this)">`;
    default: return html`<button type="button" aria-label="${m.kind}" data-onclick="App.nlSelect(${m.s},${m.e})"></button>`;
  }
}

/* ---------- Drawing it ---------- */
const TYPE = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontFeatureSettings', 'fontVariantNumeric', 'fontOpticalSizing', 'letterSpacing', 'wordSpacing'] as const;
const EDGE = 4;      // how far a chip reaches past its words, so the first one isn't cut off
export function nlDraw() {
  const q = box(), f = S.form; if (!q || !f || !S.lists) return;
  q.parentElement!.querySelector('.nlover')?.remove();
  const text = q.value, marks: Mark[] = text && text === f.nl && f.nlMarks || [];
  offer = q.scrollWidth > q.clientWidth ? null : nlComplete(text, f.type);      // a full box has no room to show one
  if (!offer && !marks.length) return;
  let at = 0;
  const gap = (to: number) => { const t = text.slice(at, to); at = to; return html`<span aria-hidden="true">${t}</span>`; };
  const line = marks.map((m, k) => html`${gap(m.s)}<span class="nlmark" data-k="${k}"><span aria-hidden="true">${gapless(m)}</span>${control(m, text)}</span>`);
  function gapless(m: Mark) { at = m.e; return text.slice(m.s, m.e); }
  const over = document.createElement('div'); over.className = 'nlover'; over.dataset.userContent = '';
  over.innerHTML = String(html`<div class="nlline">${htmlList(line)}${gap(text.length)}${offer ? html`<b class="nlghost" aria-hidden="true">${offer.rest}</b>` : ''}</div>`);
  over.querySelectorAll('select').forEach(s => { s.value = s.dataset.now!; });
  const css = getComputedStyle(q), run = over.firstElementChild as HTMLElement, px = (v: string) => parseFloat(v) || 0;
  for (const k of TYPE) run.style[k] = css[k];
  run.style.paddingLeft = EDGE + 'px';
  // from its borders and padding: clientLeft and clientWidth of a text field differ between browsers
  const left = px(css.borderLeftWidth) + px(css.paddingLeft), right = px(css.borderRightWidth) + px(css.paddingRight);
  Object.assign(over.style, { top: q.offsetTop + 'px', height: q.offsetHeight + 'px', left: q.offsetLeft + left - EDGE + 'px', width: q.offsetWidth - left - right + 2 * EDGE + 'px' });
  over.querySelectorAll('button').forEach(b => b.addEventListener('mousedown', e => e.preventDefault()));
  const ghost = over.querySelector('.nlghost');
  ghost?.addEventListener('mousedown', e => e.preventDefault());      // the box keeps the cursor, and a phone its keyboard
  ghost?.addEventListener('click', () => { q.setSelectionRange(q.value.length, q.value.length); nlAccept(q); });
  q.after(over); follow(); requestAnimationFrame(follow);
}
// Scrolls along with a long line. The chip the cursor is in is being typed or edited, so it's fainter and doesn't open its list (.now in money.css)
function follow() {
  const q = box(), over = q?.parentElement!.querySelector<HTMLElement>('.nlover'); if (!q || !over) return;
  (over.firstElementChild as HTMLElement).style.transform = q.scrollLeft ? 'translateX(' + -q.scrollLeft + 'px)' : '';
  const a = q.selectionStart ?? 0, b = q.selectionEnd ?? 0, marks: Mark[] = S.form?.nlMarks || [];
  over.querySelectorAll<HTMLElement>('.nlmark').forEach(n => {
    const m = marks[Number(n.dataset.k)]; n.classList.toggle('now', !!m && b >= m.s && a <= m.e && !(m.done && a === m.e));
  });
  over.classList.toggle('mid', !atEnd(q));
}
document.addEventListener('selectionchange', follow);
document.addEventListener('scroll', e => { if ((e.target as Element).id === 'nlq') follow(); }, true);
// Safari sends no scroll event when the box goes back to its start as the cursor leaves it
document.addEventListener('focusout', e => { if ((e.target as Element).id === 'nlq') requestAnimationFrame(follow); });
addEventListener('resize', () => { if (box()) nlDraw(); });

/* ---------- Taking the name on offer, and changing a chip ---------- */
function nlAccept(q: HTMLInputElement) {
  if (!offer || !atEnd(q) || !q.parentElement?.querySelector('.nlghost')) return false;
  q.value = q.value.slice(0, offer.at) + offer.name + ' ';      // ready for the next word
  q.setSelectionRange(q.value.length, q.value.length);
  nlParse(q.value);
  return true;
}
function nlSelect(s: number, e: number) { const q = box(); q.focus(); q.setSelectionRange(s, e); }
const quoted = (s: string) => /\s/.test(s) ? '"' + s + '"' : s;
// A picked date the way people type it, in the order the date locale has day and month (read back by nldate.ts)
function dateWords(iso: string) {
  const now = new Date(), day = (back: number, years = 0) => isoDate(new Date(now.getFullYear() - years, now.getMonth(), now.getDate() - back, 12));
  if (iso === day(0)) return 'today'; if (iso === day(1)) return 'yesterday';
  const [y, m, d] = iso.split('-').map(Number), parts = new Intl.DateTimeFormat(locale()).formatToParts(new Date(2000, 10, 22)).map(p => p.type);
  return (parts.indexOf('day') < parts.indexOf('month') ? d + '/' + m : m + '/' + d) + (iso < day(0) && iso > day(0, 1) ? '' : '/' + y);
}
// The words are changed to what was picked. What they mean is kept with the form too, as a name can be both an account and a payee
function nlPick(c: HTMLSelectElement | HTMLInputElement) {
  const f = S.form, marks: Mark[] = f?.nlMarks || [], m = marks[Number(c.closest<HTMLElement>('.nlmark')!.dataset.k)]; if (!f || !m || !c.value) return;
  const text: string = f.nl || '', fix = f.nlFix ||= { words: {}, names: {} };
  const cut = c.value.indexOf(':'), own = m.kind === 'Date' || m.kind === 'Time';      // a picker's value is the value itself
  const kind = own ? m.kind.toLowerCase() : c.value.slice(0, cut), v = own ? c.value : c.value.slice(cut + 1);
  let { s, e } = m, words = text.slice(s, e);
  if (kind === 'date') words = dateWords(v);
  else if (kind === 'time') words = v;
  else if (kind === 'cat') words = '#' + quoted(v);
  else if (kind === 'tag') words = '@' + quoted(v);
  else if (kind === 'shop') fix.words[plainWords(words)] = '';
  else if (kind === 'name') { words = v; fix.words[plainWords(v)] = ''; fix.names[plainWords(v)] = v; }
  else {
    const card = m.cards?.find(x => x.id === v); if (card) ({ s, e } = card);
    words = S.lists!.byId[v].name; fix.words[plainWords(words)] = v;
  }
  let next = text.slice(0, s) + words + text.slice(e);
  // a payee can be typed in two places ("corner 12 cafe"): the one name takes the place of both
  if (kind === 'name') for (const x of marks.filter(x => x.kind === 'Payee' && x !== m).sort((a, b) => b.s - a.s)) {
    next = x.s > m.s ? next.slice(0, x.s + words.length - (e - s)) + next.slice(x.e + words.length - (e - s)) : next.slice(0, x.s) + next.slice(x.e);
  }
  next = next.replace(/ {2,}/g, ' ');
  const q = box(); q.value = next;
  nlParse(next, false, true);
  // the keyboard stays where it was, on the chip that was changed
  const now: Mark[] = f.nlMarks || [], i = now.findIndex(x => x.e > Math.min(s, next.length - 1));
  document.querySelector<HTMLElement>(`.nlmark[data-k="${i}"] :is(select, input)`)?.focus({ preventScroll: true });
}

const methods = {
  nlDraw,
  nlAccept,
  nlSelect,
  nlPick,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
