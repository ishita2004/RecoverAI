import { useEffect, useState, type CSSProperties } from 'react';
import type { Activity, Agent, AgentRun, CaseDetail, Proposal, ReadDocument } from '../api/types';
import { AGENTS, DECISIONS, inr, stepIndex, stepName, words } from '../format';
import '../case.css';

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

interface Props { c: CaseDetail; proposals: Proposal[]; activity: Activity | null; shown?: Proposal; onShow: (proposalId: string) => void }

/** The six agents as one connected line. `activity` is null when the API does not have it: then only stage and suggestions are used. */
export function AgentView({ c, proposals, activity, shown, onShow }: Props) {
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
  const startReplay = () => {
    const still = window.matchMedia?.('(prefers-reduced-motion:reduce)').matches;
    setReplay({ step: still ? runs.length : 0, since: Date.now(), key });
  };

  const at = stepIndex(c.stage);
  const sent = c.demands.some((d) => d.sent_at);
  const cells = ORDER.map((agent, i) => {
    if (playing) {
      const run = runs.slice(0, replay!.step).findLast((r) => r.agent === agent);
      const p = proposals.find((x) => x.id === run?.proposal_id);
      const state: State = playing.agent === agent ? 'working' : run ? (run.status === 'blocked' ? 'blocked' : 'done') : 'waiting';
      return { agent, state, run, p, text: state === 'working' || !run ? JOBS[agent] : p ? summary(p, c.third_party_fault_pct) : 'This run is finished' };
    }
    const p = proposals.findLast((x) => x.agent === agent);
    const run = runs.findLast((r) => r.agent === agent);
    if (live?.agent === agent) return { agent, state: 'working' as State, run, p, text: JOBS[agent] };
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
          : blocked ? [`${AGENTS[blocked.agent]} needs help from a person`, blocked.agent === 'payment' ? 'Finance must look at the last payment. The agents start again when the other side replies or pays.' : 'Look at the reason below. Adding a document may help.']
            : c.stage === 'closed' ? ['This case is closed', c.recovered_minor ? `${inr(c.recovered_minor)} was recovered.` : '']
              : c.stage === 'stopped' ? ['This case has stopped', 'No agent will work on it.']
                : c.stage === 'negotiate' && sent ? ['Waiting for the other side', 'The agents start again when they reply or pay.']
                  : !proposals.length && at === 0 ? ['The agents are ready', 'They start soon after a document is added.']
                    : ['No agent is working now', `The case is at ${stepName(c.stage)}.`];
  const prepared = proposals.some((p) => /mock|prepared|sample/i.test(p.versions.model));

  return <section className="panel agents" tabIndex={-1} aria-label="The six agents">
    <div className="agents-head">
      <div role="status"><p className="agents-line">{line}</p>{more && <p className="muted agents-more">{more}</p>}</div>
      {playing ? <button className="btn" onClick={() => setReplay(null)}>Stop replay</button>
        : runs.length > 0 && !live && <button className="btn" onClick={startReplay}>Replay</button>}
    </div>
    <ol className={`relay ${playing ? 'replaying' : ''}`} style={{ '--cols': ORDER.map((a) => (a === wide ? 'minmax(0,2.4fr)' : 'minmax(0,1fr)')).join(' ') } as CSSProperties}>
      {cells.map(({ agent, state, run, p, text }, i) => {
        const working = state === 'working';
        const docs = working ? (playing ?? live)!.documents : wide === agent ? run?.documents ?? [] : [];
        const time = !working && run ? took(run) + (run.documents.length ? `, read ${count(run.documents)}` : '') : null;
        const isShown = !!p && p.id === shown?.id;
        const inside = <>
          <span className="node" aria-hidden="true"><svg viewBox="0 0 28 28"><path d={ICONS[state]} /></svg></span>
          <span className="agent-name">{AGENTS[agent]}</span>
          <span className="agent-state">{STATES[state]}{working && <span className="clock">{playing
            ? <Clock key={replay!.step} since={replay!.since} speed={Math.max(1, (Date.parse(playing.finished_at) - Date.parse(playing.started_at)) / (REPLAY_MS * 0.8))} max={Date.parse(playing.finished_at) - Date.parse(playing.started_at)} />
            : <Clock since={Date.parse(live!.started_at)} />}</span>}</span>
          <span className="agent-text">{text}</span>
          {docs.length > 0 && <span className="reading"><span className="reading-title">{working ? `Reading ${count(docs)}` : `Read ${count(docs)} in ${took(run!)}`}</span>
            {docs.slice(0, 4).map((d, n) => <span className="reading-doc" key={d.id} style={{ '--n': n } as CSSProperties}><span>{words(d.type)}</span> <span className="id">{d.id}</span></span>)}
            {docs.length > 4 && <span className="reading-title">and {docs.length - 4} more</span>}</span>}
          {time && !docs.length && <span className="agent-time">{time}</span>}
        </>;
        return <li key={agent} className={`agent ${state} ${wide === agent ? 'wide' : ''}`} aria-current={i === at ? 'step' : undefined}>
          {p ? <button className="agent-box" aria-pressed={isShown} aria-label={`${AGENTS[agent]} agent, ${STATES[state].toLowerCase()}. ${text}.${time ? ` ${time}.` : ''}`} onClick={() => { setReplay(null); onShow(p.id); }}>{inside}</button>
            : <div className="agent-box">{inside}</div>}</li>;
      })}</ol>
    {prepared && <p className="muted small agents-note">Sample answers, prepared in advance. No AI model wrote them.</p>}
  </section>;
}
