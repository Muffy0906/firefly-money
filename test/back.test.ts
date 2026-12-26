// The back button above a page's title returns to the page it was opened from.
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { drawer, freshApp, open, startApp, stopApp, text, until, view } from './support/app';

beforeAll(async () => { await startApp(); await import('../app/src/core/events'); await import('../app/src/core/login'); });
beforeEach(freshApp);
afterAll(stopApp);
vi.setConfig({ testTimeout: 30000 });

const back = () => view().querySelector<HTMLAnchorElement>('a.back')!;
const title = () => text(view().querySelector('.head h1'));
const firstRow = () => view().querySelector<HTMLElement>('tr.click')!;

test('a payee opened from Payees goes back to Payees', async () => {
  await open('accounts?tab=expense');
  firstRow().click();
  await until(() => back() && back().dataset.steps, 'payee page');
  expect([back().getAttribute('href'), text(back())]).toEqual(['#/accounts?tab=expense', 'Payees']);
  back().click();
  await until(() => location.hash === '#/accounts?tab=expense' && title() === 'Accounts', 'payees');
});

test('it returns to whichever page you came from, past range changes on the way', async () => {
  await open('categories');
  location.hash = '#/accounts?tab=revenue';
  await until(() => title() === 'Accounts' && firstRow(), 'income sources');
  firstRow().click();
  await until(() => back()?.dataset.steps === '1', 'source page');
  location.hash += '?range=year';
  await until(() => back()?.dataset.steps === '2', 'last 12 months');
  back().click();
  await until(() => location.hash === '#/accounts?tab=revenue', 'income sources again');
});

test('a payee opened directly links to the payee list', async () => {
  await open('accounts?tab=expense');
  const id = firstRow().dataset.onclick!.match(/account\/(\w+)/)![1];
  history.replaceState(null, '', '#/');
  await open('account/' + id);
  expect([back().getAttribute('href'), text(back())]).toEqual(['#/accounts?tab=expense', 'Payees']);
});

test('Back leaves nothing open on top of the page it returns to, except a form with something typed in it', async () => {
  const App = window.App as any, goBack = async () => { history.back(); await until(() => title() === 'Budgets', 'budgets'); };
  const visit = async () => { await open('budgets'); location.hash = '#/categories'; await until(() => title().startsWith('Categories'), 'categories'); };
  await visit(); App.categoryForm(null); await until(() => drawer().classList.contains('open'), 'form');
  await goBack(); await until(() => !drawer().classList.contains('open'), 'sheet closed');
  await visit(); App.openPalette();
  await goBack(); await until(() => !document.documentElement.classList.contains('pal-open'), 'search closed');
  await visit(); App.categoryForm(null);
  await until(() => drawer().classList.contains('open'), 'form');
  const name = drawer().querySelector<HTMLInputElement>('form input:not([type=hidden])')!; name.value = 'Sample'; name.dispatchEvent(new Event('input', { bubbles: true }));
  await goBack();
  expect(drawer().classList.contains('open')).toBe(true);
  App.closeDrawer();
});
