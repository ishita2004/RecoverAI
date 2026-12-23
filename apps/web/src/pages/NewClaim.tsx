import { useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type { Case } from '../api/types';
import { DocumentUpload } from '../components/DocumentUpload';
import { toMinor } from '../format';

const EMPTY = { id: '', loss_date: '', paid: '', deductible: '', salvage: '' };
type Field = keyof typeof EMPTY;
const LABELS: Record<Field, string> = { id: 'Claim ID', loss_date: 'Date of loss', paid: 'Amount we paid (₹)', deductible: 'Deductible, paid by the customer (₹)', salvage: 'Salvage, from selling the damaged item (₹)' };
const SAMPLE = { id: 'CL-2001', loss_date: '2026-11-02', paid: '85000', deductible: '5000', salvage: '0' };

export function NewClaim() {
  const [v, setV] = useState(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<Case | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const [paid, deductible, salvage] = [toMinor(v.paid), toMinor(v.deductible), toMinor(v.salvage)];
    const bad: typeof errors = {};
    if (!/^CL-\S+$/.test(v.id.trim())) bad.id = 'Start with CL-, for example CL-2001.';
    if (!v.loss_date) bad.loss_date = 'Choose the date of loss.';
    if (paid === null) bad.paid = 'Enter an amount, for example 190000.';
    if (deductible === null) bad.deductible = 'Enter an amount, or 0.';
    if (salvage === null) bad.salvage = 'Enter an amount, or 0.';
    setErrors(bad);
    if (Object.keys(bad).length) return;
    setBusy(true);
    setFailure(null);
    try {
      setCreated(await api.importClaim({ id: v.id.trim(), loss_type: 'motor_damage', loss_date: v.loss_date, jurisdiction: 'DEMO', paid_minor: paid!, deductible_minor: deductible!, salvage_minor: salvage!, currency: 'INR' }));
    } catch (err) { setFailure((err as Error).message); }
    setBusy(false);
  }

  if (created) return <><h1>Case {created.id} was created</h1><p className="muted">Add the claim notes, the policy and any proof, such as the police report. Add them all now: the agents start reading shortly after the last one.</p>
    <DocumentUpload caseId={created.id} /><a className="btn main" style={{ textDecoration: 'none', display: 'inline-block', marginTop: 12 }} href={`#/cases/${created.id}`}>Open the case</a></>;

  return <><a className="link" href="#/">Back to queue</a><h1 style={{ marginTop: 10 }}>New claim</h1><p className="muted">Load a claim we have already paid. Use invented data only.</p>
    <form className="panel" onSubmit={submit} noValidate>
      <div className="form">
        {(Object.keys(LABELS) as Field[]).map((f) => <div key={f}><label htmlFor={f}>{LABELS[f]}</label>
          <input id={f} className="field" type={f === 'loss_date' ? 'date' : 'text'} inputMode={f === 'id' || f === 'loss_date' ? undefined : 'decimal'} value={v[f]} aria-invalid={!!errors[f]} aria-describedby={errors[f] ? `${f}-error` : undefined} onChange={(e) => setV({ ...v, [f]: e.target.value })} />
          {errors[f] && <p className="field-error" id={`${f}-error`}>{errors[f]}</p>}</div>)}
        <div><label>Type and jurisdiction</label><p style={{ margin: 0, padding: '11px 0' }}>Motor damage, DEMO</p></div>
      </div>
      {failure && <div className="error" role="alert">{failure}</div>}
      <div className="btns" style={{ marginTop: 18 }}><button className="btn main" disabled={busy}>Create case</button><button type="button" className="btn" onClick={() => { setV(SAMPLE); setErrors({}); }}>Fill with sample data</button></div>
      <p className="muted small" style={{ margin: '16px 0 0' }}>The other side's details cannot be sent yet, because the team has not agreed those fields (Q-O1).</p>
    </form></>;
}
