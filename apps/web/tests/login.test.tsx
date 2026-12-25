import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

// A real API address, so the page asks which kind of sign-in is on.
vi.stubEnv('VITE_API_URL', 'http://localhost:8000');
const { api, getToken } = await import('../src/api/client');
const { Login } = await import('../src/pages/Login');
afterEach(() => { cleanup(); vi.restoreAllMocks(); sessionStorage.clear(); });

test('password sign-in: wrong, then right', async () => {
  vi.spyOn(api, 'loginMode').mockResolvedValue('password');
  const signIn = vi.spyOn(api, 'signIn').mockRejectedValueOnce(new Error('The email or the password is wrong.')).mockResolvedValue('secret-token');
  vi.spyOn(api, 'me').mockResolvedValue({ id: 'U-1', email: 'asha@example.com', name: 'Asha Menon', role: 'specialist', authority_limit_minor: 0, created_at: '' });
  const done = vi.fn();
  render(<Login onSignIn={done} />);
  fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'asha@example.com' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect((await screen.findByRole('alert')).textContent).toContain('password is wrong');
  expect((screen.getByLabelText('Password') as HTMLInputElement).value).toBe('');
  expect(screen.queryByRole('button', { name: /Sign in as/ })).toBeNull();
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'right one' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await vi.waitFor(() => expect(done).toHaveBeenCalled());
  expect(signIn).toHaveBeenLastCalledWith('asha@example.com', 'right one');
  expect(getToken()).toBe('secret-token');
});

test('an older API without this question still shows the people', async () => {
  vi.spyOn(api, 'loginMode').mockRejectedValue(new Error('no'));
  render(<Login onSignIn={vi.fn()} />);
  expect(await screen.findByRole('button', { name: 'Sign in as Asha Menon, specialist' })).toBeTruthy();
});
