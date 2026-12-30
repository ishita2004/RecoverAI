import type { CSSProperties, ReactNode } from 'react';
import type { Level, Stage } from '../api/types';
import { stepIndex, STEPS } from '../format';
import { Rover, type Mood } from './Rover';

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  // A heading that starts with # is a number column.
  return <div className="scroll"><table><thead><tr>{head.map((h) => <th key={h} className={h[0] === '#' ? 'num' : undefined}>{h.replace('#', '')}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}

export const Facts = ({ items }: { items: [string, string][] }) =>
  <dl className="facts">{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;

export const Status = ({ error, retry }: { error: string | null; retry: () => void }) =>
  error ? <div className="error" role="alert">{error} <button className="link" onClick={retry}>Try again</button></div>
    : <div className="loading" role="status"><span className="hidden">Loading</span><i /><i /><i /></div>;

/** Rover with a short message, for a place that has nothing to show yet. `big` fills a whole page. */
export const Empty = ({ title, children, mood = 'happy', big = false, heading = big }: { title: string; /** The message is the heading of its panel. */ heading?: boolean; children?: ReactNode; mood?: Mood; big?: boolean }) =>
  <div className={`nothing ${big ? 'big-one' : ''}`}><Rover mood={mood} size={big ? 120 : 58} /><div>{heading ? <h2>{title}</h2> : <p><b>{title}</b></p>}{children}</div></div>;

export const LEVEL_TONE: Record<Level, string> = { high: 'good', medium: 'wait', low: 'bad' };

/** A score from 0 to 100 as a ring. The number stands inside, so the colour is never the only sign. */
export const Ring = ({ score, level, size = 44 }: { score: number; level: Level; size?: number }) =>
  <span className={`ring ${LEVEL_TONE[level]}`} style={{ '--size': `${size}px` } as CSSProperties}>
    <svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17" /><circle cx="20" cy="20" r="17" pathLength="100" strokeDasharray={`${score} 100`} /></svg><b>{score}</b></span>;

/** The six steps as six dots on a line, beside the name of the step. */
export const Steps = ({ stage }: { stage: Stage }) => {
  const at = stepIndex(stage);
  return <span className={`mini ${stage === 'stopped' ? 'over' : ''}`} aria-hidden="true">{STEPS.map((s, i) => <i key={s} className={i < at ? 'done' : i === at ? 'now' : ''} style={{ '--n': i } as CSSProperties} />)}</span>;
};
