import { useId, type CSSProperties, type ReactNode } from 'react';
import '../charts.css';
import { Table } from './ui';

/** Values for charts.css. They only place shapes on the screen. */
const vars = (v: Record<string, number>) => v as CSSProperties;

/** The same facts as the chart, as a plain table. */
export function TableView({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return <details className="ch-table"><summary>Show as a table</summary><Table head={head}>
    {rows.map((row, r) => <tr key={r}>{row.map((cell, i) => <td key={i} className={head[i][0] === '#' ? 'num' : undefined}>{cell}</td>)}</tr>)}</Table></details>;
}

/** Shown when its parent has the pointer or the keyboard focus. */
export const Tip = ({ id, value, children }: { id: string; value: string; children: ReactNode }) =>
  <span className="ch-tip" role="tooltip" id={id}><b>{value}</b>{children}</span>;

export interface Bar {
  key: string; label: string; note?: string; value: string; from: number; to: number; tip: string;
  tone: 'base' | 'added' | 'taken' | 'result' | 'loss' | 'ink';
  /** Main results get more room and larger type. */
  main?: boolean;
  /** Draws a thin line from the end of the bar before to this one. */
  joined?: boolean;
}

/** Columns on a wide screen, a list with horizontal bars on a phone. charts.css turns it, the HTML stays the same. */
export function Bars({ bars, label }: { bars: Bar[]; label: string }) {
  const id = useId();
  const ends = bars.flatMap((b) => [b.from, b.to]);
  const low = Math.min(0, ...ends), high = Math.max(0, ...ends);
  /** Where an amount sits on the drawing, from 0 (one edge) to 1 (the other edge). */
  const at = (v: number) => (high === low ? 0 : (v - low) / (high - low));
  return <ol className="ch-bars" aria-label={label}>{bars.map((b, i) =>
    <li key={b.key} tabIndex={0} aria-describedby={id + b.key} className={`ch-${b.tone}${b.main ? ' ch-main' : ''}${b.to < b.from ? ' ch-back' : b.to === b.from ? ' ch-zero' : ''}`}
      style={vars({ '--i': i, '--low': at(Math.min(b.from, b.to)), '--high': at(Math.max(b.from, b.to)), '--zero': at(0), '--in': at(bars[i - 1]?.to ?? 0), '--out': at(b.to) })}>
      <span className="ch-name">{b.label}{b.note && <small>{b.note}</small>}</span>
      <b className="ch-value">{b.value}</b>
      <span className="ch-plot" aria-hidden="true">{b.joined && <i className="ch-in" />}<i className="ch-fill" />{bars[i + 1]?.joined && <i className="ch-out" />}</span>
      <Tip id={id + b.key} value={b.value}>{b.label}. {b.tip}</Tip>
    </li>)}</ol>;
}

/** A bar without numbers of its own: the text beside it gives them. */
export const Meter = ({ value, max }: { value: number; max: number }) =>
  <span className="ch-meter" aria-hidden="true"><i style={vars({ '--w': max > 0 ? Math.max(0, value) / max : 0 })} /></span>;

/** One dot for each case or decision. With more than 24, the number alone is easier to read. */
export const Dots = ({ count }: { count: number }) =>
  count > 0 && count <= 24 ? <span className="ch-dots" aria-hidden="true">{Array.from({ length: count }, (_, i) => <i key={i} />)}</span> : null;
