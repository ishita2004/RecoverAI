import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.stubEnv('VITE_API_URL', 'http://localhost:8000');
const { api, getToken } = await import('../src/api/client');
const { Login } = await import('../src/pages/Login');
const { fromMicrosoft, readAddress, toMicrosoft } = await import('../src/microsoft');

const here = window.location.origin, START = { ticket: 'T', nonce: 'N', client_id: 'APP', address: 'https://login.microsoftonline.com/DIR/oauth2/v2.0', back_to: here };
const leela = { id: 'U-3', email: '', name: 'Leela Nair', role: 'legal' as const, authority_limit_minor: 0, created_at: '' };
beforeEach(() => { vi.spyOn(api, 'microsoftStart').mockResolvedValue(START); });
afterEach(() => { cleanup(); fromMicrosoft()?.catch(() => {}); vi.unstubAllGlobals(); vi.restoreAllMocks(); sessionStorage.clear(); window.history.replaceState(null, '', '/'); });

/** Goes to Microsoft and comes back. */
const visit = async (answer: Record<string, string> = { code: 'C' }, state?: string) => {
  let address = ''; await toMicrosoft((a) => { address = a; });
  const asked = new URL(address).searchParams;
  window.history.replaceState(null, '', `/?${new URLSearchParams({ ...answer, state: state ?? asked.get('state')! })}`); readAddress();
  return asked;
};
const microsoft = (ok = true) => { const f = vi.fn(async (_url: string, _o: { body: URLSearchParams }) => ({ ok, json: async () => ({ id_token: 'ID' }) })); vi.stubGlobal('fetch', f); return f; };

test('the whole way: Microsoft, then the person', async () => {
  vi.spyOn(api, 'loginMode').mockResolvedValue({ mode: 'code', microsoft: true, removed: [] });
  const check = vi.spyOn(api, 'microsoftCheck').mockResolvedValue({ proof: 'P', name: 'Real Person', people: ['U-3', 'U-2'] });
  const person = vi.spyOn(api, 'microsoftPerson').mockResolvedValue('real-token'); vi.spyOn(api, 'me').mockResolvedValue(leela);
  const token = microsoft(), asked = await visit(), done = vi.fn();
  expect(Object.fromEntries(asked)).toMatchObject({ client_id: 'APP', nonce: 'N', response_type: 'code', code_challenge_method: 'S256', redirect_uri: here });
  expect(window.location.search).toBe(''); expect(window.location.hash).toBe('#/sign-in'); // The code is not in the address any more.
  render(<Login onSignIn={done} />);
  expect(await screen.findByText('Real Person')).toBeTruthy();
  const sent = token.mock.calls[0][1].body, hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sent.get('code_verifier')!)));
  expect(btoa(String.fromCharCode(...hash)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')).toBe(asked.get('code_challenge'));
  expect(sent.get('code')).toBe('C'); expect(check).toHaveBeenCalledExactlyOnceWith('T', 'ID');
  expect(screen.queryByRole('button', { name: /Asha Menon/ })).toBeNull(); // Only the allowed people.
  fireEvent.click(screen.getByRole('button', { name: 'Sign in as Leela Nair, legal' }));
  await waitFor(() => expect(done).toHaveBeenCalledWith(leela)); expect(person).toHaveBeenCalledWith('P', 'U-3'); expect(getToken()).toBe('real-token'); expect(sessionStorage.getItem('recoverai_microsoft')).toBeNull();
});

test('a wrong state, a refusal and no answer say what happened, and the other way still works', async () => {
  vi.spyOn(api, 'loginMode').mockResolvedValue({ mode: 'code', microsoft: true, removed: [] }); const check = vi.spyOn(api, 'microsoftCheck'), token = microsoft(false);
  await visit({ code: 'C' }, 'somebody-else'); await expect(fromMicrosoft()).rejects.toThrow('not started here');
  await visit({ error: 'access_denied' }); await expect(fromMicrosoft()).rejects.toThrow('did not allow'); expect(token).not.toHaveBeenCalled();
  await visit(); render(<Login onSignIn={vi.fn()} />);
  expect((await screen.findByRole('alert')).textContent).toContain('did not finish'); expect(check).not.toHaveBeenCalled(); expect(fromMicrosoft()).toBeNull();
  expect(await screen.findByRole('button', { name: 'Sign in with Microsoft' })).toBeTruthy(); expect(screen.getByRole('button', { name: 'Sign in as Asha Menon, specialist' })).toBeTruthy();
});

test('at another address it goes to the right one first', async () => {
  vi.spyOn(api, 'microsoftStart').mockResolvedValue({ ...START, back_to: 'http://localhost:8080' }); const open = vi.fn();
  await expect(toMicrosoft(open)).rejects.toThrow('works only at http://localhost:8080'); expect(open).toHaveBeenCalledExactlyOnceWith('http://localhost:8080/#/sign-in'); expect(sessionStorage.getItem('recoverai_microsoft')).toBeNull();
});

test('an ordinary address is left alone, and the button is there only when it is set up', async () => {
  window.history.replaceState(null, '', '/?code=1#/home'); readAddress(); expect(window.location.search).toBe('?code=1'); expect(fromMicrosoft()).toBeNull();
  const mode = vi.spyOn(api, 'loginMode').mockResolvedValue({ mode: 'code', microsoft: false, removed: [] }); render(<Login onSignIn={vi.fn()} />);
  await screen.findByRole('button', { name: 'Sign in as Asha Menon, specialist' }); expect(screen.queryByRole('button', { name: 'Sign in with Microsoft' })).toBeNull(); cleanup();
  mode.mockResolvedValue({ mode: 'microsoft', microsoft: true, removed: [] }); render(<Login onSignIn={vi.fn()} />);
  await screen.findByRole('button', { name: 'Sign in with Microsoft' }); expect(screen.queryByRole('button', { name: /Asha Menon/ })).toBeNull();
});
