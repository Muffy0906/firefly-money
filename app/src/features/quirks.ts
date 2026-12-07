import { LS } from '../core/helpers';
import { toast } from '../core/dom';

/* ================= Quirks: small touches of personality =================
   1. Entry milestones: the 1st, 10th, 50th, 100th… transaction added on this device gets a warmer toast than "added".
   2. Coin flip: tap the "Money" name five times quickly and it flips a coin. Nothing is saved or sent. */
const MILESTONES: Record<number, string> = {
  1: 'First one in the books',
  10: 'Ten entries in · the habit is forming',
  50: 'Fifty entries · you know where it all goes',
  100: 'Entry #100 · a proper ledger now',
  250: 'Entry #250 · nothing gets past you',
  500: 'Entry #500 · seriously tidy books',
  1000: 'Entry #1000 · legend'
};
export const milestoneLine = (n: number) => MILESTONES[n] || '';
// Counts one more added transaction on this device and returns the milestone line to show, if this one earned it
export function countAdded(): string {
  const n = (Number(LS.get('addedCount', 0)) || 0) + 1;
  LS.set('addedCount', n);
  return milestoneLine(n);
}

const FLIPS = ['Heads · spend it', 'Tails · save it'];
export const flipLine = (r: number) => FLIPS[r < 0.5 ? 0 : 1];
let taps = 0, tapT = 0;
if (typeof document !== 'undefined') document.addEventListener('click', e => {
  const b = e.target instanceof Element ? e.target.closest('.brand > span') : null;
  if (!b) return;
  const now = Date.now(); taps = now - tapT < 700 ? taps + 1 : 1; tapT = now;
  if (taps < 5) return;
  taps = 0;
  const s = b as HTMLElement;
  s.classList.remove('coin'); void s.offsetWidth; s.classList.add('coin');
  s.addEventListener('animationend', () => s.classList.remove('coin'), { once: true });
  toast(flipLine(Math.random()));
});
