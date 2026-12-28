import { useEffect, useRef, useState } from 'react';
import { api, ApiError, getToken, mockLogin, setToken, usingMock } from './api/client';
import type { User } from './api/types';
import { Guide, useGuide } from './components/Guide';
import { Icon } from './components/icons';
import { initials, words } from './format';
import { go, useRoute } from './hooks';
import { ADMIN } from './pages/Admin';
import { CasePage } from './pages/CasePage';
import { Cheat } from './pages/Cheat';
import { Finder } from './pages/Finder';
import { Landing } from './pages/Landing';
import { Login } from './pages/Login';
import { MyDay } from './pages/MyDay';
import { NewClaim } from './pages/NewClaim';
import { Queue } from './pages/Queue';
import { Results } from './pages/Results';

const EMPLOYEE_NAV: [string, string][] = [['my-day', 'My day'], ['', 'Case queue'], ['missed-money', 'Missed money'], ['new-claim', 'New claim'], ['results', 'Results'], ['cheat', 'Try to cheat it']];
const ADMIN_NAV: [string, string][] = [['people', 'People and access'], ['activity', 'Activity log'], ['settings', 'Settings'], ['health', 'System health']];

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(getToken() !== null);
  const [problem, setProblem] = useState<string | null>(null);
  const [page = '', id, tab] = useRoute();
  const guide = useGuide();
  const [fresh, setFresh] = useState(0); // Counts menu clicks, so "New claim" always opens an empty form.

  useEffect(() => { // Keep the user signed in after a page refresh.
    if (!getToken()) return;
    api.me().then(setUser, (e: ApiError) => (e.status === 401 ? setToken(null) : setProblem(e.message))).finally(() => setChecking(false));
  }, []);

  const menu = useRef<HTMLElement>(null);
  useEffect(() => { // On a phone the menu is wider than the screen, so bring the open page into view.
    const m = menu.current, open = m?.querySelector<HTMLElement>('[aria-current=page]');
    if (m && open) m.scrollLeft = open.offsetLeft - m.offsetLeft - (m.clientWidth - open.offsetWidth) / 2;
  }, [page, user]);

  if (checking) return <main><p className="muted" role="status">Loading</p></main>;
  if (!user && !problem && (page === '' || page === 'home')) return <><header className="top guest"><div className="top-in"><a className="brand" href="#/home">RecoverAI</a><button className="btn main" onClick={() => go('sign-in')}>Sign in</button></div></header>
    <Landing start={{ text: 'Sign in', path: 'sign-in' }} /></>;
  if (!user) return <>{problem && <div className="error" role="alert" style={{ margin: 24 }}>{problem}</div>}<Login onSignIn={(u) => go(u.role === 'admin' ? 'people' : usingMock ? '' : 'my-day', () => { setProblem(null); setUser(u); })} /></>;

  // The menu only suggests pages for the role. The API is what allows or refuses access.
  const nav = user.role === 'admin' ? ADMIN_NAV : EMPLOYEE_NAV;
  const AdminPage = Object.hasOwn(ADMIN, page) ? ADMIN[page as keyof typeof ADMIN] : null;
  const demo = !usingMock && user.role !== 'admin';
  // The scroll is for a click on Home while the home page is already open.
  const goHome = () => {
    if (page !== 'home') go('home', () => setFresh((n) => n + 1));
    else window.scrollTo?.({ top: 0, behavior: window.matchMedia?.('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  };
  return <div className={demo && guide.at !== null ? 'with-guide' : undefined}>
    <header className="top"><div className="top-in"><span className="brand">RecoverAI</span>
      <nav aria-label="Main" ref={menu}><button className="home" aria-current={page === 'home' ? 'page' : undefined} onClick={goHome}><Icon name="home" size={18} />Home</button>{nav.map(([path, name]) => <button key={path} aria-current={path === page || (path === '' && page === 'cases') ? 'page' : undefined} onClick={() => go(path, () => setFresh((n) => n + 1))}>{name}</button>)}</nav>
      {demo && guide.at === null && <button className="demo-start" aria-label="Guided demo" onClick={() => guide.show(0)}><Icon name="play" size={18} /><span>Guided demo</span></button>}
      <div className="who"><span className="face" aria-hidden="true">{initials(user.name)}</span><span className="who-name"><b>{user.name}</b>{words(user.role)}</span><button className="link" onClick={() => { void api.signOut().catch(() => {}); setToken(null); go('sign-in', () => setUser(null)); }}>Sign out</button></div></div></header>
    {page === 'home' ? <Landing start={user.role === 'admin' ? { text: 'Open people and access', path: 'people' } : usingMock ? { text: 'Open the case queue', path: '' } : { text: 'Open my day', path: 'my-day' }} onDemo={demo && guide.at === null ? () => guide.show(0) : undefined} onFind={user.role === 'admin' ? undefined : () => go('missed-money')} /> : <main>{page === 'cases' && id ? <CasePage key={id} id={id} open={tab} /> : page === 'new-claim' ? <NewClaim key={fresh} /> : page === 'my-day' && user.role !== 'admin' ? <MyDay key={fresh} user={user} /> : page === 'results' ? <Results /> : page === 'missed-money' ? <Finder /> : page === 'cheat' ? <Cheat /> : AdminPage ? <AdminPage /> : page === '' || page === 'sign-in' ? <Queue /> : <p>This page does not exist. <a href="#/home">Go to the home page</a></p>}</main>}
    {mockLogin && <div className="mock">{usingMock ? 'Mock API with invented data. Changes are lost when you refresh.' : 'Connected to the API on this computer. Invented data only.'}</div>}
    {demo && guide.at !== null && <Guide at={guide.at} show={guide.show} />}
  </div>;
}
