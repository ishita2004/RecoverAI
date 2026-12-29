import { otherSideUrl } from '../api/client';
import type { Talk } from '../api/types';
import { inr, time, words } from '../format';

type Entry = Talk['talk'][number];
const KIND: Record<Entry['kind'], string> = { send_demand: 'Our demand letter', send_reply: 'Our answer', send_reminder: 'Our reminder', court_notice: 'Our court notice', reply: 'Their reply', offer: 'Their offer', payment: 'Their payment' };

/** The letter that one of our answers belongs to, shown right above that answer. */
export function TheirLetter({ talk, proposalId }: { talk: Talk; proposalId: string }) {
  const letter = talk.talk.find((m) => m.document_id && m.document_id === talk.answers[proposalId]);
  if (!letter) return null;
  return <section className="they-wrote" aria-label="What the other side wrote"><p><b>{letter.kind === 'offer' ? `They offer ${inr(letter.amount_minor)}` : 'They wrote'}</b> <span className="muted">{time(letter.at)} UTC</span></p><blockquote>{letter.text}</blockquote></section>;
}

export function LettersPanel({ talk, name, caseId }: { talk: Talk; name?: string; caseId: string }) {
  return <section className="panel"><div className="head" style={{ marginBottom: 18 }}><h2 style={{ margin: 0 }}>Letters with {name ?? 'the other side'}</h2>
    {otherSideUrl && <a className="btn" href={`${otherSideUrl}#${caseId}`} target="_blank" rel="noreferrer">Play the other side</a>}</div>
    <ol className="talk">{talk.talk.map((m, i) => <li key={m.at + i} className={m.from === 'us' ? 'ours' : undefined}><p className="meta"><b>{KIND[m.kind]}</b><span>{time(m.at)} UTC</span></p>
      <div className="page">{m.kind === 'payment' ? `${inr(m.amount_minor)} arrived.` : m.text}</div>
      {m.attached.length > 0 && <p className="attached">Attached: {m.attached.map((d) => <span key={d.id} className="tag">{words(d.type)} {d.id}</span>)}</p>}</li>)}</ol></section>;
}
