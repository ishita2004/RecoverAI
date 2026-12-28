import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// Both files load on every page. A name with its own style in both files changes a box on another page.
const names = (file: string) => new Set([...readFileSync(file, 'utf8').matchAll(/(?:^|\})\.([\w-]+)\{/gm)].map((m) => m[1]));

test('no style name is used in both style files', () => {
  const main = names('src/styles.css');
  expect(main.size).toBeGreaterThan(20);
  // The case page changes the tabs a little on purpose.
  expect([...names('src/case.css')].filter((n) => main.has(n) && n !== 'tabs')).toEqual([]);
});
