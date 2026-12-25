import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

// A change on a line of thousands of characters can't be reviewed. Only an icon's outline, which is one piece, may be that long.
const dirs = ['app/src/core', 'app/src/features', 'app/src/pages', 'app/src/focus', 'app/src/demo', 'gateway', 'dev'];

it('has no line too long to review', () => {
  const long = dirs.flatMap(d => readdirSync(d).filter(f => /\.tsx?$/.test(f)).flatMap(f => readFileSync(d + '/' + f, 'utf8').split('\n')
    .flatMap((l, i) => l.length > 600 && !l.includes(' d="M') ? [`${d}/${f}:${i + 1} has ${l.length} characters`] : [])));
  expect(long).toEqual([]);
});
