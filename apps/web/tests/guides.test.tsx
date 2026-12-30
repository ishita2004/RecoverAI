import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api, ApiError } from '../src/api/client';
import type { GuideInfo } from '../src/api/types';
import { Guides } from '../src/pages/Guides';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const info = (id: string, title: string, mine: boolean): GuideInfo => ({ id, title, about: `About ${title}`, mine, roles: mine ? ['finance'] : ['legal', 'compliance'], parts: mine ? [{ key: 'a', title: 'A' }] : [] });

test('the guides of this role are links, and the others are only named', async () => {
  vi.spyOn(api, 'guides').mockResolvedValue({ items: [info('G-6', 'Payment guide', true), info('G-5', 'Court guide', false)] });
  render(<Guides />);
  expect((await screen.findByRole('link', { name: /Payment guide/ })).getAttribute('href')).toBe('#/guides/G-6');
  expect(screen.queryByRole('link', { name: /Court guide/ })).toBeNull();
  expect(screen.getByText('For other roles: Court guide (legal).')).toBeTruthy();
});

test('one guide marks the part that an answer used', async () => {
  vi.spyOn(api, 'guides').mockResolvedValue({ items: [] });
  vi.spyOn(api, 'guide').mockResolvedValue({ id: 'G-2', title: 'Word list', about: 'Words', roles: ['finance'], parts: [{ key: 'waiver', title: 'Waiver', text: 'It gives up a right.' }, { key: 'salvage', title: 'Salvage', text: 'What is left.' }] });
  render(<Guides id="G-2" part="waiver" />);
  expect((await screen.findByRole('heading', { name: 'Waiver' })).parentElement!.className).toBe('found');
  expect(screen.getByRole('heading', { name: 'Salvage' }).parentElement!.className).toBe('');
});

test('a guide of another role shows the reason', async () => {
  vi.spyOn(api, 'guides').mockResolvedValue({ items: [] });
  vi.spyOn(api, 'guide').mockRejectedValue(new ApiError(403, 'not_allowed', 'This guide is not for your role (finance).'));
  render(<Guides id="G-5" />);
  expect(await screen.findByText(/not for your role/)).toBeTruthy();
});
