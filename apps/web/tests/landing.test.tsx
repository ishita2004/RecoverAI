import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from '../src/App';
import { Landing } from '../src/pages/Landing';
import { makeRoad, roadAt } from '../src/road';

afterEach(() => { cleanup(); sessionStorage.clear(); window.location.hash = ''; });

test('the road passes every stop, never goes back up and has no jumps', () => {
  const stops = [{ x: 300, y: 400 }, { x: 900, y: 1000 }, { x: 300, y: 1600 }];
  const road = makeRoad(stops, 0, 2000);
  for (const s of stops) expect(roadAt(road, s.y).x).toBeCloseTo(s.x, 3);
  for (let i = 1; i < road.length; i++) {
    expect(road[i].y).toBeGreaterThan(road[i - 1].y);
    expect(Math.abs(road[i].angle - road[i - 1].angle)).toBeLessThan(12);
  }
  expect(roadAt(road, -50)).toBe(road[0]);
  expect(roadAt(road, 9999)).toBe(road[road.length - 1]);
});

test('a visitor sees the landing page first, and can go to the sign-in page', async () => {
  render(<App />);
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('They caused it. They should pay.');
  expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Find', 'Check', 'Prove', 'Value', 'Ask', 'Collect']);
  expect(screen.queryByRole('button', { name: 'Find missed money' })).toBeNull();
  fireEvent.click(screen.getAllByRole('button', { name: 'Sign in' })[0]);
  expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
});

test('every agent explains itself, and the arrow keys go from part to part', () => {
  const { container } = render(<App />);
  for (const part of ['It reads', 'It gives us', 'Then', 'It may not']) expect(screen.getAllByText(part, { selector: '.lp-stop *' })).toHaveLength(6);
  expect(container.textContent).not.toMatch(/₹\s?\d|C-\d/); // It explains the agents. It shows no example claim.
  const parts = [...container.querySelectorAll('[data-part]')];
  expect(parts).toHaveLength(12);
  // jsdom has no layout, so each part gets a place: 1000 px apart and 600 px high.
  parts.forEach((p, i) => { const box = { top: i * 1000, height: 600 } as DOMRect; p.getBoundingClientRect = () => box; if (p.matches('.lp-stop')) p.firstElementChild!.getBoundingClientRect = () => box; });
  Object.defineProperty(document.documentElement, 'scrollHeight', { value: 12000, configurable: true });
  const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const went = (key: string) => { fireEvent.keyDown(window, { key }); return (scroll.mock.lastCall as unknown as [{ top: number }])[0].top; };
  const first = went('ArrowRight'), second = went('PageDown');
  expect(second - first).toBe(1000);
  expect(went('ArrowLeft')).toBe(first);
  fireEvent.keyDown(window, { key: 'ArrowRight', altKey: true }); // The browser's own shortcut stays.
  expect(scroll).toHaveBeenCalledTimes(3);
  scroll.mockRestore();
});

test('the road follows the agents when something above them moves them down', () => {
  let down = 0, changed = () => {};
  vi.stubGlobal('ResizeObserver', class { constructor(f: () => void) { changed = f; } observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(6000);
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(() => 1000 + down);
  const { container } = render(<Landing start={{ text: 'Sign in', path: 'sign-in' }} />);
  const light = () => container.querySelector('.lp-light')!.getAttribute('transform');
  expect(light()).toContain(' 4000)');
  down = 336;
  act(() => changed());
  expect(light()).toContain(' 4336)');
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});
