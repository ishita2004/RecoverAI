import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

// A real API address, so the page asks which kind of sign-in is on.
vi.stubEnv('VITE_API_URL', 'http://localhost:8000');
const { api, getToken } = await import('../src/api/client');
const { Login } = await import('../src/pages/Login');
afterEach(() => { cleanup(); vi.restoreAllMocks(); sessionStorage.clear(); });

test('password sign-in: wrong, then right', async () => {
  vi.spyOn(api, 'loginMode').mockResolvedValue({ mode: 'password', microsoft: false, removed: [] });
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

test('pointing at an agent opens its card, and leaving closes it', () => {
  vi.spyOn(api, 'loginMode').mockResolvedValue({ mode: 'choose', microsoft: false, removed: [] });
  const { container } = render(<Login onSignIn={vi.fn()} />);
  const box = container.querySelector('.peek')!, prove = screen.getByRole('button', { name: 'Prove' });
  expect(box.className).not.toContain('open');
  fireEvent.mouseEnter(prove.closest('li')!);
  expect(box.className).toContain('open');
  expect(container.querySelector('.peek-card .on')!.textContent).toContain('A person confirms it');
  fireEvent.mouseLeave(box);
  expect(box.className).not.toContain('open');
  fireEvent.focus(screen.getByRole('button', { name: 'Collect' })); // With the keyboard.
  expect(container.querySelector('.peek-card .on')!.textContent).toContain('still open');
});

test.each([['specialist', 'Open my day', '#/my-day'], ['admin', 'Open people and access', '#/people']] as const)('Home works from any page for a %s, and leads on', async (role, start, next) => {
  const { App } = await import('../src/App');
  vi.spyOn(api, 'me').mockResolvedValue({ id: 'U-1', email: 'a@example.com', name: 'Asha Menon', role, authority_limit_minor: 0, created_at: '' });
  sessionStorage.setItem('recoverai_token', 'x');
  for (const page of ['no-such-page', 'cases/C-1/accident']) {
    window.location.hash = `#/${page}`;
    const { unmount } = render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Home' }));
    expect(window.location.hash).toBe('#/home');
    fireEvent.click((await screen.findAllByRole('button', { name: start }))[0]);
    expect(window.location.hash).toBe(next);
    unmount();
  }
});

test('sign-in with a code: the person, a wrong code, then the right one', async () => {
  vi.spyOn(api, 'loginMode').mockResolvedValue({ mode: 'code', microsoft: false, removed: ['U-4'] });
  const sendCode = vi.spyOn(api, 'sendCode').mockRejectedValueOnce(new Error('The email could not be sent.')).mockResolvedValue({ ticket: 'T1', sent_to: 'k•••@gmail.com', minutes: 5, again_seconds: 30 });
  const checkCode = vi.spyOn(api, 'checkCode').mockRejectedValueOnce(new Error('The code is wrong. You can try 4 more times.')).mockResolvedValue('real-token');
  vi.spyOn(api, 'me').mockResolvedValue({ id: 'U-3', email: '', name: 'Leela Nair', role: 'legal', authority_limit_minor: 0, created_at: '' });
  const done = vi.fn();
  render(<Login onSignIn={done} />);
  const leela = await screen.findByRole('button', { name: 'Sign in as Leela Nair, legal' });
  expect(screen.queryByRole('button', { name: /Tom Dsouza/ })).toBeNull();
  fireEvent.click(leela);
  expect((await screen.findByRole('alert')).textContent).toContain('could not be sent');
  expect(done).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Sign in as Leela Nair, legal' }));
  const box = await screen.findByLabelText('Code from the email') as HTMLInputElement;
  await waitFor(() => expect(screen.getByRole('button', { name: 'Sign in' })).toHaveProperty('disabled', false)); // The button is ready a moment after the box.
  expect(sendCode).toHaveBeenLastCalledWith('U-3');
  expect(screen.getByText('k•••@gmail.com')).toBeTruthy();
  expect(screen.getByRole('button', { name: /New code in/ })).toHaveProperty('disabled', true);
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(screen.getByRole('alert').textContent).toContain('all 6 digits');
  fireEvent.change(box, { target: { value: '12 34-56' } });
  expect(box.value).toBe('123456');
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await screen.findByText('The code is wrong. You can try 4 more times.');
  expect(box.value).toBe('');
  fireEvent.change(box, { target: { value: '654321' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await vi.waitFor(() => expect(done).toHaveBeenCalled());
  expect(checkCode).toHaveBeenLastCalledWith('T1', '654321');
  expect(getToken()).toBe('real-token');
});
