import { useEffect, useState, type CSSProperties } from 'react';
import type { Activity, Agent, AgreementState, AgentRun, CaseDetail, CourtState, Proposal, ReadDocument } from '../api/types';
import { AGENTS, DECISIONS, inr, stepIndex, stepName, words } from '../format';
import '../case.css';
import { calm } from '../move';

type State = 'waiting' | 'working' | 'done' | 'needs' | 'blocked' | 'skipped';
const STATES: Record<State, string> = { waiting: 'Waiting', working: 'Working now', done: 'Done', needs: 'Needs a decision', blocked: 'Blocked', skipped: 'Not needed' };
const JOBS: Record<Agent, string> = {
  detection: 'Looks for someone else at fault', eligibility: 'Checks if we may recover', liability: 'Works out the fault split',
  valuation: 'Weighs the cost against the money', negotiation: 'Writes the letter', payment: 'Matches the payment',
};
const ORDER = Object.keys(AGENTS) as Agent[];
const REPLAY_MS = 1800; // Every recorded run is played in this time.

/** One plain line for what an agent found. The Prove line can be overruled by the share a person agreed. */
export function summary(p: Proposal, agreedPct?: number | null): string {
  const out = p.output;
  if (out.status === 'blocked') return 'Could not finish';
  switch (out.agent) {
    case 'detection': return out.proposal.recovery_flag ? `${out.proposal.third_party_name ?? 'Someone else'} may be at fault` : 'Nobody else seems to be at fault';
    case 'eligibility': {
      const clause = /^clause \d+/i.exec(out.proposal.clause ?? '')?.[0];
      if (out.proposal.result === 'eligible') return clause ? `${clause} lets us recover` : 'We may recover this loss';
      return out.proposal.result === 'unclear' ? 'Not clear if we may recover' : 'We may not recover this loss';
    }
    case 'liability': {
      if (p.status === 'changed') return agreedPct == null ? 'Fault split, changed by a person' : `${agreedPct}% on the other side, changed by a person`;
      const n = out.conflicts.length, who = out.conflicts.every((x) => /^witness/i.test(x)) ? 'witness' : 'source';
      return `${out.proposal.third_party_fault_pct}% on the other side${n > 1 ? `, ${n} ${who === 'witness' ? 'witnesses' : 'sources'} disagree` : n ? ', but the evidence disagrees' : ''}`;
    }
    case 'valuation': return out.proposal.recommendation === 'pursue' ? 'Worth pursuing' : 'Costs more than we expect back';
    case 'negotiation': return `${{ demand: 'Letter for', reply: 'Reply asking for', settlement: 'Settlement of' }[out.proposal.kind]} ${inr(out.proposal.amount_minor)}`;
    case 'payment': return out.proposal.match === 'full' ? 'Paid in full' : out.proposal.match === 'partial' ? `Part payment, ${inr(out.proposal.balance_minor)} still owed` : 'The payment does not match a letter';
  }
}

const FACTS = 3, PAPERS = 3; // More than this does not fit in a box. The full list is in the suggestion below.

/** What an agent found and the papers it took that from. Nothing for a blocked agent. */
function Found({ p, types, wide }: { p: Proposal; types: Map<string, string>; wide: boolean }) {
  const out = p.output;
  if (out.status === 'blocked') return null;
  if (out.agent === 'payment') return <span className="agent-from">Fixed rules compared the payment with our letter</span>;
  const all = [...new Map(out.evidence.map((e) => [e.fact, e])).values()];
  // One fact of every paper first, so the box does not show the same paper three times.
  const first = all.filter((e, i) => all.findIndex((x) => x.document_id === e.document_id) === i);
  const facts = [...first, ...all.filter((e) => !first.includes(e))];
  const paper = (id: string) => <>{words(types.get(id) ?? 'document')} <span className="id">{id}</span></>;
  const reason = out.agent === 'valuation' ? /^.*?[.](?=\s|$)/s.exec(out.proposal.explanation)?.[0] ?? out.proposal.explanation : null;
  if (wide) return <>
    {reason && <span className="agent-found">{reason}</span>}
    {facts.length > 0 && <span className="agent-facts"><span className="reading-title">{out.agent === 'negotiation' ? 'Facts in the letter' : out.agent === 'valuation' ? 'Facts it looked at' : 'What it found'}</span>
      {facts.slice(0, FACTS).map((e) => <span className="agent-fact" key={e.fact}>{e.fact}<small>{paper(e.document_id)}, page {e.page}</small></span>)}
      {facts.length > FACTS && <span className="reading-title">and {facts.length - FACTS} more below</span>}</span>}</>;
  const papers = [...new Set(facts.map((e) => e.document_id))];
  return <>
    {(reason ?? facts[0]?.fact) && <span className="agent-found">{reason ?? facts[0].fact}</span>}
    <span className="agent-from">{papers.length ? <>From{papers.slice(0, PAPERS).map((id) => <span key={id}>{paper(id)}</span>)}{papers.length > PAPERS && <span>and {papers.length - PAPERS} more</span>}</> : 'No quote from a paper'}</span></>;
}

/** What the case itself tells us about a finished step when its suggestion is not in the list. */
function fromCase(agent: Agent, c: CaseDetail): string {
  const name = c.parties.find((p) => p.role === 'third_party')?.name;
  switch (agent) {
    case 'detection': return name ? `${name} may be at fault` : 'This step is finished';
    case 'eligibility': return 'We may recover this loss';
    case 'liability': return c.third_party_fault_pct === null ? 'This step is finished' : `${c.third_party_fault_pct}% on the other side`;
    case 'negotiation': return c.demands.length ? `Letter for ${inr(c.demands.at(-1)!.amount_minor)}` : 'This step is finished';
    case 'payment': return c.recovered_minor ? `${inr(c.recovered_minor)} received` : 'This step is finished';
    default: return 'This step is finished';
  }
}

const seconds = (ms: number) => (ms < 1000 ? 'under 1 s' : ms < 60000 ? `${Math.floor(ms / 1000)} s` : `${Math.floor(ms / 60000)} min ${Math.floor(ms / 1000) % 60} s`);
const took = (r: AgentRun) => seconds(Date.parse(r.finished_at) - Date.parse(r.started_at));
const count = (d: ReadDocument[]) => (d.length === 1 ? '1 document' : `${d.length} documents`);

/** A running clock for display only. A replay runs it faster and stops it at the recorded time. */
function Clock({ since, speed = 1, max = Infinity }: { since: number; speed?: number; max?: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), speed === 1 ? 1000 : 80); return () => clearInterval(t); }, [speed]);
  return <>{Math.floor(Math.min(max, Math.max(0, now - since) * speed) / 1000)} s</>;
}

const ICONS: Record<State, string> = { waiting: '', working: '', done: 'M8 14.5l4 4 8-9', needs: 'M14 7v9M14 20v.5', blocked: 'M9 9l10 10M19 9L9 19', skipped: 'M9 14h10' };

interface Props { /** An offer that compliance must decide about now. */ offered?: number | null; agreement?: AgreementState['agreement']; court?: CourtState['court']; c: CaseDetail; proposals: Proposal[]; activity: Activity | null; shown?: Proposal; onShow: (proposalId: string) => void }

/** What the Ask box says about the court. Null when nobody asked for it, or the answer was no. */
function courtStatus(court: CourtState['court'] | undefined) {
  if (court?.state !== 'asked' && court?.state !== 'sending' && court?.state !== 'sent') return null;
  const yes = court.approved.map((a) => `${a.name} (${a.role})`).join(' and ');
  if (court.state === 'sent') return { sent: true, label: 'Escalated to court', line: 'This case has been escalated to the court', text: `This case has been escalated to the court. Approved by ${yes}` };
  const text = `${yes ? `${yes} approved. ` : ''}${court.waits_for.length ? `It still needs approval from ${court.waits_for.join(' and ')}` : 'The court notice is being sent'}`;
  return { sent: false, label: 'Waiting for court approval', line: 'Waiting for approval to go to court', text };
}

/** What the Ask box says while compliance decides about an offer, and while a signed settlement is not finished. */
function dealStatus(a: AgreementState['agreement'] | undefined, offered: number | null) {
  if (offered !== null) return { label: 'Waiting for compliance', line: 'Their offer waits for compliance', text: `The other side offers ${inr(offered)}. Compliance decides about it` };
  if (a?.state === 'manager') return { label: 'Waiting for the manager', line: 'The settlement waits for the manager', text: `${a.ours.name} signed the settlement of ${inr(a.amount_minor)}. A manager must approve it before it is sent` };
  if (a?.state === 'their_signature') return { label: 'Waiting for their signature', line: 'Waiting for the signature of the other side', text: `We signed the settlement of ${inr(a.amount_minor)}. The other side must sign it` };
  return a?.state === 'complete' ? { label: 'Signed by both sides', line: 'Both sides have signed the settlement', text: `Both sides signed the settlement of ${inr(a.amount_minor)}. Now the other side pays` } : null;
}

export function AgentView({ c, offered = null, agreement, court, proposals, activity, shown, onShow }: Props) {
  // Replay changes only what is drawn here. step is the recorded run being played; step === runs.length means it has ended.
  // It belongs to the state it was started in, so it ends when a suggestion arrives or a person decides.
  const key = proposals.map((p) => p.id + p.status).join();
  const [saved, setReplay] = useState<{ step: number; since: number; key: string } | null>(null);
  const replay = saved?.key === key ? saved : null;
  const runs = activity?.runs ?? [];
  const live = activity?.running ?? null;
  const playing = replay && replay.step < runs.length ? runs[replay.step] : null;
  const ended = replay !== null && !playing;
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => setReplay((r) => r && { ...r, step: r.step + 1, since: Date.now() }), REPLAY_MS);
    return () => clearTimeout(t);
  }, [playing?.proposal_id, replay?.step]);
  useEffect(() => { if (live) setReplay(null); }, [live !== null]); // Real work always comes first.
  // The agent that has just finished shows its findings one after the other (motion.css). Known in the same drawing, so nothing blinks.
  const busy = playing?.agent ?? live?.agent ?? null;
  const [last, setLast] = useState(busy);
  const [fresh, setFresh] = useState<Agent | null>(null);
  if (last !== busy) { setLast(busy); setFresh(last); }
  const startReplay = () => {
    const still = calm();
    setReplay({ step: still ? runs.length : 0, since: Date.now(), key });
  };

  const at = stepIndex(c.stage);
  const sent = c.demands.some((d) => d.sent_at);
  const atCourt = courtStatus(court), deal = c.stage === 'negotiate' ? dealStatus(agreement, offered) : null;
  const cells: { agent: Agent; state: State; run?: AgentRun; p?: Proposal; text: string; label?: string }[] = ORDER.map((agent, i) => {
    if (playing) {
      const run = runs.slice(0, replay!.step).findLast((r) => r.agent === agent);
      const p = proposals.find((x) => x.id === run?.proposal_id);
      const state: State = playing.agent === agent ? 'working' : run ? (run.status === 'blocked' ? 'blocked' : 'done') : 'waiting';
      return { agent, state, run, p, text: state === 'working' || !run ? JOBS[agent] : p ? summary(p, c.third_party_fault_pct) : 'This run is finished' };
    }
    const p = proposals.findLast((x) => x.agent === agent);
    const run = runs.findLast((r) => r.agent === agent);
    if (live?.agent === agent) return { agent, state: 'working' as State, run, p, text: JOBS[agent] };
    if (agent === 'negotiation' && atCourt && (atCourt.sent || p?.status !== 'pending')) return { agent, state: atCourt.sent ? 'done' : 'waiting', run, p, text: atCourt.text, label: atCourt.label };
    if (agent === 'negotiation' && deal && (offered !== null || agreement?.state === 'manager' || p?.status !== 'pending')) return { agent, state: 'waiting' as State, run, p, text: deal.text, label: deal.label };
    const answer = agent === 'negotiation' && c.stage === 'negotiate' && p?.status !== 'pending' && sent; // Waiting for the other side.
    const state: State = p?.output.status === 'blocked' && at <= i ? 'blocked' : p?.status === 'pending' ? 'needs'
      : answer || (p?.status === 'rejected' && at === i) ? 'waiting' : p || i < at ? 'done' : at === -1 ? 'skipped' : 'waiting';
    const confirmed = p?.agent === 'eligibility' && p.decision_type === 'eligibility_unclear' && p.status === 'approved';
    const found = confirmed ? 'A person confirmed that we may recover' : p ? summary(p, c.third_party_fault_pct) : i < at ? fromCase(agent, c) : null;
    const text = found === null ? (state === 'skipped' ? 'The case stopped first' : JOBS[agent])
      : p?.status === 'rejected' ? `${found}. A person said no` : answer ? `${found}. Waiting for an answer` : found;
    return { agent, state, run, p, text };
  });

  const needs = cells.find((x) => x.state === 'needs');
  const blocked = cells.find((x) => x.state === 'blocked');
  const wide = playing?.agent ?? live?.agent ?? shown?.agent ?? ORDER[Math.min(Math.max(at, 0), 5)];
  const [line, more] = playing ? [`Replay: ${AGENTS[playing.agent]} is working`, 'These are recorded runs, sped up. Nothing is running now.']
    : ended ? ['The replay has ended', `Recorded times: ${runs.map((r) => `${AGENTS[r.agent]} ${took(r)}`).join(', ')}.`]
      : live ? [`${AGENTS[live.agent]} is working now`, 'You can stay on this page. It updates by itself.']
        : needs ? [`${AGENTS[needs.agent]} is done. Now a person decides.`, needs.p?.decision_type ? `Next: ${DECISIONS[needs.p.decision_type].replace(/^./, (x) => x.toLowerCase())}` : '']
          : c.stage === 'negotiate' && atCourt ? [atCourt.line, atCourt.sent ? 'The agents write no more letters. A payment is still checked.' : `${atCourt.text}.`]
          : deal ? [deal.line, `${deal.text}.`]
          : blocked ? [`${AGENTS[blocked.agent]} needs help from a person`, blocked.agent === 'payment' ? 'Finance must look at the last payment. The agents start again when the other side replies or pays.' : 'Look at the reason below. You can try again there.']
            : c.stage === 'closed' ? ['This case is closed', c.recovered_minor ? `${inr(c.recovered_minor)} was recovered.` : '']
              : c.stage === 'stopped' ? ['This case has stopped', 'No agent will work on it.']
                : c.stage === 'negotiate' && sent ? ['Waiting for the other side', 'The agents start again when they reply or pay.']
                  : !proposals.length && at === 0 ? ['The agents are ready', 'They start soon after a document is added.']
                    : ['No agent is working now', `The case is at ${stepName(c.stage)}.`];
  const types = new Map(runs.flatMap((r) => r.documents.map((d) => [d.id, d.type] as const)));
  const prepared = proposals.some((p) => /mock|prepared|sample/i.test(p.versions.model));
  const byModel = proposals.findLast((p) => p.agent === 'negotiation' && /^(gpt|claude|recoverai|qwen|llama)/i.test(p.versions.model))?.versions.model;

  return <section className="panel agents" tabIndex={-1} aria-label="The six agents">
    <div className="agents-head">
      <div role="status"><p className="agents-line">{line}</p>{more && <p className="muted agents-more">{more}</p>}</div>
      {playing ? <button className="btn" onClick={() => setReplay(null)}>Stop replay</button>
        : runs.length > 0 && !live && <button className="btn" onClick={startReplay}>Replay</button>}
    </div>
    <ol className={`relay ${playing ? 'replaying' : ''}`} style={{ '--cols': ORDER.map((a) => (a === wide ? 'minmax(0,2.4fr)' : 'minmax(0,1fr)')).join(' ') } as CSSProperties}>
      {cells.map(({ agent, state, run, p, text, label = STATES[state] }, i) => {
        const working = state === 'working';
        const docs = working ? (playing ?? live)!.documents : [];
        const time = !working && run ? took(run) + (run.documents.length ? `, read ${count(run.documents)}` : '') : null;
        const from = p && state !== 'waiting' && p.output.status !== 'blocked' ? [...new Set(p.output.evidence.map((e) => `${words(types.get(e.document_id) ?? 'document')} ${e.document_id}`))].join(', ') : '';
        const isShown = !!p && p.id === shown?.id;
        const found = p && !working && state !== 'waiting' && label === STATES[state] ? p : undefined; // A replay shows it once the agent is done.
        const inside = <>
          <span className="node" aria-hidden="true"><svg viewBox="0 0 28 28"><path d={ICONS[state]} /></svg></span>
          <span className="agent-name">{AGENTS[agent]}</span>
          <span className="agent-state">{label}{working && <span className="clock">{playing
            ? <Clock key={replay!.step} since={replay!.since} speed={Math.max(1, (Date.parse(playing.finished_at) - Date.parse(playing.started_at)) / (REPLAY_MS * 0.8))} max={Date.parse(playing.finished_at) - Date.parse(playing.started_at)} />
            : <Clock since={Date.parse(live!.started_at)} />}</span>}</span>
          <span className="agent-text">{text}</span>
          {found && <Found p={found} types={types} wide={wide === agent} />}
          {docs.length > 0 && <span className="reading"><span className="reading-title">Reading {count(docs)}</span>
            {docs.slice(0, 4).map((d, n) => <span className="reading-doc" key={d.id} style={{ '--n': n } as CSSProperties}><span>{words(d.type)}</span> <span className="id">{d.id}</span></span>)}
            {docs.length > 4 && <span className="reading-title">and {docs.length - 4} more</span>}</span>}
          {time && !docs.length && <span className="agent-time">{time}</span>}
        </>;
        return <li key={agent} className={`agent ${state} ${wide === agent ? 'wide' : ''} ${fresh === agent && state !== 'working' ? 'fresh' : ''}`} aria-current={i === at ? 'step' : undefined}>
          {p ? <button className="agent-box" aria-pressed={isShown} aria-label={`${AGENTS[agent]} agent, ${label.toLowerCase()}. ${text}.${from ? ` From ${from}.` : ''}${time ? ` ${time}.` : ''}`} onClick={() => { setReplay(null); onShow(p.id); }}>{inside}</button>
            : <div className="agent-box">{inside}</div>}</li>;
      })}</ol>
    {prepared && <p className="muted small agents-note">Sample answers, prepared in advance. {byModel ? `Only the Ask agent’s answers to the other side were written now, by the AI model ${byModel}.` : 'No AI model wrote them.'}</p>}
  </section>;
}
