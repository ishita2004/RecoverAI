import { useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type { Extras } from '../api/types';
import { inr, toMinor } from '../format';
import { useMay } from '../roles';
import { Icon } from './icons';

type Offer = NonNullable<Extras['offer']>;
interface Props { caseId: string; extras: Extras; over: boolean; onChanged: (message: string) => void }

/** Runs one request at a time and keeps its error on the panel. */
function useAction(onChanged: Props['onChanged']) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (request: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError(null);
    try { await request(); onChanged(done); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  return { busy, error, setError, run };
}

/** The other side offers less. Both ways are shown side by side. Every number comes from the API, and the screen gives no advice. */
export function SettlementPanel({ caseId, offer, over, onChanged }: Omit<Props, 'extras'> & { offer: Offer }) {
  const [reason, setReason] = useState('');
  const { busy, error, setError, run } = useAction(onChanged);
  const { may } = useMay();
  const go = offer.keep_asking, more = offer.better_by_minor > 0;
  const choose = (e: FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) return setError('Write why this offer is good enough.');
    void run(() => api.chooseOffer(caseId, offer.id, reason.trim()), 'The Ask agent is writing a settlement letter. Nothing is agreed until a person approves it.');
  };
  return <section className="panel deal" aria-label="Offer">
    <h2>{offer.status === 'accepted' ? `Settled for ${inr(offer.amount_minor)}` : `The other side offers ${inr(offer.amount_minor)}`}</h2>
    <div className="ways">
      <div className={offer.status !== 'open' ? 'picked' : ''}><h3><Icon name="same" />Take the offer</h3><p className="way-sum">{inr(offer.amount_minor)}</p>
        <p>We give up {inr(offer.gives_up_minor)}.</p></div>
      <div><h3><Icon name="negotiation" />Keep asking for all of it</h3><p className="way-sum">{inr(go.expected_net_minor)}</p>
        <p>This is what we expect to keep: {inr(go.recoverable_minor)}, with a {go.probability_pct}% chance, less {inr(go.remaining_cost_minor)} still to spend.</p></div></div>
    {offer.status === 'open' && !over && !may('choose_offer') && <p className="notice">The specialist chooses between the two. A settlement of this size then needs {offer.approvers.length ? offer.approvers.join(' or ') : 'a higher limit than anyone has now'}.</p>}
    {offer.status === 'open' && !over && may('choose_offer') && <form onSubmit={choose}>
      <p>The offer is {offer.better_by_minor === 0 ? 'the same as' : <><b>{inr(Math.abs(offer.better_by_minor))} {more ? 'more' : 'less'}</b> than</>} what we expect to keep if we go on.</p>
      <label htmlFor="deal-reason">Why take this offer?</label>
      <textarea id="deal-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      {error && <div className="error" role="alert">{error}</div>}
      <div className="btns" style={{ marginTop: 14 }}><button className="btn main" disabled={busy}>Prepare a settlement letter</button></div>
      <p className="muted small">To keep asking, approve the reply below instead. A settlement of this size needs {offer.approvers.length ? offer.approvers.join(' or ') : 'a higher limit than anyone has now'}.</p></form>}
    {offer.status === 'chosen' && <p className="notice">A settlement letter was asked for. It needs the approval of {offer.approvers.join(' or ')}. Until then the full amount stays open.</p>}
  </section>;
}

/** Money we paid because someone was hurt. It stays apart from the vehicle claim, and legal decides what happens with it. */
export function InjuryPanel({ caseId, extras, over, onChanged }: Props) {
  const [text, setText] = useState('');
  const [reason, setReason] = useState('');
  const { busy, error, setError, run } = useAction(onChanged);
  const { may } = useMay();
  const injury = extras.injury;
  const add = (e: FormEvent) => {
    e.preventDefault();
    const paid = toMinor(text);
    if (!paid) return setError('Enter an amount, for example 50000.');
    void run(() => api.addInjury(caseId, paid), 'The injury amount was saved. Legal decides what to do with it.');
  };
  const decide = (decision: 'follow_up' | 'leave_out') => {
    if (!reason.trim()) return setError('Write a reason first.');
    void run(() => api.decideInjury(caseId, decision, reason.trim()), 'The decision about the injury was saved.');
  };
  return <section className="panel injury" aria-label="Injury money"><h2>Injury money, kept apart</h2>
    {!injury ? over || !may('add_injury') ? <p className="muted">No injury amount was entered.</p> : <form className="inline" onSubmit={add}><div><label htmlFor="injury">What did we pay for the injury? (₹)</label>
      <input id="injury" className="field" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} /></div><button className="btn" disabled={busy}>Save</button></form>
      : <><dl className="facts"><div><dt>We paid for the injury</dt><dd>{inr(injury.paid_minor)}</dd></div>
        <div><dt>The other side's share</dt><dd>{injury.share_minor === null ? 'After the fault split' : inr(injury.share_minor)}</dd></div>
        <div><dt>Legal says</dt><dd>{injury.decision === null ? 'Not decided' : injury.decision === 'follow_up' ? 'Follow it up as its own case' : 'Leave it out'}</dd></div></dl>
        {injury.reason && <p className="muted">“{injury.reason}”</p>}
        {injury.decision === null && !over && !may('decide_injury') && <p className="muted">Legal decides what happens with it.</p>}
        {injury.decision === null && !over && may('decide_injury') && <><label htmlFor="injury-reason">Reason, for legal</label><textarea id="injury-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="btns" style={{ marginTop: 14 }}><button className="btn" disabled={busy} onClick={() => decide('follow_up')}>Follow it up as its own case</button><button className="btn" disabled={busy} onClick={() => decide('leave_out')}>Leave it out</button></div></>}</>}
    {error && <div className="error" role="alert">{error}</div>}
    <p className="muted small" style={{ marginBottom: 0 }}>This money is not in the letter, and not in any total on this page.</p></section>;
}
