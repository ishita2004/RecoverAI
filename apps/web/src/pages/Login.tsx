import { useEffect, useState, type FormEvent } from 'react';
import { api, setToken, mockLogin, usingMock } from '../api/client';
import { users } from '../api/mockData';
import type { CodeSent, User } from '../api/types';
import { CodeStep } from '../components/CodeStep';
import { AgentPeek } from '../components/AgentPeek';
import { Icon } from '../components/icons';
import { Logo } from '../components/Logo';
import { Scene } from '../components/Scene';
import { initials, words } from '../format';
import { WORK } from '../roles';

export function Login({ onSignIn }: { onSignIn: (u: User) => void }) {
  const [token, setText] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'choose' | 'password' | 'code' | null>(usingMock ? 'choose' : null);
  useEffect(() => { if (!usingMock) api.loginMode().then((m) => { setGone(m.removed); setMode(m.mode); }, () => setMode('choose')); }, []);
  const [gone, setGone] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [code, setCode] = useState<{ user: User; sent: CodeSent } | null>(null); // The code is on its way to the mailbox.

  async function askCode(user: User) {
    setBusy(true);
    setError(null);
    try { setCode({ user, sent: await api.sendCode(user.id) }); } catch (err) { setError((err as Error).message); }
    setBusy(false);
  }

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
    <section className="glow"><Scene /><span className="brand"><a href="#/home"><Logo />RecoverAI</a></span>
      <h1 className="big">Get back what the other side owes.<span>Six agents prepare each case. You make the decisions.</span></h1>
      <AgentPeek /></section>
    <section className="who-list">
      {code ? <CodeStep user={code.user} sent={code.sent} onToken={enter} onAgain={() => askCode(code.user)} onBack={() => { setCode(null); setError(null); }} busy={busy} error={error} /> : <>
      <div><h2 className="big">Sign in</h2><p className="muted">{mode === 'password' ? 'Use your email and your password.' : mode === 'code' ? 'Choose who you are. We then send a code by Gmail, to check that it is really you.' : mockLogin ? 'Choose who you are. These are invented people, so there is no password.' : 'Company sign-in is not agreed yet, so local testing uses a token.'}</p></div>
      {error && <div className="error" role="alert">{error}</div>}
      {mode === null ? <p className="muted" role="status">Loading</p> : mode === 'password' ? <form onSubmit={withPassword}><label htmlFor="email">Email</label>
          <input id="email" className="field" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <label htmlFor="password">Password</label><input id="password" className="field" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          <button className="btn main" style={{ marginTop: 18 }} disabled={busy}>Sign in</button></form>
        : mockLogin || mode === 'code' ? <ul className="people">{users.filter((u) => !gone.includes(u.id)).map((u) => <li key={u.id}><button disabled={busy} aria-label={`Sign in as ${u.name}, ${u.role}`} onClick={() => (mode === 'code' ? askCode(u) : enter(`mock-${u.id}`))}>
        <span className="face" aria-hidden="true">{initials(u.name)}</span><span><b>{u.name}</b><span>{words(u.role)}. {WORK[u.role].does}</span></span><Icon name="arrow" size={18} /></button></li>)}</ul>
        : <form onSubmit={(e: FormEvent) => { e.preventDefault(); void enter(token); }}><label htmlFor="token">Test token from the API</label>
          <input id="token" className="field" type="password" autoComplete="off" value={token} onChange={(e) => setText(e.target.value)} required /><button className="btn main" disabled={busy}>Sign in</button></form>}
      {busy && mode === 'code' && <p className="muted" role="status">Sending the code by Gmail</p>}</>}
    </section>
  </div></main>;
}
