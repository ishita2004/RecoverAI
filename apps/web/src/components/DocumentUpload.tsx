import { useState, type FormEvent } from 'react';
import { api } from '../api/client';

export function DocumentUpload({ caseId, onAdded }: { caseId: string; onAdded?: () => void }) {
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const file = (form.elements.namedItem('file') as HTMLInputElement).files?.[0];
    const type = (form.elements.namedItem('type') as HTMLInputElement).value.trim();
    if (!file || !type) return setState({ ok: false, text: 'Choose a file and say what it is.' });
    setBusy(true);
    try {
      const d = await api.addDocument(caseId, file, type.toLowerCase().replace(/\s+/g, '_'));
      setState({ ok: true, text: `${file.name} was added as ${d.id}.` });
      form.reset();
      onAdded?.();
    } catch (err) { setState({ ok: false, text: (err as Error).message }); }
    setBusy(false);
  }
  return <form className="panel" onSubmit={submit} noValidate><h2>Add a document</h2>
    <div className="form"><div><label htmlFor="file">File (PDF, image or text)</label><input id="file" name="file" type="file" className="field" accept="application/pdf,image/*,text/plain" /></div>
      <div><label htmlFor="type">What is it?</label><input id="type" name="type" className="field" list="doc-types" placeholder="For example, police report" />
        {/* The list of types is still open (Q-O5), so other names are allowed. */}
        <datalist id="doc-types">{['claim notes', 'police report', 'policy', 'photo', 'repair bill', 'witness statement', 'policyholder statement'].map((t) => <option key={t} value={t} />)}</datalist></div></div>
    {state && <div className={state.ok ? 'ok' : 'error'} role={state.ok ? 'status' : 'alert'}>{state.text}</div>}
    <button className="btn" disabled={busy} style={{ marginTop: 14 }}>Add document</button></form>;
}
