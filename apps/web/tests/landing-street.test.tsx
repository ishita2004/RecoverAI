import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from '../src/App';
import { MISSED, StreetLanding } from '../src/street/Page';
import { guess } from '../src/street/plan';
import { calmComputer, layout, scrolled, slowTime } from './page';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); sessionStorage.clear(); localStorage.clear(); window.location.hash = ''; scrolled(0); });

/** The page is loaded when somebody opens its address. */
const open = async () => { window.location.hash = '#/home-3'; const page = render(<App />); await screen.findByRole('heading', { level: 1 }); return page; };
const count = (root: ParentNode, q: string) => root.querySelectorAll(q).length;

test('the third landing page has its own address, and a visitor can go from it to the sign-in page', async () => {
  await open();
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('They caused it. They should pay.');
  expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Find', 'Check', 'Prove', 'Value', 'Ask', 'Collect']);
  expect(screen.queryByRole('button', { name: 'Find missed money' })).toBeNull();
  expect(document.documentElement.dataset.sky).toBeUndefined(); // Here the menu has its own background.
  fireEvent.click(screen.getAllByRole('button', { name: 'Sign in' })[0]);
  expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
});

test('every agent explains itself, and the arrow keys go from part to part', async () => {
  calmComputer();
  const { container } = await open();
  for (const part of ['It reads', 'It gives us', 'Then', 'It may not']) expect(screen.getAllByText(part, { selector: '.lp-stop *' })).toHaveLength(6);
  expect(container.textContent).not.toMatch(/₹\s?\d|C-\d/); // It explains the agents. It shows no example claim.
  expect(layout(container)).toHaveLength(12);
  const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const went = (key: string) => { fireEvent.keyDown(window, { key }); return (scroll.mock.lastCall as unknown as [{ top: number }])[0].top; };
  const first = went('ArrowRight'), second = went('PageDown');
  expect(first).toBeGreaterThan(500); // The first press already leaves the top of the page.
  expect(second - first).toBe(1000);
  expect(went('ArrowLeft')).toBe(first);
  fireEvent.keyDown(window, { key: 'ArrowRight', altKey: true }); // The browser's own shortcut stays.
  expect(scroll).toHaveBeenCalledTimes(3);
  fireEvent.click(screen.getByRole('button', { name: 'Prove' })); // The six names go straight to their part.
  expect((scroll.mock.lastCall as unknown as [{ top: number }])[0].top).toBe(first + 4000);
});

test('our car drives with the scroll, and each agent starts its work when the car arrives', async () => {
  const pass = slowTime(), size = guess(1024, 0.88, false), stop = (i: number) => size.stops[i] - window.innerHeight / 2;
  const { container } = await open(), lp = container.querySelector('.lp')!, car = container.querySelector<SVGElement>('.lp-car')!, end = size.h - window.innerHeight;
  Object.defineProperty(document.documentElement, 'scrollHeight', { value: size.h, configurable: true });
  const to = (y: number) => { act(() => { scrolled(y); fireEvent.scroll(window); pass(5000); }); return [count(lp, '.lp-stop.in'), count(lp, '.lp-signal.go'), +car.style.getPropertyValue('--got')]; };
  expect(lp.className).not.toMatch(/hit|ready|still/);
  act(() => pass(900)); expect(lp.className).toContain('ready'); expect(lp.className).not.toContain('hit'); // First the road, then the accident.
  act(() => pass(1500)); expect(lp.className).toContain('hit');
  const start = car.style.transform; expect(car.classList.contains('wait')).toBe(true);
  expect(to(stop(0) - 700)).toEqual([0, 0, 0]); expect(car.classList.contains('wait')).toBe(false);
  expect(to(stop(1))).toEqual([2, 2, 2]); expect(car.classList.contains('full')).toBe(false);
  expect(to(0)).toEqual([2, 2, 2]); expect(car.style.transform).toBe(start); // The car goes back. What was open stays open.
  expect(to(stop(5))).toEqual([6, 6, 6]); expect(car.classList.contains('full')).toBe(true); expect(lp.className).not.toContain('home');
  to(end); expect(lp.className).toContain('home'); // The last light is green.
  expect(count(lp, '.lp-thing:not(.up)')).toBe(0); expect(count(lp, '.lp-problem span:not(.lit)')).toBe(0);
  expect(container.innerHTML).not.toMatch(/NaN|undefined/);
});

test('on a computer that asks for less movement everything is open, and one button turns the movement on', async () => {
  calmComputer();
  const { container } = await open(), lp = container.querySelector('.lp')!;
  expect(lp.className).toContain('still'); expect(lp.className).toContain('hit'); expect(screen.queryByRole('button', { name: 'See how it works' })).toBeNull();
  expect(count(lp, '.lp-stop.in')).toBe(6); expect(count(lp, '.lp-thing:not(.up)')).toBe(0); expect(count(lp, '.lp-problem span:not(.lit)')).toBe(0);
  expect(container.querySelector('.lp-car')!.classList.contains('full')).toBe(false); // The money is still missing at the start.
  fireEvent.click(screen.getByRole('button', { name: 'Turn movement on' }));
  expect(lp.className).not.toMatch(/still|hit/); expect(screen.getByRole('button', { name: 'See how it works' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Turn movement off' }));
  expect(lp.className).toContain('still');
});

test('with movement the page drives to the next part by itself, and stops when the person scrolls', async () => {
  const pass = slowTime(), { container } = await open(); layout(container);
  const tops: number[] = []; vi.spyOn(window, 'scrollTo').mockImplementation(((_x: number, y: number) => { tops.push(y); }) as typeof window.scrollTo);
  fireEvent.keyDown(window, { key: 'ArrowRight' });
  expect(tops).toEqual([]); // It does not jump.
  pass(3000);
  expect(tops.length).toBeGreaterThan(20); expect([...tops].sort((a, b) => a - b)).toEqual(tops); expect(tops[tops.length - 1]).toBeGreaterThan(500);
  const arrived = tops.length; fireEvent.keyDown(window, { key: 'ArrowRight' }); pass(300); expect(tops.length).toBeGreaterThan(arrived);
  fireEvent.wheel(window); const free = tops.length; pass(1000); expect(tops.length).toBe(free);
});

test('the street follows the agents when something above them moves them down', () => {
  let down = 0, changed = () => {};
  vi.stubGlobal('ResizeObserver', class { constructor(f: () => void) { changed = f; } observe() {} disconnect() {} });
  const places: [string, number, number][] = [['lp-hero', 0, 600], ['lp-problem', 600, 640], ['lp-dark', 6900, 600], ['lp-end', 8200, 570]];
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const known = places.find(([name]) => this.classList.contains(name)), list = this.classList.contains('lp-stop') ? [...this.parentElement!.children].indexOf(this) : -1;
    const [top, height] = this.matches('.lp') ? [0, 8800 + down] : known ? [known[1] + (known[1] > 1000 ? down : 0), known[2]] : list >= 0 ? [1800 + list * 840 + down, 840] : [0, 0];
    return { top, bottom: top + height, height, width: 1280, left: 0 } as DOMRect;
  });
  const { container } = render(<StreetLanding start={{ text: 'Sign in', path: 'sign-in' }} />);
  const lights = () => [...container.querySelectorAll('.lp-signal')].map((e) => +/ ([\d.]+)\)/.exec(e.getAttribute('transform')!)![1]);
  const before = lights(); expect(before[0]).toBeGreaterThan(2220); expect(before[0]).toBeLessThan(2420); // A little below the first agent.
  down = 336; act(() => changed());
  lights().forEach((y, i) => expect(y - before[i]).toBeGreaterThan(330)); expect(container.querySelector('.lp-ground')!.getAttribute('height')).toBe('9136');
});

test('F5 shows the page from the start, and the other pages keep what the browser does', async () => {
  window.history.scrollRestoration = 'auto';
  const { unmount } = await open(); expect(window.history.scrollRestoration).toBe('manual');
  unmount(); expect(window.history.scrollRestoration).toBe('auto');
});

test('35 of the 500 old claims are worth a second look', () => { expect(MISSED.size).toBe(35); expect([...MISSED].every((n) => n >= 0 && n < 500)).toBe(true); });
