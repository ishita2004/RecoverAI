import { useState } from 'react';
import { api } from '../api/client';
import type { Decision, Evidence, NegotiationProposal, Proposal } from '../api/types';
import { AGENTS, DECISIONS, inr, words } from '../format';

interface Props { proposal: Proposal; source: Evidence | null; onSource: (e: Evidence) => void; onDecided: (message: string) => void }

const DONE: Record<Decision, string> = { approve: 'Approved.', change: 'Your changed version was approved.', reject: 'Rejected.' };

/** Shows one agent suggestion with its sources, and records a person's decision. The API decides who is allowed. */
export function ProposalCard({ proposal: p, source, onSource, onDecided }: Props) {
  const out = p.output;
  const [fault, setFault] = useState(out.agent === 'liability' ? out.proposal.third_party_fault_pct : 0);
  const [letter, setLetter] = useState(out.agent === 'negotiation' ? out.proposal.letter_text : '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const open = p.status === 'pending';

  // The changed version keeps every other field of the proposal exactly as the agent sent it.
  const changed = out.agent === 'liability' && fault !== out.proposal.third_party_fault_pct ? { ...out.proposal, third_party_fault_pct: fault }
    : out.agent === 'negotiation' && letter !== out.proposal.letter_text ? { ...out.proposal, letter_text: letter } : null;

  async function decide(decision: Decision) {
    if (decision !== 'approve' && !reason.trim()) return setError('Add a reason first.');
    if (out.agent === 'negotiation' && decision !== 'reject' && !letter.trim()) return setError('The letter is empty.');
    setBusy(true);
    setError(null);
    try {
      await api.decide(p.id, { decision, reason: reason.trim(), changed_output: decision === 'change' ? changed : null });
      onDecided(DONE[decision]);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const approveText = changed ? (out.agent === 'liability' ? `Change to ${fault}%` : 'Approve edited letter')
    : out.agent === 'liability' ? `Approve ${fault}%` : out.agent === 'negotiation' ? 'Approve letter' : 'Approve';

  return <section className="panel" aria-label={p.decision_type ? DECISIONS[p.decision_type] : `${AGENTS[p.agent]} suggestion`}>
    <h2>{p.decision_type ? DECISIONS[p.decision_type] : `${AGENTS[p.agent]} agent`}</h2>

    {out.agent === 'detection' && <p>{out.proposal.reason}</p>}
    {out.agent === 'eligibility' && <><p>The Check agent says: <strong>{words(out.proposal.result)}</strong></p>{out.proposal.clause && <p>Policy clause: {out.proposal.clause}</p>}</>}
    {out.agent === 'valuation' && <><p>The Value agent suggests: <strong>{words(out.proposal.recommendation)}</strong></p><p>{out.proposal.explanation}</p></>}
    {out.agent === 'payment' && <><p>The Collect agent says this payment is: <strong>{words(out.proposal.match)}</strong></p>
      <dl className="facts" style={{ gridTemplateColumns: '1fr 1fr', marginBottom: 14 }}><div><dt>Still owed</dt><dd>{inr(out.proposal.balance_minor)}</dd></div><div><dt>Payment and demand</dt><dd className="id">{out.proposal.payment_id}, {out.proposal.demand_id ?? 'no demand'}</dd></div></dl></>}
    {out.agent === 'liability' && <><p>The Prove agent suggests the other side was {out.proposal.third_party_fault_pct}% at fault.</p>
      <ul className="ticks">{out.proposal.checklist.map((c) => <li key={c.item}>{c.item}: <strong>{c.available ? 'we have it' : 'missing'}</strong></li>)}</ul></>}

    {out.conflicts.length > 0 && <div className="conflict"><strong>The evidence disagrees</strong><ul>{out.conflicts.map((c) => <li key={c}>{c}</li>)}</ul></div>}

    {out.evidence.length > 0 && <><p className="muted small" style={{ marginBottom: 6 }}>Sources. Click one to see it in the document.</p>
      <ul className="sources">{out.evidence.map((e) => <li key={e.document_id + e.page + e.fact}><button aria-pressed={source === e} onClick={() => onSource(e)}>{e.fact}<small>{e.document_id}, page {e.page}</small></button></li>)}</ul></>}

    {out.agent === 'liability' && open && <>
      <div className="split" aria-hidden="true"><div className="them" style={{ width: `${fault}%`, padding: fault ? undefined : 0 }}>{fault > 25 ? `Other side ${fault}%` : ''}</div><div className="us">Us</div></div>
      <label htmlFor="fault">Other side's share: {fault}%</label>
      <input id="fault" type="range" min={0} max={100} value={fault} onChange={(e) => setFault(Number(e.target.value))} /></>}

    {out.agent === 'negotiation' && <Letter proposal={out.proposal} letter={letter} setLetter={setLetter} open={open} />}

    {open ? <>
      <label htmlFor="reason">Reason</label>
      <textarea id="reason" rows={2} value={reason} placeholder="Needed if you change or reject" onChange={(e) => setReason(e.target.value)} />
      {error && <div className="error" role="alert">{error}</div>}
      <div className="btns" style={{ marginTop: 14 }}>
        <button className="btn main" disabled={busy} onClick={() => decide(changed ? 'change' : 'approve')}>{approveText}</button>
        <button className="btn no" disabled={busy} onClick={() => decide('reject')}>Reject</button>
      </div></> : p.status !== 'not_required' && <p><span className={`tag ${p.status === 'rejected' ? 'bad' : 'good'}`}>{words(p.status)}</span></p>}
    <p className="muted id" style={{ margin: '16px 0 0', fontSize: 12 }}>{p.id}, prompt {p.versions.prompt}, model {p.versions.model}</p>
  </section>;
}

function Letter({ proposal, letter, setLetter, open }: { proposal: NegotiationProposal; letter: string; setLetter: (s: string) => void; open: boolean }) {
  const edited = letter !== proposal.letter_text;
  return <>
    <dl className="facts" style={{ gridTemplateColumns: '1fr 1fr' }}>
      <div><dt>Amount</dt><dd>{inr(proposal.amount_minor)}</dd></div><div><dt>To</dt><dd>{proposal.recipient}</dd></div></dl>
    <p className="muted small" style={{ marginTop: 10 }}>The amount comes from the fixed rules and cannot be edited. If you edit the letter, keep the same amount in the text. Attached: {proposal.attachment_ids.join(', ') || 'nothing'}.</p>
    <label htmlFor="letter">Letter</label>
    <textarea id="letter" rows={12} value={letter} readOnly={!open} onChange={(e) => setLetter(e.target.value)} />
    {edited && <><p className="notice" style={{ marginTop: 10 }}>You edited this letter. Your approval will cover the new wording. <button className="link" onClick={() => setLetter(proposal.letter_text)}>Undo my edits</button></p>
      <div className="compare"><div><strong>Original</strong><div className="page">{proposal.letter_text}</div></div><div><strong>Yours</strong><div className="page">{letter}</div></div></div></>}
  </>;
}
