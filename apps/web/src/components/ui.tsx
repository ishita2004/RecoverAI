import type { ReactNode } from 'react';

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  // A heading that starts with # is a number column.
  return <div className="scroll"><table><thead><tr>{head.map((h) => <th key={h} className={h[0] === '#' ? 'num' : undefined}>{h.replace('#', '')}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}

export const Facts = ({ items }: { items: [string, string][] }) =>
  <dl className="facts">{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;

export const Status = ({ error, retry }: { error: string | null; retry: () => void }) =>
  error ? <div className="error" role="alert">{error} <button className="link" onClick={retry}>Try again</button></div> : <p className="muted" role="status">Loading</p>;
