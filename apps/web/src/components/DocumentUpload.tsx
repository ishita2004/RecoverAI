import { useRef, useState, type DragEvent } from 'react';
import { api } from '../api/client';
import { useMay } from '../roles';
import { Icon } from './icons';

// The list of types is still open (Q-O5), so other names are allowed.
export const TYPES = ['claim notes', 'police report', 'policy', 'photo', 'repair bill', 'witness statement', 'policyholder statement', 'other driver statement', 'third party policy', 'medical report'];
const HINTS: [RegExp, string][] = [
  [/(third|other|tp).*polic|polic.*(third|other)/, 'third party policy'], [/police|fir\b|accident report/, 'police report'], [/witness/, 'witness statement'], [/(other driver|third party).*statement/, 'other driver statement'],
  [/statement/, 'policyholder statement'], [/policy/, 'policy'], [/medical|hospital|injur/, 'medical report'], [/invoice|bill|repair|estimate/, 'repair bill'], [/photo|image|img|dsc|\.(png|jpe?g|webp|gif)$/, 'photo'], [/claim|note/, 'claim notes']];
/** A first guess from the file name. The person can always change it. */
export const guessType = (name: string) => HINTS.find(([p]) => p.test(name.toLowerCase().replace(/[_-]+/g, ' ')))?.[1] ?? '';

interface Item { key: number; file: File; type: string; state: 'new' | 'sending' | 'added' | 'failed'; text?: string }

/** Takes many files at once. They are sent one by one, because the API takes one file per request. `first` is a file that was chosen before. */
export function DocumentUpload({ caseId, onAdded, waiting, first }: { caseId: string; onAdded?: () => void; waiting?: boolean; first?: { file: File; type: string } }) {
  const { may } = useMay();
  const [items, setItems] = useState<Item[]>(first ? [{ key: 0, ...first, state: 'new' }] : []);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const next = useRef(1);
  const change = (key: number, more: Partial<Item>) => setItems((all) => all.map((x) => (x.key === key ? { ...x, ...more } : x)));
  const add = (files: FileList | null) => { const more = [...(files ?? [])].map((file): Item => ({ key: next.current++, file, type: guessType(file.name), state: 'new' })); if (more.length) setItems((all) => [...all, ...more]); };
  const open = items.filter((x) => x.state === 'new' || x.state === 'failed');

  async function send() {
    const untyped = open.filter((x) => !x.type.trim());
    untyped.forEach((x) => change(x.key, { state: 'failed', text: 'Say what this file is first.' }));
    if (untyped.length) return;
    setBusy(true);
    for (const x of open) {
      change(x.key, { state: 'sending', text: undefined });
      try {
        const d = await api.addDocument(caseId, x.file, x.type.trim().toLowerCase().replace(/\s+/g, '_'));
        change(x.key, { state: 'added', text: `${x.file.name} was added as ${d.id}.` });
      } catch (err) { change(x.key, { state: 'failed', text: (err as Error).message }); }
    }
    setBusy(false);
    onAdded?.();
  }

  if (!may('add_papers')) return null;
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); if (!busy) add(e.dataTransfer.files); };
  return <section className="panel upload"><h2>Add documents</h2><p className="muted small">Add a paper that is still missing.{waiting && ' The suggestion above does not change by itself. To have the new paper read too, reject the suggestion and press Try again.'}</p>
    <label className={`drop ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
      <Icon name="upload" size={30} /><span><b>Drop files here, or choose them</b>PDF, image or text, up to 10 MB each</span>
      <input type="file" multiple disabled={busy} aria-label="Files" accept="application/pdf,image/*,text/plain" onChange={(e) => { add(e.target.files); e.target.value = ''; }} /></label>
    {items.length > 0 && <ul className="files">{items.map((x) => <li key={x.key} className={x.state}><Icon name="file" />
      <span className="file-name">{x.file.name}</span>
      {x.state === 'added' ? <span className="tag good">Added</span> : <>
        <input className="field" list="doc-types" aria-label={`What is ${x.file.name}?`} placeholder="What is it?" value={x.type} disabled={busy} onChange={(e) => change(x.key, { type: e.target.value, state: 'new', text: undefined })} />
        <button className="link" disabled={busy} aria-label={`Remove ${x.file.name}`} onClick={() => setItems((all) => all.filter((y) => y.key !== x.key))}>Remove</button></>}
      {x.text && <span className={x.state === 'failed' ? 'field-error' : 'muted small'} role={x.state === 'failed' ? 'alert' : 'status'}>{x.text}</span>}</li>)}</ul>}
    <datalist id="doc-types">{TYPES.map((t) => <option key={t} value={t} />)}</datalist>
    {open.length > 0 && <button className="btn main" disabled={busy} onClick={send}>{busy ? 'Adding' : open.length === 1 ? 'Add document' : `Add ${open.length} documents`}</button>}</section>;
}
