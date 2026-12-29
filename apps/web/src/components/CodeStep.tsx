import '../desk.css';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type { CodeSent, User } from '../api/types';

/** Step 2 of the sign-in: the 6-digit code from the email. The API checks it. */
export function CodeStep({ user, sent, busy, error, onToken, onAgain, onBack }: { user: User; sent: CodeSent; busy: boolean; error: string | null; onToken: (token: string) => Promise<void>; onAgain: () => void; onBack: () => void }) {
  const [code, setCode] = useState('');
  const [checking, setChecking] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);
  const [wait, setWait] = useState(sent.again_seconds);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => { // A new code was sent.
    setCode(''); setWrong(null); setWait(sent.again_seconds);
    box.current?.focus();
    const t = setInterval(() => setWait((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [sent]);

  async function check(e: FormEvent) {
    e.preventDefault();
    if (code.length !== 6) return setWrong('Type all 6 digits of the code.');
    setChecking(true);
    setWrong(null);
    try { await onToken(await api.checkCode(sent.ticket, code)); } catch (err) { setWrong((err as Error).message); setCode(''); box.current?.focus(); }
    setChecking(false);
  }

  return <form className="code-step" onSubmit={check}>
    <h2 className="big">Verify it&apos;s you</h2>
    <p className="muted">We sent a 6-digit code to <strong>{sent.sent_to}</strong>. It works for {sent.minutes} minutes. You sign in as {user.name}, {user.role}.</p>
    {(wrong ?? error) && <div className="error" role="alert">{wrong ?? error}</div>}
    <label htmlFor="code">Code from the email</label>
    <input ref={box} id="code" className="field code-box" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
    <button className="btn main" disabled={busy || checking}>{checking ? 'Checking' : 'Sign in'}</button>
    <div className="btns"><button type="button" className="btn" disabled={busy || checking || wait > 0} onClick={onAgain}>{busy ? 'Sending' : wait > 0 ? `New code in ${wait} s` : 'Send a new code'}</button>
      <button type="button" className="btn" disabled={busy || checking} onClick={onBack}>Choose someone else</button></div>
    <p className="muted small">No email? Look in the spam folder too.</p>
  </form>;
}
