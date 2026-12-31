import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from '../src/App';
import { calmComputer, layout, scrolled, slowTime } from './page';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); sessionStorage.clear(); localStorage.clear(); window.location.hash = ''; scrolled(0); });

/** The page is loaded when somebody opens its address. */
const open = async () => { window.location.hash = '#/home-2'; const page = render(<App />); await screen.findByRole('heading', { level: 1 }); return page; };

test('the second landing page has its own address, and leaves the menu as it was', async () => {
  await open();
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('They caused it. They should pay.');
  expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Find', 'Check', 'Prove', 'Value', 'Ask', 'Collect']);
  await waitFor(() => expect(document.documentElement.dataset.sky).toBeTruthy());
  expect(screen.queryByRole('button', { name: 'Find missed money' })).toBeNull(); expect(window.history.scrollRestoration).toBe('manual'); // F5 shows the start again.
  fireEvent.click(screen.getAllByRole('button', { name: 'Sign in' })[0]);
  expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
  expect(document.documentElement.dataset.sky).toBeUndefined();
});

test('every agent explains itself, and the arrow keys go from part to part', async () => {
  calmComputer();
  const { container } = await open();
  for (const part of ['It reads', 'It gives us', 'Then', 'It may not']) expect(screen.getAllByText(part, { selector: '.lv-stop *' })).toHaveLength(6);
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
});

test('the names of the agents go to their part, and the menu follows the picture', async () => {
  calmComputer();
  const { container } = await open();
  layout(container); act(() => { fireEvent(window, new Event('resize')); });
  const to = vi.spyOn(window, 'scrollTo').mockImplementation(((o: { top: number }) => { scrolled(o.top); fireEvent.scroll(window); }) as typeof window.scrollTo);
  const route = container.querySelector('.lv-route')!, sky = () => document.documentElement.dataset.sky, now = () => route.querySelector('[aria-current]')?.textContent;
  expect(sky()).toBe('bright'); expect(route.className).not.toContain('on');
  fireEvent.click(screen.getAllByRole('button', { name: 'Prove' })[0]);
  expect(now()).toBe('Prove'); expect(route.className).toContain('on');
  expect([...route.querySelectorAll('.done')].map((b) => b.textContent)).toEqual(['Find', 'Check', 'Prove']);
  for (let i = 0; i < 4; i++) fireEvent.keyDown(window, { key: 'ArrowRight' }); // Value, Ask, Collect and then the three rules in the tunnel. There the menu is white.
  expect(sky()).toBe('dark'); expect(route.className).not.toContain('on');
  for (let i = 0; i < 2; i++) { fireEvent.keyDown(window, { key: 'ArrowRight' }); expect(sky()).toBe('bright'); } // The old claims, outside again, and then the end.
  expect(screen.getByRole('heading', { name: 'Ask for it back.' }).closest('[data-part]')!.getBoundingClientRect().top).toBe(84);
  to.mockRestore();
});

test('a specialist can start the search for old claims from here', async () => {
  calmComputer(); window.location.hash = '#/sign-in'; render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: /Sign in as Asha Menon/ })); await screen.findByRole('button', { name: 'Home' });
  act(() => { window.location.hash = '#/home-2'; });
  expect(await screen.findByRole('button', { name: 'Find missed money' })).toBeTruthy();
});

test('on a computer that asks for less movement, one button turns it on', async () => {
  calmComputer();
  const { container } = await open(), lv = container.querySelector('.lv')!;
  expect(lv.className).toContain('still'); expect(container.querySelectorAll('.lv-part.in')).toHaveLength(12); expect(screen.queryByRole('button', { name: 'See how it works' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Turn movement on' }));
  expect(lv.className).not.toContain('still'); expect(screen.getByRole('button', { name: 'See how it works' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Turn movement off' }));
  expect(lv.className).toContain('still');
});

test('with movement the page drives to the next part by itself, and stops when the person scrolls', async () => {
  const pass = slowTime();
  const { container } = await open(); layout(container);
  const tops: number[] = []; vi.spyOn(window, 'scrollTo').mockImplementation(((_x: number, y: number) => { tops.push(y); }) as typeof window.scrollTo);
  fireEvent.keyDown(window, { key: 'ArrowRight' });
  expect(tops).toEqual([]); // It does not jump.
  pass(3000);
  expect(tops.length).toBeGreaterThan(20); expect([...tops].sort((a, b) => a - b)).toEqual(tops); expect(tops[tops.length - 1]).toBeGreaterThan(500);
  const arrived = tops.length; fireEvent.keyDown(window, { key: 'ArrowRight' }); pass(300); expect(tops.length).toBeGreaterThan(arrived);
  fireEvent.wheel(window); const free = tops.length; pass(1000); expect(tops.length).toBe(free);
});
