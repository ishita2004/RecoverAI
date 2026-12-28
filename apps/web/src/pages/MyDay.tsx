import { useState, type ReactNode } from 'react';
import { api, usingMock } from '../api/client';
import type { DayRow, MyDay as Day, User } from '../api/types';
import '../desk.css';
import { Icon, type IconName } from '../components/icons';
import { Status } from '../components/ui';
import { daysLeft, DECISIONS, inr } from '../format';
import { useLoad } from '../hooks';

const load = async () => ({ answer: usingMock ? null : await api.myDay() });
const ago = (n: number) => (n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`);
const waited = (n: number) => (n === 0 ? 'New today' : n === 1 ? 'Waiting for 1 day' : `Waiting for ${n} days`);
const limit = (n: number | null) => (n === null ? 'Time limit not known, so urgent' : daysLeft(n));
const NEWS: Record<Day['news'][number]['kind'], [IconName, string]> = { offer: ['negotiation', 'offered'], payment: ['payment', 'paid'], letter: ['file', 'sent a letter'] };
const SOON = 90, FEW = 5;
const things = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (items: string[]) => { const t = items.map((x, i) => (i ? x.charAt(0).toLowerCase() + x.slice(1) : x)); return t.length > 1 ? `${t.slice(0, -1).join(', ')} and ${t.at(-1)}` : t[0]; };

const Name = ({ r }: { r: Pick<DayRow, 'case_id' | 'name'> }) => <><b>{r.name ?? 'Other side not known yet'}</b> <span className="id">{r.case_id}</span></>;

/** A list that starts short. The person can open the rest. */
function Short<T>({ rows, row }: { rows: T[]; row: (r: T) => ReactNode }) {
  const [all, setAll] = useState(false);
  return <><ul className="day-list">{(all ? rows : rows.slice(0, FEW)).map(row)}</ul>
    {rows.length > FEW && <button className="link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button>}</>;
}

export function MyDay({ user }: { user: User }) {
  const { data: box, error, reload } = useLoad(load);
  if (error || !box) return <Status error={error} retry={reload} />;
  const d = box.answer;
  if (d === null) return <section className="hero"><p className="big">My day<span>This page needs the API on this computer.</span></p></section>;
  const first = d.decide[0], n = d.decide.length + d.settle.length, others = d.others.reduce((sum, o) => sum + o.count, 0);

  return <>
    <section className="hero day-top"><div><h1 className="big">{n ? `${user.name.split(' ')[0]}, ${things(n, 'thing needs', 'things need')} you today.` : `${user.name.split(' ')[0]}, nothing needs you today.`}
      <span>{first ? `Start with ${first.name ?? first.case_id}: ${DECISIONS[first.decision_type].toLowerCase().replace(/([^?])$/, '$1.')}` : n ? 'There is no decision, but something to settle.' : others ? `${things(others, 'decision waits', 'decisions wait')} for other people.` : 'New work will appear here.'}</span></h1></div>
      {first ? <a className="btn main" href={`#/cases/${first.case_id}`}>Start <Icon name="arrow" size={18} /></a> : <a className="btn main" href="#/">Open the case queue <Icon name="arrow" size={18} /></a>}</section>

    <div className="day">
      <div>
        {d.decide.length > 0 && <section className="panel" aria-label="Your decisions"><h2>Your decisions <span className="muted">{d.decide.length}</span></h2>
          <p className="muted small">The closest time limit comes first, then the one that has waited longest.</p>
          <ul className="day-list">{d.decide.map((r) => <li key={r.case_id + r.decision_type}><a href={`#/cases/${r.case_id}`}><span className="day-what"><strong>{DECISIONS[r.decision_type]}</strong><span><Name r={r} /></span>
            {r.look_closer.length > 0 && <span className="closer"><Icon name="warn" size={16} />{r.look_closer.join('. ')}</span>}</span>
            <span className="day-when">{r.recoverable_minor !== null && <b>{inr(r.recoverable_minor)}</b>}<span>{waited(r.waiting_days)}</span>{(r.days_left === null || r.days_left <= SOON) && <span className="soon">{limit(r.days_left)}</span>}</span>
            <Icon name="arrow" size={18} /></a></li>)}</ul></section>}

        {d.settle.length > 0 && <section className="panel" aria-label="To settle"><h2>To settle <span className="muted">{d.settle.length}</span></h2>
          <ul className="day-list">{d.settle.map((r) => <li key={r.case_id + r.title}><a href={`#/cases/${r.case_id}`}><span className="day-what"><strong>{r.title}</strong><span><Name r={r} /></span><span className="muted">{r.action}</span></span><Icon name="arrow" size={18} /></a></li>)}</ul></section>}

        {d.missing.length > 0 && <section className="panel" aria-label="Papers to ask for"><h2>Papers to ask for <span className="muted">{things(d.missing.length, 'case')}</span></h2>
          <Short rows={d.missing} row={(r) => <li key={r.case_id}><a href={`#/cases/${r.case_id}/papers`}><span className="day-what"><span><Name r={r} /></span><span className="muted">{list(r.items)}</span></span><Icon name="arrow" size={18} /></a></li>} /></section>}

        {d.others.length > 0 && <section className="panel" aria-label="Waiting for other people"><h2>Waiting for other people <span className="muted">{others}</span></h2>
          <ul className="day-list plain">{d.others.map((o) => <li key={o.who}><Icon name="person" /><span>{o.who}</span><b>{things(o.count, 'decision')}</b></li>)}</ul></section>}
      </div>

      <div>
        <section className="panel" aria-label="Time limits"><h2>Time limits</h2>
          {d.limits.length ? <ul className="day-list">{d.limits.map((r) => <li key={r.case_id}><a href={`#/cases/${r.case_id}`}><span className={`day-left ${r.days_left === null || r.days_left < 30 ? 'hot' : ''}`}>{r.days_left === null ? '?' : r.days_left < 0 ? 'Late' : <>{r.days_left}<small>{r.days_left === 1 ? 'day' : 'days'}</small></>}</span>
            <span className="day-what"><span><Name r={r} /></span><span className="muted">{r.days_left === null || r.days_left < 1 ? limit(r.days_left) : r.recoverable_minor === null ? 'Not valued yet' : `We can ask for ${inr(r.recoverable_minor)}`}</span></span></a></li>)}</ul> : <p className="muted">None of your cases is within {SOON} days of its limit.</p>}</section>
        <section className="panel" aria-label="News"><h2>From outside, last 7 days</h2>
          {d.news.length ? <ul className="day-list">{d.news.map((r) => <li key={r.case_id}><a href={`#/cases/${r.case_id}`}><Icon name={NEWS[r.kind][0]} /><span className="day-what"><span><b>{r.name ?? 'The other side'}</b> {NEWS[r.kind][1]}{r.kind !== 'letter' && r.amount_minor !== null && ` ${inr(r.amount_minor)}`}</span>
            <span className="muted"><span className="id">{r.case_id}</span>, {ago(r.days_ago)}</span></span></a></li>)}</ul> : <p className="muted">No new letters, offers or payments on your cases.</p>}</section>
      </div>
    </div></>;
}
