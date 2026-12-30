import { useRef, useState, type PointerEvent } from 'react';
import { api } from '../api/client';
import type { AgreementState, Signature } from '../api/types';
import { inr, time } from '../format';
import { useMay } from '../roles';
import '../agreement.css';
import { Confirm } from './Confirm';

const W = 600, H = 160, MOST = 6000; // The same box as in agreement.py.
const path = (s: number[]) => s.reduce((d, n, i) => d + (i % 2 ? ` ${n}` : `${i ? ' L' : 'M'}${n}`), '');
const Lines = ({ strokes }: { strokes: number[][] }) => <>{strokes.map((s, i) => <path key={i} d={path(s)} />)}</>;

export const emptySignature = { name: '', strokes: [] as number[][], agree: false };
export type Typed = typeof emptySignature;

/** Type the name, and draw the signature with the mouse or a finger. The drawing is not needed, so a keyboard is enough. */
export function SignHere({ value, name, onChange }: { value: Typed; name: string; onChange: (v: Typed) => void }) {
  const line = useRef<number[] | null>(null);
  const [now, setNow] = useState<number[]>([]);
  const spot = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const fit = (n: number, size: number, most: number) => Math.min(most, Math.max(0, Math.round((n / (size || most)) * most)));
    return [fit(e.clientX - box.left, box.width, W), fit(e.clientY - box.top, box.height, H)];
  };
  const down = (e: PointerEvent<SVGSVGElement>) => { e.preventDefault(); line.current = spot(e); e.currentTarget.setPointerCapture?.(e.pointerId); };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const l = line.current;
    if (!l || value.strokes.flat().length + l.length > MOST - 2) return;
    const [x, y] = spot(e);
    if (Math.hypot(x - l.at(-2)!, y - l.at(-1)!) >= 3) { l.push(x, y); setNow([...l]); }
  };
  const up = () => {
    const l = line.current;
    line.current = null;
    setNow([]);
    if (l && value.strokes.length < 60) onChange({ ...value, strokes: [...value.strokes, l.length > 2 ? l : [...l, Math.min(W, l[0] + 1), l[1]]] });
  };
  return <div className="sign">
    <label htmlFor="sign-name">Type your full name</label>
    <input id="sign-name" className="field" autoComplete="off" maxLength={80} placeholder={name} value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} />
    <div className="sign-head"><span>Draw your signature (not needed)</span>{value.strokes.length > 0 && <button type="button" className="link" onClick={() => onChange({ ...value, strokes: [] })}>Clear</button>}</div>
    <svg className="sign-pad" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={value.strokes.length ? 'Your drawn signature' : 'Box to draw your signature in'} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <line x1="30" x2="570" y1="126" y2="126" /><Lines strokes={now.length ? [...value.strokes, now] : value.strokes} /></svg>
    <label className="sign-agree"><input type="checkbox" checked={value.agree} onChange={(e) => onChange({ ...value, agree: e.target.checked })} /> I have read the agreement and sign it electronically.</label>
  </div>;
}

/** What is still missing before a signature can be sent, or null. The API checks it again. */
export const notSigned = (v: Typed, name: string) => (v.name.trim().replace(/\s+/g, ' ').toLowerCase() !== name.toLowerCase() ? `Type your full name as it is written here: ${name}.` : v.agree ? null : 'Tick the box to say that you sign it.');

const Signed = ({ who, by }: { who: string; by: Signature | null }) => <div className={by ? 'signed' : 'signed open'}><h3>{who}</h3>
  {by ? <>{by.strokes.length ? <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Signature of ${by.name}`}><Lines strokes={by.strokes} /></svg> : <p className="sign-typed" aria-hidden="true">{by.name}</p>}
    <p><strong>{by.name}</strong>{by.role ? `, ${by.role}` : ''}<br /><span className="muted small">Signed {time(by.at)} UTC</span></p></> : <p className="muted">Not signed yet</p>}</div>;

/** The signed settlement agreement: who signed, what the manager said, and what is still missing. Nothing goes out before the manager agrees. */
export function AgreementPanel({ caseId, data, onChanged }: { caseId: string; data: AgreementState; onChanged: () => void }) {
  const { me } = useMay();
  const [sure, setSure] = useState<'approve' | 'reject' | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const a = data.agreement;
  if (!a) return null;
  const mine = a.state === 'manager' && me?.role === 'manager', no = a.state === 'rejected';
  const open = (what: typeof sure) => { setSure(what); setDone(null); setError(null); setReason(''); };

  async function yes() {
    if (sure === 'reject' && !reason.trim()) return setError('Write why you do not agree.');
    setBusy(true);
    setError(null);
    try {
      await api.decideAgreement(caseId, sure!, reason.trim());
      setDone(sure === 'approve' ? 'Approved. The letter and the agreement go to the other side.' : 'Rejected. Nothing was sent, and compliance decides about the offer again.');
      setSure(null);
      onChanged();
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  async function save() {
    try {
      const url = URL.createObjectURL(await api.agreementFile(caseId)), link = Object.assign(document.createElement('a'), { href: url, download: `Settlement-agreement-${caseId}.pdf` });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { setError((e as Error).message); }
  }

  const [title, line] = {
    manager: [mine ? 'Approve this settlement' : 'Settlement agreement, not sent yet', mine ? `${a.ours.name} signed it for ${inr(a.amount_minor)}. It goes to the other side only if you approve it.` : `It is signed for ${inr(a.amount_minor)} and waits for the manager. Nothing is sent before that.`],
    their_signature: ['Settlement agreement, waiting for their signature', `The other side has the agreement for ${inr(a.amount_minor)} now. They sign it, and then they pay.`],
    complete: ['Settlement agreement, signed by both sides', `Both sides agreed on ${inr(a.amount_minor)}.`],
    rejected: ['The manager did not agree to the settlement', `${a.check?.name} wrote: “${a.check?.reason}” Nothing was sent. Compliance decides about the offer again.`],
  }[a.state];
  return <section className="panel agreement" id="agreement" aria-label="Settlement agreement" tabIndex={-1}>
    {done && <div className="ok" role="status">{done}</div>}
    <h2>{title}</h2><p>{line}</p>
    {!no && <><ul className="ticks"><li>Compliance: <strong>{a.ours.name} signed</strong></li><li>Manager: <strong>{a.check ? `${a.check.name} approved` : 'not decided yet'}</strong></li><li>Other side: <strong>{a.theirs ? `${a.theirs.name} signed` : 'not signed yet'}</strong></li></ul>
      <details open={mine}><summary>The agreement</summary><div className="page">{a.text}</div>
        <div className="signs"><Signed who="For us" by={a.ours} /><Signed who="For the other side" by={a.theirs} /></div>
        <p className="muted small sign-code">Code of this text: <span className="id">{a.code.slice(0, 16)}</span>. If one letter changes, the code does not fit any more.</p></details>
      {!!a.online?.length && <p className="muted small sign-code">Saved in Azure, in the folder of this claim: <span className="id">{a.online.join(', ')}</span></p>}</>}
    {error && !sure && <div className="error" role="alert">{error}</div>}
    <div className="btns">{mine && <><button className="btn main" onClick={() => open('approve')}>Approve</button><button className="btn no" onClick={() => open('reject')}>Reject</button></>}
      {!no && <button className="btn" onClick={save}>Download as PDF</button>}</div>
    {sure && <Confirm title={sure === 'approve' ? 'Are you sure?' : 'Reject this settlement?'} yes={sure === 'approve' ? 'Yes, approve' : 'Reject'} danger={sure === 'reject'} busy={busy} error={error} onYes={yes} onNo={() => setSure(null)}>
      <p>{sure === 'approve' ? `The letter and the agreement for ${inr(a.amount_minor)} go to the other side at once. This cannot be taken back.` : 'Nothing is sent, and compliance decides about the offer again.'}</p>
      <label htmlFor="agree-reason">{sure === 'reject' ? 'Reason' : 'Note (not needed)'}</label><textarea id="agree-reason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Confirm>}
  </section>;
}

/** The window in which compliance reads the agreement and signs it. The signature is the approval of the letter. */
export function SignDialog({ text, busy, error, onSign, onNo }: { text: string; busy: boolean; error: string | null; onSign: (s: Typed) => void; onNo: () => void }) {
  const { me } = useMay();
  const name = me?.name ?? '';
  const [typed, setTyped] = useState<Typed>(emptySignature);
  const [missing, setMissing] = useState<string | null>(null);
  return <Confirm title="Sign the settlement agreement" yes="Sign and send to the manager" busy={busy} error={missing ?? error} onNo={onNo} onYes={() => { const m = notSigned(typed, name); setMissing(m); if (!m) onSign(typed); }}>
    <p>After your signature the manager must agree. Only then the letter and this agreement go to the other side.</p><div className="page">{text}</div>
    <SignHere value={typed} name={name} onChange={(v) => { setTyped(v); setMissing(null); }} /></Confirm>;
}
