import { useId } from 'react';
import { api, usingMock } from '../api/client';
import type { PortfolioMetrics } from '../api/types';
import { Bars, Dots, Meter, TableView, Tip } from '../components/charts';
import { Status } from '../components/ui';
import { DECISIONS, inr, stepName, words } from '../format';
import { useLoad } from '../hooks';

type Row<K extends 'recovered_by_month' | 'open_by_stage' | 'deadlines' | 'waiting'> = PortfolioMetrics[K][number];

// The fields are not agreed (Q-O2), so any of them can be missing or different. These two keep only what the page can draw.
const num = (v: unknown) => (typeof v === 'number' ? v : null);
const list = <T,>(v: T[] | undefined, usable: (row: T) => boolean) => (Array.isArray(v) ? v.filter((row) => row && usable(row)) : []);
const number = (v: unknown) => num(v) !== null, text = (v: unknown) => typeof v === 'string';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const month = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1] ?? m} ${m.slice(0, 4)}`;
const step = (s: Row<'open_by_stage'>['stage']) => (s === 'demand' ? 'Ask: letter' : s === 'negotiate' ? 'Ask: reply' : stepName(s) ?? words(s));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function Results() {
  const { data, error, reload } = useLoad(api.metrics);
  if (!data) return <Status error={error} retry={reload} />;
  const months = list(data.recovered_by_month, (m) => text(m.month) && number(m.amount_minor));
  const stages = list(data.open_by_stage, (s) => text(s.stage) && number(s.count) && number(s.recoverable_minor));
  const recovered = num(data.recovered_minor), missed = num(data.missed_cases);
  const speed = data.average_days_to_close === null || number(data.average_days_to_close);
  const nothing = recovered === null && missed === null && !speed && !months.length && !stages.length && !data.deadlines && !data.waiting && num(data.open_recoverable_minor) === null && num(data.open_cases) === null;

  return <>
    <div className="ch-head"><div><h1>Results</h1><p className="muted small">{usingMock ? 'Sample figures. The team has not agreed these fields yet.' : 'The team has not agreed these fields yet, so some parts may be missing.'}</p></div>
      {typeof data.as_of === 'string' && <p className="muted small">As of <span className="id">{data.as_of.slice(0, 10)}</span></p>}</div>
    {nothing && <p className="panel">The API did not return any figures that this page knows.</p>}

    {(recovered !== null || months.length > 0) && <section className="glow ch-lead">
      {recovered !== null && <div><h2>Recovered so far</h2><p className="ch-figure">{inr(recovered)}</p><p>{recovered === 0 ? 'No money has come in yet.' : 'Money the other side has paid back to us.'}</p></div>}
      {months.length > 0 && <div><h2>Money recovered each month</h2>
        <Bars label="Money recovered each month" bars={months.map((m) => ({ key: m.month, label: month(m.month), value: inr(m.amount_minor), from: 0, to: m.amount_minor, tone: 'ink', tip: m.amount_minor === 0 ? 'No money came in.' : 'Money received in this month.' }))} />
        <TableView head={['Month', '#Recovered']} rows={months.map((m) => [month(m.month), inr(m.amount_minor)])} /></div>}</section>}

    <div className="ch-row">
      {Array.isArray(data.deadlines) && <Deadlines rows={list(data.deadlines, (d) => text(d.case_id))} />}
      {(Array.isArray(data.waiting) || missed !== null || speed) && <div>
        {Array.isArray(data.waiting) && <Waiting rows={list(data.waiting, (w) => text(w.decision_type) && w.count > 0)} />}
        {(missed !== null || speed) && <section className="panel ch-dark"><h2>Closing cases on time</h2>
          {speed && <p>{data.average_days_to_close === null ? <><b>None</b>No case is closed yet, so there is no average time.</> : <><b>{plural(data.average_days_to_close!, 'day')}</b>Average time to close a case.</>}</p>}
          {missed !== null && <p className={missed > 0 ? 'ch-alert' : undefined}><b>{plural(missed, 'case')}</b>Missed the time limit.</p>}</section>}</div>}
    </div>
    <Pipeline stages={stages} money={num(data.open_recoverable_minor)} cases={num(data.open_cases)} />
  </>;
}

function Deadlines({ rows }: { rows: Row<'deadlines'>[] }) {
  const longest = Math.max(0, ...rows.map((d) => d.days_left ?? 0));
  const about = (d: Row<'deadlines'>): [className: string, big: string, small: string] => {
    const days = num(d.days_left);
    if (!d.limitation_date) return ['ch-unknown', 'Not known', 'Urgent. Legal must confirm the date.'];
    if (days === null) return ['', 'Date set', 'The API did not send the days left.'];
    if (days < 0) return ['ch-overdue', `${plural(Math.abs(days), 'day')} overdue`, 'The time limit has passed.'];
    return days === 0 ? ['ch-overdue', 'Today', 'This is the last day.'] : ['', plural(days, 'day'), 'Left to act.'];
  };
  return <section className="panel"><h2>Nearest time limits</h2>
    {rows.length === 0 ? <p className="muted">No open case has a time limit to show.</p> : <>
      <p className="muted small">Select a case to open it. A longer bar means more time left.</p>
      <ul className="ch-due">{rows.map((d) => { const [kind, big, small] = about(d); return <li key={d.case_id}><a href={`#/cases/${encodeURIComponent(d.case_id)}`} className={kind}>
        <span className="ch-days"><b>{big}</b> {small}</span>
        <span className="ch-case"><span className="id">{d.case_id}</span> {d.limitation_date && <span className="id muted">{d.limitation_date}</span>}</span>
        <span className="ch-open">{inr(num(d.recoverable_minor))}</span>
        {(num(d.days_left) ?? 0) > 0 && <Meter value={d.days_left!} max={longest} />}</a></li>; })}</ul>
      <TableView head={['Case', 'Time limit', 'Time', 'Meaning', '#Still open']} rows={rows.map((d) => { const [, big, small] = about(d); return [<span className="id">{d.case_id}</span>, <span className="id">{d.limitation_date ?? 'Not known'}</span>, big, small, inr(num(d.recoverable_minor))]; })} /></>}
  </section>;
}

function Waiting({ rows }: { rows: Row<'waiting'>[] }) {
  return <section className="panel"><h2>Decisions waiting for a person</h2>
    {rows.length === 0 ? <p className="muted">Nothing is waiting for a decision.</p> : <>
      <ul className="ch-wait">{rows.map((w) => <li key={w.decision_type}><b>{w.count}</b><span>{DECISIONS[w.decision_type] ?? words(w.decision_type)}<Dots count={w.count} /></span></li>)}</ul>
      <a className="link" href="#/">Open the case queue</a>
      <TableView head={['Decision', '#Waiting']} rows={rows.map((w) => [DECISIONS[w.decision_type] ?? words(w.decision_type), w.count])} /></>}
  </section>;
}

function Pipeline({ stages, money, cases }: { stages: Row<'open_by_stage'>[]; money: number | null; cases: number | null }) {
  const id = useId();
  if (!stages.length && money === null && cases === null) return null;
  const most = Math.max(0, ...stages.map((s) => s.recoverable_minor));
  return <section className="panel">
    <div className="ch-head"><div><h2>{stages.length > 0 ? 'Money still open at each step' : money !== null ? 'Money still open' : 'Open cases'}</h2>{stages.length > 0 && <p className="muted small">One dot is one case. The bar is the money still open.</p>}</div>
      <p className="ch-total">{money !== null && <b>{inr(money)}</b>} {cases !== null && plural(cases, 'open case')}</p></div>
    {stages.length > 0 && <>
      <ol className="ch-stages">{stages.map((s) => <li key={s.stage} tabIndex={0} aria-describedby={id + s.stage}>
        <span>{step(s.stage)}</span><span className="ch-count"><b>{s.count}</b><Dots count={s.count} /></span><Meter value={s.recoverable_minor} max={most} /><span className="ch-open">{inr(s.recoverable_minor)}</span>
        <Tip id={id + s.stage} value={inr(s.recoverable_minor)}>{step(s.stage)}: {plural(s.count, 'open case')}.</Tip></li>)}</ol>
      <TableView head={['Step', '#Open cases', '#Money still open']} rows={stages.map((s) => [step(s.stage), s.count, inr(s.recoverable_minor)])} /></>}
  </section>;
}
