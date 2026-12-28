import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { LetterCheck as Result } from '../api/types';

const count = (n: number) => `${n} ${n === 1 ? 'thing' : 'things'}`;

/** Checks the letter while a person types. `null` until there is an answer, or when this API has no check. */
export function useLetterCheck(proposalId: string, letter: string, on: boolean) {
  const [done, setDone] = useState<{ letter: string; result: Result } | null>(null);
  useEffect(() => {
    if (!on || !letter.trim()) return;
    let live = true;
    const t = setTimeout(() => {
      api.checkLetter(proposalId, letter).then((result) => { if (live && result) setDone({ letter, result }); }, () => { /* The API checks it again when it is approved. */ });
    }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [proposalId, letter, on]);
  const result = on && letter.trim() ? done?.result ?? null : null;
  return { result, checking: !!result && done?.letter !== letter, stop: !!result && done?.letter === letter && result.items.some((i) => i.level === 'must') };
}

function Found({ items }: { items: Result['items'] }) {
  return <ul>{items.map((i) => <li key={i.title + i.quote}><strong>{i.title}</strong>{i.quote && <q>{i.quote}</q>}<span>{i.help}</span></li>)}</ul>;
}

export function LetterCheck({ result, checking, onFix }: { result: Result; checking: boolean; onFix: (letter: string) => void }) {
  const must = result.items.filter((i) => i.level === 'must'), look = result.items.filter((i) => i.level === 'look');
  return <section className={`letter-check ${must.length ? 'must' : look.length ? 'look' : 'fine'}`} aria-label="Letter check" aria-busy={checking}>
    <h3 role="status">{must.length ? `Fix ${count(must.length)} before you approve` : look.length ? 'You can approve it, but look at this first' : 'The letter check found no mistakes'}</h3>
    {must.length > 0 && <Found items={must} />}
    {look.length > 0 && <>{must.length > 0 && <h4>Also worth a look</h4>}<Found items={look} /></>}
    {result.fixed && <button className="btn" disabled={checking} onClick={() => onFix(result.fixed!)}>Fix the easy ones for me</button>}
    {!result.items.length && <p>It looks at amounts, papers, names and empty spaces. Please still read the letter.</p>}
  </section>;
}
