import { useCallback, useState } from 'react';
import { api } from '../api/client';
import type { WhatIf } from '../api/types';
import { inr } from '../format';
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

export function WhatIfPanel({ caseId, version }: { caseId: string; version: string | null }) {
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
      <div className="btns"><button className="btn" disabled={!moved} onClick={() => { setFault(undefined); setChance(undefined); }}>Back to this case</button></div></div>
      <div aria-live="polite"><div className="ways"><div><h3>We can ask for</h3><p className="way-sum">{inr(row.recoverable_minor)}</p></div><div className={row.go_on ? 'go' : 'stop'}><h3>We expect to keep</h3><p className="way-sum">{inr(row.expected_net_minor)}</p></div></div>
        <p className="advice">{row.go_on ? 'Worth going on.' : 'Better to stop: it costs more than it brings.'}</p><NetLine data={w} pct={pct} /></div></div>
    <p className="muted small">The fixed rules calculate every number here, not the AI. {w.now_pct === null ? '' : w.confirmed ? `A person confirmed ${w.now_pct}% for this case. ` : `The agent suggests ${w.now_pct}%, and nobody confirmed it yet. `}Moving the sliders changes nothing in the case.</p></section>;
}
