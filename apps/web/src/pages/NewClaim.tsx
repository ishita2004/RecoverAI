import { useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../api/client';
import type { Case, ClaimDetails } from '../api/types';
import { DocumentUpload } from '../components/DocumentUpload';
import { Icon } from '../components/icons';
import { toMinor } from '../format';

const EMPTY = { id: '', loss_date: '', paid: '', deductible: '', salvage: '' };
type Field = keyof typeof EMPTY;
const LABELS: Record<Field, string> = { id: 'Claim ID', loss_date: 'Date of loss', paid: 'Amount we paid (₹)', deductible: 'Deductible, paid by the customer (₹)', salvage: 'Salvage from damaged parts (₹)' };
const SAMPLE = { id: 'CL-2001', loss_date: '2026-11-02', paid: '85000', deductible: '5000', salvage: '0' };
const NO_DETAILS: ClaimDetails = { third_party_name: '', third_party_insurer: '', third_party_policy_no: '', third_party_contact: '', same_company: false, injury: 'not_known' };
const STEPS = [['Enter the claim', 'What we paid and when it happened.'], ['Add the documents', 'All of them at once, if you can.'], ['The agents start', 'About 20 seconds after the last document.']];

const Path = ({ at }: { at: number }) => <ol className="path" aria-label="Steps">{STEPS.map(([name, text], i) =>
  <li key={name} className={i < at ? 'done' : i === at ? 'now' : ''} aria-current={i === at ? 'step' : undefined}><span aria-hidden="true">{i + 1}</span><div><b>{name}</b>{text}</div></li>)}</ol>;

export function NewClaim() {
  const [v, setV] = useState(EMPTY);
  const [other, setOther] = useState(NO_DETAILS);
  const [policy, setPolicy] = useState<File | null>(null); // Sent with the other papers in the next step, because the agents start soon after the last one.
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ c: Case; note: string | null } | null>(null);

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
      const c = await api.importClaim({ id: v.id.trim(), loss_type: 'motor_damage', loss_date: v.loss_date, jurisdiction: 'DEMO', paid_minor: paid!, deductible_minor: deductible!, salvage_minor: salvage!, currency: 'INR' });
      // The case exists now. If the details cannot be saved, say so instead of showing a failed claim.
      const typed = JSON.stringify(other) !== JSON.stringify(NO_DETAILS);
      const saved = typed ? await api.addDetails(c.id, other).catch(() => null) : {};
      setCreated({ c, note: saved ? null : 'The details about the other side could not be saved. Write them in the claim notes instead.' });
    } catch (err) { setFailure((err as Error).message); }
    setBusy(false);
  }

  if (created) return <><h1>Case {created.c.id} was created</h1><p className="muted">Add the claim notes, the policy and any proof, such as the police report.{policy && ' The other side’s policy is already in the list below.'}</p>
    <div className="with-path"><div>{created.note && <p className="notice">{created.note}</p>}<DocumentUpload caseId={created.c.id} first={policy ? { file: policy, type: 'third party policy' } : undefined} /><a className="btn main" href={`#/cases/${created.c.id}`}>Open the case</a></div><Path at={1} /></div></>;

  const field = (f: Field): ReactNode => <div key={f}><label htmlFor={f}>{LABELS[f]}</label>
    <input id={f} className="field" type={f === 'loss_date' ? 'date' : 'text'} inputMode={f === 'id' || f === 'loss_date' ? undefined : 'decimal'} value={v[f]} aria-invalid={!!errors[f]} aria-describedby={errors[f] ? `${f}-error` : undefined} onChange={(e) => setV({ ...v, [f]: e.target.value })} />
    {errors[f] && <p className="field-error" id={`${f}-error`}>{errors[f]}</p>}</div>;

  return <><a className="link" href="#/">Back to queue</a><h1 style={{ marginTop: 10 }}>New claim</h1><p className="muted">Load a motor damage claim we have already paid. Use invented data only.</p>
    <div className="with-path"><form className="panel" onSubmit={submit} noValidate>
      <fieldset><legend>The claim</legend><div className="form">{field('id')}{field('loss_date')}</div></fieldset>
      <fieldset><legend>The money</legend><div className="form three">{field('paid')}{field('deductible')}{field('salvage')}</div></fieldset>
      <fieldset><legend>The other side <span>if you know it</span></legend><div className="form">
        <div><label htmlFor="other">Name</label><input id="other" className="field" value={other.third_party_name} onChange={(e) => setOther({ ...other, third_party_name: e.target.value })} /></div>
        <div><label htmlFor="insurer">Their insurer</label><input id="insurer" className="field" value={other.third_party_insurer} onChange={(e) => setOther({ ...other, third_party_insurer: e.target.value })} /></div>
        <div><label htmlFor="their-policy">Their policy number</label><input id="their-policy" className="field" maxLength={60} value={other.third_party_policy_no} onChange={(e) => setOther({ ...other, third_party_policy_no: e.target.value })} /></div>
        <div><label htmlFor="their-contact">Their contact (email or phone)</label><input id="their-contact" className="field" maxLength={120} value={other.third_party_contact} onChange={(e) => setOther({ ...other, third_party_contact: e.target.value })} /></div>
        <div className="their-policy"><b>Their insurance policy</b><p className="muted small">If you have a copy. It goes along with the other papers in the next step.</p>
          <div className="btns"><label className="btn"><Icon name="upload" size={18} />{policy ? 'Choose another file' : 'Choose a file'}<input className="hidden" type="file" aria-label="Their insurance policy" accept="application/pdf,image/*,text/plain" onChange={(e) => { const f = e.target.files?.[0]; if (f) setPolicy(f); e.target.value = ''; }} /></label>
            {policy && <><span>{policy.name}</span><button type="button" className="link" onClick={() => setPolicy(null)}>Remove</button></>}</div></div>
        <label className="check"><input type="checkbox" checked={other.same_company} onChange={(e) => setOther({ ...other, same_company: e.target.checked })} />They are insured with our company too</label>
        <div className="choice" role="radiogroup" aria-label="Was anyone hurt?"><b>Was anyone hurt?</b>{([['no', 'No'], ['yes', 'Yes'], ['not_known', 'Not known']] as const).map(([k, name]) =>
          <label key={k}><input type="radio" name="injury" checked={other.injury === k} onChange={() => setOther({ ...other, injury: k })} />{name}</label>)}</div></div></fieldset>
      {failure && <div className="error" role="alert">{failure}</div>}
      <div className="btns"><button className="btn main" disabled={busy}>Create case</button><button type="button" className="btn" onClick={() => { setV(SAMPLE); setErrors({}); }}>Fill with sample data</button></div>
    </form><Path at={0} /></div></>;
}
