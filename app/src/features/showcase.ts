import { type Html, html, htmlList } from '../core/html';

/* ================= The pictures in What's new =================
   A release with a lot to show gets a hero and a tile per change in place of the plain list (features/whatsnew.ts). The
   pictures are small drawings made of markup, so they wear the reader's own theme, language and text size. Every figure in
   them is made up. Each plays once when it scrolls into view, and again under the mouse; with Reduce motion it simply
   shows how it ends. Their look is under "What's new: the pictures" in money.css. */
export type Tile = { pic: string, title: string, text: string, wide?: boolean, act?: [what: string, label: string] };
export type Show = { title: string, text: string, tiles: Tile[], also: string[] };

const line = (d: string) => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d.split('|').map(p => html`<path d="${p}"/>`)}</svg>`;
const HOME = 'M4 11l8-7 8 7|M6 10v10h12V10', LIST = 'M5 7h14M5 12h14M5 17h9', PIE = 'M12 4a8 8 0 1 0 8 8h-8z', DOTS = 'M6 12h.01M12 12h.01M18 12h.01', PLUS = 'M12 6v12M6 12h12', TICK = 'M6 12.5l4 4 8-9';
const bars = (n: number) => htmlList(Array.from({ length: n }, () => html`<i class="wn-ln"></i>`));

/* ---------- The hero: a small Overview in your theme, and the same one in Soft over it ---------- */
const DAYS = [38, 62, 30, 84, 52, 100, 46];
const overview = (tag: Html) => html`<div class="wn-app"><strong>Overview</strong>
<div class="wn-card wn-net"><span>Net worth</span><b>$48,250</b><svg viewBox="0 0 200 48" preserveAspectRatio="none" aria-hidden="true"><path class="fill" d="M0 40 C24 38 32 28 56 30 S92 18 116 22 S160 8 200 6 V48 H0Z"/><path class="edge" d="M0 40 C24 38 32 28 56 30 S92 18 116 22 S160 8 200 6"/></svg></div>
<div class="wn-card"><span>Spent so far</span><b>$1,284</b><div class="wn-days">${htmlList(DAYS.map(h => html`<i style="height:${h}%"></i>`))}</div></div>
<div class="wn-card"><span>Safe to spend</span><b>$42</b><div class="wn-gauge"><i></i></div></div>
<i class="wn-plus">${line(PLUS)}</i>${tag}</div>`;
// In Soft already: nothing to compare it with, and nothing to try
export function hero(show: Show, eyebrow: Html, close: Html, soft: boolean) {
  return html`<section class="wn-hero"><i class="wn-soft wn-ground"></i><div class="wn-soft wn-say"><div class="eyebrow">${eyebrow}</div><h3 id="wnTitle">${show.title}</h3><p><span>${show.text}</span>${soft ? '' : html` <span>Drag the handle to compare.</span>`}</p>${
    soft ? html`<p class="wn-hint">You’re already using it.</p>`
      : html`<button type="button" class="wn-try" data-onclick="App.whatsNewGo('soft')">Try now</button><p class="wn-hint">Nothing is saved until you say so.</p>`
  }</div><div class="wn-stage${soft ? '' : ' wn-both'}"><div class="wn-yours" aria-hidden="true">${soft ? '' : overview(html`<em>Your theme</em>`)}</div><div class="wn-soft wn-new" aria-hidden="true">${
    overview(html`<em>Soft</em>`)}</div>${
    soft ? '' : html`<i class="wn-grip" aria-hidden="true">${line('M9 7l-5 5 5 5|M15 7l5 5-5 5')}</i><input type="range" min="0" max="100" value="100" aria-label="Compare your theme with Soft">`
  }</div>${close}</section>`;
}

/* ---------- One drawing per change ---------- */
const WORDS: [lang: string, word: string][] = [['it', 'Panoramica'], ['en', 'Overview'], ['es', 'Resumen'], ['de', 'Übersicht'], ['zh-CN', '概览'], ['zh-TW', '概覽']];
const PAID: [name: string, cat: string][] = [['Corner Café', 'Coffee'], ['Corner Café', 'Coffee'], ['Corner Café', 'Coffee']];
const PICS: Record<string, () => Html> = {
  focus: () => html`<div class="wn-busy">${htmlList(Array.from({ length: 8 }, () => html`<div class="wn-card">${bars(2)}</div>`))}</div>
<div class="wn-calm"><div><span>Spent so far</span><b>$1,284</b></div><div><span>Safe to spend</span><b>$42</b></div><div><span>Net worth</span><b>$48,250</b></div><svg viewBox="0 0 200 40" preserveAspectRatio="none"><path class="edge" d="M0 34 C30 32 44 20 72 24 S120 10 144 14 S180 6 200 4"/></svg></div>`,
  phone: () => html`<div class="wn-page">${bars(5)}</div><div class="wn-bar"><i class="wn-half l">${line(HOME)}${line(LIST)}<s></s></i><i class="wn-plus">${line(PLUS)}</i><i class="wn-half r">${line(PIE)}${line(DOTS)}</i></div>`,
  filing: () => html`<ul class="wn-rows">${htmlList(PAID.map(([name, cat]) => html`<li><span data-user-content>${name}</span><em data-user-content>${cat}</em></li>`))}<li class="next"><span data-user-content>Corner Café</span><em class="on">${
    line(TICK)}<span data-user-content>Coffee</span></em></li></ul>`,
  menu: () => html`<ul class="wn-rows"><li><span data-user-content>Bakery</span><b>$24.00</b></li></ul><div class="wn-menu"><span>Open</span><span class="on">Change category</span><span>Copy amount</span></div><i class="wn-hand">${line('M6 4l11 6.5-4.8 1.2-2 4.6z')}</i>`,
  short: () => html`<div class="wn-long"><span>Before</span><div class="wn-sheet">${bars(9)}</div></div><div class="wn-long now"><span>Now</span><div class="wn-sheet">${bars(9)}</div></div>`,
  trust: () => html`<div class="wn-card was"><span>Before</span><b>$0.00</b></div><div class="wn-card now"><span>Now</span><b>Couldn’t load this.</b><u>Try again</u></div>`,
  words: () => html`<div class="wn-words" data-user-content>${htmlList(WORDS.map(([lang, w]) => html`<i lang="${lang}">${w}</i>${lang === 'it' ? html`<hr>` : ''}`))}</div>`,
  server: () => html`<div class="wn-net3"><i>${line('M8 3h8v18H8z|M11 18h2')}</i><s></s><i class="on">${line('M6 11h12v9H6z|M8.5 11V8a3.5 3.5 0 0 1 7 0v3')}</i><s></s><i>${line('M5 5h14v6H5z|M5 13h14v6H5z|M8 8h.01M8 16h.01')}</i></div>`,
};
export const tiles = (show: Show) => html`<ul class="wn-tiles">${htmlList(show.tiles.map(t => html`<li class="wn-tile${t.wide ? ' two' : ''}"><div class="wn-pic pic-${t.pic}" aria-hidden="true">${PICS[t.pic]()}</div><strong>${
  t.title}</strong><p>${t.text}</p>${t.act ? html`<button type="button" class="btn small" data-onclick="App.whatsNewGo('${t.act[0]}')">${t.act[1]}</button>` : ''}</li>`))}</ul>
<div class="wn-also"><strong>Also new</strong><ul>${htmlList(show.also.map(a => html`<li>${a}</li>`))}</ul></div>`;

/* ---------- Bringing it to life ---------- */
const replay = (pic: Element) => { pic.classList.add('play'); pic.getAnimations?.({ subtree: true }).forEach(a => { a.currentTime = 0; a.play(); }); };
export function play(d: HTMLElement) {
  const range = d.querySelector<HTMLInputElement>('.wn-stage input'), stage = d.querySelector<HTMLElement>('.wn-stage')!;
  if (range) {
    const cut = (v: number) => stage.style.setProperty('--wn-cut', String(v / 100));
    range.oninput = () => { stage.classList.add('held'); cut(+range.value); };
    // It opens in your theme, then Soft slides over most of it (money.css times the move)
    setTimeout(() => { if (!stage.classList.contains('held')) { range.value = '32'; cut(32); } }, 450);
  }
  const seen = new IntersectionObserver(list => list.forEach(e => { if (e.isIntersecting) { seen.unobserve(e.target); replay(e.target); } }), { root: d.querySelector('.wn-scroll'), threshold: .6 });
  d.querySelectorAll('.wn-pic').forEach(p => {
    seen.observe(p);
    p.closest('.wn-tile')!.addEventListener('pointerenter', e => { if ((e as PointerEvent).pointerType === 'mouse' && p.getAnimations?.({ subtree: true }).every(a => a.playState === 'finished')) replay(p); });
  });
}
