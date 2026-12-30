import { useCallback, useEffect, useState } from 'react';
import { go } from '../hooks';
import '../wow.css';

interface Stop { title: string; path: string; look?: string; say: string; act?: string }
/** The tour, in the order of the talk. No amounts here, because the cases can change during a demo. */
export const STOPS: Stop[] = [
  { title: 'The work list', path: '', say: 'Insurers often pay a claim and forget that somebody else caused the accident. This page shows every case where we can get that money back, and what a person must decide next.' },
  { title: 'Missed money', path: 'missed-money', say: 'These are 500 old claims that were paid and closed. Let us see if anybody forgot to ask for the money.', act: 'Press Find missed money.' },
  { title: 'Six agents', path: 'cases/C-1038', look: '.agents', say: 'A truck hit our customer from behind. Six agents work on the case one after the other, and they stop when a person must decide.' },
  { title: 'The accident', path: 'cases/C-1038/accident', look: '.replay', say: 'The app turns the words of the police report into a drawing. Every moment comes from a real sentence.', act: 'Click a sentence on the right.' },
  { title: 'What if?', path: 'cases/C-1038/money', look: '.whatif', say: 'What if we are only partly right? Fixed rules calculate the money, never the AI.', act: 'Move the first slider to the left.' },
  { title: 'A person decides', path: 'cases/C-1038/decision', look: '.two', say: 'The agent wrote this letter, but it cannot send it. Every fact has its source beside it, and a person approves.' },
  { title: 'Before you send', path: 'cases/C-1038/decision', look: '.before-send', say: 'Before a person approves the first letter, the app shows what the other side may say against us, and what would help.', act: 'Click the link to see the sentence in the document.' },
  { title: 'Two witnesses', path: 'cases/C-1055/accident', look: '.replay', say: 'Here two witnesses tell two different stories. The app does not pick one. It shows both, and a person decides.', act: 'Switch between the two witnesses.' },
  { title: 'An offer', path: 'cases/C-1031', look: '.deal', say: 'The other side offers less money. Compliance decides about it and signs, and a manager must approve the settlement.' },
  { title: 'Try to cheat it', path: 'cheat', say: 'Now it is your turn. Give the AI an order, change an amount, or rewrite the past.', act: 'Let the audience type something.' },
  { title: 'The result', path: 'results', say: 'This is what it brings: the money that came back, and the money that is still open. The agents prepare, the rules calculate, and people decide.' },
];

const KEY = 'recoverai_demo';
/** The place in the tour, or null when it is off. It survives a refresh of the page. */
export function useGuide() {
  const [at, setAt] = useState<number | null>(() => { const n = Number(sessionStorage.getItem(KEY) ?? NaN); return Number.isInteger(n) && STOPS[n] ? n : null; });
  const show = useCallback((n: number | null) => {
    if (n === null) sessionStorage.removeItem(KEY); else { sessionStorage.setItem(KEY, String(n)); go(STOPS[n].path); }
    setAt(n);
  }, []);
  return { at, show };
}

export function Guide({ at, show }: { at: number; show: (n: number | null) => void }) {
  const stop = STOPS[at], last = at === STOPS.length - 1;
  useEffect(() => { // The page may still be loading, so look for the right part for a few seconds.
    if (!stop.look) return;
    let tries = 0;
    const t = setInterval(() => {
      const part = document.querySelector(stop.look!);
      if (part || ++tries > 40) clearInterval(t);
      part?.scrollIntoView?.({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
    }, 200);
    return () => clearInterval(t);
  }, [stop]);
  return <aside className="guide" aria-label="Guided demo"><div aria-live="polite"><h2><span>{at + 1} of {STOPS.length}</span>{stop.title}</h2><p>{stop.say}</p>{stop.act && <p className="do">{stop.act}</p>}</div>
    <div className="btns"><button className="btn" onClick={() => show(null)}>End</button><button className="btn" disabled={at === 0} onClick={() => show(at - 1)}>Back</button><button className="btn main" onClick={() => show(last ? null : at + 1)}>{last ? 'Finish' : 'Next'}</button></div></aside>;
}
