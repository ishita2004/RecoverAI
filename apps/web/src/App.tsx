import { useEffect, useState } from 'react';
import { api, ApiError, getToken, mockLogin, setToken, usingMock } from './api/client';
import type { User } from './api/types';
import { initials, words } from './format';
import { go, useRoute } from './hooks';
import { ADMIN } from './pages/Admin';
import { CasePage } from './pages/CasePage';
import { Login } from './pages/Login';
import { NewClaim } from './pages/NewClaim';
import { Queue } from './pages/Queue';
import { Results } from './pages/Results';

const EMPLOYEE_NAV: [string, string][] = [['', 'Case queue'], ['new-claim', 'New claim'], ['results', 'Results']];
const ADMIN_NAV: [string, string][] = [['people', 'People and access'], ['activity', 'Activity log'], ['settings', 'Settings'], ['health', 'System health']];

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(getToken() !== null);
  const [problem, setProblem] = useState<string | null>(null);
  const [page = '', id] = useRoute();
  const [fresh, setFresh] = useState(0); // Counts menu clicks, so "New claim" always opens an empty form.

  useEffect(() => { // Keep the user signed in after a page refresh.
    if (!getToken()) return;
    api.me().then(setUser, (e: ApiError) => (e.status === 401 ? setToken(null) : setProblem(e.message))).finally(() => setChecking(false));
  }, []);

  if (checking) return <main><p className="muted" role="status">Loading</p></main>;
  if (!user) return <>{problem && <div className="error" role="alert" style={{ margin: 24 }}>{problem}</div>}<Login onSignIn={(u) => { setProblem(null); setUser(u); go(u.role === 'admin' ? 'people' : ''); }} /></>;

  // The menu only suggests pages for the role. The API is what allows or refuses access.
  const nav = user.role === 'admin' ? ADMIN_NAV : EMPLOYEE_NAV;
  const AdminPage = Object.hasOwn(ADMIN, page) ? ADMIN[page as keyof typeof ADMIN] : null;
  return <>
    <header className="top"><div className="top-in"><span className="brand">RecoverAI</span>
      <nav aria-label="Main">{nav.map(([path, name]) => <button key={path} aria-current={path === page || (path === '' && page === 'cases') ? 'page' : undefined} onClick={() => { go(path); setFresh((n) => n + 1); }}>{name}</button>)}</nav>
      <div className="who"><span className="face" aria-hidden="true">{initials(user.name)}</span><span className="who-name"><b>{user.name}</b>{words(user.role)}</span><button className="link" onClick={() => { void api.signOut().catch(() => {}); setToken(null); setUser(null); go(''); }}>Sign out</button></div></div></header>
    <main>{page === 'cases' && id ? <CasePage key={id} id={id} /> : page === 'new-claim' ? <NewClaim key={fresh} /> : page === 'results' ? <Results /> : AdminPage ? <AdminPage /> : page === '' ? <Queue /> : <p>This page does not exist. <a href="#/">Go to the queue</a></p>}</main>
    {mockLogin && <div className="mock">{usingMock ? 'Mock API with invented data. Changes are lost when you refresh.' : 'Connected to the API on this computer. Invented data only.'}</div>}
  </>;
}
