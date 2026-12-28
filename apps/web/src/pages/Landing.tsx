import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Drawing } from '../components/Drawing';
import { Icon, type IconName } from '../components/icons';
import { Vehicle } from '../components/Replay';
import { go } from '../hooks';
import { makeRoad, roadAt, roadLine, type RoadPoint } from '../road';
import '../landing.css';

const calm = () => !!window.matchMedia?.('(prefers-reduced-motion:reduce)').matches;

/** True from the first time the part is on the screen. */
function useSeen<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (seen || !ref.current) return;
    const eye = new IntersectionObserver(([e]) => { if (e.isIntersecting) setSeen(true); }, { threshold: 0.35 });
    eye.observe(ref.current);
    return () => eye.disconnect();
  }, [seen]);
  return [ref, seen] as const;
}

/** An accident: our car waits at the red signal, the truck does not stop, and the money comes back. */
const Crash = () => <svg className="lp-crash" viewBox="0 0 1440 240" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
  <rect x="-900" y="44" width="3240" height="164" fill="#13211d" opacity=".9" /><path d="M-900 126h3240" stroke="#f3f5f2" strokeWidth="4" strokeDasharray="30 24" opacity=".7" />
  <path d="M892 130v74" stroke="#f3f5f2" strokeWidth="9" />
  <g className="lp-pass"><Vehicle shape="car" tone="ours" paint="#f8e08a" pose={[0, 85, 180]} /></g><g className="lp-pass two"><Vehicle shape="van" tone="ours" paint="#fbfcfa" pose={[0, 85, 180]} /></g>
  <path className="lp-skid" d="M430 146h200M430 188h200" stroke="#000" strokeWidth="7" opacity=".45" />
  <g className="lp-ours"><Vehicle shape="car" tone="ours" pose={[826, 167, 0]} /></g>
  <g className="lp-truck"><Vehicle shape="truck" tone="theirs" pose={[706, 167, 0]} /></g>
  <path className="lp-hit" d="M780 143l5 13 13-5-5 13 13 5-13 5 5 13-13-5-5 13-5-13-13 5 5-13-13-5 13-5-5-13 13 5z" fill="#ffe58a" stroke="#fff" strokeWidth="3" />
  <g transform="translate(910 6)"><rect width="26" height="66" rx="13" fill="#13211d" stroke="#f3f5f2" strokeWidth="2" /><circle cx="13" cy="15" r="7" fill="#ff5a4a" /><circle cx="13" cy="33" r="7" fill="#ffffff2e" /><circle cx="13" cy="51" r="7" fill="#ffffff2e" /></g>
  <g className="lp-money"><circle cx="826" cy="86" r="29" fill="#fff" /><text x="826" y="97" textAnchor="middle" fontSize="33" fontWeight="650" fill="#13211d">₹</text></g>
</svg>;

/** What each agent really does, from the notes at the top of packages/agents/<name>/agent.py. No example claim here. */
const STOPS: { name: string; icon: IconName; asks: string; does: string; reads: string; gives: string; then: string; never: string }[] = [
  { name: 'Find', icon: 'detection', asks: 'Did somebody else cause it?',
    does: 'Reads every paper in the claim and looks for a sign that another person or company caused the damage. That sign can be one line in a long report.',
    reads: 'Police report, claim notes, photos and statements', gives: 'Yes or no, the name of the other side, and the line that shows it', then: 'If yes, the claim goes to Check. If no, it stops here, with the reason.', never: 'Make up a fact. Every quote is checked.' },
  { name: 'Check', icon: 'eligibility', asks: 'Are we allowed to ask?',
    does: 'Looks in the policy for the clause that lets us ask for the money. It also looks for anything that takes this right away.',
    reads: 'The policy and the other papers', gives: 'Yes, no or not clear, with the clause', then: 'If yes, the claim goes to Prove. If no, it stops. If it is not clear, a legal person decides.', never: 'Work out the time limit. A fixed rule does that.' },
  { name: 'Prove', icon: 'liability', asks: 'Whose fault was it?',
    does: 'Compares all the papers and suggests how much of the fault is on the other side, from 0 to 100%. It also shows where the papers disagree.',
    reads: 'Police report, photos, and what the drivers and witnesses say', gives: 'A fault split, with a source for every fact, and the proof that is still missing', then: 'A specialist confirms the split or changes it.', never: 'Hide a disagreement. If two papers tell different stories, it must show both.' },
  { name: 'Value', icon: 'valuation', asks: 'Is it worth the work?',
    does: 'Explains what the case is worth and what could go wrong. Then it says if we should go on or stop.',
    reads: 'The confirmed fault split, the amounts from the fixed rules, and the papers', gives: 'What we can ask for, what we expect to keep, and the risks', then: 'If it is worth it, the claim goes to Ask. To stop, a specialist must agree.', never: 'Calculate or change an amount. Fixed rules do that.' },
  { name: 'Ask', icon: 'negotiation', asks: 'What do we write?',
    does: 'Writes the letter that asks the other side for the money. When they answer, it lists the points they dispute and writes a reply.',
    reads: 'The confirmed facts, the amount, and the answers of the other side', gives: 'A letter that is ready to check, with a source for every fact', then: 'A person approves the letter. Only then can it go out.', never: 'Send a letter, accept an offer or give anything up.' },
  { name: 'Collect', icon: 'payment', asks: 'Did the money arrive?',
    does: 'Compares each bank payment with the amount we asked for, and finds the claim it belongs to. This agent uses no AI, only plain comparison.',
    reads: 'The bank payment and the letters we sent', gives: 'Full, partial or no match, and the amount that is still open', then: 'A full payment closes the claim. Everything else goes to a finance person.', never: 'Guess, when a payment could belong to two claims.' },
];

const PROBLEM = 'An insurer pays its customer after an accident. But sometimes somebody else caused it. Then the other side should pay that money back. Asking for it is called subrogation. It is slow work. The clue is hidden in long papers, and the time runs out. So nobody asks, and the money is lost.'.split(' ');

/** The road past the six agents. The car stays at about the middle of the screen, so scrolling drives it. */
function Journey() {
  const box = useRef<HTMLElement>(null), car = useRef<SVGGElement>(null), trail = useRef<SVGPathElement>(null), problem = useRef<HTMLParagraphElement>(null);
  const [size, setSize] = useState({ width: 1240, height: 6000, stops: STOPS.map((_, i) => 1700 + i * 760) });
  const [passed, setPassed] = useState(() => (calm() ? STOPS.length : 0));
  const small = window.innerWidth <= 820; // The same width as in landing.css.
  const places = size.stops.map((y, i) => ({ x: small ? 34 + (i % 2) * 12 : size.width * (i % 2 ? 0.76 : 0.24), y }));
  const road: RoadPoint[] = makeRoad(places, -90, size.height + 90), line = roadLine(road), wide = small ? 42 : size.width < 1000 ? 96 : 122;

  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => {
      const stops = [...el.querySelectorAll<HTMLElement>('.lp-stop')].map((s) => s.offsetTop + s.offsetHeight / 2);
      const width = el.offsetWidth, height = el.offsetHeight; // Read together with the stops, so the road never mixes old and new places.
      if (height) setSize((was) => (was.width === width && was.height === height && String(was.stops) === String(stops) ? was : { width, height, stops }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    const still = calm();
    let frame = 0, now: number | null = null;
    const draw = () => {
      const want = window.innerHeight * 0.56 - box.current!.getBoundingClientRect().top;
      now = now === null || still ? want : now + (want - now) * 0.16; // The car follows a little late, so it feels heavy.
      const p = roadAt(road, now);
      car.current!.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${p.angle.toFixed(1)}) scale(${small ? 0.62 : 1.25})`);
      trail.current!.setAttribute('stroke-dasharray', `${p.length.toFixed(0)} 99999`);
      // The words of the problem light up on the way down, and all of them are lit when the text is in the middle.
      const words = problem.current!, seen = words.getBoundingClientRect(), from = window.innerHeight * 0.9, to = window.innerHeight * 0.7 - seen.height / 2;
      const lit = still ? PROBLEM.length : Math.ceil(((from - seen.top) / (from - to)) * PROBLEM.length);
      [...words.children].forEach((w, i) => w.classList.toggle('lit', i < lit));
      if (!still) { const n = places.filter((s) => s.y - 130 <= now!).length; setPassed((was) => Math.max(was, n)); } // A card that was opened stays open.
      frame = Math.abs(want - now) > 0.4 ? requestAnimationFrame(draw) : 0;
    };
    const on = () => { if (!frame) frame = requestAnimationFrame(draw); };
    draw();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', on); window.removeEventListener('resize', on); };
    // `size` is all that the road is made from.
  }, [size]);

  return <section className="lp-road" ref={box} aria-label="The six agents">
    <svg width={size.width} height={size.height} aria-hidden="true"><defs><linearGradient id="lp-beam"><stop stopColor="#fff3c4" stopOpacity=".75" /><stop offset="1" stopColor="#fff3c4" stopOpacity="0" /></linearGradient></defs>
      <path d={line} fill="none" stroke="#13211d" strokeOpacity=".08" strokeWidth={wide + (small ? 10 : 26)} /><path d={line} fill="none" stroke="#2c3b36" strokeWidth={wide} />
      <path d={line} fill="none" stroke="#f3f5f2" strokeWidth={small ? 2.5 : 4} strokeDasharray={small ? '14 12' : '28 24'} opacity=".5" />
      <path ref={trail} d={line} fill="none" stroke="#7fe0c4" strokeWidth={small ? 5 : 9} strokeLinecap="round" strokeDasharray="0 99999" />
      {places.map((p, i) => <g key={i} className={`lp-light ${i < passed ? 'go' : ''}`} transform={`translate(${p.x + (small ? 0 : i % 2 ? 1 : -1) * (wide / 2 + 34)} ${p.y}) scale(${small ? 0 : 1.15})`}><rect x="-14" y="-36" width="28" height="72" rx="14" fill="#13211d" /><circle className="r" cy="-20" r="8" /><circle cy="0" r="8" fill="#ffffff2e" /><circle className="g" cy="20" r="8" /></g>)}
      <g ref={car}><path d="M44 -14L168 -46V46L44 14z" fill="url(#lp-beam)" /><Vehicle shape="car" tone="ours" pose={[0, 0, 0]} /></g></svg>
    <div className="lp-intro" data-part><h2>The problem</h2><p className="lp-problem" ref={problem}>{PROBLEM.map((w, i) => <span key={i}>{w} </span>)}</p><Drawing of="loupe" className="lp-clue" label="A magnifying glass over a long page" /></div>
    <div className="lp-intro" data-part><h2>Meet the six agents.</h2><p>They work one after the other. Each agent does one job, and then the claim moves on. Scroll to drive, or press the right arrow key.</p></div>
    <ol>{STOPS.map((s, i) => <li key={s.name} className={`lp-stop ${i < passed ? 'in' : ''}`} data-part><div>
      <h3><span className="lp-chip"><Icon name={s.icon} size={26} /></span>{s.name}</h3><p className="lp-asks">{s.asks}</p><p className="lp-says">{s.does}</p>
      <dl className="lp-facts"><div><dt>It reads</dt><dd>{s.reads}</dd></div><div><dt>It gives us</dt><dd>{s.gives}</dd></div><div><dt>Then</dt><dd>{s.then}</dd></div></dl><p className="lp-why"><b>It may not</b>{s.never}</p></div></li>)}</ol>
  </section>;
}

const Line = ({ big, children }: { big: string; children: ReactNode }) => { const [ref, seen] = useSeen<HTMLLIElement>(); return <li ref={ref} className={seen ? 'in' : ''}><b>{big}</b><p>{children}</p></li>; };

/** Some of the squares, always the same ones. Only a picture, the page "Missed money" shows the real search. */
const MISSED = new Set<number>();
for (let n = 7; MISSED.size < 35;) { n = (n * 1103 + 12345) % 65536; MISSED.add(Math.floor(n / 131.1)); }
function Missed({ onFind }: { onFind?: () => void }) {
  const [ref, seen] = useSeen<HTMLElement>();
  return <section ref={ref} className={`lp-missed ${seen ? 'in' : ''}`} data-part><div className="lp-field" aria-hidden="true">{Array.from({ length: 500 }, (_, i) => <i key={i} className={MISSED.has(i) ? 'hot' : undefined} style={MISSED.has(i) ? { transitionDelay: `${300 + (i % 25) * 55}ms` } : undefined} />)}</div>
    <div><h2>Old claims can still bring money.</h2><p>The app can also search claims that were paid and closed long ago. It looks for the ones where somebody else was at fault, but nobody asked for the money.</p><p>It checks the time limit too, so it shows which ones still have a chance. From there, one click opens a case and the agents start.</p>{onFind && <button className="btn main lp-btn" onClick={onFind}><Icon name="search" size={20} />Find missed money</button>}<p className="lp-note">Each square is a closed claim. The orange ones are worth a second look.</p></div></section>;
}

/** For a talk: the arrow keys or a clicker go from one part to the next. */
function byKeys() {
  let aim = 0, since = -9999;
  const on = (e: KeyboardEvent) => {
    const way = e.key === 'ArrowRight' || e.key === 'PageDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'PageUp' ? -1 : 0;
    if (!way || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const top = 74, tall = window.innerHeight, end = document.documentElement.scrollHeight - tall;
    const places = [...document.querySelectorAll('[data-part]')].map((p) => { // A small part goes to the middle, where the car is. A tall one starts at the top.
      const inner = p.matches('.lp-stop') ? p.firstElementChild! : p, r = inner.getBoundingClientRect(), y = r.top + window.scrollY;
      return Math.round(Math.max(0, Math.min(end, r.height > tall - top ? y - top : y + r.height / 2 - (tall + top) / 2)));
    });
    const now = performance.now() - since < 900 ? aim : window.scrollY; // A quick second press goes on from where the first one leads.
    const next = way > 0 ? places.find((y) => y > now + 12) : places.reverse().find((y) => y < now - 12);
    if (next === undefined) return;
    aim = next; since = performance.now();
    window.scrollTo({ top: next, behavior: calm() ? 'auto' : 'smooth' });
  };
  window.addEventListener('keydown', on);
  return () => window.removeEventListener('keydown', on);
}

/** The home page. `start` is the main button, and it depends on who is looking. */
export function Landing({ start, onDemo, onFind }: { start: { text: string; path: string }; onDemo?: () => void; onFind?: () => void }) {
  const hero = useRef<HTMLElement>(null);
  useEffect(byKeys, []);
  const Start = () => <button className="btn main lp-btn" onClick={() => go(start.path)}>{start.text}<Icon name="arrow" size={20} /></button>;
  return <main className="lp">
    <section className="lp-hero" data-part ref={hero} onPointerMove={(e) => { const r = hero.current!.getBoundingClientRect(); hero.current!.style.setProperty('--mx', `${e.clientX - r.left}px`); hero.current!.style.setProperty('--my', `${e.clientY - r.top}px`); }}>
      <h1><span><i>They caused it.</i></span> <span><i>They should pay.</i></span></h1>
      <div className="lp-lead"><p>Insurers often pay for an accident that somebody else caused, and never ask for the money back. RecoverAI finds those claims and prepares each case. A person decides.</p>
        <div className="btns"><Start />{onDemo && <button className="btn lp-btn" onClick={onDemo}><Icon name="play" size={20} />Guided demo</button>}</div></div>
      <Crash /></section>
    <Journey />
    <section className="lp-dark" data-part><h2>Why can we trust it?</h2><ol><Line big="Agents suggest.">The agents read, compare and write. That is the slow part of the work. But everything they say is only a suggestion.</Line><Line big="Rules calculate.">Every amount and every date comes from fixed rules. The same case always gives the same answer, and the AI cannot change it.</Line><Line big="People decide.">A person confirms the fault, the letter and the settlement. The app saves who decided, when and why.</Line></ol></section>
    <Missed onFind={onFind} />
    <section className="lp-end" data-part><h2>Ask for it back.</h2><p>RecoverAI finds the money, proves the case and writes the letter. You decide.</p><Start /></section>
  </main>;
}
