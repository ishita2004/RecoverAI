import { afterEach, expect, test, vi } from 'vitest';
import { loadNewVersion } from '../src/update';

const page = (file: string) => vi.fn().mockImplementation(async () => new Response(`<script type="module" crossorigin src="/assets/${file}"></script>`));
const runs = (file: string) => { const s = document.createElement('script'); s.setAttribute('type', 'text/plain'); s.setAttribute('src', `/assets/${file}`); document.head.append(s); };
afterEach(() => { document.head.innerHTML = ''; sessionStorage.clear(); vi.unstubAllGlobals(); });

test('an old page loads the new version, and only once', async () => {
  const reload = vi.fn();
  runs('index-old.js');
  vi.stubGlobal('fetch', page('index-new.js'));
  await loadNewVersion(reload);
  await loadNewVersion(reload);
  expect(reload).toHaveBeenCalledTimes(1);
  vi.stubGlobal('fetch', page('index-newer.js'));
  await loadNewVersion(reload);
  expect(reload).toHaveBeenCalledTimes(2);
});

test('the same version, no answer or a developer server: nothing happens', async () => {
  const reload = vi.fn(), ask = page('index-old.js');
  vi.stubGlobal('fetch', ask);
  await loadNewVersion(reload);
  expect(ask).not.toHaveBeenCalled();
  runs('index-old.js');
  await loadNewVersion(reload);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('gone')));
  await loadNewVersion(reload);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('busy', { status: 502 })));
  await loadNewVersion(reload);
  expect(reload).not.toHaveBeenCalled();
});
