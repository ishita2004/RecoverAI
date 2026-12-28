import { useCallback, useState } from 'react';
import { api } from '../api/client';
import type { Evidence, PaperRow } from '../api/types';
import '../desk.css';
import { useLoad } from '../hooks';
import { useMay } from '../roles';
import { Icon } from './icons';
import { Status } from './ui';

/** The papers a case should have. The API uses the same checklist as the Prove agent. */
export function PapersPanel({ caseId, over, onSource, onAdded }: { caseId: string; over: boolean; onSource: (e: Evidence) => void; onAdded: () => void }) {
  const { data, error, reload } = useLoad(useCallback(async () => ({ papers: await api.papers(caseId) }), [caseId]));
  const { may } = useMay();
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<{ item: string; text: string; bad?: boolean } | null>(null);
  if (!data) return <Status error={error} retry={reload} />;
  if (!data.papers) return <section className="panel"><h2>Papers</h2><p className="muted">This list needs the API on this computer.</p></section>;
  const { items, here, total } = data.papers;

  const add = async (row: PaperRow, file?: File) => {
    if (!file) return;
    setBusy(row.item); setSaid(null);
    try {
      const d = await api.addDocument(caseId, file, row.type!);
      setSaid({ item: row.item, text: `${file.name} was added as ${d.id}.` });
      reload(); onAdded();
    } catch (e) { setSaid({ item: row.item, text: (e as Error).message, bad: true }); }
    setBusy(null);
  };

  return <section className="panel papers" aria-label="Papers">
    <div className="papers-top"><div><h2>{here === total ? 'Everything on the list is here' : over ? 'Papers on this case' : `${total - here} still missing`}</h2>
      <p className="muted">{over ? 'This case is finished, so nothing more is needed.' : here === total ? 'The case has what it needs to prove who caused the accident and how much it cost.' : 'A missing paper does not stop the case, but it makes our side weaker.'}</p></div>
      <p className="papers-count"><b>{here}</b> of {total}<span aria-hidden="true">{items.map((r) => <i key={r.item} className={r.here ? 'on' : ''} />)}</span></p></div>
    <ul>{[...items].sort((a, b) => Number(a.here) - Number(b.here)).map((r) => <li key={r.item} className={r.here ? 'here' : over ? '' : 'gone'}>
      <span className="paper-icon"><Icon name={r.here ? 'eligibility' : 'file'} /></span>
      <div><h3>{r.item} <span className={`tag ${r.here ? 'good' : over ? '' : 'wait'}`}>{r.here ? 'Here' : 'Missing'}</span></h3><p>{r.why}</p>
        {!r.here && !over && r.ask && <p className="muted">Who may have it: {r.ask.charAt(0).toLowerCase() + r.ask.slice(1)}.</p>}
        {r.added_later && <p className="muted">Added after the Prove agent worked, so it did not count for the suggested fault share.</p>}
        {said?.item === r.item && <p className={said.bad ? 'field-error' : 'paper-ok'} role={said.bad ? 'alert' : 'status'}>{said.text}</p>}</div>
      <div className="paper-do">{r.documents.map((d) => <button key={d.id} className="link" onClick={() => onSource({ document_id: d.id, page: 1, fact: '' })}>Open {d.id}</button>)}
        {!r.here && !over && r.type && may('add_papers') && <label className={`btn ${busy ? 'off' : ''}`}><Icon name="upload" size={18} />{busy === r.item ? 'Adding' : 'Add it'}
          <input className="hidden" type="file" disabled={busy !== null} aria-label={`Add ${r.item.toLowerCase()}`} accept="application/pdf,image/*,text/plain" onChange={(e) => { void add(r, e.target.files?.[0]); e.target.value = ''; }} /></label>}</div></li>)}</ul>
    <p className="muted small">A fixed check looks at the type each file was saved as. It does not check what is written inside, so please read the originals.</p></section>;
}
