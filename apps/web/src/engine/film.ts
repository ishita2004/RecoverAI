/** Plays a landing page like a film: the scroll position decides the part, and the world, the text, the names and the menu follow it. */
import { partsOf, placesOf } from '../glide';
import { calm } from '../move';
import { clamp } from './space';
import { openStage } from './stage';
import type { Paint } from './work';

/** One moment of the film. */
export interface Moment {
  /** The place in the film. Between two parts it is a number like 3.5. */ part: number;
  /** Seconds, for everything that moves by itself. */ time: number;
  /** Seconds since the truck started. */ crash: number;
  /** How far each agent is, 0 to 1. */ work: number[];
  /** The pointer, -1 to 1. */ look: [number, number];
  /** How fast the camera goes, in metres a second. */ speed: number;
}
export interface Film<F extends Moment> {
  /** The first letters of the class names on this page. */ css: string;
  /** What this page has more than the others, at the start. */ more: Omit<F, keyof Moment>;
  paint: Paint<F>; /** Opens a painter in the background. */ worker: () => Worker;
  /** The part of the first agent, and the part after the last one. */ gate: number; trust: number;
  /** When the truck hits, in seconds. */ hitAt: number;
  /** Where the car is in each part. */ shots: { car: number }[];
  partAt: (places: number[], scroll: number) => number;
  /** Where the names of the agents are in the picture. */ namesAt: (f: F, w: number, h: number) => ({ x: number; y: number; left: boolean; show: number } | null)[];
  /** The name for the look of the menu at the top. */ sky: (part: number) => string;
  /** True while something else lies over the whole picture. */ hidden?: () => boolean;
  /** Moves what only this page has. True while it still moves. */ play?: (f: F, dt: number, still: boolean) => boolean;
}

const WORK_TIME = 2.8;
/** Starts the film. Gives back how to stop it. */
export function playFilm<F extends Moment>(root: HTMLElement, film: Film<F>) {
  const { gate, trust, shots } = film, find = (s: string) => root.querySelector<HTMLElement>(`.${film.css}-${s}`)!, view = find('view'), route = find('route'), parts = partsOf(root);
  const names = [...find('names').querySelectorAll('button')], stops = [...route.querySelectorAll('button')], html = document.documentElement, still = calm(), agents = trust - gate;
  let places = placesOf(parts), part = -1, before = 0, timer = 0, touched = performance.now(), moving = false, first = true, covered = false, busy = true;
  const f = { ...film.more, part: 0, time: 4, crash: still ? 99 : 0, work: Array(agents).fill(0), look: [0, 0], speed: 0 } as unknown as F, aim: [number, number] = [0, 0];
  root.classList.toggle('still', still); root.classList.toggle('hit', still);

  /** One moment of the page. `dt` is in seconds. */
  const step = (dt: number) => {
    const want = film.partAt(places, window.scrollY), was = part;
    if (part < 0 || still) part = still ? Math.round(want) : want; else part += (want - part) * (1 - Math.exp(-dt * 5.5));
    if (Math.abs(want - part) < 0.0006) part = want;
    const now = Math.round(part), away = Math.abs(part - now), change = part - was;
    if (first && now > 0) f.crash = 99; // Somebody comes back to the middle of the page.
    first = false;
    f.part = part; f.time += dt; f.crash += dt;
    for (let i = 0; i < agents; i++) { const off = part - gate - i; f.work[i] = still || off > 0.6 ? (off > -0.5 ? 1 : 0) : off < -0.6 ? 0 : away < 0.34 ? Math.min(1, f.work[i] + dt / WORK_TIME) : f.work[i]; }
    f.speed = dt > 0 && was >= 0 ? (change / dt) * Math.abs(shots[Math.min(shots.length - 1, Math.floor(part) + 1)].car - shots[Math.floor(part)].car) : 0;
    for (const k of [0, 1] as const) f.look[k] += (aim[k] - f.look[k]) * (1 - Math.exp(-dt * 4));
    moving = !!film.play?.(f, dt, still) || Math.abs(change) > 0.0004 || f.crash < 3.2 || f.work.some((w) => w > 0 && w < 1) || Math.abs(aim[0] - f.look[0]) > 0.02;
    if (moving) touched = performance.now();

    if (f.crash > film.hitAt) root.classList.add('hit');
    // A text comes when the camera arrives, and goes as soon as the person scrolls on.
    parts.forEach((p, i) => p.classList.toggle('in', still || Math.abs(want - i) < 0.12 && Math.abs(part - i) < 0.36));
    const hidden = !!film.hidden?.(), sky = film.sky(part); if (html.dataset.sky !== sky) html.dataset.sky = sky;
    if (hidden !== covered) { covered = hidden; view.style.display = hidden ? 'none' : ''; busy = true; }
    route.style.setProperty('--trip', clamp((part - gate) / (agents - 1)).toFixed(4)); route.classList.toggle('on', part > gate - 0.6 && part < trust - 0.45);
    stops.forEach((s, i) => { if (i === now - gate) s.setAttribute('aria-current', 'step'); else s.removeAttribute('aria-current'); s.classList.toggle('done', part > gate + i - 0.1); });
  };
  const loop = (now: number) => { step(Math.min(0.06, before ? (now - before) / 1000 : 0)); before = now; timer = requestAnimationFrame(loop); };

  const stage = openStage<F>(view, film.paint, film.worker, () => {
    if (covered || part < 0) return null;
    return { frame: { ...f, work: [...f.work], look: [...f.look] }, wait: moving ? 0 : performance.now() - touched < 180_000 ? 42 : 95 }; // Slower when nobody touched the page for three minutes.
  }, (frame, w, h) => {
    if (!still && !timer) { before = 0; timer = requestAnimationFrame(loop); } // The first picture is there, so the film can start.
    view.classList.add('ready');
    film.namesAt(frame, w, h).forEach((n, i) => { const el = names[i], show = n ? n.show : 0; el.style.opacity = show.toFixed(2); el.style.visibility = show > 0.05 ? 'visible' : 'hidden'; if (n && show > 0.05) el.style.transform = `translate(${n.x.toFixed(1)}px,${n.y.toFixed(1)}px) translate(${n.left ? '-100%' : '0'},-50%)`; });
  }, still);

  const measure = () => { places = placesOf(parts); if (still || !timer) step(0); stage.draw(); };
  const scrolled = () => { const was = part; step(0); if (part !== was || busy) { busy = false; stage.draw(); } };
  const point = (e: PointerEvent) => { if (e.pointerType === 'mouse') { aim[0] = (e.clientX / window.innerWidth) * 2 - 1; aim[1] = (e.clientY / window.innerHeight) * 2 - 1; } };
  measure();
  const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure); watch?.observe(root);
  window.addEventListener('resize', measure);
  if (still) window.addEventListener('scroll', scrolled, { passive: true }); else window.addEventListener('pointermove', point, { passive: true });
  // Without a picture after a while, the page works without the world.
  const late = setTimeout(() => { root.classList.add('hit'); if (!still && !timer) { f.crash = 99; timer = requestAnimationFrame(loop); } }, still ? 0 : 2600);
  return () => {
    clearTimeout(late); cancelAnimationFrame(timer); stage.stop(); watch?.disconnect(); view.style.display = ''; delete html.dataset.sky;
    window.removeEventListener('resize', measure); window.removeEventListener('scroll', scrolled); window.removeEventListener('pointermove', point);
  };
}
