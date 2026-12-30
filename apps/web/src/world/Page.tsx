import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Icon } from '../components/icons';
import { Movement } from '../components/Movement';
import { byKeys, fromTheTop, glideToPart } from '../glide';
import { go } from '../hooks';
import { PROBLEM, STOPS } from '../story';
import { asksForLess, calm, onMovement, setMovement, turnedOn } from '../move';
import { blockAt, drawField, LONG } from './field';
import { playFilm } from '../engine/film';
import { night } from './film';
import { GATE_PART } from './shots';
import { HUES } from './world';
import './world.css';

/** True from the first time the part is on the screen. */
function useSeen<T extends Element>(part = 0.35) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (seen || !ref.current) return;
    const eye = new IntersectionObserver(([e]) => { if (e.isIntersecting) setSeen(true); }, { threshold: part });
    eye.observe(ref.current);
    return () => eye.disconnect();
  }, [seen, part]);
  return [ref, seen] as const;
}

const at = (i: number) => ({ '--i': i }) as CSSProperties;

/** One agent. The world behind the text shows its work at the same time. */
const Stop = ({ s, i }: { s: (typeof STOPS)[number]; i: number }) => <li className="lw-part lw-stop" data-part="middle" style={{ '--hue': HUES[i] } as CSSProperties}><div className="lw-text">
  <h3>{s.name}</h3><p className="lw-asks"><Icon name={s.icon} size={24} />{s.asks}</p><p className="lw-says">{s.does}</p>
  <dl><div><dt>It reads</dt><dd>{s.reads}</dd></div><div><dt>It gives us</dt><dd>{s.gives}</dd></div><div><dt>Then</dt><dd>{s.then}</dd></div><div className="lw-never"><dt>It may not</dt><dd>{s.never}</dd></div></dl></div></li>;

/** Three small drawings beside the three rules: a suggestion with its source, the same answer every time, and a signature. */
const SIGNS: Record<string, ReactNode> = {
  suggest: <><path className="dash" d="M8 14h150a10 10 0 0 1 10 10v62a10 10 0 0 1-10 10H8" /><path className="draw" d="M8 36h112M8 55h132M8 74h84" /><circle className="dot" cx="196" cy="55" r="13" /><path className="draw late" d="M168 55h15" /></>,
  rules: <><rect className="draw" x="8" y="33" width="46" height="46" rx="10" /><path className="draw" d="M22 46h18M22 54h18M26 46c12 0 12 14 0 14l11 9M70 48l16 16M86 48l-16 16" /><rect className="draw" x="102" y="33" width="46" height="46" rx="10" /><path className="draw" d="M116 67l18-22M117 47h.1M133 66h.1M164 50h18M164 62h18" /><rect className="full" x="198" y="33" width="46" height="46" rx="10" /></>,
  people: <><path className="draw sign" d="M12 74c16-34 36-60 46-54 12 8-26 62-14 62 10 0 22-32 32-32 8 0-6 26 4 26s18-26 28-26c8 0-4 24 6 24 12 0 20-40 34-40 10 0 0 36 14 36 16 0 36-22 60-30" /><path className="dash" d="M8 98h224" /></>,
};
function Rule({ big, sign, children }: { big: string; sign: keyof typeof SIGNS; children: ReactNode }) {
  const [ref, seen] = useSeen<HTMLLIElement>(0.5);
  return <li ref={ref} className={seen ? 'in' : ''}><b><i>{big}</i></b><svg viewBox="0 0 240 110" aria-hidden="true">{SIGNS[sign]}</svg><p>{children}</p></li>;
}

/** 500 closed claims as blocks. The search goes over them once, and then they answer to the pointer. */
function Field() {
  const [box, seen] = useSeen<HTMLDivElement>(), canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current!, c = typeof CanvasRenderingContext2D === 'undefined' ? null : el.getContext('2d');
    if (!c) return;
    const k = Math.min(2, window.devicePixelRatio || 1), still = calm();
    type Spot = [number, number] | null;
    let from = 0, timer = 0, near: Spot = null, old: Spot = null, eye: ReturnType<typeof drawField> | null = null;
    const paint = (now: number) => {
      const w = el.clientWidth, h = el.clientHeight; if (el.width !== Math.round(w * k)) { el.width = Math.round(w * k); el.height = Math.round(h * k); }
      c.setTransform(k, 0, 0, k, 0, 0); from ||= now;
      const t = still ? 9 : seen ? (now - from) / 1000 : -1; old = near && old ? [old[0] + (near[0] - old[0]) * 0.25, old[1] + (near[1] - old[1]) * 0.25] : near;
      eye = drawField(c, w, h, t, old);
      const busy = !still && seen && (t < LONG || !!near && !!old && Math.hypot(near[0] - old[0], near[1] - old[1]) > 0.03); timer = busy ? requestAnimationFrame(paint) : 0;
    };
    const again = () => { if (!timer) timer = requestAnimationFrame(paint); };
    const point = (e: PointerEvent) => { if (!eye || still) return; const r = el.getBoundingClientRect(); near = blockAt(eye, e.clientX - r.left, e.clientY - r.top); again(); }, leave = () => { near = old = null; again(); };
    paint(performance.now()); el.addEventListener('pointermove', point); el.addEventListener('pointerleave', leave); window.addEventListener('resize', again);
    return () => { cancelAnimationFrame(timer); el.removeEventListener('pointermove', point); el.removeEventListener('pointerleave', leave); window.removeEventListener('resize', again); };
  }, [seen]);
  return <div className="lw-field" ref={box} aria-hidden="true"><canvas ref={canvas} /></div>;
}

/** The second landing page: a drive from the night into the morning, at the address #/home-2. `start` is the main button, and it depends on who is looking. */
export function NightLanding({ start, onFind }: { start: { text: string; path: string }; onFind?: () => void }) {
  const root = useRef<HTMLElement>(null), [turn, setTurn] = useState(0), less = asksForLess() && !turnedOn(); // Remote Desktop always asks for less movement.
  useEffect(byKeys, []); useEffect(fromTheTop, []);
  useEffect(() => onMovement(() => setTurn((n) => n + 1)), []);
  useEffect(() => playFilm(root.current!, night(root.current!)), [turn]);
  const Start = () => <button className="btn main lw-btn" onClick={() => go(start.path)}>{start.text}<Icon name="arrow" size={20} /></button>;
  return <main className="lw" ref={root}>
    <div className="lw-view" aria-hidden="true" />
    <section className="lw-part lw-hero" data-part="middle"><div className="lw-text">
      <h1><span><i>They caused it.</i></span> <span><i>They should pay.</i></span></h1>
      <p className="lw-lead">Insurers often pay for an accident that somebody else caused, and never ask for the money back. RecoverAI finds those claims and prepares each case. A person decides.</p>
      <div className="btns"><Start />{less ? <button className="btn lw-btn" onClick={() => setMovement(true)}><Icon name="play" size={20} />Turn movement on</button> : <button className="btn lw-btn" onClick={() => glideToPart(1)}>See how it works</button>}</div>
      {!less && <Movement />}</div></section>
    <section aria-label="The six agents">
      <div className="lw-part lw-problem" data-part="middle"><div className="lw-text"><h2>The problem</h2><p>{PROBLEM.map((w, i) => <span key={i} style={at(i)}>{w} </span>)}</p></div></div>
      <div className="lw-part lw-meet" data-part="middle"><div className="lw-text"><h2>Meet the six agents.</h2><p>They work one after the other. Each agent does one job, and then the claim moves on. Scroll to drive, or press the right arrow key.</p></div></div>
      <ol>{STOPS.map((s, i) => <Stop key={s.name} s={s} i={i} />)}</ol>
    </section>
    <div className="lw-names" aria-hidden="true">{STOPS.map((s, i) => <button key={s.name} tabIndex={-1} style={{ '--hue': HUES[i] } as CSSProperties} onClick={() => glideToPart(GATE_PART + i)}>{s.name}</button>)}</div>
    <nav className="lw-route" aria-label="Agents">{STOPS.map((s, i) => <button key={s.name} style={{ '--hue': HUES[i] } as CSSProperties} onClick={() => glideToPart(GATE_PART + i)}>{s.name}</button>)}</nav>
    <div className="lw-sheet">
      <section className="lw-trust" data-part="middle"><h2>Why can we trust it?</h2><ol><Rule big="Agents suggest." sign="suggest">The agents read, compare and write. That is the slow part of the work. But everything they say is only a suggestion.</Rule><Rule big="Rules calculate." sign="rules">Every amount and every date comes from fixed rules. The same case always gives the same answer, and the AI cannot change it.</Rule><Rule big="People decide." sign="people">A person confirms the fault, the letter and the settlement. The app saves who decided, when and why.</Rule></ol></section>
      <section className="lw-missed" data-part="middle"><Field /><div><h2>Old claims can still bring money.</h2><p>The app can also search claims that were paid and closed long ago. It looks for the ones where somebody else was at fault, but nobody asked for the money.</p><p>It checks the time limit too, so it shows which ones still have a chance. From there, one click opens a case and the agents start.</p>{onFind && <button className="btn main lw-btn" onClick={onFind}><Icon name="search" size={20} />Find missed money</button>}<p className="lw-note">Each block is a closed claim. The orange ones are worth a second look.</p></div></section>
    </div>
    <section className="lw-part lw-end" data-part="middle"><div className="lw-text"><h2>Ask for it back.</h2><p>RecoverAI finds the money, proves the case and writes the letter. You decide.</p><Start /></div></section>
  </main>;
}
