import { useCallback, useEffect } from 'react';
import { api } from '../api/client';
import { Icon } from '../components/icons';
import { Empty, Status } from '../components/ui';
import '../guides.css';
import { words } from '../format';
import { useLoad } from '../hooks';

/** One guide. `part` is in the address when a person comes from an answer of the assistant, for example #/guides/G-2/waiver. */
function OneGuide({ id, part }: { id: string; part?: string }) {
  const { data, error, reload } = useLoad(useCallback(() => api.guide(id), [id]));
  useEffect(() => { if (data && part) document.getElementById(`part-${part}`)?.scrollIntoView?.({ block: 'center' }); }, [data, part]);
  if (!data) return <><a className="link" href="#/guides">Back to the guides</a><Status error={error} retry={reload} /></>;
  return <><a className="link" href="#/guides">Back to the guides</a>
    <h1>{data.title}</h1><p className="muted">{data.about}. For {data.roles.map((r) => words(r).toLowerCase()).join(', ')}.</p>
    <article className="panel guide-text">{data.parts.map((p) => <section key={p.key} id={`part-${p.key}`} className={p.key === part ? 'found' : undefined}><h2>{p.title}</h2><p>{p.text}</p></section>)}</article></>;
}

/** The company guides: what the assistant knows besides the claims. The API decides which ones this role may open. */
export function Guides({ id, part }: { id?: string; part?: string }) {
  const { data, error, reload } = useLoad(api.guides);
  if (id) return <OneGuide key={id} id={id} part={part} />;
  if (error) return <Status error={error} retry={reload} />;
  const mine = data?.items.filter((g) => g.mine) ?? [], others = data?.items.filter((g) => !g.mine) ?? [];
  return <><h1>Guides</h1><p className="muted">The rules and explanations for your role. Rover uses them too, and shows the part it used.</p>
    {data && !mine.length && <section className="panel"><Empty title="There are no guides here." mood="sorry" /></section>}
    <ul className="guide-list">{mine.map((g) => <li key={g.id}><a className="panel" href={`#/guides/${g.id}`}><Icon name="file" size={22} /><span><b>{g.title}</b><span>{g.about}</span><small>{g.parts.length} parts</small></span></a></li>)}</ul>
    {others.length > 0 && <p className="muted small">For other roles: {others.map((g) => `${g.title} (${g.roles.filter((r) => r !== 'compliance').map((r) => words(r).toLowerCase()).join(', ')})`).join('; ')}.</p>}</>;
}
