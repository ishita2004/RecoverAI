import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../api/client';
import type { AgreementState, Decision, Evidence, FaultLimit, NegotiationProposal, Proposal, Talk } from '../api/types';
import { SignDialog, type Typed } from './Agreement';
import { BeforeSend } from './BeforeSend';
import { LetterCheck, useLetterCheck } from './LetterCheck';
import { TheirLetter } from './Letters';
import { canTryAgain, TryAgain } from './TryAgain';
import { AGENTS, DECISIONS, inr, words } from '../format';
import { afterwards } from '../explain';
import { useMay, whoDecides } from '../roles';

/** What a person has typed but not sent. The case page keeps it while another suggestion is shown. */
export interface Draft { fault?: number; letter?: string; reason?: string }
interface Props { proposal: Proposal; names: Record<string, string>; source: Evidence | null; onSource: (e: Evidence) => void; onDecided: (message: string) => void; draft: Draft; reasonNeeded?: boolean; limit?: FaultLimit | null; onAgain?: (message: string) => void; talk?: Talk | null; papers?: number; agreement?: AgreementState | null; /** Compliance decides about an offer first, so this letter waits. */ onHold?: boolean }

const DONE: Record<Decision, string> = { approve: 'approved.', change: 'your changed version was approved.', reject: 'rejected.' };

/** The share the AI may suggest depends on the confidence. The API sets the limit. This only explains it. */
function LimitNote({ limit: { pct, score, level, lowered }, suggested, waiting }: { limit: FaultLimit; suggested: number; waiting: boolean }) {
  if (lowered) return <div className="notice"><strong>The AI first said {lowered.said_pct}%.</strong> The confidence was {lowered.score} out of 100 ({lowered.level}), and that supports {lowered.pct}% at most, so the suggestion was lowered.{waiting && ' Better papers raise the limit. You can also choose more yourself, with a reason.'}</div>;
  if (!waiting) return null;
  return suggested > pct ? <div className="notice"><strong>This is more than the papers support.</strong> The confidence is {score} out of 100 ({level}), and that supports {pct}% at most. Move the slider down, or write why {suggested}% is right.</div>
    : <p className="muted small">The confidence is {score} out of 100 ({level}), so the AI may suggest {pct}% at most.</p>;
}

/** A blocked agent may send an empty proposal (Q-O13), so it gets its own simple card. */
export function BlockedCard({ proposal: p, onAgain }: { proposal: Proposal; onAgain?: (message: string) => void }) {
  const saved = p.output.proposal as { reason?: string; explanation?: string };
  const why = p.output.conflicts.length ? p.output.conflicts : [saved.reason ?? saved.explanation ?? 'The agent gave no reason.'];
  return <section className="panel" aria-label={`${AGENTS[p.agent]} agent is blocked`}><h2>The {AGENTS[p.agent]} agent could not finish</h2>
    <p>{p.agent === 'payment' ? 'Finance must look at the last payment. The agents start again when the other side replies or pays.' : onAgain ? 'The case waits for you. You can also add a document below: then the agent starts by itself.' : 'A person needs to look at this case. Adding a document may help.'}</p>
    <div className="conflict"><strong>Why it stopped</strong><ul>{why.map((c) => <li key={c}>{c.replace(/^blocked: /, '')}</li>)}</ul></div>
    {onAgain && <TryAgain proposal={p} onStarted={onAgain} />}
    <p className="muted id" style={{ margin: 0, fontSize: 13 }}>{p.id}, prompt {p.versions.prompt}, model {p.versions.model}</p></section>;
}

/** Shows one agent suggestion with its sources, and records a person's decision. The API decides who is allowed. */
export function ProposalCard({ proposal: p, names, source, onSource, onDecided, draft, reasonNeeded: serious, limit, onAgain, talk, papers = 0, agreement, onHold }: Props) {
  const out = p.output;
  const { me, mayDecide } = useMay();
  const waiting = p.status === 'pending';
  const mine = !p.decision_type || mayDecide(p.decision_type, out.agent === 'negotiation' ? out.proposal.amount_minor : 0);
  const after = afterwards(p);
  const signed = agreement?.agreement?.state === 'manager' && agreement.agreement.proposal_id === p.id ? agreement.agreement : null; // It waits for the manager now.
  const open = waiting && mine && !onHold && !signed; // Another role reads it, without the buttons.
  const typed = open ? draft : {};
  const [fault, setFault] = useState(typed.fault ?? (out.agent === 'liability' ? out.proposal.third_party_fault_pct : 0));
  const [letter, setLetter] = useState(typed.letter ?? (out.agent === 'negotiation' ? out.proposal.letter_text : ''));
  const [reason, setReason] = useState(typed.reason ?? '');
  useEffect(() => { if (open) Object.assign(draft, { fault, letter, reason }); }, [open, draft, fault, letter, reason]);
  const [note, setNote] = useState(Boolean(typed.reason)); // The box for a reason is only there when it is needed or wanted.
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [signing, setSigning] = useState<string | null>(null); // the text of the agreement while the window is open
  const toSign = p.decision_type === 'settlement'; // Always signed, never approved with a click.
  const check = useLetterCheck(p.id, letter, open && out.agent === 'negotiation');

  // The changed version keeps every other field of the proposal exactly as the agent sent it.
  const changed = out.agent === 'liability' && fault !== out.proposal.third_party_fault_pct ? { ...out.proposal, third_party_fault_pct: fault }
    : out.agent === 'negotiation' && letter !== out.proposal.letter_text ? { ...out.proposal, letter_text: letter } : null;

  const tooHigh = out.agent === 'liability' && !!limit && fault > limit.pct; // More than the papers can carry, so a person must say why.
  const reasonNeeded = serious || tooHigh;
  const newShare = out.agent === 'liability' && changed !== null;
  const askWhy = reasonNeeded || newShare || note;

  async function decide(decision: Decision) {
    // A plain approval is one click. Other words in a letter need no reason either: the history keeps both versions.
    if (!reason.trim() && (decision === 'reject' || reasonNeeded || newShare)) {
      setNote(true);
      return setError(decision === 'reject' ? 'Write why you reject it, then press Reject again.' : newShare ? 'Write why you changed the share.' : tooHigh && !serious ? `The papers support ${limit!.pct}% at most. Write why you approve ${fault}%.` : 'There is a serious warning on this case, so write a reason first.');
    }
    if (out.agent === 'negotiation' && decision !== 'reject' && !letter.trim()) return setError('The letter is empty.');
    setBusy(true);
    setError(null);
    try {
      if (toSign && decision !== 'reject') {
        const text = agreement?.draft ?? (await api.agreement(p.case_id))?.draft;
        if (text) setSigning(text); else setError('The settlement agreement could not be opened. Refresh the page and try again.');
        return setBusy(false);
      }
      await api.decide(p.id, { decision, reason: reason.trim(), changed_output: decision === 'change' ? changed : null });
      onDecided(`${p.decision_type ? DECISIONS[p.decision_type] : AGENTS[p.agent]}: ${DONE[decision]}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  async function sign(s: Typed) {
    setBusy(true);
    setError(null);
    try {
      await api.sign(p.id, { ...s, reason: reason.trim(), changed_output: changed });
      onDecided('You signed the settlement agreement. It waits for the manager now, and nothing is sent before that.');
      setSigning(null);
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }

  const approveText = toSign ? 'Sign the settlement' : changed ? (out.agent === 'liability' ? `Change to ${fault}%` : 'Approve edited letter')
    : out.agent === 'liability' ? `Approve ${fault}%` : out.agent === 'negotiation' ? 'Approve letter' : 'Approve';

  return <section className="panel" aria-label={p.decision_type ? DECISIONS[p.decision_type] : `${AGENTS[p.agent]} suggestion`}>
    <h2>{p.decision_type ? DECISIONS[p.decision_type] : `${AGENTS[p.agent]} agent`}</h2>

    {out.agent === 'negotiation' && talk && <TheirLetter talk={talk} proposalId={p.id} />}
    {out.agent === 'detection' && <p>{out.proposal.reason}</p>}
    {out.agent === 'eligibility' && <><p>The Check agent says: <strong>{words(out.proposal.result)}</strong></p>{out.proposal.clause && <p>Policy clause: {out.proposal.clause}</p>}</>}
    {out.agent === 'valuation' && <><p>The Value agent suggests: <strong>{words(out.proposal.recommendation)}</strong></p><p>{out.proposal.explanation}</p></>}
    {out.agent === 'payment' && <><p>The Collect agent says this payment is: <strong>{words(out.proposal.match)}</strong></p>
      <dl className="facts" style={{ gridTemplateColumns: '1fr 1fr', marginBottom: 14 }}><div><dt>Still owed</dt><dd>{inr(out.proposal.balance_minor)}</dd></div><div><dt>Payment and demand</dt><dd className="id">{out.proposal.payment_id}, {out.proposal.demand_id ?? 'no demand'}</dd></div></dl></>}
    {out.agent === 'liability' && <><p>{p.status === 'changed' ? 'A person changed the split:' : 'The Prove agent suggests'} the other side was {out.proposal.third_party_fault_pct}% at fault.</p>
      {limit && <LimitNote limit={limit} suggested={out.proposal.third_party_fault_pct} waiting={waiting} />}
      <ul className="ticks">{out.proposal.checklist.map((c) => <li key={c.item}>{c.item}: <strong>{c.available ? 'we have it' : 'missing'}</strong></li>)}</ul></>}

    {out.conflicts.length > 0 && <div className="conflict"><strong>{out.agent === 'eligibility' ? 'Why a person must decide' : out.agent === 'negotiation' ? 'Points in their letter' : 'The evidence disagrees'}</strong><ul>{out.conflicts.map((c) => <li key={c}>{out.agent === 'negotiation' ? c.replace(/^The other side disputes /, '') : c}</li>)}</ul>{out.agent === 'liability' && open && <p className="small conflict-help">The agent does not pick a side by itself. Read these papers, then decide how much this counts.</p>}</div>}

    {out.evidence.length > 0 && <><p className="muted small" style={{ marginBottom: 6 }}>Sources. Click one to see it in the document.</p>
      <ul className="sources">{out.evidence.map((e) => <li key={e.document_id + e.page + e.fact}><button aria-pressed={source?.document_id === e.document_id && source.page === e.page && source.fact === e.fact} onClick={() => onSource(e)}>{e.fact}<small>{e.document_id}, page {e.page}</small></button></li>)}</ul></>}

    {out.agent === 'liability' && open && <>
      <div className="split" aria-hidden="true"><div className="them" style={{ width: `${fault}%`, padding: fault ? undefined : 0 }}>{fault > 25 ? `Other side ${fault}%` : ''}</div>{fault < 100 && <div className="us">{fault <= 90 ? 'Us' : ''}</div>}</div>
      <label htmlFor="fault">Other side's share: {fault}%</label>
      <input id="fault" type="range" min={0} max={100} value={fault} onChange={(e) => setFault(Number(e.target.value))} />
      <p className="muted small">This is their part of the blame. At {fault}% we ask for {fault}% of the loss.</p>
      <p className={fault === out.proposal.third_party_fault_pct ? 'muted small' : 'notice'}>{fault === out.proposal.third_party_fault_pct ? 'Do you think the AI is biased or missed something? Move the slider and write why. You can also reject it, and the agent looks again.'
        : `The AI suggested ${out.proposal.third_party_fault_pct}%. You chose ${fault}%. Write why below, so everybody can follow it.`}</p></>}

    {out.agent === 'negotiation' && <Letter proposal={out.proposal} to={names[out.proposal.recipient] ?? out.proposal.recipient} letter={letter} setLetter={setLetter} plain={p.versions.prompt.startsWith('plain-letter')} open={open}>
      {check.result && <LetterCheck result={check.result} checking={check.checking} onFix={setLetter} />}</Letter>}
    {out.agent === 'negotiation' && out.proposal.kind === 'demand' && open && <BeforeSend proposalId={p.id} papers={papers} onSource={onSource} />}

    {open ? <>
      {askWhy ? <><label htmlFor="reason">Reason</label>
        <textarea id="reason" rows={2} value={reason} placeholder={reasonNeeded || newShare ? 'Needed here. Write what made you decide.' : 'Needed only if you reject'} onChange={(e) => setReason(e.target.value)} /></>
        : <p className="add-note"><button className="link" onClick={() => setNote(true)}>Add a note</button> <span className="muted small">You do not need one to approve.</span></p>}
      {error && !signing && <div className="error" role="alert">{error}</div>}
      {signing && <SignDialog text={signing} busy={busy} error={error} onSign={sign} onNo={() => { setSigning(null); setError(null); }} />}
      {after && <p className="muted small after"><b>If you approve:</b> {after[0]}<br /><b>If you reject:</b> {after[1]}</p>}
      <div className="btns" style={{ marginTop: 14 }}>
        <button className="btn main" disabled={busy || check.stop} title={check.stop ? 'Fix the letter first' : undefined} onClick={() => decide(changed ? 'change' : 'approve')}>{approveText}</button>
        <button className="btn no" disabled={busy} onClick={() => decide('reject')}>Reject</button>
      </div></> : signed ? <p className="notice">{signed.ours.name} signed it. It waits for the manager now, and nothing is sent before that.</p> : waiting && onHold ? <p className="notice">Compliance decides about their offer first. This letter is only needed if we keep asking for all of it.</p> : waiting ? <p className="notice">This waits for {whoDecides(p.decision_type!)}. You are signed in as {me!.role}, so you can read it but not decide it.</p> : p.status !== 'not_required' && <p><span className={`tag ${p.status === 'rejected' ? 'bad' : 'good'}`}>{words(p.status)}</span>{p.status === 'rejected' && ' The case now waits for something new, such as another document or a reply.'}</p>}
    {onAgain && canTryAgain(p) && <TryAgain proposal={p} onStarted={onAgain} />}
    <p className="muted id" style={{ margin: '16px 0 0', fontSize: 13 }}>{p.id}, prompt {p.versions.prompt}, model {p.versions.model}</p>
  </section>;
}

function Letter({ proposal, to, letter, setLetter, open, plain, children }: { proposal: NegotiationProposal; to: string; letter: string; setLetter: (s: string) => void; open: boolean; plain: boolean; children: ReactNode }) {
  const edited = letter !== proposal.letter_text;
  return <>
    {plain && open && <p className="notice">This letter was made without AI. It lists every fact you approved, so take out what you do not want to send.</p>}
    <dl className="facts" style={{ gridTemplateColumns: '1fr 1fr' }}>
      <div><dt>Amount</dt><dd>{inr(proposal.amount_minor)}</dd></div><div><dt>To</dt><dd>{to}</dd></div></dl>
    <p className="muted small" style={{ marginTop: 10 }}>{proposal.kind === 'settlement' ? 'The amount is the offer of the other side' : 'The amount comes from the fixed rules'} and cannot be edited. If you edit the letter, keep the same amount in the text. Attached: {proposal.attachment_ids.join(', ') || 'nothing'}.</p>
    <label htmlFor="letter">{proposal.kind === 'demand' ? 'Letter' : 'Our answer'}</label>
    <textarea id="letter" rows={12} value={letter} readOnly={!open} onChange={(e) => setLetter(e.target.value)} />
    {children}
    {edited && <><p className="notice" style={{ marginTop: 10 }}>You edited this letter. Your approval will cover the new wording. <button className="link" onClick={() => setLetter(proposal.letter_text)}>Undo my edits</button></p>
      <div className="compare"><div><strong>Original</strong><div className="page">{proposal.letter_text}</div></div><div><strong>Yours</strong><div className="page">{letter}</div></div></div></>}
  </>;
}
