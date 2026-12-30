import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import type { AssistantAnswer, AssistantHello, AssistantSource, Evidence, User } from '../api/types';
import { words } from '../format';
import { go } from '../hooks';
import '../ask.css';
import { DocumentViewer } from './DocumentViewer';
import { Icon } from './icons';
import { type Mood, Rover } from './Rover';

interface Turn { id: number; question: string; about?: string; answer?: AssistantAnswer; error?: string }
const FROM: Record<AssistantAnswer['kind'], string> = { ai: 'Written by AI from these sources', records: 'From the records', not_found: 'Not in the papers or guides', refused: 'Not possible here', talk: '' };
/** The API adds "Case C-1031, " for places where the case is not clear. Here the case stands above the answer. */
const short = (label: string, about?: string | null) => { const t = about ? label.replace(`Case ${about}, `, '') : label; return t.charAt(0).toUpperCase() + t.slice(1); };

function Answer({ turn, onPaper, onLeave }: { turn: Turn; onPaper: (s: Evidence) => void; onLeave: () => void }) {
  const [more, setMore] = useState<number | null>(null); // The source whose words are open.
  if (turn.error) return <div className="error" role="alert">{turn.error}</div>;
  const a = turn.answer;
  if (!a) return <p className="ask-wait"><i /><i /><i /><span className="hidden">Looking in the papers and records</span></p>;
  const open = a.sources.find((s) => s.n === more);
  const number = (n: number) => { const s = a.sources.find((x) => x.n === n)!; return <button key={n} className="ask-n" aria-label={`Source ${n}, ${s.label}`} aria-expanded={more === n} onClick={() => setMore(more === n ? null : n)}>{n}</button>; };
  const visit = (s: AssistantSource) => { onLeave(); go(s.path!); };
  return <div className={`ask-answer ${a.kind}`}>
    {a.answer.length > 1 && a.kind !== 'ai' ? <ul>{a.answer.map((x) => <li key={x.text}>{x.text}{'\u00a0'}{x.sources.map(number)}</li>)}</ul> : a.answer.map((x) => <p key={x.text}>{x.text}{'\u00a0'}{x.sources.map(number)}</p>)}
    {a.ask.length > 0 && <p className="ask-people">{a.ask.map((p) => <span className="tag" key={p.name}>{p.name}, {p.role}</span>)}</p>}
    {open && <div className="ask-proof"><b>{open.label}</b><blockquote>{open.source?.fact ?? open.text}</blockquote>
      {open.source ? <button className="link" onClick={() => onPaper(open.source!)}>See it in the paper</button> : open.path && <button className="link" onClick={() => visit(open)}>{open.path.startsWith('guides/') ? 'Read it in the guide' : 'Open this page'}</button>}</div>}
    {a.note && <p className="ask-note">{a.note}</p>}
    {a.kind !== 'talk' && <p className="ask-from"><span className={`tag ${a.kind === 'ai' ? 'wait' : a.kind === 'records' ? 'good' : ''}`}>{FROM[a.kind]}</span>{[...new Set(a.sources.map((s) => short(s.label, a.case_id)))].slice(0, 3).map((l) => <span key={l}>{l}</span>)}</p>}
    {!!a.steps?.length && <details className="ask-steps"><summary>How I found this</summary><ol>{a.steps.map((x) => <li key={x}>{x}</li>)}</ol></details>}
  </div>;
}

/** One number for each talk. crypto.randomUUID is missing on pages without https, except on this computer. */
const newTalk = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Ask RecoverAI: a button in the corner, and a panel beside the page. The API decides what this person may hear. */
export function AskPanel({ user, openCase }: { user: User; openCase?: string }) {
  const [hello, setHello] = useState<AssistantHello | null>(null);
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [paper, setPaper] = useState<Evidence | null>(null);
  const button = useRef<HTMLButtonElement>(null), field = useRef<HTMLInputElement>(null), end = useRef<HTMLDivElement>(null), panel = useRef<HTMLElement>(null);
  const [talk] = useState(newTalk);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  useEffect(() => {
    let here = true;
    api.assistant(openCase).then((h) => { if (here) setHello(h); }, () => {});
    return () => { here = false; };
  }, [openCase]);

  const close = useCallback(() => { setOpen(false); setPaper(null); requestAnimationFrame(() => button.current?.focus()); }, []);
  useEffect(() => {
    if (!open) return;
    document.body.classList.add('asking');
    field.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && panel.current?.contains(document.activeElement)) close(); };
    document.addEventListener('keydown', key);
    return () => { document.body.classList.remove('asking'); document.removeEventListener('keydown', key); };
  }, [open, close]);

  const last = turns.at(-1);
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); }, [last?.id, last?.answer]);

  const waiting = !!last && !last.answer && !last.error;
  const ask = (question: string) => {
    const q = question.trim();
    if (q.length < 2 || waiting) return;
    const turn: Turn = { id: (last?.id ?? 0) + 1, question: q, about: openCase };
    const before = last?.about === openCase ? last?.question : undefined; // "Why?" belongs to the question before, on the same page.
    const done = (more: Partial<Turn>) => { if (live.current) setTurns((old) => old.map((t) => (t.id === turn.id ? { ...t, ...more } : t))); };
    setTurns((old) => [...old, turn].slice(-30));
    setText('');
    setPaper(null);
    api.askAssistant(q, openCase, before, talk).then((answer) => done({ answer }), (e: Error) => done({ error: e.message }));
  };
  const send = (e: FormEvent) => { e.preventDefault(); ask(text); };

  if (!hello) return null; // This API does not have it.
  const mood: Mood = waiting ? 'thinking' : last?.error || last?.answer?.kind === 'not_found' || last?.answer?.kind === 'refused' ? 'sorry' : 'happy';
  const ideas = last?.answer && last.about === openCase ? last.answer.follow : hello.questions;
  return <>
    {!open && <button className="ask-open" ref={button} aria-expanded={false} onClick={() => setOpen(true)}><Rover size={38} />Ask Rover</button>}
    {open && <aside className="ask-panel" aria-label="Ask Rover" ref={panel}>
      <header><Rover mood={mood} size={58} /><div><h2>Ask Rover</h2><p>For {user.name}, {words(user.role).toLowerCase()}{hello.case_id ? <>, about <b>{hello.case_id}</b></> : null}</p></div>
        <button className="ask-close" aria-label="Close" onClick={close}><Icon name="close" size={18} /></button></header>
      <div className="ask-talk">
        {paper ? <div className="ask-paper"><button className="link" onClick={() => setPaper(null)}>Back to the answer</button><DocumentViewer source={paper} /></div> : <>
          <div className="ask-hello"><p>I am Rover, the helper of RecoverAI. {hello.about}</p><p className="muted">I show where every answer comes from. I only read, so I never approve or send anything.</p>{!!hello.guides && <p className="muted">I also know the <a href="#/guides">{hello.guides} company guides</a> for your role.</p>}</div>
          <div aria-live="polite">{turns.map((t) => <div className="ask-turn" key={t.id} ref={t === last ? end : undefined}><p className="ask-question">{t.question}{t.about && t.about !== openCase && <small>{t.about}</small>}</p><Answer turn={t} onPaper={setPaper} onLeave={() => { if (window.innerWidth < 1100) close(); }} /></div>)}</div>
          {!waiting && <div className="ask-ideas" aria-label="Questions you can ask" role="group">{ideas.map((q) => <button key={q} onClick={() => ask(q)}>{q}</button>)}</div>}
        </>}
      </div>
      <form onSubmit={send}><input ref={field} aria-label="Your question" placeholder={hello.case_id ? `Ask about ${hello.case_id}` : 'Ask a question'} maxLength={400} value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn main" aria-label="Send the question" disabled={waiting || text.trim().length < 2}><Icon name="arrow" size={18} /></button></form>
    </aside>}
  </>;
}
