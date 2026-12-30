import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Icon } from '../components/icons';
import { Movement } from '../components/Movement';
import { byKeys, fromTheTop, glideToPart } from '../glide';
import { go } from '../hooks';
import { asksForLess, onMovement, setMovement, turnedOn } from '../move';
import { PROBLEM, STOPS } from '../story';
import { CAB, Cab, Car, CAR, cast, Coin, Home, Paper, parked, Rupee, Signal, Trailer, TRAILER, Trees, windows } from './art';
import { carSize, drive, truckAt } from './drive';
import { at, guess, line, piece, plan, type Plan, type Size } from './plan';
import { TONES, WORKS } from './works';
import './street.css';

/** A narrow window gets the page of the phone. */
const narrow = () => window.innerWidth < 1000;
/** One unit of the page. Everything grows a little on a big screen, and it never gets wider than the window. */
const unit = () => (narrow() ? 1 : Math.max(0.72, Math.min(1.5, window.innerWidth / 1280, 0.4 + 0.6 * Math.min(window.innerWidth / 1280, window.innerHeight / 680))));
const first = () => guess(document.documentElement.clientWidth || window.innerWidth, unit(), narrow());

/** The street itself. It never changes while somebody scrolls, so the browser paints it only once. */
const Ground = memo(({ p, s }: { p: Plan; s: Size }) => {
  const { u, small } = s, { road, wide } = p, whole = useMemo(() => line(road.filter((_, i) => i % 2 === 0 || i === road.length - 1)), [road]), size = carSize(s), stop = at(road, p.start + 66 * u), last = truckAt(p, s);
  /** A place beside the middle of the road, in pixels. */
  const next = (length: number, side: number) => { const a = at(road, length), r = (a.angle * Math.PI) / 180; return `${(a.x - Math.sin(r) * side).toFixed(1)} ${(a.y + Math.cos(r) * side).toFixed(1)}`; };
  /** White bars across the road, and the line where the cars wait. */
  const Zebra = ({ from }: { from: number }) => { const n = 6, step = (wide - 14 * u) / n, edge = wide / 2 - 6 * u; return <><path d={`M${next(from, -edge)}L${next(from, edge)}`} stroke="#f3f5f2" strokeWidth={5 * u} /><path d={Array.from({ length: n }, (_, i) => { const side = -wide / 2 + 7 * u + (i + 0.5) * step; return `M${next(from + 30 * u, side)}L${next(from + 56 * u, side)}`; }).join('')} stroke="#f3f5f2" strokeOpacity=".92" strokeWidth={step * 0.6} /></>; };
  const beside = (length: number, side: number) => `translate(${next(length, side)}) scale(${u})`;
  return <svg className="lp-ground" width={s.w} height={s.h} aria-hidden="true"><defs><path id="lp-way" d={whole} fill="none" />{([['hero', 0, s.hero], ['end', s.end[0], s.end[1]]] as const).map(([name, top, low]) => <clipPath key={name} id={`lp-in-${name}`}><rect x="10" y={top} width={s.w - 20} height={low - top} rx="34" /></clipPath>)}</defs>
    <use className="lp-way" href="#lp-way" stroke="#13211d" strokeOpacity=".085" strokeWidth={wide + 26 * u} /><use className="lp-way" href="#lp-way" stroke="#2c3b36" strokeWidth={wide} /><use className="lp-way" href="#lp-way" stroke="#f3f5f2" strokeOpacity=".26" strokeWidth={wide - 9 * u} /><use className="lp-way" href="#lp-way" stroke="#2c3b36" strokeWidth={wide - 12 * u} />
    <use className="lp-dashes" href="#lp-way" stroke="#f3f5f2" strokeOpacity=".5" strokeWidth={3.5 * u} />
    {!small && <><path d={piece(road, p.tunnel[0] + 1, p.tunnel[1] - 1)} fill="none" stroke="#22322c" strokeWidth={wide + 26 * u} /><path d={piece(road, p.tunnel[0] + 1, p.tunnel[1] - 1)} fill="none" stroke="#1a2a25" strokeWidth={wide} /><path d={piece(road, p.tunnel[0] + 1, p.tunnel[1] - 1)} fill="none" stroke="#f3f5f2" strokeOpacity=".3" strokeWidth={3.5 * u} strokeDasharray={`${22 * u} ${22 * u}`} />
      {[[13, '#f8e08a', 0.1], [6.5, '#f8e08a', 0.24], [2.8, '#fff3c4', 1]].map(([r, tone, o]) => <path key={r} d={Array.from({ length: Math.floor((p.tunnel[1] - p.tunnel[0] - 40 * u) / (92 * u)) * 2 }, (_, i) => `M${next(p.tunnel[0] + (56 + (i >> 1) * 92) * u, (i % 2 ? 1 : -1) * (wide / 2 + 7 * u))}h.01`).join('')} stroke={tone as string} strokeOpacity={o} strokeWidth={+r * 2 * u} strokeLinecap="round" />)}</>}
    {[-1, 1].map((k) => <path key={k} className="lp-skid" pathLength="1" strokeDasharray="1 2" d={piece(road, last - 300 * u, last - 40 * size, k * 20 * size)} fill="none" stroke="#0b1411" strokeOpacity=".5" strokeWidth={7 * u} strokeLinecap="round" />)}
    <g className="lp-line"><Zebra from={p.start + 66 * u} /></g>{!small && p.signals.map((q, i) => <Zebra key={i} from={q.length} />)}
    {p.papers.map((q, i) => <g key={i} className="lp-paper" transform={`translate(${q.x} ${q.y}) scale(${u})`}><g style={{ '--away': `${q.x < p.road[0].x && q.x < at(road, p.stops[0] - 700 * u).x ? -1 : 1}` } as CSSProperties}><Paper turn={q.turn} clue={q.clue} /></g></g>)}
    {([undefined, 'hero', 'end'] as const).map((panel) => <g key={panel ?? 'open'} clipPath={panel && `url(#lp-in-${panel})`}>{p.things.map((q, i) => q.panel === panel && <g key={i} data-n={i} className="lp-thing">{q.home ? <Home x={q.x} y={q.y} {...q.home} /> : <Trees x={q.x} y={q.y} trees={q.trees} />}</g>)}</g>)}
    <g transform={`translate(${stop.x - 6 * u} ${stop.y - wide / 2 - 44 * u}) scale(${u * (small ? 0.72 : 1)})`}><g className="lp-red"><Signal /></g></g>
    {!small && p.signals.map((q, i) => <g key={i} className="lp-signal" transform={beside(q.length, (i % 2 && i < 5 ? -1 : 1) * (wide / 2 + 32 * u))}><Signal /></g>)}
    <g className="lp-green" transform={`translate(${small ? s.w * 0.6 + 62 : s.w / 2 + 40 * u} ${s.end[1] - (small ? 74 : 98) * u - wide / 2 - (small ? 36 : 44) * u}) scale(${u * (small ? 0.72 : 1)})`}><Signal /></g></svg>;
});

/** The line behind our car. Its colour goes from mint to orange, like the panels of the website. */
const Trail = memo(({ p, s }: { p: Plan; s: Size }) => <svg className="lp-lines" width={s.w} height={s.h} aria-hidden="true"><defs><linearGradient id="lp-day" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={s.hero} y2={s.dark[0]}><stop stopColor="#7fe0c4" /><stop offset=".45" stopColor="#b9e48f" /><stop offset=".68" stopColor="#f8e08a" /><stop offset="1" stopColor="#ff9a5c" /></linearGradient></defs>
  {p.trail.map(([a, b], i) => <path key={i} className="lp-trail" d={piece(p.road, a, b)} fill="none" stroke="url(#lp-day)" strokeWidth={(s.small ? 5 : 8) * s.u} strokeLinecap="round" strokeDasharray="0 99999" />)}</svg>);

/** Our car. It carries the money that is missing: with each agent the ring closes a little more, and at the end the coin is real. */
const OurCar = () => <svg className="lp-car" viewBox="-200 -200 400 400" aria-hidden="true"><defs><linearGradient id="lp-beam"><stop stopColor="#fff3c4" stopOpacity=".8" /><stop offset="1" stopColor="#fff3c4" stopOpacity="0" /></linearGradient></defs>
  <g className="shade"><path d={cast(CAR, 1)} fill="#0b1411" opacity=".3" /></g><g className="turn"><path className="beam" d="M44 -17L176 -52V52L44 17z" fill="url(#lp-beam)" /><Car /></g>
  <g className="token"><circle r="17" fill="#fff" /><g className="due"><Rupee r={17} tone="#13211d" /></g><circle className="ring" r="19.5" pathLength="6" transform="rotate(-90)" /><Coin r={18} className="real" /></g></svg>;
const TheirTruck = () => <svg className="lp-truck" viewBox="-200 -200 400 400" aria-hidden="true"><g opacity=".3" fill="#0b1411"><path className="shade" d={cast(TRAILER, 1)} /><path className="cab-shade" d={cast(CAB, 1)} /></g><g className="turn"><Trailer /></g>
  <g className="cab"><Cab /><g transform="translate(27 0) scale(.86)"><path className="lp-star" d="M0 -30L6 -11 25 -18 13 -3 30 7 10 9 9 29-3 14-21 23-14 6-32-2-13-7-18-24-5-13z" fill="#ffe58a" stroke="#fff" strokeWidth="3.5" strokeLinejoin="round" /></g></g></svg>;

/** Some of the 500 parked cars, always the same ones. Only a picture, the page "Missed money" shows the real search. */
export const MISSED = new Set<number>();
for (let n = 7; MISSED.size < 35;) { n = (n * 1103 + 12345) % 65536; MISSED.add(Math.floor(n / 131.1)); }
const spot = (i: number): [number, number] => { const row = Math.floor(i / 25); return [20 + (i % 25) * 20, 21 + row * 22 + Math.floor(row / 2) * 9]; }, ALL = Array.from({ length: 500 }, (_, i) => i);
/** 500 closed claims, parked and forgotten. The search goes over them once. */
const Lot = memo(() => <svg className="lp-lot" viewBox="0 0 520 541" aria-hidden="true"><defs><linearGradient id="lp-sweep"><stop stopColor="#fff" stopOpacity="0" /><stop offset=".5" stopColor="#fff" stopOpacity=".85" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient><clipPath id="lp-lot"><rect width="520" height="541" rx="24" /></clipPath></defs>
  <rect width="520" height="541" rx="24" fill="#dfe6e1" /><path d={Array.from({ length: 10 }, (_, k) => `M10 ${32 + k * 53}h500${Array.from({ length: 26 }, (_, i) => `M${10 + i * 20} ${12 + k * 53}v40`).join('')}`).join('')} stroke="#fff" strokeWidth="1.5" fill="none" />
  {['#fbfcfa', '#c9d3cd', '#eef2ef', '#b9c5bf', '#f6f8f5'].map((tone, k) => <path key={tone} d={ALL.filter((i) => (i * 7 + Math.floor(i / 25) * 3) % 5 === k).map((i) => parked(...spot(i))).join('')} fill={tone} />)}<path d={ALL.map((i) => windows(...spot(i))).join('')} fill="#13211d" opacity=".3" />
  <g clipPath="url(#lp-lot)"><rect className="lp-sweep" x="-150" width="150" height="541" fill="url(#lp-sweep)" /></g>
  {[...MISSED].map((i) => <g key={i} className="hot" style={{ transitionDelay: `${(0.35 + (24 - (i % 25)) * 0.055).toFixed(2)}s` }}><path d={parked(...spot(i), 1.32)} fill="#ff7f3a" /><path d={windows(...spot(i), 1.32)} fill="#13211d" opacity=".34" /></g>)}</svg>);

const Stop = ({ s, i, small }: { s: (typeof STOPS)[number]; i: number; small: boolean }) => { const Work = WORKS[i], [light, base, corner] = TONES[i]; return <li className="lp-stop" id={`lp-${s.name}`} data-part={small ? '' : 'middle'} style={{ '--light': light, '--base': base, '--corner': corner } as CSSProperties}>
  <div className="lp-disc" aria-hidden="true"><svg viewBox="-160 -160 320 320"><circle className="lp-ring" r="163.5" pathLength="1" transform="rotate(-90)" /><Work /></svg></div>
  <div className="lp-text"><h3><span className="lp-chip"><Icon name={s.icon} size={26} /></span>{s.name}</h3><p className="lp-asks">{s.asks}</p><p className="lp-says">{s.does}</p>
    <dl className="lp-facts"><div><dt>It reads</dt><dd>{s.reads}</dd></div><div><dt>It gives us</dt><dd>{s.gives}</dd></div><div><dt>Then</dt><dd>{s.then}</dd></div></dl><p className="lp-why"><b>It may not</b>{s.never}</p></div></li>; };
const Rule = ({ big, children }: { big: string; children: ReactNode }) => <li><b>{big}</b><p>{children}</p></li>;

/** The third landing page: one flat street from the accident to the money, at the address #/home-3. `start` is the main button, and it depends on who is looking. */
export function StreetLanding({ start, onFind }: { start: { text: string; path: string }; onFind?: () => void }) {
  const root = useRef<HTMLElement>(null), clock = useRef({ time: 0 }), [size, setSize] = useState<Size>(first), [turn, setTurn] = useState(0), less = asksForLess() && !turnedOn(); // Remote Desktop always asks for less movement.
  const way = useMemo(() => plan(size), [size]);
  useLayoutEffect(() => {
    const el = root.current!;
    const measure = () => {
      const box = el.getBoundingClientRect(), side = (q: string, low = false) => { const r = el.querySelector(q)!.getBoundingClientRect(); return Math.round((low ? r.bottom : r.top) - box.top); }; if (!box.height) return; // No layout, for example in a test.
      const next: Size = { w: Math.round(box.width), u: unit(), small: narrow(), hero: side('.lp-hero', true), problem: [side('.lp-problem'), side('.lp-problem', true)], stops: [...el.querySelectorAll('.lp-stop')].map((e) => { const r = e.getBoundingClientRect(); return Math.round((r.top + r.bottom) / 2 - box.top); }), dark: [side('.lp-dark'), side('.lp-dark', true)], end: [side('.lp-end'), side('.lp-end', true)], h: Math.round(box.height) };
      setSize((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
    };
    measure(); window.addEventListener('resize', measure);
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure); watch?.observe(el);
    return () => { watch?.disconnect(); window.removeEventListener('resize', measure); };
  }, []);
  useEffect(byKeys, []); useEffect(fromTheTop, []);
  useEffect(() => onMovement(() => { clock.current.time = 0; root.current?.classList.remove('hit', 'ready'); setTurn((n) => n + 1); }), []);
  useEffect(() => drive(root.current!, way, size, clock.current), [way, size, turn]);
  const Start = () => <button className="btn main lp-btn" onClick={() => go(start.path)}>{start.text}<Icon name="arrow" size={20} /></button>;
  return <main className={`lp ${size.small ? 'small' : ''}`} ref={root} style={{ '--u': `${size.u}px` } as CSSProperties}>
    <Ground p={way} s={size} /><Trail p={way} s={size} /><TheirTruck /><OurCar />
    <section className="lp-hero" data-part><h1><span><i>They caused it.</i></span> <span><i>They should pay.</i></span></h1>
      <div className="lp-lead"><p>Insurers often pay for an accident that somebody else caused, and never ask for the money back. RecoverAI finds those claims and prepares each case. A person decides.</p>
        <div className="btns"><Start />{less ? <button className="btn lp-btn" onClick={() => setMovement(true)}><Icon name="play" size={20} />Turn movement on</button> : <button className="btn lp-btn" onClick={() => glideToPart(1)}>See how it works</button>}</div></div></section>
    <section aria-label="The six agents">
      <div className="lp-intro lp-problem"><div data-part><h2>The problem</h2><p>{PROBLEM.map((w, i) => <span key={i}>{w} </span>)}</p></div></div>
      <div className="lp-intro lp-meet"><div data-part><h2>Meet the six agents.</h2><p>They work one after the other. Each agent does one job, and then the claim moves on. Scroll to drive, or press the right arrow key.</p>
        <div className="lp-six">{STOPS.map((s, i) => <button key={s.name} style={{ '--i': i, '--base': TONES[i][1] } as CSSProperties} onClick={() => glideToPart(3 + i)}><span><Icon name={s.icon} size={24} /></span>{s.name}</button>)}</div></div></div>
      <ol>{STOPS.map((s, i) => <Stop key={s.name} s={s} i={i} small={size.small} />)}</ol></section>
    <section className="lp-dark" data-part><h2>Why can we trust it?</h2><ol><Rule big="Agents suggest.">The agents read, compare and write. That is the slow part of the work. But everything they say is only a suggestion.</Rule><Rule big="Rules calculate.">Every amount and every date comes from fixed rules. The same case always gives the same answer, and the AI cannot change it.</Rule><Rule big="People decide.">A person confirms the fault, the letter and the settlement. The app saves who decided, when and why.</Rule></ol></section>
    <section className="lp-missed"><div data-part><Lot /><div><h2>Old claims can still bring money.</h2><p>The app can also search claims that were paid and closed long ago. It looks for the ones where somebody else was at fault, but nobody asked for the money.</p><p>It checks the time limit too, so it shows which ones still have a chance. From there, one click opens a case and the agents start.</p>{onFind && <button className="btn main lp-btn" onClick={onFind}><Icon name="search" size={20} />Find missed money</button>}<p className="lp-note">Each car is a closed claim. The orange ones are worth a second look.</p></div></div></section>
    <section className="lp-end" data-part><h2>Ask for it back.</h2><p>RecoverAI finds the money, proves the case and writes the letter. You decide.</p><Start /></section>
    {!less && <Movement />}
  </main>;
}
