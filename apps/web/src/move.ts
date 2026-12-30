import { flushSync } from 'react-dom';

const LESS = '(prefers-reduced-motion:reduce)', KEY = 'recoverai_movement';
/** The computer asks for less movement. Remote Desktop always asks for it, also when the person never did. */
export const asksForLess = () => !!window.matchMedia?.(LESS).matches;
/** The person turned the movement on in this app, whatever the computer asks for. */
export const turnedOn = () => { try { return localStorage.getItem(KEY) === 'on'; } catch { return false; } };
/** True when nothing may move by itself. */
export const calm = () => !turnedOn() && (!window.matchMedia || asksForLess());

const quiet = new Map<CSSMediaRule, string>(); // The style rules that stop the movement, with their own condition.
/** Switches the "less motion" rules in the styles off or on again, so the styles follow the choice of the person too. */
export function applyMovement() {
  for (const sheet of document.styleSheets) for (const rule of sheet.cssRules) if (rule instanceof CSSMediaRule && /prefers-reduced-motion/.test(rule.media.mediaText)) quiet.set(rule, rule.media.mediaText);
  quiet.forEach((own, rule) => { rule.media.mediaText = turnedOn() ? 'not all' : own; });
}
export function setMovement(on: boolean) {
  try { if (on) localStorage.setItem(KEY, 'on'); else localStorage.removeItem(KEY); } catch { /* Then it stays as the computer asks. */ }
  applyMovement();
  window.dispatchEvent(new Event('movement-changed'));
}
/** Runs when the person turns the movement on or off. Gives back how to stop listening. */
export function onMovement(run: () => void) { window.addEventListener('movement-changed', run); return () => window.removeEventListener('movement-changed', run); }

/** The big coloured panel of the page, if it is on the screen. It turns into the panel of the next page. */
const PANELS = '.lp-hero, .lp-end, .lw-view, .lv-view, .login .glow, main .hero, main .glow, main .case-top';
const panel = () => [...document.querySelectorAll<HTMLElement>(PANELS)].find((p) => { const r = p.getBoundingClientRect(); return r.bottom > 140 && r.top < window.innerHeight - 80; }) ?? null;

let named: HTMLElement | null = null, newest = 0, moving = false;
/** True while one page changes into the next. The street waits for the end, because the big panel covers it until then. */
export const pageMoves = () => moving;
function name(el: HTMLElement | null) {
  named?.style.removeProperty('view-transition-name');
  named = el;
  el?.style.setProperty('view-transition-name', 'panel');
}

/** Waits a moment for the data of the new page, so the move does not end on an empty page. */
async function loaded() { for (let i = 0; i < 6 && document.querySelector('.loading'); i++) await new Promise((r) => setTimeout(r, 25)); }

/** Changes the page with a smooth move. Without support, or when the computer has animations turned off, it just changes. */
export function smooth(change: () => void) {
  if (!document.startViewTransition || calm()) { change(); return; }
  const mine = ++newest;
  const before = panel();
  name(before); moving = true;
  const move = document.startViewTransition(async () => { flushSync(change); await loaded(); if (mine !== newest) return; const after = panel(); name(after); document.documentElement.classList.toggle('panel-move', !!before && !!after); });
  move.ready.catch(() => {}); // A second quick click stops the first move. That is fine.
  void move.finished.catch(() => {}).then(() => { if (mine === newest) { name(null); moving = false; } });
}
