/** Drives our car along the street. The scroll position decides where the car is, and everything beside the street follows the car.
 *  It works only while something moves, so a quiet page costs nothing. */
import { calm, pageMoves } from '../move';
import { CAB_AT, TRAILER_AT } from './art';
import { at, carAt, lengthAt, type Plan, type Size, type Spot } from './plan';

/** How big the cars are, compared with the drawing. */
export const carSize = (s: Size) => (s.small ? 0.64 : 1.12) * s.u;
/** The first seconds: the road draws itself (ROAD), our car comes and stops at the red light (CAR), the truck starts (TRUCK) and brakes too late (HIT_AT). */
export const ROAD = 0.75, CAR = 1.05, TRUCK = 0.6, HIT_AT = 1.65;
/** How far the truck pushes our car. */
export const PUSH = 12;
/** The place of the truck after the accident: right behind our car. */
export const truckAt = (p: Plan, s: Size) => p.start - PUSH * s.u - 141 * carSize(s);

type El = HTMLElement | SVGElement;
const part = (n: number) => Math.min(1, Math.max(0, n));

/** Starts it. `clock` keeps the time of the accident when the size of the window changes. Gives back how to stop. */
export function drive(root: HTMLElement, p: Plan, s: Size, clock: { time: number }) {
  const one = (q: string) => root.querySelector<El>(q)!, all = (q: string) => [...root.querySelectorAll<El>(q)];
  const { u } = s, size = carSize(s), still = calm(), dash = 22 * u, parked = truckAt(p, s), first = lengthAt(p.road, s.hero + 300 * u); // `first` is the road that is on the screen at the start.
  const ways = all('.lp-way'), dashes = one('.lp-dashes'), skid = all('.lp-skid'), trail = all('.lp-trail');
  const car = one('.lp-car'), carBody = one('.lp-car .turn'), carShade = one('.lp-car .shade');
  const truck = one('.lp-truck'), trailer = one('.lp-truck .turn'), trailerShade = one('.lp-truck .shade'), cab = one('.lp-truck .cab'), cabShade = one('.lp-truck .cab-shade');
  const stops = all('.lp-stop'), signals = all('.lp-signal'), things = all('.lp-thing').sort((a, b) => +a.dataset.n! - +b.dataset.n!), papers = all('.lp-paper'), words = all('.lp-problem span'), parts = all('.lp-meet, .lp-dark, .lp-missed, .lp-end');
  const box = root.getBoundingClientRect(), top = box.top + window.scrollY, place = (e: Element) => e.getBoundingClientRect().top - box.top;
  const partTops = parts.map(place), text = words[0].parentElement!, textTop = place(text), textHigh = text.offsetHeight || 1;
  let timer = 0, before = 0, drawn = 0, where = -1, speed = 0, grown = 0, blown = 0, seen = -1, have = -1;
  root.classList.toggle('still', still);
  if (still || window.scrollY > 60) clock.time = 99; // Then the accident is over.

  /** Puts a drawing on the road. The shadow always falls to the bottom right, so it does not turn with the car. */
  const turn = (body: El, shade: El, angle: number, x = 0, y = 0) => { const now = `${angle.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`; if (body.dataset.at === now) return; body.dataset.at = now; const r = `rotate(${angle.toFixed(1)}) scale(${(size / u).toFixed(2)})`; body.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) ${r}`); shade.setAttribute('transform', `translate(${(x + 7).toFixed(1)} ${(y + 9).toFixed(1)}) ${r}`); };
  const move = (e: El, to: Spot) => { e.style.transform = `translate(${to.x.toFixed(1)}px,${to.y.toFixed(1)}px)`; };

  const drawRoad = (t: number) => {
    drawn = part(t / ROAD); const n = first * (1 - (1 - drawn) ** 2);
    ways.forEach((e) => (drawn === 1 ? e.removeAttribute('stroke-dasharray') : e.setAttribute('stroke-dasharray', `${n.toFixed(0)} 99999`)));
    dashes.setAttribute('stroke-dasharray', drawn === 1 ? `${dash} ${dash}` : `${`${dash} ${dash} `.repeat(Math.floor(n / dash / 2))}0 99999`);
    root.classList.toggle('ready', drawn === 1);
  };
  /** The accident. The truck is fast at first and brakes too late. Gives back how far it has pushed our car. */
  const accident = (t: number) => {
    const left = 1 - part((t - TRUCK) / (HIT_AT - TRUCK)), way = parked + 150 * size, push = part((t - HIT_AT) / 0.3), middle = parked - way * (0.55 * left + 0.45 * left ** 2.2) + 7 * u * push;
    const a = at(p.road, middle + TRAILER_AT * size), b = at(p.road, middle + CAB_AT * size);
    move(truck, a); turn(trailer, trailerShade, a.angle); turn(cab, cabShade, b.angle, (b.x - a.x) / u, (b.y - a.y) / u);
    skid.forEach((e) => e.setAttribute('stroke-dashoffset', Math.min(1.05, (left * way * 0.62) / (330 * u)).toFixed(3)));
    if (t >= HIT_AT) root.classList.add('hit');
    return PUSH * u * (1 - push * (2 - push));
  };
  /** One moment. Gives back true while something still moves. */
  const step = (dt: number) => {
    const scroll = window.scrollY, view = window.innerHeight, end = document.documentElement.scrollHeight - view, low = still || (scroll > 60 && scroll >= end - 2) ? Infinity : scroll - top + view; // `low` is the lower edge of the screen, on the page. At the end of the page everything is open.
    const t = (clock.time += pageMoves() ? 0 : dt), want = carAt(p, scroll, (view - top) / 2, end);
    if (where < 0 || still) where = want;
    else { speed += ((want - where) * 70 - speed * 16.7) * dt; where += speed * dt; if (Math.abs(want - where) < 0.4 && Math.abs(speed) < 6) { where = want; speed = 0; } }

    if (drawn < 1) drawRoad(t);
    const ahead = accident(t), coming = (p.start + 90 * size) * (1 - part(t / CAR)) ** 2.2, c = at(p.road, where - coming - (where < p.start + 1 ? ahead : 0));
    move(car, c); turn(carBody, carShade, c.angle);
    trail.forEach((e, i) => { const [a, b] = p.trail[i], n = Math.min(b - a, Math.max(0, where - a)).toFixed(0); if (e.dataset.n === n) return; e.dataset.n = n; e.setAttribute('stroke-dasharray', `${n} 99999`); e.style.display = n === '0' ? 'none' : ''; });
    car.classList.toggle('wait', where < p.start + 20 * u);
    car.classList.toggle('dark', where > p.tunnel[0] - 60 * u && where < p.tunnel[1] - 40 * u);
    root.classList.toggle('home', p.goal - where < 260 * u);

    // What the car or the screen has passed stays open.
    const got = p.stops.filter((n) => n - 230 * u <= where).length, done = still ? p.stops.length : got;
    if (done > seen) { seen = done; [stops, signals].forEach((list, k) => list.forEach((e, i) => i < done && e.classList.add(k ? 'go' : 'in'))); }
    if (still || got > have) { have = got; car.style.setProperty('--got', String(got)); car.classList.toggle('full', got === p.stops.length); }
    const early = t > ROAD + 0.3 ? Infinity : s.hero * ((t - 0.12) / ROAD); // At the start the trees come up behind our car.
    while (grown < things.length && p.things[grown].y < Math.min(low - 26 * u, early)) things[grown++].classList.add('up');
    while (blown < papers.length && (still || lengthAt(p.road, p.papers[blown].y) < where + 30 * u)) papers[blown++].classList.add('blown');
    const lit = still ? words.length : Math.ceil(((low - view * 0.12 - textTop) / (textHigh + view * 0.12)) * words.length); words.forEach((w, i) => w.classList.toggle('lit', i < lit));
    parts.forEach((e, i) => { if (partTops[i] < low - view * 0.42) e.classList.add('in'); });
    return where !== want || t < HIT_AT + 1;
  };

  const loop = (now: number) => { const more = step(before ? Math.min(0.05, (now - before) / 1000) : 0.001); before = more ? now : 0; timer = more ? requestAnimationFrame(loop) : 0; };
  const on = () => { if (still) step(0); else if (!timer) timer = requestAnimationFrame(loop); };
  step(0); on();
  window.addEventListener('scroll', on, { passive: true }); window.addEventListener('resize', on);
  return () => { cancelAnimationFrame(timer); window.removeEventListener('scroll', on); window.removeEventListener('resize', on); };
}
