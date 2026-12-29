import { useCallback, useState } from 'react';
import { api } from '../api/client';
import type { WhatIf } from '../api/types';
import { inr } from '../format';
import { useMay } from '../roles';
import { useLoad } from '../hooks';
import '../wow.css';

const [W, H, TOP] = [520, 190, 26];

/** What we expect to keep for every fault share. The API sends each point, so moving the slider only picks one. */
function NetLine({ data, pct }: { data: WhatIf; pct: number }) {
  const nets = data.rows.map((r) => r.expected_net_minor), low = Math.min(0, ...nets), high = Math.max(1, ...nets);
  const x = (n: number) => (n / 100) * W, y = (v: number) => TOP + (1 - (v - low) / (high - low)) * (H - TOP * 2);
  const from = data.worth_from_pct;
  return <svg className="net" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="What we expect to keep, for each share of the fault">
    {from !== null && <rect x={x(from)} y={TOP} width={W - x(from)} height={H - TOP * 2} fill="#e0f2e7" />}
    <path d={`M0 ${y(0)}H${W}`} stroke="#93a29c" strokeWidth="1.5" /><text x="0" y={y(0) - 6}>₹0</text>
    <path d={`M${data.rows.map((r) => `${x(r.fault_pct).toFixed(1)} ${y(r.expected_net_minor).toFixed(1)}`).join('L')}`} fill="none" stroke="#1f7a69" strokeWidth="3" strokeLinejoin="round" />
    <text x={W} y={TOP - 10} textAnchor="end">{from === null ? 'Never worth it' : `Worth it from ${from}% fault`}</text>
    <path d={`M${x(pct)} ${TOP}V${H - TOP}`} stroke="#13211d" strokeDasharray="4 5" /><circle cx={x(pct)} cy={y(data.rows[pct].expected_net_minor)} r="8" fill={data.rows[pct].go_on ? '#1f7a69' : '#a32a20'} stroke="#fff" strokeWidth="3" />
    <text x="0" y={H - 4}>0% their fault</text><text x={W} y={H - 4} textAnchor="end">100% their fault</text></svg>;
}

/** Who settled the share, and what the AI said before. */
function whoSaid(w: WhatIf): string {
  if (w.now_pct === null) return 'Nobody has worked out the fault share yet.';
  if (!w.confirmed) return `The AI suggests that the other side was ${w.now_pct}% at fault. Nobody has confirmed it yet.`;
  const by = w.confirmed_by ?? 'A person';
  return w.suggested_pct == null || w.suggested_pct === w.now_pct ? `${by} confirmed that the other side was ${w.now_pct}% at fault.` : `The AI suggested ${w.suggested_pct}%. ${by} changed it to ${w.now_pct}%.`;
}

/** For a share that seems biased or wrong. Trying out numbers changes nothing until this button is pressed. */
function ChangeShare({ caseId, w, pct, onUse, onChanged }: { caseId: string; w: WhatIf; pct: number; onUse?: (proposal: string, pct: number) => void; onChanged?: (text: string) => void }) {
  const { may } = useMay();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (w.change === undefined || w.now_pct === null) return null;
  if (!may('change_fault')) return w.change && <p className="muted small">Only the specialist can change the fault share.</p>;
  if (!w.change) return w.why_not ? <p className="muted small">{w.why_not}</p> : null;
  if (pct === w.now_pct) return <p className="muted">Is {w.now_pct}% not fair? Move the first slider to the share that you think is right.</p>;
  if (w.change === 'decision') return <div className="change-share"><p>You think {pct}% is right, not {w.now_pct}%.</p><button className="btn main" onClick={() => onUse?.(w.proposal_id!, pct)}>Use {pct}% in my decision</button></div>;
  const save = async () => {
    if (!reason.trim()) return setError('Write why the share is not right.');
    setBusy(true); setError(null);
    try {
      const r = await api.changeFault(caseId, pct, reason.trim());
      onChanged?.(`The fault share is now ${r.pct}%. The Ask agent writes the letter again for the new amount.${r.worth_it ? '' : ' Careful: at this share the case costs more than it brings.'}`);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  return <div className="change-share"><p>Change the fault share from {w.now_pct}% to {pct}%. The letter that waits is then written again.</p>
    <label htmlFor="share-why">Why is {w.now_pct}% not right?</label><input id="share-why" className="field" maxLength={500} value={reason} placeholder="For example: the witness knows the driver" onChange={(e) => setReason(e.target.value)} />
    {error && <div className="error" role="alert">{error}</div>}<button className="btn main" disabled={busy || pct === 0} onClick={() => void save()}>{busy ? 'Saving' : `Change it to ${pct}%`}</button></div>;
}

export function WhatIfPanel({ caseId, version, onUse, onChanged }: { caseId: string; version: string | null; onUse?: (proposal: string, pct: number) => void; onChanged?: (text: string) => void }) {
  const [chance, setChance] = useState<number>();
  const [fault, setFault] = useState<number>();
  // A failure here never hides the money below, so there is no error message.
  const { data } = useLoad(useCallback(async () => ({ whatIf: await api.whatIf(caseId, chance) }), [caseId, chance, version]));
  const w = data?.whatIf;
  if (!w) return null;
  const pct = fault ?? w.now_pct ?? 100, shown = chance ?? w.chance_pct, row = w.rows[pct];
  const moved = pct !== (w.now_pct ?? 100) || shown !== w.real_chance_pct;
  return <section className="panel whatif" aria-label="What if"><h2>What if it goes differently?</h2>
    <div className="whatif-body"><div>
      <label htmlFor="if-fault">Other side's fault <b>{pct}%</b></label><input id="if-fault" type="range" min="0" max="100" value={pct} onChange={(e) => setFault(Number(e.target.value))} />
      <label htmlFor="if-chance">Chance that they pay <b>{shown}%</b></label><input id="if-chance" type="range" min="0" max="100" value={shown} onChange={(e) => setChance(Number(e.target.value))} />
      <div className="btns"><button className="btn" disabled={!moved} onClick={() => { setFault(undefined); setChance(undefined); }}>Back to this case</button></div>
      <ChangeShare key={`${w.change} ${w.now_pct}`} caseId={caseId} w={w} pct={pct} onUse={onUse} onChanged={(text) => { setFault(undefined); onChanged?.(text); }} /></div>
      <div aria-live="polite"><div className="ways"><div><h3>We can ask for</h3><p className="way-sum">{inr(row.recoverable_minor)}</p></div><div className={row.go_on ? 'go' : 'stop'}><h3>We expect to keep</h3><p className="way-sum">{inr(row.expected_net_minor)}</p></div></div>
        <p className="advice">{row.go_on ? 'Worth going on.' : 'Better to stop: it costs more than it brings.'}</p><NetLine data={w} pct={pct} /></div></div>
    <p className="muted small">{whoSaid(w)} Fixed formulas work out the money, so the AI cannot make up an amount. You can move the sliders to try out numbers. That alone changes nothing.</p></section>;
}
