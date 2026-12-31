import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from '../src/App';
import { calmComputer, layout as places, layoutFirst, scrolled, slowTime } from './page';

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); sessionStorage.clear(); localStorage.clear(); window.location.hash = ''; scrolled(0); });

const sky = () => document.documentElement.dataset.sky;
/** The light page with the three rules starts a little above its part and ends before the sunrise. */
const page = (container: HTMLElement) => { container.querySelector<HTMLElement>('.lw-sheet')!.getBoundingClientRect = () => ({ top: 8800 - window.scrollY, bottom: 9900 - window.scrollY, height: 1100 }) as DOMRect; };
const layout = (container: HTMLElement) => { page(container); return places(container); };

test('a visitor sees the landing page first, and can go to the sign-in page', async () => {
  render(<App />);
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('They caused it. They should pay.');
  expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Find', 'Check', 'Prove', 'Value', 'Ask', 'Collect']);
  expect(screen.queryByRole('button', { name: 'Find missed money' })).toBeNull();
  expect(sky()).toBeTruthy(); // The menu lies on the picture.
  fireEvent.click(screen.getAllByRole('button', { name: 'Sign in' })[0]);
  expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
  expect(sky()).toBeUndefined();
});

test.each([['home', '.lw', 11], ['home-2', '.lv', 12], ['home-3', '.lp', 12]])('#/%s is its own landing page with the same story', async (address, css, parts) => {
  calmComputer(); window.location.hash = `#/${address}`; const { container } = render(<App />);
  expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('They caused it. They should pay.');
  expect(container.querySelectorAll('main')).toHaveLength(1); expect(container.querySelector(`main${css}`)).toBeTruthy(); expect(container.querySelectorAll('[data-part]')).toHaveLength(parts);
});

test('every agent explains itself, and the arrow keys go from part to part', () => {
  calmComputer();
  const { container } = render(<App />);
  for (const part of ['It reads', 'It gives us', 'Then', 'It may not']) expect(screen.getAllByText(part, { selector: '.lw-stop *' })).toHaveLength(6);
  expect(container.textContent).not.toMatch(/₹\s?\d|C-\d/); // It explains the agents. It shows no example claim.
  expect(layout(container)).toHaveLength(11);
  const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const went = (key: string) => { fireEvent.keyDown(window, { key }); return (scroll.mock.lastCall as unknown as [{ top: number }])[0].top; };
  const first = went('ArrowRight'), second = went('PageDown');
  expect(first).toBeGreaterThan(500); // The first press already leaves the top of the page.
  expect(second - first).toBe(1000);
  expect(went('ArrowLeft')).toBe(first);
  fireEvent.keyDown(window, { key: 'ArrowRight', altKey: true }); // The browser's own shortcut stays.
  expect(scroll).toHaveBeenCalledTimes(3);
});

test('the names of the agents go to their part, and the menu follows the picture', () => {
  calmComputer();
  const { container } = render(<App />);
  layout(container); act(() => { fireEvent(window, new Event('resize')); });
  vi.spyOn(window, 'scrollTo').mockImplementation(((o: { top: number }) => { scrolled(o.top); fireEvent.scroll(window); }) as typeof window.scrollTo);
  const route = container.querySelector('.lw-route')!, view = container.querySelector<HTMLElement>('.lw-view')!, now = () => route.querySelector('[aria-current]')?.textContent, press = (n: number) => { for (let i = 0; i < n; i++) fireEvent.keyDown(window, { key: 'ArrowRight' }); };
  expect(sky()).toBe('night'); expect(route.className).not.toContain('on');
  fireEvent.click(screen.getByRole('button', { name: 'Prove' }));
  expect(now()).toBe('Prove'); expect(route.className).toContain('on');
  expect([...route.querySelectorAll('.done')].map((b) => b.textContent)).toEqual(['Find', 'Check', 'Prove']);
  press(4); expect(sky()).toBe('page'); expect(route.className).not.toContain('on'); // Value, Ask, Collect and then the three rules on the light page.
  expect(view.style.display).toBe('none'); // Nothing is painted behind it.
  press(1); expect(sky()).toBe('day'); expect(view.style.display).toBe(''); expect(screen.getByRole('heading', { name: 'Ask for it back.' }).closest('[data-part]')!.getBoundingClientRect().top).toBe(84); // The sunrise comes directly after the rules.
});

test('the film follows the scroll: the old text goes at once, and the new one comes when the camera is there', () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); layoutFirst();
  const pass = slowTime(), { container } = render(<App />), parts = [...container.querySelectorAll('[data-part]')], lw = container.querySelector('.lw')!, open = () => parts.flatMap((p, i) => (p.classList.contains('in') ? [i] : [])), current = () => container.querySelector('.lw-route [aria-current]')?.textContent;
  page(container); expect(lw.className).not.toMatch(/hit|still/); act(() => { vi.advanceTimersByTime(2600); }); expect(lw.className).toContain('hit'); // Without a picture the page works too.
  act(() => pass(100)); expect(open()).toEqual([0]);
  scrolled(5 * 1000 - 84); act(() => pass(50)); expect(open()).toEqual([]);
  act(() => pass(4000)); expect(open()).toEqual([5]); expect(current()).toBe('Prove');
  scrolled(9 * 1000 - 84); act(() => pass(5000)); expect(open()).toEqual([9]); expect(sky()).toBe('page'); expect(current()).toBeUndefined();
});

test('on a computer that asks for less movement every text is there, and one button turns the movement on', () => {
  calmComputer();
  const { container } = render(<App />), lw = container.querySelector('.lw')!;
  expect(lw.className).toContain('still'); expect(lw.className).toContain('hit'); expect(container.querySelectorAll('[data-part].in')).toHaveLength(11); expect(screen.queryByRole('button', { name: 'See how it works' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Turn movement on' }));
  expect(lw.className).not.toContain('still'); expect(screen.getByRole('button', { name: 'See how it works' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Turn movement off' }));
  expect(lw.className).toContain('still');
});

test('with movement the page drives to the next part by itself, and stops when the person scrolls', () => {
  const pass = slowTime(), { container } = render(<App />); layout(container);
  const tops: number[] = []; vi.spyOn(window, 'scrollTo').mockImplementation(((_x: number, y: number) => { tops.push(y); }) as typeof window.scrollTo);
  fireEvent.keyDown(window, { key: 'ArrowRight' });
  expect(tops).toEqual([]); // It does not jump.
  pass(3000);
  expect(tops.length).toBeGreaterThan(20); expect([...tops].sort((a, b) => a - b)).toEqual(tops); expect(tops[tops.length - 1]).toBeGreaterThan(500);
  const arrived = tops.length; fireEvent.keyDown(window, { key: 'ArrowRight' }); pass(300); expect(tops.length).toBeGreaterThan(arrived);
  fireEvent.wheel(window); const free = tops.length; pass(1000); expect(tops.length).toBe(free);
});

test('a click on Home goes back to the top of the landing page', async () => {
  calmComputer(); window.location.hash = '#/sign-in';
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: /Sign in as Asha Menon/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Home' }));
  expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('They caused it. They should pay.');
  expect(screen.queryByRole('button', { name: 'Find missed money' })).toBeNull(); // Home says nothing about old claims, also not to a specialist.
  const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  fireEvent.click(screen.getByRole('button', { name: 'Home' }));
  expect(scroll).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
});

test('F5 shows the page from the start, and the other pages keep what the browser does', () => {
  window.history.scrollRestoration = 'auto';
  const { unmount } = render(<App />); expect(window.history.scrollRestoration).toBe('manual');
  unmount(); expect(window.history.scrollRestoration).toBe('auto'); expect(sky()).toBeUndefined();
});
