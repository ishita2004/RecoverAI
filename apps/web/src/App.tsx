import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { api, ApiError, getToken, mockLogin, setToken, usingMock } from './api/client';
import type { Role, User } from './api/types';
import { AskPanel } from './components/AskPanel';
import { Bell } from './components/Bell';
import { Guide, useGuide } from './components/Guide';
import { Icon } from './components/icons';
import { Logo } from './components/Logo';
import { Movement } from './components/Movement';
import { Rover } from './components/Rover';
import { Empty } from './components/ui';
import { initials, words } from './format';
import { go, useRoute } from './hooks';
import { ADMIN } from './pages/Admin';
import { CasePage } from './pages/CasePage';
import { Cheat } from './pages/Cheat';
import { Finder } from './pages/Finder';
import { Guides } from './pages/Guides';
import { Login } from './pages/Login';
import { MyDay } from './pages/MyDay';
import { NewClaim } from './pages/NewClaim';
import { PaperTab } from './pages/PaperTab';
import { Queue } from './pages/Queue';
import { Results } from './pages/Results';
import { loadNewVersion } from './update';
import { NightLanding as Landing } from './world/Page';
import { Me, mayOpen, startPage, WORK } from './roles';
import { glideTo } from './glide';

/** Three home pages. Everybody sees the drive through the night. The second one, the bright valley, and the third one, the flat street, have only an address, until it is decided if they stay. */
const HOMES = ['home', 'home-2', 'home-3'];
const Valley = lazy(() => import('./valley/Page').then((m) => ({ default: m.Landing }))), Street = lazy(() => import('./street/Page').then((m) => ({ default: m.StreetLanding })));
const Home = ({ page, ...rest }: { page: string; /** Only the second and the third page have a button for the old claims. */ onFind?: () => void } & Parameters<typeof Landing>[0]) => { const Page = page === 'home-2' ? Valley : page === 'home-3' ? Street : Landing; return <Suspense fallback={<main className="loading" />}><Page {...rest} /></Suspense>; };
const KNOWN = new Set(['', 'cases', ...Object.values(WORK).flatMap((w) => w.pages.map(([path]) => path))]);
/** The mock API has no My day. */
const startOf = (role: Role) => { const page = startPage(role); return usingMock && page === 'my-day' ? '' : page; };

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(getToken() !== null);
  const [problem, setProblem] = useState<string | null>(null);
  const [page = '', id, tab, ...rest] = useRoute();
  const guide = useGuide();
  const [samples, setSamples] = useState(false); // The tour walks through the sample cases, so without them there is no tour.
  const [fresh, setFresh] = useState(0); // Counts menu clicks, so "New claim" always opens an empty form.

  useEffect(() => { void loadNewVersion(); }, [page, id, user?.id]);

  useEffect(() => { // Keep the user signed in after a page refresh.
    if (!getToken()) return;
    api.me().then(setUser, (e: ApiError) => (e.status === 401 ? setToken(null) : setProblem(e.message))).finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    if (user?.role === 'specialist' && !usingMock) api.cases().then((all) => setSamples(all.some((c) => c.id === 'C-1038')), () => {});
  }, [user]);

  useEffect(() => {
    const out = (e: Event) => { setUser(null); setProblem((e as CustomEvent<string>).detail); };
    window.addEventListener('signed-out', out);
    return () => window.removeEventListener('signed-out', out);
  }, []);

  const menu = useRef<HTMLElement>(null);
  useEffect(() => { // On a phone the menu is wider than the screen, so bring the open page into view.
    const m = menu.current, open = m?.querySelector<HTMLElement>('[aria-current=page]');
    if (m && open) m.scrollLeft = open.offsetLeft - m.offsetLeft - (m.clientWidth - open.offsetWidth) / 2;
  }, [page, user]);

  if (checking) return <main><p className="muted" role="status">Loading</p></main>;
  if (!user && !problem && (page === '' || HOMES.includes(page))) return <><header className="top guest"><div className="top-in"><a className="brand" href="#/home"><Logo />RecoverAI</a><button className="btn main" onClick={() => go('sign-in')}>Sign in</button></div></header>
    <Home page={page} start={{ text: 'Sign in', path: 'sign-in' }} /></>;
  if (!user) return <>{problem && <div className="error" role="alert" style={{ margin: 24 }}>{problem}</div>}<Login onSignIn={(u) => go(page === 'paper' ? window.location.hash.slice(2) : startOf(u.role), () => { setProblem(null); setUser(u); })} /></>;

  if (page === 'paper' && id && tab) return <Me value={user}><PaperTab caseId={id} paper={tab} page={Number(rest[0]) || 1} quote={rest[1] ?? ''} /></Me>; // A paper in its own browser tab.

  // The menu only suggests pages for the role. The API is what allows or refuses access.
  const nav = WORK[user.role].pages;
  const AdminPage = Object.hasOwn(ADMIN, page) ? ADMIN[page as keyof typeof ADMIN] : null;
  const demo = !usingMock && user.role === 'specialist' && samples; // The tour is the work of the specialist.
  const bell = !usingMock && user.role !== 'admin'; // The admin decides nothing about cases.
  const open = mayOpen(user.role, page) || (demo && guide.at !== null); // The tour also shows pages of other roles.
  const start = startOf(user.role);
  // The scroll is for a click on Home while the home page is already open.
  const goHome = () => {
    if (!HOMES.includes(page)) go('home', () => setFresh((n) => n + 1));
    else glideTo(0);
  };
  return <Me value={user}><div className={demo && guide.at !== null ? 'with-guide' : undefined}>
    <header className="top"><div className="top-in"><span className="brand"><Logo />RecoverAI</span>
      <nav aria-label="Main" ref={menu}><button className="home" aria-current={HOMES.includes(page) ? 'page' : undefined} onClick={goHome}><Icon name="home" size={18} />Home</button>{nav.map(([path, name]) => <button key={path} aria-current={path === page || (path === '' && page === 'cases') ? 'page' : undefined} onClick={() => go(path, () => setFresh((n) => n + 1))}>{name}</button>)}</nav>
      {demo && guide.at === null && <button className="demo-start" aria-label="Guided demo" onClick={() => guide.show(0)}><Icon name="play" size={18} /><span>Guided demo</span></button>}
      <div className="who">{bell && <Bell key={user.id} openCase={page === 'cases' ? id : undefined} quiet={guide.at !== null} />}<span className="face" aria-hidden="true">{initials(user.name)}</span><span className="who-name"><b>{user.name}</b>{words(user.role)}</span><button className="link" onClick={() => { void api.signOut().catch(() => {}); setToken(null); go('sign-in', () => setUser(null)); }}>Sign out</button></div></div></header>
    {HOMES.includes(page) ? <Home page={page} start={{ text: `Open ${nav.find(([p]) => p === start)![1].toLowerCase()}`, path: start }} onFind={mayOpen(user.role, 'missed-money') ? () => go('missed-money') : undefined} /> : <main>{!open && KNOWN.has(page) ? <section className="panel"><Rover mood="sorry" size={76} /><h1>This page is not for your role</h1><p>{words(user.role)}: {WORK[user.role].does.replace(/^./, (x) => x.toLowerCase())}.</p><button className="btn main" onClick={() => go(start)}>Go to {nav.find(([p]) => p === start)![1].toLowerCase()}</button></section> : page === 'cases' && id ? <CasePage key={id} id={id} open={tab} /> : page === 'new-claim' ? <NewClaim key={fresh} /> : page === 'my-day' ? <MyDay key={fresh} user={user} /> : page === 'results' ? <Results /> : page === 'missed-money' ? <Finder /> : page === 'cheat' ? <Cheat /> : page === 'guides' ? <Guides id={id} part={tab} /> : AdminPage ? <AdminPage /> : page === '' || page === 'sign-in' || page === 'cases' ? <Queue /> : <section className="panel"><Empty big mood="sorry" title="This page does not exist."><p>I looked everywhere, but there is nothing at this address.</p><button className="btn main" onClick={() => go('home')}>Go to the home page</button></Empty></section>}</main>}
    {!HOMES.includes(page) && <Movement />}
    {mockLogin && <div className="mock">{usingMock ? 'Mock API with invented data. Changes are lost when you refresh.' : 'Connected to the API on this computer. Invented data only.'}</div>}
    {!usingMock && guide.at === null && !HOMES.includes(page) && <AskPanel key={user.id} user={user} openCase={page === 'cases' ? id : undefined} />}
    {demo && guide.at !== null && <Guide at={guide.at} show={guide.show} />}
  </div></Me>;
}
