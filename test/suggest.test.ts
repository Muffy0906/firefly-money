// @vitest-environment jsdom
import { beforeAll, expect, test } from 'vitest';

beforeAll(async () => { await import('../app/src/features/suggest'); });

test('a box with a datalist gets the themed list instead of the browser’s', () => {
  document.body.innerHTML = '<input list="dl"><datalist id="dl"><option value="Tea"><option value="Toys"></datalist>';
  const input = document.querySelector('input')!;
  input.getClientRects = () => [{}] as unknown as DOMRectList;
  let heard = 0;
  input.addEventListener('change', () => heard++);
  input.focus();
  expect(input.hasAttribute('list')).toBe(false);
  input.value = 'to';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  const rows = [...document.querySelectorAll<HTMLButtonElement>('.suggest button')];
  expect(rows.map(r => r.textContent)).toEqual(['Toys']);
  rows[0].click();
  expect([input.value, heard, document.querySelector('.suggest')]).toEqual(['Toys', 1, null]);
});

test('the color picker turns a hex code into shades and back', async () => {
  const { hexToHsv, hsvToHex } = await import('../app/src/features/colorpick');
  for (const hex of ['#000000', '#ffffff', '#a04b67', '#2f7a57', '#6a55b5']) expect(hsvToHex(hexToHsv(hex))).toBe(hex);
});
