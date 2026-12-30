import { expect, test, vi } from 'vitest';

vi.stubEnv('VITE_API_URL', '/api'); // As in Docker.
const { api, mockLogin, otherSideUrl, usingMock } = await import('../src/api/client');

test('the API is asked at the address the page was opened with', async () => {
  const ask = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"mode":"code","removed":[]}'));
  expect((await api.loginMode()).mode).toBe('code');
  expect(ask.mock.calls[0][0]).toBe(`${window.location.origin}/api/login`);
  expect([usingMock, mockLogin, otherSideUrl]).toEqual([false, true, `${window.location.origin}/api/other-side`]);
});
