import { useState } from 'react';
import { api } from '../api/client';
import type { CourtState } from '../api/types';
import { time, words } from '../format';
import { useMay } from '../roles';
import { Confirm } from './Confirm';

const list = (names: string[]) => names.join(' and ');
const missing = (c: NonNullable<CourtState['court']>) => c.waits_for.map((r) => { const p = c.people.filter((x) => x.role === r); return p.length ? `${p.map((x) => x.name).join(' or ')} (${r})` : `a person with the role ${r}`; });

/** Escalate to court. The notice goes out only after a manager and legal have both said yes. The API and the connectors check that again. */
export function CourtPanel({ caseId, data, over, onChanged }: { caseId: string; data: CourtState; over: boolean; onChanged: () => void }) {
  const { me, may } = useMay();
  const [sure, setSure] = useState<'ask' | 'approve' | 'reject' | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const c = data.court, mine = c?.state === 'asked' && !!me && c.waits_for.includes(me.role);
  const open = (what: typeof sure) => { setSure(what); setDone(null); setError(null); setReason(''); };

  async function yes() {
    if (sure === 'reject' && !reason.trim()) return setError('Write why this case should not go to court.');
    setBusy(true);
    setError(null);
    try {
      const said = sure === 'ask' ? (await api.askCourt(caseId, reason.trim())).court : (await api.decide(c!.proposal_id, { decision: sure as 'approve' | 'reject', reason: reason.trim(), changed_output: null }), (await api.court(caseId))?.court);
      setDone(said?.state === 'sent' ? 'Approved. The court notice was sent to the other side.' : said?.state === 'asked' ? `Saved. It now waits for ${list(missing(said))}. Nothing is sent before that.` : said?.state === 'rejected' ? 'Rejected. The case does not go to court.' : said?.problem ?? 'Saved.');
      setSure(null);
      onChanged();
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }

  const again = !c || c.state === 'rejected' || c.state === 'failed';
  if (over && c?.state !== 'sent') return null;
  if (again && !may('ask_court') && !done) return null;
  return <section className="panel court" id="court" aria-label="Court" tabIndex={-1}>
    {done && <div className="ok" role="status">{done}</div>}
    {again ? <div className="court-ask"><div><h2>Escalate to court</h2>
      {c?.state === 'rejected' && <p>It was asked before, and the answer was no: “{c.problem}”</p>}{c?.state === 'failed' && <p>{c.problem}</p>}
      <p className="muted">{data.why_not ?? 'If the other side does not pay, a manager and legal can take the case to court.'}</p></div>
      {may('ask_court') && <button className="btn no" disabled={!!data.why_not} onClick={() => open('ask')}>Escalate to court</button>}</div>
      : c.state === 'sent' ? <><h2>This case is in court</h2><p>The court notice went to the other side on {time(c.sent_at!)} UTC. You can read it on the Letters tab. The agents write no more letters.</p></>
        : <><h2>{mine ? 'Decide if this case goes to court' : 'Court notice, not sent yet'}</h2>
          <p>{c.asked_by} asked to take this case to court.{c.reason && ` “${c.reason}”`} {c.waits_for.length ? `It waits for ${list(missing(c))}.` : 'It is being sent.'}</p></>}
    {c && !again && <><ul className="ticks">{c.approved.map((a) => <li key={a.role}>{words(a.role)}: <strong>{a.name} approved</strong></li>)}{c.waits_for.map((r) => <li key={r}>{words(r)}: <strong>not decided yet</strong></li>)}</ul>
      {c.state === 'asked' && <details open={mine}><summary>The letter that will be sent</summary><div className="page">{c.letter}</div></details>}</>}
    {mine && <div className="btns"><button className="btn main" onClick={() => open('approve')}>Approve</button><button className="btn no" onClick={() => open('reject')}>Reject</button></div>}
    {sure && <Confirm title={sure === 'reject' ? 'Say no to the court?' : 'Are you sure?'} yes={sure === 'ask' ? 'Yes, escalate to court' : sure === 'approve' ? 'Yes, approve' : 'Reject'} danger={sure !== 'approve'} busy={busy} error={error} onYes={yes} onNo={() => setSure(null)}>
      {sure === 'ask' ? <><p>{me?.role === 'manager' ? 'This counts as your approval as manager. Legal must approve it too.' : 'A manager and legal must both approve it.'} After the last approval, this letter goes to the other side by itself:</p><div className="page">{data.letter}</div></>
        : sure === 'approve' ? <p>{c!.waits_for.length === 1 ? 'Yours is the last approval. The court notice is sent at once and cannot be taken back.' : `After you, it still waits for ${list(c!.waits_for.filter((r) => r !== me!.role))}.`}</p> : <p>Nothing is sent, and the case goes on as before.</p>}
      <label htmlFor="court-reason">{sure === 'reject' ? 'Reason' : 'Note (not needed)'}</label><textarea id="court-reason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Confirm>}
  </section>;
}
