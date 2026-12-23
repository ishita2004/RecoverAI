import { useState } from 'react';
import { api } from '../api/client';
import type { Case, Proposal } from '../api/types';
import { Status, Table } from '../components/ui';
import { DECISIONS, inr, stepName } from '../format';
import { useLoad } from '../hooks';

// GET /cases does not say which cases wait for a decision, so we also ask for each open case's proposals.
// One field on the case would replace these extra requests (see handoffs/a-phase-1.md).
async function load(): Promise<{ c: Case; waiting?: Proposal }[]> {
  const cases = await api.cases();
  return Promise.all(cases.map(async (c) => ({
    c, waiting: c.stage === 'closed' || c.stage === 'stopped' ? undefined : (await api.proposals(c.id)).find((p) => p.status === 'pending'),
  })));
}

export function Queue() {
  const { data, error, reload } = useLoad(load, (rows) => rows.some((r) => r.c.stage !== 'closed' && r.c.stage !== 'stopped' && !r.waiting));
  const [onlyWaiting, setOnlyWaiting] = useState(false);
  if (!data) return <Status error={error} retry={reload} />;
  const first = data.find((x) => x.waiting);
  const rows = data.filter((x) => !onlyWaiting || x.waiting);

  return <>
    <section className="hero">{first ? <>
      <span className="id">{first.c.id}</span>
      <p className="big">{DECISIONS[first.waiting!.decision_type!]}<span>{first.c.limitation_date ? `Time limit ${first.c.limitation_date}.` : 'The time limit is not known, so this is urgent.'} {first.c.recoverable_minor !== null && `Recoverable ${inr(first.c.recoverable_minor)}.`}</span></p>
      <a className="btn main" href={`#/cases/${first.c.id}`} style={{ textDecoration: 'none' }}>Open case</a></>
      : <p className="big">Nothing is waiting for a decision.<span>New decisions will appear here.</span></p>}</section>
    <div className="head"><div><h1>Case queue</h1><p className="muted">In the order the API returns them.</p></div><a className="btn" href="#/new-claim" style={{ textDecoration: 'none', marginBottom: 12 }}>New claim</a></div>
    <div className="filters"><button aria-pressed={!onlyWaiting} onClick={() => setOnlyWaiting(false)}>All cases</button><button aria-pressed={onlyWaiting} onClick={() => setOnlyWaiting(true)}>Needs a decision</button></div>
    <div className="panel" style={{ padding: '4px 8px' }}><Table head={['Case', 'Claim', 'Step', 'Waiting for', 'Time limit', '#Recoverable', '#Expected net']}>
      {rows.map(({ c, waiting }) => <tr key={c.id}><td><a className="link id" href={`#/cases/${c.id}`}>{c.id}</a></td><td className="id">{c.claim_id}</td><td>{stepName(c.stage)}</td>
        <td>{waiting ? <span className="tag wait">{DECISIONS[waiting.decision_type!]}</span> : <span className="muted">{c.stage === 'closed' || c.stage === 'stopped' ? 'Finished' : 'No decision yet'}</span>}</td>
        <td>{c.limitation_date ? <span className="id">{c.limitation_date}</span> : <span className="tag bad">Not known</span>}</td>
        <td className="num">{inr(c.recoverable_minor)}</td><td className="num">{c.expected_net_minor === null && (c.stage === 'closed' || c.stage === 'stopped') ? <span className="muted">Finished</span> : inr(c.expected_net_minor)}</td></tr>)}
    </Table>{rows.length === 0 && <p className="muted" style={{ padding: 12 }}>No cases to show.</p>}</div></>;
}
