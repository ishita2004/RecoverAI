import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from '../src/App';
import { calmComputer, layout as places, scrolled, slowTime } from './page';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); sessionStorage.clear(); localStorage.clear(); window.location.hash = ''; scrolled(0); });

/** The page is loaded when somebody opens its address. */
const open = async () => { window.location.hash = '#/home-2'; const page = render(<App />); await screen.findByRole('heading', { level: 1 }); return page; };
const layout = (container: HTMLElement) => {
  container.querySelector<HTMLElement>('.lw-sheet')!.getBoundingClientRect = () => ({ top: 8800 - window.scrollY, bottom: 10900 - window.scrollY, height: 2100 }) as DOMRect; // The light pages start a little above their first part.
  return places(container);
};

test('the second landing page has its own address, and leaves the menu as it was', async () => {
  await open();
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('They caused it. They should pay.');
  expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Find', 'Check', 'Prove', 'Value', 'Ask', 'Collect']);
  expect(document.documentElement.dataset.sky).toBeTruthy();
  fireEvent.click(screen.getAllByRole('button', { name: 'Sign in' })[0]);
  expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
  expect(document.documentElement.dataset.sky).toBeUndefined();
});

test('every agent explains itself, and the arrow keys go from part to part', async () => {
  calmComputer();
  const { container } = await open();
  for (const part of ['It reads', 'It gives us', 'Then', 'It may not']) expect(screen.getAllByText(part, { selector: '.lw-stop *' })).toHaveLength(6);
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
  const route = container.querySelector('.lw-route')!, sky = () => document.documentElement.dataset.sky, now = () => route.querySelector('[aria-current]')?.textContent;
  expect(sky()).toBe('night'); expect(route.className).not.toContain('on');
  fireEvent.click(screen.getByRole('button', { name: 'Prove' }));
  expect(now()).toBe('Prove'); expect(route.className).toContain('on');
  expect([...route.querySelectorAll('.done')].map((b) => b.textContent)).toEqual(['Find', 'Check', 'Prove']);
  for (let i = 0; i < 4; i++) fireEvent.keyDown(window, { key: 'ArrowRight' }); // Value, Ask, Collect and then the rules on the light page.
  expect(sky()).toBe('page'); expect(route.className).not.toContain('on');
  expect(container.querySelector<HTMLElement>('.lw-view')!.style.display).toBe('none'); // Nothing is painted behind it.
  for (let i = 0; i < 2; i++) fireEvent.keyDown(window, { key: 'ArrowRight' });
  expect(sky()).toBe('day'); expect(container.querySelector<HTMLElement>('.lw-view')!.style.display).toBe('');
  to.mockRestore();
});

test('on a computer that asks for less movement, one button turns it on', async () => {
  calmComputer();
  const { container } = await open(), lp = container.querySelector('.lw')!;
  expect(lp.className).toContain('still'); expect(screen.queryByRole('button', { name: 'See how it works' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Turn movement on' }));
  expect(lp.className).not.toContain('still'); expect(screen.getByRole('button', { name: 'See how it works' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Turn movement off' }));
  expect(lp.className).toContain('still');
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
