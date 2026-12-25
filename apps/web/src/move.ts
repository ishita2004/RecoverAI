import { flushSync } from 'react-dom';

/** The big coloured panel of the page, if it is on the screen. It turns into the panel of the next page. */
const PANELS = '.lp-hero, .lp-end, .login .glow, main .hero, main .glow, main .case-top';
const panel = () => [...document.querySelectorAll<HTMLElement>(PANELS)].find((p) => { const r = p.getBoundingClientRect(); return r.bottom > 140 && r.top < window.innerHeight - 80; }) ?? null;

let named: HTMLElement | null = null, newest = 0;
function name(el: HTMLElement | null) {
  named?.style.removeProperty('view-transition-name');
  named = el;
  el?.style.setProperty('view-transition-name', 'panel');
}

/** Waits a moment for the data of the new page, so the move does not end on an empty page. */
async function loaded() { for (let i = 0; i < 6 && document.querySelector('.loading'); i++) await new Promise((r) => setTimeout(r, 25)); }

/** Changes the page with a smooth move. Without support, or when the computer has animations turned off, it just changes. */
export function smooth(change: () => void) {
  if (!document.startViewTransition || window.matchMedia?.('(prefers-reduced-motion:reduce)').matches) { change(); return; }
  const mine = ++newest;
  const before = panel();
  name(before);
  const move = document.startViewTransition(async () => { flushSync(change); await loaded(); if (mine !== newest) return; const after = panel(); name(after); document.documentElement.classList.toggle('panel-move', !!before && !!after); });
  move.ready.catch(() => {}); // A second quick click stops the first move. That is fine.
  void move.finished.catch(() => {}).then(() => { if (mine === newest) name(null); });
}
