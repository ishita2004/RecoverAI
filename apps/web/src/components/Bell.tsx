import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import type { Notice, Notices } from '../api/types';
import '../bell.css';
import { initials } from '../format';
import { go } from '../hooks';
import { allowed, askToAllow, chime, desktop, every, setSound, soundOn, type Allowed } from '../popups';
import { Empty } from './ui';
import { Icon } from './icons';

const EVERY = 4000, POPUP = 10000, MOST = 3;
const NEEDED: Notice['kind'][] = ['decide', 'stuck'], GROUPS = [['Needs you', true], ['Good to know', false]] as const;
const ICON = { decide: 'hand', stuck: 'warn', limit: 'clock', closed: 'payment' } as const;

const face = (name: string) => (name.trim().includes(' ') ? initials(name.trim()) : name.slice(0, 2)).toUpperCase();

export function ago(iso: string, now = Date.now()) {
  const m = Math.floor((now - Date.parse(iso)) / 60000);
  const of = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'} ago`;
  return m < 1 ? 'Just now' : m < 60 ? of(m, 'minute') : m < 1440 ? of(Math.floor(m / 60), 'hour') : of(Math.floor(m / 1440), 'day');
}

const What = ({ n }: { n: Notice }) => <><span className={`bell-icon ${n.kind}`}><Icon name={ICON[n.kind]} size={18} /></span>
  <span className="bell-text"><b>{n.title}</b><span>{n.name ? `${n.name}, ` : ''}{n.case_id}</span><span>{n.text}</span><small>{ago(n.at)}</small></span></>;

/** One pop-up inside the page. Its time only runs while somebody can see it. */
function Popup({ n, onOpen, onClose }: { n: Notice; onOpen: () => void; onClose: () => void }) {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  const [held, setHeld] = useState(false); // The mouse or the keyboard is on it.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const run = () => { clearTimeout(t); if (!document.hidden && !held) t = setTimeout(() => close.current(), POPUP); };
    run();
    document.addEventListener('visibilitychange', run);
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', run); };
  }, [held]);
  return <div className="bell-popup" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
    <span className="bell-face" aria-hidden="true">{face(n.name ?? 'Case')}<span className={`bell-icon ${n.kind}`}><Icon name={ICON[n.kind]} size={13} /></span></span>
    <span className="bell-text"><b>{n.name ?? n.case_id}</b><span className="bell-what">{n.title}</span><span className="bell-said">{n.text}</span></span>
    <button className="bell-close" aria-label="Close" onClick={onClose}><Icon name="close" size={16} /></button>
    <button className="btn main" onClick={onOpen}>Open {n.case_id}</button></div>;
}

/** Turns the pop-ups outside the page and the sound on and off. */
function PopupSettings() {
  const [may, setMay] = useState<Allowed>(allowed), [sound, setOn] = useState(soundOn), [failed, setFailed] = useState(false);
  const test = () => { chime(); setFailed(!desktop({ id: 'test', title: 'This is a test', text: 'Pop-ups work, also when you are on another page.', name: 'RecoverAI', case_id: 'test' }, true, () => {})); };
  return <div className="bell-settings">
    {may === 'default' && <><p>See pop-ups also when you are on another page, like in Teams.</p><button className="btn main" onClick={() => void askToAllow().then((m) => { setMay(m); if (m === 'granted') test(); })}>Turn on</button></>}
    {may === 'granted' && <><p>Pop-ups outside this page are on.</p><button className="btn" onClick={test}>Show a test</button></>}
    {may === 'denied' && <p>Your browser blocks pop-ups outside this page. Click the icon left of the address, and allow notifications.</p>}
    {failed && <p role="alert">The browser did not show it. Check the notification settings of this computer.</p>}
    <label className="check"><input type="checkbox" checked={sound} onChange={(e) => { setSound(e.target.checked); setOn(e.target.checked); chime(); }} />Play a sound</label></div>;
}

/** What this person should know. `openCase` counts as read. `quiet`: no pop-ups, for example during the guided demo. */
export function Bell({ openCase, quiet }: { openCase?: string; quiet?: boolean }) {
  const [list, setList] = useState<Notices | null>(null);
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState(false); // The question about pop-ups comes first until it is answered.
  const [popups, setPopups] = useState<Notice[]>([]); // Oldest first.
  const known = useRef<Set<string> | null>(null); // Null until the first answer: old notices never pop up.
  const box = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const live = useRef(true);
  const visit = useRef<(n: Notice) => void>(() => {});
  const now = useRef({ openCase, quiet });
  useEffect(() => { now.current = { openCase, quiet }; });

  const take = useCallback((n: Notices | null) => {
    if (!n || !live.current) return;
    const before = known.current;
    known.current = new Set(n.items.map((x) => x.id));
    const { openCase: here, quiet: hush } = now.current;
    // The person sees a case that is open, but only while this page is on the screen.
    const fresh = before && !hush ? n.items.filter((x) => !x.read && !before.has(x.id) && (document.hidden || x.case_id !== here)).reverse() : [];
    setPopups((old) => [...old.filter((p) => n.items.some((x) => x.id === p.id && !x.read)), ...fresh].slice(-MOST)); // When the work is done, it goes.
    if (fresh.length) {
      const outside = document.hidden && fresh.slice(-MOST).map((x) => desktop(x, true, () => visit.current(x))).some(Boolean);
      if (outside || !document.hidden) chime();
    }
    setList(n);
  }, []);
  const load = useCallback(() => api.notices().then(take, () => { /* The next try is a few seconds away. */ }), [take]);
  const read = useCallback((ids: string[]) => { if (ids.length) void api.noticesRead(ids).then(take, () => {}); }, [take]);

  useEffect(() => {
    live.current = true;
    void load();
    const stop = every(EVERY, () => void load()); // Also in the background, for the pop-ups and the number in the browser tab.
    return () => { live.current = false; stop(); };
  }, [load]);

  // The case is open on the screen, so the person sees it anyway.
  const here = list?.items.filter((n) => !n.read && n.case_id === openCase && n.kind !== 'limit').map((n) => n.id).join() ?? '';
  useEffect(() => {
    if (!here) return;
    const seen = () => { if (!document.hidden) read(here.split(',')); };
    seen();
    document.addEventListener('visibilitychange', seen); // When the person comes back to this page.
    return () => document.removeEventListener('visibilitychange', seen);
  }, [here, read]);

  const count = list?.new ?? 0;
  useEffect(() => { document.title = count ? `(${count}) RecoverAI` : 'RecoverAI'; return () => { document.title = 'RecoverAI'; }; }, [count]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key); };
  }, [open]);

  const drop = (id: string) => setPopups((old) => old.filter((p) => p.id !== id));
  useEffect(() => { visit.current = (n) => { setOpen(false); drop(n.id); if (!n.read) read([n.id]); go(`cases/${n.case_id}`); }; });

  if (!list) return null; // This API does not have it.
  const shown = quiet || open ? [] : popups.filter((p) => p.case_id !== openCase);
  return <div className="bell" ref={box}>
    <button className="bell-button" ref={button} aria-expanded={open} aria-label={count ? `Notifications, ${count} new` : 'Notifications'} onClick={() => { setAsk(allowed() === 'default'); setOpen(!open); setPopups([]); }}><Icon name="bell" size={20} />{count > 0 && <span className="bell-count" aria-hidden="true">{count > 9 ? '9+' : count}</span>}</button>
    {open && <section className="bell-list" aria-label="Notifications"><div className="bell-head"><h2>Notifications</h2>{count > 0 && <button className="link" onClick={() => read(list.items.filter((n) => !n.read).map((n) => n.id))}>Mark all as read</button>}</div>
      {ask && <PopupSettings />}
      {list.items.length ? GROUPS.map(([name, needed]) => [name, list.items.filter((n) => NEEDED.includes(n.kind) === needed)] as const).filter(([, items]) => items.length).map(([name, items]) => <div key={name}><h3>{name}</h3><ul>{items.map((n) => <li key={n.id}><button className={n.read ? undefined : 'new'} onClick={() => visit.current(n)}><What n={n} />{!n.read && <span className="bell-dot" role="img" aria-label="New" />}</button></li>)}</ul></div>)
        : <Empty title="Nothing needs you now."><p>I will tell you when something does.</p></Empty>}{!ask && <PopupSettings />}</section>}
    <div className="bell-popups" role="status">{shown.map((n) => <Popup key={n.id} n={n} onOpen={() => visit.current(n)} onClose={() => drop(n.id)} />)}</div>
  </div>;
}
