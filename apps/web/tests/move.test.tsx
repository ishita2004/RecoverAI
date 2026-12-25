import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../src/api/client';
import { go, useRoute } from '../src/hooks';
import { Cheat } from '../src/pages/Cheat';
import { Finder } from '../src/pages/Finder';

afterEach(() => { cleanup(); delete (document as { startViewTransition?: unknown }).startViewTransition; window.location.hash = ''; });
const Page = () => <p>{useRoute().join('/') || 'start'}</p>;

test('a page change is one move, and the extra change happens in the same move', async () => {
  const moves: string[] = [];
  document.startViewTransition = ((change: () => Promise<void>) => {
    moves.push(screen.getByText(/./, { selector: 'p' }).textContent!);
    const done = act(change);
    return { ready: Promise.reject(new Error('skipped')), finished: Promise.resolve(done), updateCallbackDone: done, skipTransition() {} };
  }) as unknown as typeof document.startViewTransition;
  render(<Page />);
  const also = vi.fn();
  go('results', also);
  expect(also).not.toHaveBeenCalled(); // It waits for the move, so the old page does not change first.
  expect(await screen.findByText('results')).toBeTruthy();
  expect(also).toHaveBeenCalledTimes(1);
  expect(moves).toEqual(['start']);
  await act(async () => { go('results', also); }); // The same page: no new address, but the change still happens.
  expect(also).toHaveBeenCalledTimes(2);
});

test('without support the page just changes', async () => {
  render(<Page />);
  go('cheat');
  expect(await screen.findByText('cheat')).toBeTruthy();
});

test.each([['Missed money', 'finder', Finder], ['Try to cheat it', 'cheatTarget', Cheat]] as const)('%s: loading does not look like a missing API', async (_, call, Part) => {
  let answer!: (v: null) => void;
  vi.spyOn(api, call).mockReturnValue(new Promise<null>((r) => { answer = r; }));
  render(<Part />);
  expect(screen.getByText('Loading')).toBeTruthy();
  expect(screen.queryByText(/needs the API/)).toBeNull();
  answer(null);
  expect(await screen.findByText(/needs the API/)).toBeTruthy();
});
