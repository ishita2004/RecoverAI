import { useCallback, useState, type ReactNode } from 'react';
import { api } from '../api/client';
import type { PaperFile, PaperRow, RemovedPaper } from '../api/types';
import '../desk.css';
import { day, words } from '../format';
import { useLoad } from '../hooks';
import { useMay } from '../roles';
import { EditPaper } from './EditPaper';
import { Icon } from './icons';
import { Empty, Status } from './ui';

/** Opens a paper in its own browser tab. `rel="opener"` lets the new tab keep the sign-in; it only ever opens this website. */
export function NewTab({ caseId, paper, page = 1, quote = '', label, className = 'btn', children }: { caseId: string; paper: string; page?: number; quote?: string; label?: string; className?: string; children: ReactNode }) {
  return <a className={className} href={`#/paper/${[caseId, paper, page, quote].map(encodeURIComponent).join('/')}`} target="_blank" rel="opener" title="Opens in a new tab" aria-label={label && `${label} in a new tab`}>{children}</a>;
}
export const addedText = (f: PaperFile) => [`${f.pages} ${f.pages === 1 ? 'page' : 'pages'}`, f.added_at && `added on ${day(f.added_at)}${f.added_by ? ` by ${f.added_by.replace(/^The /, 'the ')}` : ''}`].filter(Boolean).join(', ');

export const removedText = (r: RemovedPaper) => `${r.new_id ? `${r.new_id} replaced it` : 'Taken off'} on ${day(r.at)}${r.by ? ` by ${r.by}` : ''}.${r.reason ? ` “${r.reason}”` : ''}`;

/** Every file of the case. `onEdit` is only there for a person who may change the papers, and only until our letter goes out. */
function Files({ caseId, files, onEdit }: { caseId: string; files: PaperFile[]; onEdit?: (text: string) => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  return <><h2 className="files-title">All files on this case <span className="muted">{files.length}</span></h2>
    {files.length === 0 && <Empty title="No file has been added yet." />}
    <ul>{files.map((f) => <li key={f.id}><span className="paper-icon"><Icon name={f.type === 'letter' ? 'negotiation' : 'file'} /></span>
      <div><h3>{words(f.type)} <span className="id muted">{f.id}</span></h3><p className="muted">{addedText(f)}</p></div>
      <div className="paper-do"><NewTab caseId={caseId} paper={f.id} label={`Open ${words(f.type).toLowerCase()} ${f.id}`}>Open</NewTab>
        {onEdit && <button className="btn" aria-expanded={editing === f.id} aria-label={`Edit ${words(f.type).toLowerCase()} ${f.id}`} onClick={() => setEditing(editing === f.id ? null : f.id)}>Edit</button>}</div>
      {onEdit && editing === f.id && <EditPaper caseId={caseId} file={f} onClose={() => setEditing(null)} onDone={(text) => { setEditing(null); onEdit(text); }} />}</li>)}</ul></>;
}

/** Papers that were taken off the case. Nothing is deleted. */
function Removed({ caseId, papers }: { caseId: string; papers: RemovedPaper[] }) {
  if (!papers.length) return null;
  return <><h2 className="files-title">No longer on this case <span className="muted">{papers.length}</span></h2><p className="muted small">The agents do not read these any more. They are kept, so everybody can see what was changed.</p>
    <ul>{papers.map((r) => <li key={r.id}><span className="paper-icon"><Icon name="file" /></span><div><h3>{words(r.type)} <span className="id muted">{r.id}</span></h3><p className="muted">{removedText(r)}</p></div>
      <div className="paper-do"><NewTab caseId={caseId} paper={r.id} label={`Open ${words(r.type).toLowerCase()} ${r.id}`}>Open</NewTab></div></li>)}</ul></>;
}

/** A paper was changed after the agents read it, so their answers may be wrong. */
function ReadAgain({ caseId, text, whyNot, onStarted }: { caseId: string; text: string; whyNot: string | null; onStarted: (text: string) => void }) {
  const { may } = useMay();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    setBusy(true); setError(null);
    try { const r = await api.readAgain(caseId); onStarted(`The agents read the papers again. They start in about ${Math.round(r.starts_in_seconds)} seconds.`); } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  return <div className="read-again" role="region" aria-label="Read the papers again"><Icon name="again" size={26} /><div><h3>The agents have not seen this change</h3><p>{text}</p>
    <p className="muted">{whyNot ?? 'They can start again from the first step. Decisions on this case must then be made again. The old ones stay in the history.'}</p>{error && <div className="error" role="alert">{error}</div>}</div>
    {!whyNot && may('edit_papers') && <button className="btn main" disabled={busy} onClick={start}>{busy ? 'Checking the AI model' : 'Read the papers again'}</button>}</div>;
}

/** The papers a case should have. The API uses the same checklist as the Prove agent. */
export function PapersPanel({ caseId, over, onAdded, onAgain }: { caseId: string; over: boolean; onAdded: () => void; onAgain?: (text: string) => void }) {
  const { data, error, reload } = useLoad(useCallback(async () => ({ papers: await api.papers(caseId) }), [caseId]));
  const { may } = useMay();
  const [busy, setBusy] = useState<string | null>(null);
  const [changed, setChanged] = useState<string | null>(null);
  const [said, setSaid] = useState<{ item: string; text: string; bad?: boolean } | null>(null);
  if (!data) return <Status error={error} retry={reload} />;
  if (!data.papers) return <section className="panel"><h2>Papers</h2><p className="muted">This list needs the API on this computer.</p></section>;
  const { items, here, total, other_side: them, locked, removed = [], read_again: again } = data.papers;
  const files = data.papers.files ?? items.flatMap((r) => r.documents.map((d) => ({ ...d, pages: 1, added_at: null, added_by: null })));

  const add = async (row: PaperRow, file?: File, type = row.type) => {
    if (!file) return;
    setBusy(row.item); setSaid(null);
    try {
      const d = await api.addDocument(caseId, file, type!);
      setSaid({ item: row.item, text: `${file.name} was added as ${d.id}.` });
      reload(); onAdded();
    } catch (e) { setSaid({ item: row.item, text: (e as Error).message, bad: true }); }
    setBusy(null);
  };

  const edited = (text: string) => { setChanged(text); reload(); onAdded(); };
  const mayEdit = locked === null && may('edit_papers'); // An API without this feature sends no `locked`.
  return <section className="panel papers" aria-label="Papers">
    {again && <ReadAgain caseId={caseId} text={again.text} whyNot={again.why_not} onStarted={(text) => { reload(); (onAgain ?? edited)(text); }} />}
    <div className="papers-top"><div><h2>{here === total ? 'Everything on the list is here' : over ? 'Papers on this case' : `${total - here} still missing`}</h2>
      <p className="muted">{over ? 'This case is finished, so nothing more is needed.' : here === total ? 'The case has what it needs to prove who caused the accident and how much it cost.' : 'A missing paper does not stop the case, but it makes our side weaker.'}</p></div>
      <p className="papers-count"><b>{here}</b> of {total}<span aria-hidden="true">{items.map((r) => <i key={r.item} className={r.here ? 'on' : ''} />)}</span></p></div>
    <ul>{[...items].sort((a, b) => Number(a.here) - Number(b.here)).map((r) => <li key={r.item} className={r.here ? 'here' : over ? '' : 'gone'}>
      <span className="paper-icon"><Icon name={r.here ? 'eligibility' : 'file'} /></span>
      <div><h3>{r.item} <span className={`tag ${r.here ? 'good' : over ? '' : 'wait'}`}>{r.here ? 'Here' : 'Missing'}</span></h3><p>{r.why}</p>
        {r.type === null && them?.insurer && <p className="muted">{them.name ?? 'The other side'} is insured with <b>{them.insurer}</b>.</p>}
        {!r.here && !over && r.ask && <p className="muted">Who may have it: {r.ask.charAt(0).toLowerCase() + r.ask.slice(1)}.</p>}
        {r.added_later && <p className="muted">Added after the Prove agent worked, so it did not count for the suggested fault share.</p>}
        {said?.item === r.item && <p className={said.bad ? 'field-error' : 'paper-ok'} role={said.bad ? 'alert' : 'status'}>{said.text}</p>}</div>
      <div className="paper-do">{r.documents.map((d) => <NewTab key={d.id} className="link" caseId={caseId} paper={d.id} label={`Open ${d.id}`}>Open {d.id}</NewTab>)}
        {r.type === null && them && <NewTab caseId={caseId} paper="other-side" label={`Open ${r.item.toLowerCase()}`}>Open</NewTab>}
        {r.type === null && !over && r.documents.length === 0 && may('add_papers') && <label className={`btn ${busy ? 'off' : ''}`}><Icon name="upload" size={18} />{busy === r.item ? 'Adding' : 'Add their policy'}
          <input className="hidden" type="file" disabled={busy !== null} aria-label="Add their insurance policy" accept="application/pdf,image/*,text/plain" onChange={(e) => { void add(r, e.target.files?.[0], 'third_party_policy'); e.target.value = ''; }} /></label>}
        {!r.here && !over && r.type && may('add_papers') && <label className={`btn ${busy ? 'off' : ''}`}><Icon name="upload" size={18} />{busy === r.item ? 'Adding' : 'Add it'}
          <input className="hidden" type="file" disabled={busy !== null} aria-label={`Add ${r.item.toLowerCase()}`} accept="application/pdf,image/*,text/plain" onChange={(e) => { void add(r, e.target.files?.[0]); e.target.value = ''; }} /></label>}</div></li>)}</ul>
    <p className="muted small">A fixed check looks at the type each file was saved as. It does not check what is written inside, so please read the originals.</p>
    {changed && <div className="ok" role="status">{changed}</div>}
    <Files caseId={caseId} files={files} onEdit={mayEdit ? edited : undefined} />
    {locked && files.length > 0 && may('edit_papers') && <p className="muted small">{locked}</p>}
    <Removed caseId={caseId} papers={removed} /></section>;
}
