import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Icon } from '../components/icons';
import { Movement } from '../components/Movement';
import { playFilm } from '../engine/film';
import { byKeys, fromTheTop, glideToPart } from '../glide';
import { go } from '../hooks';
import { asksForLess, onMovement, setMovement, turnedOn } from '../move';
import { PROBLEM, STOPS } from '../story';
import { valley } from './film';
import { GATE_PART } from './shots';
import { TONES } from './world';
import './valley.css';

const at = (i: number) => ({ '--i': i }) as CSSProperties, toneOf = (i: number) => ({ '--i': i, '--base': TONES[i][1], '--deep': TONES[i][2] }) as CSSProperties;

/** One agent. The world behind the text shows its work at the same time. */
const Stop = ({ s, i }: { s: (typeof STOPS)[number]; i: number }) => <li className="lv-part lv-stop" data-part="middle" style={toneOf(i)}><div className="lv-text">
  <h3><span className="lv-chip"><Icon name={s.icon} size={26} /></span>{s.name}</h3><p className="lv-asks">{s.asks}</p><p className="lv-says">{s.does}</p>
  <dl><div><dt>It reads</dt><dd>{s.reads}</dd></div><div><dt>It gives us</dt><dd>{s.gives}</dd></div><div><dt>Then</dt><dd>{s.then}</dd></div></dl><p className="lv-why"><b>It may not</b>{s.never}</p></div></li>;
const Rule = ({ big, children }: { big: string; children: ReactNode }) => <li><b>{big}</b><p>{children}</p></li>;

/** The second landing page: a drive through a bright valley, from the accident to the money, at the address #/home-2. `start` is the main button, and it depends on who is looking. */
export function Landing({ start, onFind }: { start: { text: string; path: string }; onFind?: () => void }) {
  const root = useRef<HTMLElement>(null), [turn, setTurn] = useState(0), less = asksForLess() && !turnedOn(); // Remote Desktop always asks for less movement.
  useEffect(byKeys, []); useEffect(fromTheTop, []);
  useEffect(() => onMovement(() => setTurn((n) => n + 1)), []);
  useEffect(() => playFilm(root.current!, valley), [turn]);
  const Start = () => <button className="btn main lv-btn" onClick={() => go(start.path)}>{start.text}<Icon name="arrow" size={20} /></button>;
  return <main className="lv" ref={root}>
    <div className="lv-view" aria-hidden="true" />
    <section className="lv-part lv-hero" data-part="middle"><div className="lv-text">
      <h1><span><i>They caused it.</i></span> <span><i>They should pay.</i></span></h1>
      <p className="lv-lead">Insurers often pay for an accident that somebody else caused, and never ask for the money back. RecoverAI finds those claims and prepares each case. A person decides.</p>
      <div className="btns"><Start />{less ? <button className="btn lv-btn" onClick={() => setMovement(true)}><Icon name="play" size={20} />Turn movement on</button> : <button className="btn lv-btn" onClick={() => glideToPart(1)}>See how it works</button>}</div>
      {!less && <Movement />}</div></section>
    <section aria-label="The six agents">
      <div className="lv-part lv-problem" data-part="middle"><div className="lv-text"><h2>The problem</h2><p>{PROBLEM.map((w, i) => <span key={i} style={at(i)}>{w} </span>)}</p></div></div>
      <div className="lv-part lv-meet" data-part="middle"><div className="lv-text"><h2>Meet the six agents.</h2><p>They work one after the other. Each agent does one job, and then the claim moves on. Scroll to drive, or press the right arrow key.</p>
        <div className="lv-six">{STOPS.map((s, i) => <button key={s.name} style={toneOf(i)} onClick={() => glideToPart(GATE_PART + i)}><span className="lv-chip"><Icon name={s.icon} size={24} /></span>{s.name}</button>)}</div></div></div>
      <ol>{STOPS.map((s, i) => <Stop key={s.name} s={s} i={i} />)}</ol>
    </section>
    <div className="lv-names" aria-hidden="true">{STOPS.map((s, i) => <button key={s.name} tabIndex={-1} style={toneOf(i)} onClick={() => glideToPart(GATE_PART + i)}>{s.name}</button>)}</div>
    <nav className="lv-route" aria-label="Agents">{STOPS.map((s, i) => <button key={s.name} style={toneOf(i)} onClick={() => glideToPart(GATE_PART + i)}>{s.name}</button>)}</nav>
    <section className="lv-part lv-trust" data-part="middle"><div className="lv-text"><h2>Why can we trust it?</h2><ol><Rule big="Agents suggest.">The agents read, compare and write. That is the slow part of the work. But everything they say is only a suggestion.</Rule><Rule big="Rules calculate.">Every amount and every date comes from fixed rules. The same case always gives the same answer, and the AI cannot change it.</Rule><Rule big="People decide.">A person confirms the fault, the letter and the settlement. The app saves who decided, when and why.</Rule></ol></div></section>
    <section className="lv-part lv-missed" data-part="middle"><div className="lv-text"><h2>Old claims can still bring money.</h2><p>The app can also search claims that were paid and closed long ago. It looks for the ones where somebody else was at fault, but nobody asked for the money.</p><p>It checks the time limit too, so it shows which ones still have a chance. From there, one click opens a case and the agents start.</p>{onFind && <button className="btn main lv-btn" onClick={onFind}><Icon name="search" size={20} />Find missed money</button>}<p className="lv-note">Each car is a closed claim. The orange ones are worth a second look.</p></div></section>
    <section className="lv-part lv-end" data-part="middle"><div className="lv-text"><h2>Ask for it back.</h2><p>RecoverAI finds the money, proves the case and writes the letter. You decide.</p><Start /></div></section>
  </main>;
}
