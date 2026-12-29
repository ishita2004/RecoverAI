import { useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type { PaperFile } from '../api/types';
import { words } from '../format';
import { TYPES } from './DocumentUpload';
import { Icon } from './icons';

type Action = 'type' | 'replace' | 'remove';
const CHOICES: [Action, string, string][] = [
  ['replace', 'It is the wrong file', 'Put the right file in its place.'],
  ['type', 'It has the wrong type', 'The file is right, but it was saved as something else.'],
  ['remove', 'It does not belong to this case', 'The agents do not read it any more.'],
];

/** Corrects a paper that was added by mistake. The old file is kept, so nothing is lost. */
export function EditPaper({ caseId, file: f, onDone, onClose }: { caseId: string; file: PaperFile; onDone: (text: string) => void; onClose: () => void }) {
  const [action, setAction] = useState<Action>('replace');
  const [type, setType] = useState(words(f.type).toLowerCase());
  const [file, setFile] = useState<File | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const kind = words(f.type).toLowerCase();

  async function save(e: FormEvent) {
    e.preventDefault();
    if (action === 'replace' && !file) return setError('Choose the right file first.');
    if (action === 'type' && (!type.trim() || type.trim().toLowerCase() === kind)) return setError('Choose another type first.');
    if (f.read && !reason.trim()) return setError('The agents have already read this paper, so write why you change it.');
    setBusy(true); setError(null);
    try {
      const r = await api.editDocument(caseId, f.id, { action, reason: reason.trim(), type: action === 'remove' ? undefined : type.trim().toLowerCase().replace(/\s+/g, '_'), file: action === 'replace' ? file! : undefined });
      onDone(action === 'replace' ? `${f.id} was replaced by ${r.document_id}.` : action === 'type' ? `${f.id} is now saved as ${type.trim().toLowerCase()}.` : `${f.id} was taken off this case.`);
    } catch (err) { setError((err as Error).message); setBusy(false); }
  }

  return <form className="edit-paper" onSubmit={save} aria-label={`Edit ${kind} ${f.id}`} noValidate>
    <fieldset><legend>What is wrong with this paper?</legend>{CHOICES.map(([k, name, text]) => <label key={k} className={k === action ? 'on' : undefined}>
      <input type="radio" name={`edit-${f.id}`} checked={k === action} onChange={() => { setAction(k); setError(null); }} /><span><b>{name}</b>{text}</span></label>)}</fieldset>
    {action === 'replace' && <div className="edit-file"><label className="btn"><Icon name="upload" size={18} />{file ? 'Choose another file' : 'Choose the right file'}
      <input className="hidden" type="file" aria-label="The right file" accept="application/pdf,image/*,text/plain" onChange={(e) => { const x = e.target.files?.[0]; if (x) { setFile(x); setError(null); } e.target.value = ''; }} /></label>{file && <span>{file.name}</span>}</div>}
    {action !== 'remove' && <div><label htmlFor={`type-${f.id}`}>What is it?</label><input id={`type-${f.id}`} className="field" list={`types-${f.id}`} maxLength={60} value={type} onFocus={(e) => e.target.select()} onChange={(e) => setType(e.target.value)} />
      <datalist id={`types-${f.id}`}>{TYPES.map((t) => <option key={t} value={t} />)}</datalist></div>}
    <div><label htmlFor={`why-${f.id}`}>Why?</label><input id={`why-${f.id}`} className="field" maxLength={500} value={reason} placeholder={f.read ? 'Needed, because the agents have read this paper' : 'You can leave this empty'} onChange={(e) => setReason(e.target.value)} /></div>
    {error && <div className="error" role="alert">{error}</div>}
    <div className="btns"><button className="btn main" disabled={busy}>{busy ? 'Saving' : action === 'remove' ? 'Take it off this case' : 'Save the change'}</button><button type="button" className="btn" disabled={busy} onClick={onClose}>Cancel</button></div>
  </form>;
}
