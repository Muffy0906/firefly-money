import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// A stray closing brace makes the browser drop the rule after it, with no error anywhere
it('money.css has no unmatched braces', () => {
  const css = readFileSync('app/assets/money.css', 'utf8')
    .replace(/\/\*[\s\S]*?\*\/|"(\\.|[^"\\\n])*"|'(\\.|[^'\\\n])*'/g, m => m.replace(/[^\n]/g, ''));
  const stray: number[] = []; let depth = 0;
  css.split('\n').forEach((line, i) => {
    for (const c of line) if (c === '{') depth++; else if (c === '}') { if (depth) depth--; else stray.push(i + 1); }
  });
  expect({ stray, unclosed: depth }).toEqual({ stray: [], unclosed: 0 });
});
