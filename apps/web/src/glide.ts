/** Goes from part to part on a landing page. Every part has the attribute `data-part`. */
import { calm } from './move';

export const partsOf = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>('[data-part]')];
/** The height that the menu covers. On the 3D pages the menu has no background, so it covers nothing. */
const covered = () => (document.documentElement.dataset.sky ? 0 : document.querySelector<HTMLElement>('.top')?.offsetHeight ?? 0);
/** The scroll position for each part. It goes to the middle of the free space, and a part that is too tall starts at the top. The first one is the top of the page. */
export const placesOf = (parts: HTMLElement[]) => {
  const top = covered(), free = window.innerHeight - top, end = document.documentElement.scrollHeight - window.innerHeight;
  return parts.map((p, i) => {
    if (!i) return 0;
    const r = p.getBoundingClientRect(), y = r.top + window.scrollY - top;
    return Math.round(Math.max(0, Math.min(end, p.dataset.part === 'middle' || r.height <= free ? y + (r.height - free) / 2 : y)));
  });
};

let glide = 0;
/** Goes to a place on the page. It moves by itself, because Chrome does not scroll smoothly over Remote Desktop. */
export function glideTo(top: number) {
  cancelAnimationFrame(glide);
  if (calm()) { window.scrollTo({ top, behavior: 'auto' }); return; }
  const from = window.scrollY, begin = performance.now(), long = Math.min(2600, 900 + Math.abs(top - from) * 0.75);
  const step = (now: number) => { const t = Math.min(1, (now - begin) / long), e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2; window.scrollTo(0, from + (top - from) * e); if (t < 1) glide = requestAnimationFrame(step); };
  glide = requestAnimationFrame(step);
}
export const glideToPart = (n: number) => { const places = placesOf(partsOf(document)); if (places[n] !== undefined) glideTo(places[n]); };

/** F5 shows a landing page from the start again. Without this the browser sometimes goes back to the old place and sometimes not. */
export function fromTheTop() {
  const was = window.history.scrollRestoration; window.history.scrollRestoration = 'manual';
  return () => { window.history.scrollRestoration = was; };
}

/** For a talk: the arrow keys or a clicker go from one part to the next. */
export function byKeys() {
  let aim = 0, since = -9999;
  const on = (e: KeyboardEvent) => {
    const way = e.key === 'ArrowRight' || e.key === 'PageDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'PageUp' ? -1 : 0;
    if (!way || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const places = placesOf(partsOf(document)), now = performance.now() - since < 1500 ? aim : window.scrollY; // A quick second press goes on from where the first one leads.
    const next = way > 0 ? places.find((y) => y > now + 12) : places.reverse().find((y) => y < now - 12);
    if (next === undefined) return;
    aim = next; since = performance.now(); glideTo(next);
  };
  const free = () => cancelAnimationFrame(glide); // The person scrolls, so the page lets go.
  window.addEventListener('keydown', on); window.addEventListener('wheel', free, { passive: true }); window.addEventListener('touchstart', free, { passive: true });
  return () => { free(); window.removeEventListener('keydown', on); window.removeEventListener('wheel', free); window.removeEventListener('touchstart', free); };
}
