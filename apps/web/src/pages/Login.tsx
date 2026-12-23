import { useEffect, useState, type FormEvent } from 'react';
import { api, setToken, usingMock } from '../api/client';
import { users } from '../api/mockData';
import type { User } from '../api/types';
import { STEPS } from '../format';

const ABOUT = ['The clue in one line of a long report', 'Whether we have the right to recover', 'Who was at fault, with a source for every fact', 'What the case is worth pursuing', 'For the money, in a letter you approve', 'Payments, and any balance still open'];

export function Login({ onSignIn }: { onSignIn: (u: User) => void }) {
  const [step, setStep] = useState(0);
  const [token, setText] = useState(usingMock ? `mock-${users[0].id}` : '');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion:reduce)').matches) return;
    const t = setInterval(() => setStep((s) => (s + 1) % STEPS.length), 2200);
    return () => clearInterval(t);
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setToken(token.trim());
    try { onSignIn(await api.me()); } catch (err) { setToken(null); setError((err as Error).message); }
  }

  return <main><div className="login">
    <section className="glow"><span className="brand">RecoverAI</span>
      <h1 className="big">Get back what the other side owes.<span>Six agents prepare each case. You make the decisions.</span></h1>
      <ol className="steps">{STEPS.map((n, i) => <li key={n} className={i === step ? 'on' : ''}>{n}<span>{ABOUT[i]}</span></li>)}</ol></section>
    <form onSubmit={submit}><span className="id">Employees only</span>
      <div><h2 className="big" style={{ marginBottom: 20 }}>Sign in</h2>
        {usingMock ? <><label htmlFor="user">Mock user</label>
          <select id="user" value={token} onChange={(e) => setText(e.target.value)}>{users.map((u) => <option key={u.id} value={`mock-${u.id}`}>{u.name}, {u.role}</option>)}</select>
          <p className="muted small" style={{ marginTop: 10 }}>The real app will use your company account, so there is no password here.</p></>
          : <><label htmlFor="token">Test token from the API</label><input id="token" className="field" type="password" autoComplete="off" value={token} onChange={(e) => setText(e.target.value)} required />
            <p className="muted small" style={{ marginTop: 10 }}>Company sign-in is not agreed yet, so local testing uses a token.</p></>}
        {error && <div className="error" role="alert">{error}</div>}</div>
      <div><button className="btn main">Sign in</button></div></form>
  </div></main>;
}
