import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { App } from '../src/App';
import { resetMock } from '../src/api/mock';
import { users } from '../src/api/mockData';
import { startPage, WORK } from '../src/roles';

beforeEach(() => { resetMock(); sessionStorage.clear(); window.location.hash = '#/sign-in'; });
afterEach(cleanup);
const signIn = async (role: string) => {
  render(<App />);
  await userEvent.click(screen.getByRole('button', { name: new RegExp(`^Sign in as .*, ${role}$`) }));
};
const menu = async () => within(await screen.findByRole('navigation', { name: 'Main' })).getAllByRole('button').map((b) => b.textContent);

test('every role has a person, a menu and a first page', () => {
  expect(users.map((u) => u.role).sort()).toEqual(Object.keys(WORK).sort());
  expect(Object.fromEntries(Object.keys(WORK).map((r) => [r, startPage(r as keyof typeof WORK)]))).toEqual(
    { specialist: 'my-day', manager: 'my-day', legal: 'my-day', finance: 'my-day', compliance: 'activity', admin: 'people' });
});

test.each(Object.entries(WORK))('%s sees only the pages of this role', async (role, work) => {
  await signIn(role);
  expect(await menu()).toEqual(['Home', ...work.pages.map(([, name]) => name)]);
});

test.each([['finance', 'new-claim'], ['legal', 'missed-money'], ['admin', 'cases/C-1042'], ['specialist', 'people'], ['compliance', 'my-day']])('%s cannot open %s from the address', async (role, page) => {
  await signIn(role);
  window.location.hash = `#/${page}`;
  expect(await screen.findByRole('heading', { name: 'This page is not for your role' })).toBeTruthy();
});

test('compliance reads the queue, without the button for a new claim', async () => {
  await signIn('compliance');
  await userEvent.click(await screen.findByRole('button', { name: 'Case queue' }));
  expect(await screen.findByText('You can read every case.')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'New claim' })).toBeNull();
  await userEvent.click(await screen.findByRole('link', { name: 'C-1042' }));
  expect(await screen.findByText(/^This waits for specialist/)).toBeTruthy();
  expect(screen.queryByText('Add documents')).toBeNull();
});
