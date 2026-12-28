import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api } from '../src/api/client';
import type { Notice } from '../src/api/types';
import { ago, Bell } from '../src/components/Bell';

const notice = (n: number, more: Partial<Notice> = {}): Notice => ({ id: `decide-P-${n}`, kind: 'decide', case_id: `C-${n}`, name: 'Sample Ltd', title: `Decision ${n}`, text: 'Please look.', at: '2026-12-28T10:00:00Z', read: false, ...more });
let items: Notice[];
const answer = () => ({ items: [...items], new: items.filter((n) => !n.read).length });
const later = () => act(() => vi.advanceTimersByTimeAsync(4100));

beforeEach(() => {
  vi.useFakeTimers();
  window.location.hash = '';
  vi.spyOn(api, 'notices').mockImplementation(async () => answer());
  vi.spyOn(api, 'noticesRead').mockImplementation(async (ids) => { items = items.map((n) => (ids.includes(n.id) ? { ...n, read: true } : n)); return answer(); });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

test('the bell shows the number, the list, and opens the case', async () => {
  items = [notice(1), notice(2, { read: true })];
  render(<Bell />);
  await act(async () => {});
  expect(document.title).toBe('(1) RecoverAI');
  expect(screen.queryByText('Decision 1')).toBeNull(); // What was already there does not pop up.
  fireEvent.click(screen.getByRole('button', { name: 'Notifications, 1 new' }));
  const list = within(screen.getByRole('region', { name: 'Notifications' }));
  expect(list.getAllByRole('img', { name: 'New' })).toHaveLength(1);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Notifications, 1 new' }));
  await act(async () => { fireEvent.click(screen.getByText('Decision 1')); });
  expect(window.location.hash).toBe('#/cases/C-1');
  expect(screen.getByRole('button', { name: 'Notifications' })).toBeTruthy();
  expect(document.title).toBe('RecoverAI');
});

test('something new pops up once, and goes away by itself or when the work is done', async () => {
  items = [];
  render(<Bell />);
  await act(async () => {});
  items = [notice(1)];
  await later();
  expect(within(screen.getByRole('status')).getByText('Decision 1')).toBeTruthy();
  await act(() => vi.advanceTimersByTimeAsync(10500));
  expect(screen.queryByText('Decision 1')).toBeNull();
  items = [notice(2), ...items];
  await later();
  expect(screen.getByText('Decision 2')).toBeTruthy();
  items = [notice(1)]; // Somebody decided it.
  await later();
  expect(screen.queryByText('Decision 2')).toBeNull();
});

test('more than one pop-up at a time, newest last, and each can be closed', async () => {
  items = [];
  render(<Bell />);
  await act(async () => {});
  items = [4, 3, 2, 1].map((n) => notice(n));
  await later();
  const names = () => within(screen.getByRole('status')).queryAllByText(/^Decision/).map((e) => e.textContent);
  expect(names()).toEqual(['Decision 2', 'Decision 3', 'Decision 4']);
  fireEvent.click(within(screen.getByRole('status')).getAllByRole('button', { name: 'Close' })[1]);
  expect(names()).toEqual(['Decision 2', 'Decision 4']);
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Open C-4' })); });
  expect(window.location.hash).toBe('#/cases/C-4');
});

test('on another page a desktop pop-up is shown, also for the open case, and a click opens it', async () => {
  const shown: { title: string; body: string; onclick?: () => void }[] = [];
  vi.stubGlobal('Notification', class { static permission = 'granted'; static requestPermission = async () => 'granted'; onclick?: () => void; close() {} constructor(title: string, o: { body: string }) { shown.push(Object.assign(this, { title, body: o.body })); } });
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  items = [];
  render(<Bell openCase="C-1" />);
  await act(async () => {});
  expect(shown).toHaveLength(0);
  items = [notice(1, { text: '“We agree.”' })];
  await later();
  await later();
  expect(shown).toHaveLength(1);
  expect([shown[0].title, shown[0].body]).toEqual(['Sample Ltd (C-1)', 'Decision 1\n“We agree.”']);
  expect(api.noticesRead).not.toHaveBeenCalled(); // Nobody has seen it yet.
  hidden.mockReturnValue(false);
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  expect(api.noticesRead).toHaveBeenCalledWith(['decide-P-1']); // The person came back, and the case is on the screen.
  await act(async () => shown[0].onclick!());
  expect(window.location.hash).toBe('#/cases/C-1');
  vi.unstubAllGlobals();
});

test('the person turns desktop pop-ups on, and the browser may refuse', async () => {
  const Fake = class { static permission = 'default'; static requestPermission = vi.fn(async () => { Fake.permission = 'denied'; return 'denied'; }); };
  vi.stubGlobal('Notification', Fake);
  items = [];
  render(<Bell />);
  await act(async () => {});
  expect(Fake.requestPermission).not.toHaveBeenCalled(); // Never without a click.
  fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Turn on' })); });
  expect(screen.getByText(/Your browser blocks pop-ups/)).toBeTruthy();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Play a sound' }));
  expect(localStorage.getItem('recoverai_sound')).toBe('off');
  localStorage.clear();
  vi.unstubAllGlobals();
});

test('no pop-up for the case on the screen or during the demo, and the open case counts as read', async () => {
  items = [];
  const { rerender } = render(<Bell openCase="C-1" />);
  await act(async () => {});
  items = [notice(1)];
  await later();
  expect(screen.queryByText('Decision 1')).toBeNull();
  expect(api.noticesRead).toHaveBeenCalledWith(['decide-P-1']);
  rerender(<Bell quiet />);
  items = [notice(2), ...items];
  await later();
  expect(screen.queryByText('Decision 2')).toBeNull();
  expect(screen.getByRole('button', { name: 'Notifications, 1 new' })).toBeTruthy();
});

test('mark all as read, the empty list, an API without it, and the time in words', async () => {
  items = [notice(1), notice(2)];
  const { unmount } = render(<Bell />);
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', { name: 'Notifications, 2 new' }));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' })); });
  expect(screen.queryByRole('button', { name: 'Mark all as read' })).toBeNull();
  items = [];
  await later();
  expect(screen.getByText('Nothing needs you now.')).toBeTruthy();
  unmount();
  vi.mocked(api.notices).mockResolvedValue(null);
  const { container } = render(<Bell />);
  await act(async () => {});
  expect(container.innerHTML).toBe('');
  const now = Date.parse('2026-12-28T10:00:00Z');
  expect(['2026-12-28T09:59:40Z', '2026-12-28T09:59:00Z', '2026-12-28T08:00:00Z', '2026-12-26T09:00:00Z'].map((t) => ago(t, now))).toEqual(['Just now', '1 minute ago', '2 hours ago', '2 days ago']);
});
