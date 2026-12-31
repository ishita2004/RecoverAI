import { useEffect, useState, type FormEvent } from 'react';
import { api, setToken, mockLogin, usingMock } from '../api/client';
import { users } from '../api/mockData';
import type { CodeSent, MicrosoftSeen, User } from '../api/types';
import { CodeStep } from '../components/CodeStep';
import { AgentPeek } from '../components/AgentPeek';
import { Icon } from '../components/icons';
import { Logo } from '../components/Logo';
import { Scene } from '../components/Scene';
import { initials, words } from '../format';
import { fromMicrosoft, toMicrosoft } from '../microsoft';
import { WORK } from '../roles';

const People = ({ all, busy, onPick }: { all: User[]; busy: boolean; onPick: (u: User) => void }) => <ul className="people">{all.map((u) => <li key={u.id}><button disabled={busy} aria-label={`Sign in as ${u.name}, ${u.role}`} onClick={() => onPick(u)}>
  <span className="face" aria-hidden="true">{initials(u.name)}</span><span><b>{u.name}</b><span>{words(u.role)}. {WORK[u.role].does}</span></span><Icon name="arrow" size={18} /></button></li>)}</ul>;

export function Login({ onSignIn }: { onSignIn: (u: User) => void }) {
  const [token, setText] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'choose' | 'password' | 'code' | 'microsoft' | null>(usingMock ? 'choose' : null);
  useEffect(() => { if (!usingMock) api.loginMode().then((m) => { setGone(m.removed); setMicrosoft(m.microsoft); setMode(m.mode); }, () => setMode('choose')); }, []);
  const [gone, setGone] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [microsoft, setMicrosoft] = useState(false);
  const [seen, setSeen] = useState<MicrosoftSeen | null>(null); // Microsoft has confirmed this account.
  const [waiting, setWaiting] = useState(false);
  useEffect(() => { // Somebody comes back from Microsoft's page.
    const answer = fromMicrosoft(); if (!answer) return;
    setWaiting(true); answer.then(setSeen, (err: Error) => setError(err.message)).finally(() => setWaiting(false));
  }, []);

  async function withMicrosoft() {
    setBusy(true);
    setError(null);
    try { await toMicrosoft(); } catch (err) { setError((err as Error).message); setBusy(false); }
  }

  async function choose(user: User) {
    setBusy(true);
    setError(null);
    try { await enter(await api.microsoftPerson(seen!.proof, user.id)); } catch (err) { setSeen(null); setError((err as Error).message); setBusy(false); }
  }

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
      {code ? <CodeStep user={code.user} sent={code.sent} onToken={enter} onAgain={() => askCode(code.user)} onBack={() => { setCode(null); setError(null); }} busy={busy} error={error} />
      : waiting ? <div><h2 className="big">Sign in</h2><p className="muted" role="status">Checking your Microsoft account</p></div>
      : seen ? <><div><h2 className="big">Who are you today?</h2><p className="muted">Microsoft has confirmed your account: <strong>{seen.name}</strong>. The people here are invented, so choose the one you want to be.</p></div>
        {error && <div className="error" role="alert">{error}</div>}
        <People busy={busy} all={users.filter((u) => seen.people.includes(u.id))} onPick={(u) => void choose(u)} />
        <button className="btn" disabled={busy} onClick={() => setSeen(null)}>Use another way</button></> : <>
      <div><h2 className="big">Sign in</h2><p className="muted">{mode === 'password' ? 'Use your email and your password.' : mode === 'microsoft' ? 'Use your Microsoft account. Then choose who you are.' : mode === 'code' ? 'Choose who you are. We then send a code by Gmail, to check that it is really you.' : mockLogin ? 'Choose who you are. These are invented people, so there is no password.' : 'Company sign-in is not agreed yet, so local testing uses a token.'}</p></div>
      {error && <div className="error" role="alert">{error}</div>}
      {microsoft && <><button className="btn microsoft" disabled={busy} onClick={() => void withMicrosoft()}><svg viewBox="0 0 21 21" width="20" height="20" aria-hidden="true"><path fill="#f25022" d="M0 0h10v10H0z" /><path fill="#7fba00" d="M11 0h10v10H11z" /><path fill="#00a4ef" d="M0 11h10v10H0z" /><path fill="#ffb900" d="M11 11h10v10H11z" /></svg>Sign in with Microsoft</button>
        {mode !== 'microsoft' && <p className="or">{mode === 'code' ? 'or with a code by Gmail' : 'or with your password'}</p>}</>}
      {mode === 'microsoft' ? null : mode === null ? <p className="muted" role="status">Loading</p> : mode === 'password' ? <form onSubmit={withPassword}><label htmlFor="email">Email</label>
          <input id="email" className="field" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <label htmlFor="password">Password</label><input id="password" className="field" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          <button className="btn main" style={{ marginTop: 18 }} disabled={busy}>Sign in</button></form>
        : mockLogin || mode === 'code' ? <People busy={busy} all={users.filter((u) => !gone.includes(u.id))} onPick={(u) => void (mode === 'code' ? askCode(u) : enter(`mock-${u.id}`))} />
        : <form onSubmit={(e: FormEvent) => { e.preventDefault(); void enter(token); }}><label htmlFor="token">Test token from the API</label>
          <input id="token" className="field" type="password" autoComplete="off" value={token} onChange={(e) => setText(e.target.value)} required /><button className="btn main" disabled={busy}>Sign in</button></form>}
      {busy && mode === 'code' && <p className="muted" role="status">Sending the code by Gmail</p>}</>}
    </section>
  </div></main>;
}
