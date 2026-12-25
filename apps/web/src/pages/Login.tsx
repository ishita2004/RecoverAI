import { useEffect, useState, type FormEvent } from 'react';
import { api, setToken, mockLogin, usingMock } from '../api/client';
import { users } from '../api/mockData';
import type { Role, User } from '../api/types';
import { Icon } from '../components/icons';
import { Scene } from '../components/Scene';
import { initials, STEPS, words } from '../format';

const ABOUT = ['The clue in one line of a long report', 'Whether we have the right to recover', 'Who was at fault, with a source for every fact', 'What the case is worth pursuing', 'For the money, in a letter you approve', 'Payments, and any balance still open'];
const DOES: Record<Role, string> = {
  specialist: 'Approves the fault split and the letters', manager: 'Follows the results', legal: 'Decides if we may recover',
  finance: 'Checks payments that do not match', compliance: 'Can read every record', admin: 'Sees people, settings and health',
};

export function Login({ onSignIn }: { onSignIn: (u: User) => void }) {
  const [step, setStep] = useState(0);
  const [token, setText] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'choose' | 'password' | null>(usingMock ? 'choose' : null);
  useEffect(() => { if (!usingMock) api.loginMode().then(setMode, () => setMode('choose')); }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion:reduce)').matches) return;
    const t = setInterval(() => setStep((s) => (s + 1) % STEPS.length), 2200);
    return () => clearInterval(t);
  }, []);

  async function enter(value: string) {
    setBusy(true);
    setError(null);
    setToken(value.trim());
    try { onSignIn(await api.me()); } catch (err) { setToken(null); setError((err as Error).message); setBusy(false); }
  }

  async function withPassword(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try { await enter(await api.signIn(email.trim(), password)); } catch (err) { setError((err as Error).message); setPassword(''); setBusy(false); }
  }

  return <main><div className="login">
    <section className="glow"><Scene /><span className="brand">RecoverAI</span>
      <h1 className="big">Get back what the other side owes.<span>Six agents prepare each case. You make the decisions.</span></h1>
      <ol className="steps">{STEPS.map((n, i) => <li key={n} className={i === step ? 'on' : ''}>{n}<span>{ABOUT[i]}</span></li>)}</ol></section>
    <section className="who-list">
      <div><h2 className="big">Sign in</h2><p className="muted">{mode === 'password' ? 'Use your email and your password.' : mockLogin ? 'Choose who you are. These are invented people, so there is no password.' : 'Company sign-in is not agreed yet, so local testing uses a token.'}</p></div>
      {error && <div className="error" role="alert">{error}</div>}
      {mode === null ? <p className="muted" role="status">Loading</p> : mode === 'password' ? <form onSubmit={withPassword}><label htmlFor="email">Email</label>
          <input id="email" className="field" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <label htmlFor="password">Password</label><input id="password" className="field" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          <button className="btn main" style={{ marginTop: 18 }} disabled={busy}>Sign in</button></form>
        : mockLogin ? <ul className="people">{users.map((u) => <li key={u.id}><button disabled={busy} aria-label={`Sign in as ${u.name}, ${u.role}`} onClick={() => enter(`mock-${u.id}`)}>
        <span className="face" aria-hidden="true">{initials(u.name)}</span><span><b>{u.name}</b><span>{words(u.role)}. {DOES[u.role]}</span></span><Icon name="arrow" size={18} /></button></li>)}</ul>
        : <form onSubmit={(e: FormEvent) => { e.preventDefault(); void enter(token); }}><label htmlFor="token">Test token from the API</label>
          <input id="token" className="field" type="password" autoComplete="off" value={token} onChange={(e) => setText(e.target.value)} required /><button className="btn main" disabled={busy}>Sign in</button></form>}
    </section>
  </div></main>;
}
