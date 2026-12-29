import type { Caution, Evidence } from '../api/types';
import { words } from '../format';
import { Icon, type IconName } from './icons';

const ICONS: Record<Caution['key'], IconName> = { same_insurer: 'same', not_covered: 'eligibility', injury: 'injury', no_proof: 'search', papers_differ: 'differ', copied_paper: 'copy', waiver: 'hand', paper_changed: 'again' };

/** Special situations found by fixed checks in the API. They never decide: they tell a person what to settle first. */
export function Cautions({ items, onSource }: { items: Caution[]; onSource: (e: Evidence) => void }) {
  if (!items.length) return null;
  return <section className="cautions" aria-label="Look closer">
    <h2>{items.length === 1 ? 'One thing to settle first' : `${items.length} things to settle first`}</h2>
    <ul>{items.map((c) => <li key={c.key}><span className="caution-icon"><Icon name={ICONS[c.key] ?? 'warn'} size={26} /></span>
      <div><h3>{c.title}</h3><p>{c.text}</p>
        {c.sources.length > 0 && <p className="quotes">{c.sources.map((s) => <button key={s.document_id + s.page + s.fact} className="link" onClick={() => onSource(s)}>“{s.fact}” <span className="id">{s.document_id}</span></button>)}</p>}</div>
      <div className="todo"><span>What to do. {words(c.who)}</span><p>{c.action}</p></div></li>)}</ul>
    <p className="muted small">Fixed checks found this in the documents, not the AI. They can miss something, so please read the originals.</p></section>;
}
