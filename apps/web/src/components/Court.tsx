import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import type { Court, CourtTurn, Evidence } from '../api/types';
import { useLoad } from '../hooks';
import '../wow.css';
import { Icon } from './icons';
import { Status } from './ui';

const RESULT = { us: 'Our side is stronger', them: 'The other side is stronger', even: 'Nobody is ahead yet' };
const NAMES = { opening: 'Our lawyer', attack: 'Their lawyer', answer: 'Our lawyer answers' };
const calm = () => !!window.matchMedia?.('(prefers-reduced-motion:reduce)').matches;

/** The scale leans to the one who speaks, and at the end to the side the judge names. */
const Scale = ({ lean }: { lean: number }) =>
  <svg className="scale" viewBox="0 0 220 130" aria-hidden="true"><path d="M110 22v92M78 118h64" /><g style={{ transform: `rotate(${lean}deg)` }}><path d="M30 34h160" />
    {[30, 190].map((x) => <g key={x} style={{ transform: `rotate(${-lean}deg)`, transformOrigin: `${x}px 34px` }}><path d={`M${x} 34 ${x - 22} 78M${x} 34 ${x + 22} 78`} /><path className={x < 110 ? 'us' : 'them'} d={`M${x - 27} 78h54a27 20 0 0 1-54 0z`} /></g>)}</g><circle cx="110" cy="24" r="7" /></svg>;

const Turn = ({ turn, onSource }: { turn: CourtTurn; onSource: (e: Evidence) => void }) =>
  <li className={`${turn.side} ${turn.struck ? 'struck' : ''}`}><span className="speaker">{NAMES[turn.part]}</span><p>{turn.say}</p>
    {turn.struck ? <span className="struck-why"><Icon name="warn" size={16} />Struck out. {turn.struck}</span> : <button className="link" onClick={() => onSource(turn.source)}>“{turn.source.fact}” <span className="id">{turn.source.document_id}</span></button>}</li>;

/** Everything is already here. It is only shown one after the other, so that people can follow it. */
export function CourtView({ court, live, onSource }: { court: Court; live: boolean; onSource: (e: Evidence) => void }) {
  const all = court.turns.length + 1;
  const [shown, setShown] = useState(live && !calm() ? 1 : all);
  useEffect(() => {
    if (shown >= all) return;
    const t = setTimeout(() => setShown((n) => n + 1), 1400 + court.turns[shown - 1].say.length * 28);
    return () => clearTimeout(t);
  }, [shown, all, court]);
  const over = shown >= all, last = court.turns[shown - 1];
  const lean = over ? { us: -13, them: 13, even: 0 }[court.judge.stronger] : last?.side === 'us' ? -5 : 5;
  return <>
    <div className="court-top"><span>Our side</span><Scale lean={lean} /><span>Other side</span></div>
    <ol className="turns" aria-live="polite">{court.turns.slice(0, shown).map((t, i) => <Turn key={i} turn={t} onSource={onSource} />)}</ol>
    {over ? <div className="verdict"><p>The judge</p><h3>{RESULT[court.judge.stronger]}</h3><p>{court.judge.why}</p>
      <dl><div><dt>Our weak point</dt><dd>{court.judge.weak_point}</dd></div><div><dt>What would help</dt><dd>{court.judge.fix}</dd></div></dl></div>
      : <button className="btn" onClick={() => setShown(all)}>Show everything</button>}
  </>;
}

export function CourtRoom({ caseId, onSource }: { caseId: string; onSource: (e: Evidence) => void }) {
  const { data, error, reload } = useLoad(useCallback(async () => ({ court: await api.court(caseId) }), [caseId]));
  const [held, setHeld] = useState<Court | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const start = async () => {
    setBusy(true); setProblem(null);
    try { setHeld(await api.holdCourt(caseId)); } catch (e) { setProblem((e as Error).message); } finally { setBusy(false); }
  };
  if (!data) return <Status error={error} retry={reload} />;
  const court = held ?? data.court;
  return <section className="panel court" aria-label="Courtroom">
    <div className="head"><div><h2>{court ? 'The courtroom' : 'Would we win this argument?'}</h2><p className="muted">One agent speaks for us, one for the other side, and one is the judge. It is practice: nothing is sent and nothing is decided.</p></div>
      <button className={`btn ${court ? '' : 'main'}`} disabled={busy} onClick={start}>{busy ? 'The lawyers are reading' : court ? 'Argue again' : 'Start the argument'}</button></div>
    {problem && <div className="error" role="alert">{problem}</div>}
    {court?.papers_added && !held && <p className="notice">A paper was added after this argument. Argue again to use it.</p>}
    {court && !busy && <><CourtView key={court.held_at} court={court} live={!!held} onSource={onSource} />
      <p className="muted small court-note">{/prepared/i.test(court.model) ? 'Sample arguments, prepared in advance. No AI model wrote them.' : `Written by the AI model ${court.model}.`} A fixed check looks up every quote. An argument without a real quote is struck out.</p></>}
  </section>;
}
