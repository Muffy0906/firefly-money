import { html } from '../core/html';
import { t } from '../core/spanish';
import { FOCUS_VIEWS } from '../core/router';
import { type Grade, TREND_WORD } from '../features/scorecard';
import { loadScore } from '../pages/scorecard';
import { arrow, card, cards, head, none, numbers, type Row, rows } from './parts';

/* Money scorecard: how many of the six ratings are strong and which way they are going, then each with its reason. */
const TONE: Row['tone'][] = ['over', 'warn', undefined, 'good'];
FOCUS_VIEWS.scorecard = async (r, paint) => {
  const s = await loadScore();
  if (!s || s.fresh) return paint(html`${head('Money scorecard')}<section class="panel">${none(s ? 'Your ratings appear after about 3 months of history. Until then, categorize what you buy and let it build.' : 'Firefly isn’t answering, so nothing is shown.')}</section>`);
  const n = (f: (g: Grade) => boolean) => s.grades.filter(f).length, count = (key: string, label: string, v: number) => ({ key, label, value: String(v) });
  const row = (g: Grade): Row => ({
    name: t(g.name), sub: g.reason, value: g.rating, pct: (g.rank + 1) * 25, tone: TONE[g.rank], href: g.href,
    note: g.trend && g.trend !== 'same' ? html`<span title="${TREND_WORD[g.trend]} against the 6 months before">${arrow(g.trend === 'up', g.trend !== 'up')}</span>` : '',
  });
  paint(html`${head('Money scorecard')}${
    numbers('scorecard', [{ key: 'strong', label: 'Strong', value: String(n(g => g.rank === 3)), sub: 'of ' + s.grades.length },
      count('up', 'Improving', n(g => g.trend === 'up')), count('down', 'Dipping', n(g => g.trend === 'down'))])
    }${
    cards(card('Your ratings', rows(s.grades.map(row), { two: true })))}`);
};
