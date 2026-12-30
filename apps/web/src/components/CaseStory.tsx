import { useState } from 'react';
import { mockLogin } from '../api/client';
import { users } from '../api/mockData';
import type { Agent, CaseDetail, CaseEvent, Decision, Proposal } from '../api/types';
import { AGENTS, DECISIONS, initials, inr, stepName, time, words } from '../format';
import { summary } from './AgentView';
import { Table } from './ui';
import '../case.css';

type Who = 'agent' | 'rules' | 'person' | 'other' | 'system';
type Kind = 'opened' | 'found' | 'checked' | 'fault' | 'valued' | 'letter' | 'reply' | 'payment' | 'end';
interface Line { id: string; at: string; who: Who; name: string; text: string; note?: string; kind: Kind | null; figure?: string; sent?: boolean; agreed?: boolean; decision?: boolean; blocked?: boolean; docs?: string[] }
interface Chapter { kind: Kind; lines: Line[] }

/** The actor format is open (Q-O7). Agents arrive as 'liability' or 'agent:liability'. */
const agentOf = (a: string) => { const n = a.replace(/^agent:/, ''); return Object.hasOwn(AGENTS, n) ? (n as Agent) : null; };
const actor = (a: string) => { const n = agentOf(a); return n ? `${AGENTS[n]} agent` : /^U-/.test(a) ? a : words(a); };
/** Events hold only a user ID. The mock users have names; for any other server the ID is shown. */
const person = (id: string) => (mockLogin && users.find((u) => u.id === id)?.name) || id;

const KIND_OF: Record<Agent, Kind> = { detection: 'found', eligibility: 'checked', liability: 'fault', valuation: 'valued', negotiation: 'letter', payment: 'payment' };
const kindOf = (p: Proposal): Kind => (p.output.agent === 'negotiation' && p.output.status !== 'blocked' && p.output.proposal.kind !== 'demand' ? 'reply' : KIND_OF[p.agent]);
const details = (e: CaseEvent) => Object.entries(e.details).filter(([, v]) => v !== null && v !== '')
  .map(([k, v]) => `${words(k.replace(/_minor$/, ''))}: ${k.endsWith('_minor') && typeof v === 'number' ? inr(v) : typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join('. ');
const money = (v: unknown) => (typeof v === 'number' ? inr(v) : undefined);

function decisionText(p: Proposal | undefined, decision: Decision, c: CaseDetail, latest: boolean, then: number | null = null): string {
  const verb = { approve: 'Approved', change: 'Changed and approved', reject: 'Rejected' }[decision] ?? words(String(decision));
  if (!p?.decision_type) return `${verb} a suggestion`;
  const out = p.output, yes = decision !== 'reject';
  const amount = out.agent === 'negotiation' ? inr(out.proposal.amount_minor) : '';
  switch (p.decision_type) {
    case 'fault_split': {
      if (!yes) return 'Rejected the fault split';
      const pct = then !== null ? then : decision === 'change' ? (latest ? c.third_party_fault_pct : null) : out.agent === 'liability' ? out.proposal.third_party_fault_pct : null;
      return pct === null ? `${verb} the fault split` : `${decision === 'change' ? 'Changed the split: the' : 'Agreed that the'} other side was ${pct}% at fault`;
    }
    case 'demand_issue': return yes ? `${verb} the letter asking for ${amount}` : 'Rejected the letter';
    case 'reply_issue': return yes ? `${verb} the reply` : 'Rejected the reply';
    case 'settlement': return yes ? `${verb} the settlement of ${amount}` : 'Rejected the settlement';
    case 'eligibility_unclear': return yes ? 'Confirmed that we may recover' : 'Said that we may not recover';
    case 'write_off': return yes ? 'Approved the write-off' : 'Rejected the write-off';
    case 'legal_action': return yes ? 'Approved going to court' : 'Said no to the court';
    case 'payment_mismatch': return !yes ? 'Rejected the payment match' : out.agent === 'payment' && out.proposal.match === 'partial' ? `Accepted the part payment. ${inr(out.proposal.balance_minor)} still owed` : 'Accepted the payment';
    default: return `${verb} a suggestion`; // a kind of decision this page does not know yet
  }
}

const SENT: Record<string, [Kind, string, string]> = {
  send_demand: ['letter', 'The letter was sent', 'The letter could not be sent'], send_reply: ['reply', 'Our reply was sent', 'Our reply could not be sent'],
  send_reminder: ['letter', 'A reminder was sent', 'A reminder could not be sent'],
};

/** Turns one technical event into a plain line. Returns null only for step changes, which the chapters already show. */
function toLine(e: CaseEvent, c: CaseDetail, proposals: Proposal[], events: CaseEvent[]): Line | null {
  const d = e.details, agent = agentOf(e.actor), isPerson = /^U-/.test(e.actor);
  const p = proposals.find((x) => x.id === d.proposal_id);
  const line = (text: string, kind: Kind | null, more: Partial<Line> = {}): Line => ({
    id: e.id, at: e.created_at, kind, text, who: isPerson ? 'person' : agent ? 'agent' : /^(other_side|bank|third_party)$/.test(e.actor) ? 'other' : 'system',
    name: isPerson ? person(e.actor) : e.actor === 'worker' ? 'System' : actor(e.actor), ...more,
  });
  const rules: Partial<Line> = { who: 'rules', name: 'Fixed rules' };
  switch (e.action) {
    case 'claim_imported': return line(`Opened the case from claim ${d.claim_id ?? c.claim_id}`, 'opened', typeof d.loss_date === 'string' ? { note: `Date of loss: ${d.loss_date}` } : {});
    case 'found_in_old_claims': return line('Found this claim among old closed ones', null, { note: 'Nobody had asked the other side to pay.' });
    case 'details_added': return line(d.other_side ? `Named the other side: ${d.other_side}` : 'Added details about the other side', null, { note: [d.same_company === 'yes' && 'Also insured with us.', d.injury === 'yes' && 'Someone was hurt.'].filter(Boolean).join(' ') || undefined });
    case 'offer_received': return line(`Offered ${money(d.amount_minor)} to end the matter`, 'reply', { figure: money(d.amount_minor) });
    case 'offer_chosen': return line(`Took the offer of ${money(d.amount_minor)}`, 'reply', { note: d.reason ? `“${d.reason}”` : undefined });
    case 'offer_refused': return line(`Did not take the offer of ${money(d.amount_minor)}`, 'reply', { note: d.reason ? `“${d.reason}”` : 'We keep asking for all of it.' });
    case 'agent_asked_again': return line(`Asked the ${AGENTS[d.agent as Agent] ?? ''} agent to try again`, null);
    case 'document_changed': {
      const kind = words(String(d.type ?? 'paper')).toLowerCase(), old = `${kind} ${d.document_id}`;
      return line(d.action === 'type' ? `Changed the type of ${d.document_id} from ${kind} to ${words(String(d.new_type)).toLowerCase()}` : d.action === 'replace' ? `Replaced the ${old} with ${d.new_id}` : `Took the ${old} off this case`, null, { note: d.reason ? `“${d.reason}”` : undefined });
    }
    case 'fault_share_changed': return line(`Changed the other side's fault from ${d.from}% to ${d.to}%`, 'fault', { note: d.reason ? `“${d.reason}”` : undefined, agreed: true, decision: true, figure: `${d.to}%` });
    case 'agents_started_over': return line('Asked the agents to read the papers again, from the first step', 'opened');
    case 'plain_letter_asked': return line('Asked for a plain letter, made without AI', null);
    case 'court_asked': return line('Asked to take this case to court', 'reply', { note: d.reason ? `“${d.reason}”` : undefined });
    case 'court_notice': return line(d.status === 'sent' ? 'The court notice was sent' : 'The court notice could not be sent', 'reply', { sent: d.status === 'sent' });
    case 'agreement_signed': return line(isPerson ? `Signed the settlement agreement for ${money(d.amount_minor)}` : `${d.name} signed the settlement agreement for the other side`, 'reply', { note: isPerson ? 'It waits for the manager. Nothing is sent before that.' : undefined, decision: isPerson });
    case 'agreement_checked': return line(d.decision === 'approve' ? 'Approved the settlement agreement' : 'Did not agree to the settlement', 'reply', { note: d.reason ? `“${d.reason}”` : undefined, decision: true });
    case 'injury_added': return line(`Entered ${money(d.amount_minor)} paid for an injury, kept apart from this claim`, null);
    case 'injury_decided': return line(d.decision === 'follow_up' ? 'Injury money: follow it up as its own case' : 'Injury money: leave it out', null, { note: d.reason ? `“${d.reason}”` : undefined, decision: true });
    case 'document_added': return line('', e.actor === 'other_side' ? 'reply' : null, { docs: [words(String(d.type ?? 'document')).toLowerCase()] });
    case 'proposal_saved':
    case 'proposal_created':
      if (!p) return line('Made a suggestion', agent && KIND_OF[agent]);
      return line(p.output.status === 'blocked' ? 'Could not finish' : p.status === 'changed' && p.agent === 'liability' ? 'Suggested a fault split' : summary(p), kindOf(p),
        { blocked: p.output.status === 'blocked', note: p.output.status === 'blocked' ? p.output.conflicts.join('. ').replace(/blocked: /g, '') || undefined : p.agent === 'negotiation' ? 'The amount comes from the fixed rules.' : undefined });
    case 'decision_recorded': {
      const latest = p?.id === proposals.findLast((x) => x.agent === p?.agent)?.id;
      const agreed = p?.decision_type === 'fault_split' && d.decision !== 'reject';
      // The share can be corrected later. The first correction after this decision knows what was agreed here.
      const next = agreed && latest ? events.filter((x) => x.action === 'fault_share_changed' && x.created_at > e.created_at).sort((a, b) => a.created_at.localeCompare(b.created_at))[0] : undefined;
      const then = typeof next?.details.from === 'number' ? next.details.from : null;
      const pct = then !== null ? then : d.decision === 'change' ? (latest ? c.third_party_fault_pct : null) : p?.output.agent === 'liability' ? p.output.proposal.third_party_fault_pct : null;
      return line(decisionText(p, d.decision as Decision, c, latest, then), p ? kindOf(p) : null, { note: d.reason ? `“${d.reason}”` : undefined, agreed, decision: true, figure: agreed && pct !== null ? `${pct}%` : undefined });
    }
    case 'case_valued': return line(`We can ask for ${money(d.recoverable_minor) ?? 'an amount not given'}. Expected net: ${money(d.expected_net_minor) ?? 'not given'}`, 'valued', { ...rules, figure: money(d.recoverable_minor) });
    case 'limitation_date_set': return line(`Time limit set to ${d.limitation_date}`, null, rules);
    case 'urgent_for_legal': return line('The time limit is not known, so this is urgent for legal', null, rules);
    case 'demand_sent': return line('The letter was sent', 'letter', { sent: true, figure: money(d.amount_minor) ?? money(c.demands.at(-1)?.amount_minor) });
    case 'action_result': {
      const [kind, good, bad] = SENT[String(d.action_type)] ?? [null, `Done: ${words(String(d.action_type))}`, `Not done: ${words(String(d.action_type))}`];
      const sent = d.status === 'sent';
      return line(sent ? good : bad, kind, { sent, figure: sent && d.action_type === 'send_demand' ? money(c.demands.at(-1)?.amount_minor) : undefined });
    }
    case 'payment_received': {
      const paid = c.payments.find((x) => x.id === d.payment_id), amount = money(d.amount_minor) ?? money(paid?.amount_minor);
      return line(`${amount ?? 'A payment'} arrived`, 'payment', { figure: amount, note: paid?.bank_reference });
    }
    case 'stage_changed': return d.stage === 'closed' || d.stage === 'stopped' ? line(typeof d.reason === 'string' ? d.reason : `The case was ${d.stage}`, 'end') : null;
    default: return line(words(e.action), null, { note: details(e) || undefined });
  }
}

/** Letters and payments that are on the case but have no event of their own. */
function fromCase(c: CaseDetail, events: CaseEvent[]): Line[] {
  const letterLogged = events.some((e) => e.action === 'demand_sent' || e.details.action_type === 'send_demand');
  const logged = new Set(events.filter((e) => e.action === 'payment_received').map((e) => e.details.payment_id));
  return [
    ...(letterLogged ? [] : c.demands.filter((d) => d.sent_at).map((d): Line => ({ id: d.id, at: d.sent_at!, who: 'system', name: 'System', text: 'The letter was sent', kind: 'letter', sent: true, figure: inr(d.amount_minor) }))),
    ...c.payments.filter((p) => !logged.has(p.id)).map((p): Line => ({ id: p.id, at: p.created_at, who: 'other', name: 'Bank', text: `${inr(p.amount_minor)} arrived`, kind: 'payment', figure: inr(p.amount_minor), note: p.bank_reference })),
  ];
}

/** Documents that one person added one after another become one line. */
function joinDocuments(lines: Line[]): Line[] {
  const joined: Line[] = [];
  for (const l of lines) {
    const last = joined.at(-1);
    if (l.docs && last?.docs && last.name === l.name) last.docs = [...last.docs, ...l.docs];
    else joined.push({ ...l });
  }
  return joined.map((l) => (l.docs ? { ...l, text: `${l.docs.length === 1 ? 'Added a document' : `Added ${l.docs.length} documents`}: ${l.docs.join(', ')}` } : l));
}

/** A line with no chapter of its own stays in the chapter that is already open. */
function toChapters(lines: Line[]): Chapter[] {
  const chapters: Chapter[] = [];
  for (const l of lines) {
    const last = chapters.at(-1);
    if (last && (l.kind === null || l.kind === last.kind)) last.lines.push(l);
    else chapters.push({ kind: l.kind ?? 'opened', lines: [l] });
  }
  return chapters;
}

function title({ kind, lines }: Chapter, c: CaseDetail): string {
  const failed = lines.some((l) => l.blocked) && lines.every((l) => l.blocked || l.kind === null);
  if (failed && kind === 'valued') return 'Case not valued yet';
  if (failed && kind === 'letter') return 'The Ask agent could not write';
  return {
    opened: 'Claim opened', found: 'Who may be at fault', checked: 'Checked if we may recover', fault: lines.some((l) => l.agreed) ? 'Fault agreed' : 'Who was at fault',
    valued: 'Case valued', letter: lines.some((l) => l.sent) ? 'Letter sent' : 'Letter written', reply: lines.some((l) => l.text === 'The court notice was sent') ? 'Escalated to court' : 'The other side replied', payment: 'Payment', end: c.stage === 'stopped' ? 'Case stopped' : 'Case closed',
  }[kind];
}
const day = (iso: string) => iso.slice(0, 10);
const plural = (n: number, one: string) => (n === 1 ? `1 ${one}` : `${n} ${one}s`);

export function CaseStory({ c, proposals, events }: { c: CaseDetail; proposals: Proposal[]; events: CaseEvent[] }) {
  const [all, setAll] = useState(false);
  // The API sends the newest event first. Reversing before the sort keeps the order of events with the same time.
  const lines = [...[...events].reverse().map((e) => toLine(e, c, proposals, events)).filter((l) => l !== null), ...fromCase(c, events)].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const chapters = toChapters(joinDocuments(lines));
  const over = c.stage === 'closed' || c.stage === 'stopped';
  if (over && chapters.at(-1)?.kind !== 'end') chapters.push({ kind: 'end', lines: [] });
  const waiting = proposals.find((p) => p.status === 'pending');
  const decisions = events.filter((e) => e.action === 'decision_recorded').length;
  const suggestions = lines.filter((l) => l.who === 'agent' && !l.blocked).length;

  return <>
    <section className="panel story" aria-label="Case story">
      <div className="story-head"><p className="big">{decisions ? `People made ${plural(decisions, 'decision')}.` : over ? 'No person had to decide.' : 'No decisions by people yet.'}<span>{suggestions ? `Agents made ${plural(suggestions, 'suggestion')}.` : 'Agents have not made a suggestion.'}</span></p>
        <ul className="legend"><li className="agent">Agents suggest</li><li className="rules">Fixed rules calculate</li><li className="person">People decide</li><li className="other">The other side acts</li></ul></div>
      <ol className="chapters">
        {chapters.map((ch, i) => {
          const first = ch.lines[0]?.at, last = ch.lines.at(-1)?.at;
          const figures = ch.lines.filter((l) => l.figure);
          const figure = ch.kind === 'end' ? (c.stage === 'closed' ? inr(c.recovered_minor) : undefined) : figures.length > 1 && ch.kind === 'payment' ? undefined : figures.at(-1)?.figure;
          return <li key={i} className={`chapter ${ch.kind} ${ch.kind === 'end' ? c.stage : ''}`}>
            <div className="when id">{first && <time dateTime={first}>{day(first)}</time>}{last && first && day(last) !== day(first) && <time dateTime={last}>to {day(last)}</time>}</div>
            <div className="what">
              <div className="chapter-head"><h2>{title(ch, c)}</h2>{figure && <span className="figure">{figure}{ch.kind === 'end' && <small>recovered</small>}</span>}</div>
              {ch.kind === 'end' && c.stop_reason && !ch.lines.some((l) => l.text === c.stop_reason) && <p>{c.stop_reason}</p>}
              {ch.lines.map((l) => <div key={l.id} className={`line ${l.who} ${l.decision ? 'decision' : ''}`}>
                <span className="mark" aria-hidden="true">{l.decision ? initials(l.name) : ''}</span>
                <p><span className="by">{l.name}</span> <span className="said">{l.text}</span>{l.note && <> <span className="note">{l.note}</span></>}</p>
                <time className="id" dateTime={l.at}>{first && day(l.at) !== day(first) ? time(l.at) : l.at.slice(11, 16)}</time></div>)}
            </div></li>;
        })}
        {!over && <li className="chapter now"><div className="when">Now</div><div className="what">{waiting?.decision_type
          ? <div className="open-decision"><span>Waiting for a person</span><strong>{DECISIONS[waiting.decision_type]}</strong></div>
          : <p className="muted">The case is open, at step {stepName(c.stage)}. No decision is waiting.</p>}</div></li>}
      </ol>
      <div className="story-foot"><button className="btn" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Hide the full log' : `Show every entry (${events.length})`}</button><span className="muted small">All times are UTC.</span></div>
    </section>
    {all && <div className="panel" style={{ padding: '4px 8px' }}><Table head={['Time (UTC)', 'Who', 'What happened', 'Details']}>
      {events.map((e) => <tr key={e.id}><td className="id">{time(e.created_at)}</td><td>{actor(e.actor)}</td><td>{words(e.action)}</td><td className="small">{details(e)}</td></tr>)}</Table></div>}
  </>;
}
