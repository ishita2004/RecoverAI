import { useCallback, useState } from 'react';
import { api } from '../api/client';
import type { Evidence } from '../api/types';
import { DocumentUpload } from '../components/DocumentUpload';
import { DocumentViewer } from '../components/DocumentViewer';
import { ProposalCard } from '../components/ProposalCard';
import { Facts, Status, Steps, Table } from '../components/ui';
import { AGENTS, inr, stepName, time, words } from '../format';
import { useLoad } from '../hooks';

const TABS = { decision: 'Evidence and decision', money: 'Money', history: 'History' };

export function CasePage({ id }: { id: string }) {
  const { data, error, reload } = useLoad(useCallback(async () => {
    const [c, proposals, events] = await Promise.all([api.case(id), api.proposals(id), api.events(id)]);
    return { c, proposals, events };
  }, [id]));
  const [tab, setTab] = useState<keyof typeof TABS>('decision');
  const [chosen, setChosen] = useState<string | null>(null);
  const [picked, setPicked] = useState<Evidence | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const back = <a className="link" href="#/">Back to queue</a>;
  if (!data) return <>{back}<Status error={error} retry={reload} /></>;
  const { c, proposals, events } = data;
  const current = proposals.find((p) => p.id === chosen) ?? proposals.find((p) => p.status === 'pending') ?? proposals.at(-1);
  const source = picked ?? current?.output.evidence[0] ?? null;
  const name = c.parties.find((p) => p.role === 'third_party')?.name;

  return <>{back}
    <h1 style={{ marginTop: 10 }}>{c.id}{name && `, ${name}`}</h1>
    <p className="muted">Claim {c.claim_id}. Step: {stepName(c.stage)}. {c.limitation_date ? `Time limit ${c.limitation_date}.` : 'Time limit not known, so this is urgent for legal.'}</p>
    {c.stop_reason && <p className="notice">{c.stop_reason}</p>}
    {error && <div className="error" role="alert">{error}</div>}
    <Steps stage={c.stage} />
    <div className="tabs" role="tablist">{(Object.keys(TABS) as (keyof typeof TABS)[]).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{TABS[t]}</button>)}</div>
    {message && <div className="ok" role="status">{message}</div>}

    {tab === 'decision' && <>
      <div className="two">
        {source ? <DocumentViewer source={source} /> : <section className="panel"><h2>Document</h2><p className="muted">This suggestion has no source document.</p></section>}
        {current ? <ProposalCard key={current.id + current.status} proposal={current} source={source} onSource={setPicked} onDecided={(m) => { setMessage(m); setChosen(null); setPicked(null); reload(); }} />
          : <section className="panel"><h2>No suggestions yet</h2><p className="muted">The agents have not finished reading this case.</p></section>}
      </div>
      {proposals.length > 1 && <div className="panel"><h2>All suggestions</h2><Table head={['Agent', 'Suggestion', 'State', '']}>
        {proposals.map((p) => <tr key={p.id}><td>{AGENTS[p.agent]}</td><td className="id">{p.id}</td><td><span className={`tag ${p.status === 'pending' ? 'wait' : p.status === 'rejected' ? 'bad' : ''}`}>{p.status === 'not_required' ? 'No decision needed' : words(p.status)}</span></td>
          <td>{p === current ? 'Showing' : <button className="link" onClick={() => { setChosen(p.id); setPicked(null); setMessage(null); }}>Show {p.id}</button>}</td></tr>)}</Table></div>}
      <DocumentUpload caseId={c.id} onAdded={reload} />
    </>}

    {tab === 'money' && <>
      <div className="panel"><Facts items={[['Recoverable', inr(c.recoverable_minor)], ['Expected net', inr(c.expected_net_minor)], ['Recovered so far', inr(c.recovered_minor)], ["Other side's fault", c.third_party_fault_pct === null ? 'Not confirmed' : `${c.third_party_fault_pct}%`]]} />
        <p className="muted small" style={{ margin: '16px 0 0' }}>These amounts come from the fixed rules, not from the AI.</p></div>
      <div className="panel"><h2>Demands</h2>{c.demands.length ? <Table head={['Demand', 'Status', 'Sent (UTC)', '#Amount']}>{c.demands.map((d) => <tr key={d.id}><td className="id">{d.id}</td><td>{words(d.status)}</td><td className="id">{d.sent_at ? time(d.sent_at) : 'Not sent'}</td><td className="num">{inr(d.amount_minor)}</td></tr>)}</Table> : <p className="muted">No demand yet.</p>}</div>
      <div className="panel"><h2>Payments</h2>{c.payments.length ? <Table head={['Payment', 'Bank reference', 'Match', '#Amount']}>{c.payments.map((p) => <tr key={p.id}><td className="id">{p.id}</td><td className="id">{p.bank_reference}</td><td>{words(p.match_status)}</td><td className="num">{inr(p.amount_minor)}</td></tr>)}</Table> : <p className="muted">No payment yet.</p>}</div></>}

    {tab === 'history' && <div className="panel" style={{ padding: '4px 8px' }}><Table head={['Time (UTC)', 'Who', 'What happened', 'Details']}>
      {events.map((e) => <tr key={e.id}><td className="id">{time(e.created_at)}</td><td>{e.actor in AGENTS ? `${AGENTS[e.actor as keyof typeof AGENTS]} agent` : e.actor}</td><td>{words(e.action)}</td>
        <td className="small">{Object.entries(e.details).map(([k, v]) => `${words(k)}: ${k.endsWith('_minor') && typeof v === 'number' ? inr(v) : typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join('. ')}</td></tr>)}</Table></div>}
  </>;
}
