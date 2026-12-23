// Stands in for the real API until role B's is ready. It takes the same requests and returns the same
// JSON as contracts/api/openapi.yaml. Set VITE_API_URL to stop using it.
import * as seed from './mockData';
import type { Activity, AgentRun, Approval, CaseDetail, CaseEvent, ClaimImport, DecisionRequest, DecisionType, LiabilityProposal, NegotiationProposal, PortfolioMetrics, Proposal, ReadDocument, Role, Stage, Valuation, ValuationLine } from './types';

const TESTING = import.meta.env.MODE === 'test';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const fresh = () => ({
  cases: seed.cases(), proposals: seed.proposals(), events: seed.events(), claims: { ...seed.claims },
  documents: seed.documents.map(({ text: _t, ...d }) => d),
  files: new Map<string, Blob>(seed.documents.map((d) => [d.id, new Blob([d.text], { type: 'text/plain' })])),
  running: new Map<string, Activity['running']>(), // case id -> the agent that works on it now
  started: new Map<string, string>(), // suggestion id -> start time, for runs made after the page was opened
  next: 2000,
});
let db = fresh();
export const resetMock = () => { db = fresh(); };

// The real check is may_approve() in packages/rules, called by the api. This is the mock server's copy of contracts/approvers.json.
const APPROVERS: Record<DecisionType, Role[]> = {
  eligibility_unclear: ['legal'], fault_split: ['specialist'], write_off: ['specialist'], demand_issue: ['specialist'],
  reply_issue: ['specialist'], settlement: [], legal_action: ['legal', 'manager'], payment_mismatch: ['finance'],
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fail = (status: number, code: string, message: string) => json(status, { error: { code, message } });
const list = (items: unknown[]) => json(200, { items, next_cursor: null });
const now = () => new Date().toISOString();
const newId = (prefix: string) => `${prefix}-${db.next++}`;
const row = ({ parties: _p, facts: _f, demands: _d, payments: _y, ...c }: CaseDetail) => c;

async function sha256(data: BufferSource) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const log = (case_id: string, actor: string, action: string, details: CaseEvent['details']) =>
  db.events.push({ id: newId('E'), case_id, actor, action, details, created_at: now() });

export async function mockFetch(path: string, init: RequestInit): Promise<Response> {
  await wait(TESTING ? 0 : 150);
  const { pathname } = new URL(path, 'http://mock');
  const [root, rawId, sub] = pathname.split('/').slice(1).map(decodeURIComponent);
  const route = `${init.method ?? 'GET'} /${root}${rawId ? (root === 'claims' || root === 'metrics' ? `/${rawId}` : '/{id}') : ''}${sub ? `/${sub}` : ''}`;
  const token = new Headers(init.headers).get('Authorization');
  const me = seed.users.find((u) => token === `Bearer mock-${u.id}`);
  if (!me) return fail(401, 'not_signed_in', 'Please sign in again.');

  const found = root === 'cases' && rawId ? db.cases.find((c) => c.id === rawId) : undefined;
  if (root === 'cases' && rawId && !found) return fail(404, 'not_found', 'This case does not exist.');

  switch (route) {
    case 'GET /me': return json(200, me);
    case 'GET /cases': // Sort details are open (Q-O10). Mock: highest expected net first, unknown last.
      return list([...db.cases].sort((a, b) => (b.expected_net_minor ?? -Infinity) - (a.expected_net_minor ?? -Infinity) || 0).map(row));
    case 'GET /cases/{id}': return json(200, found);
    case 'GET /cases/{id}/events': return list(db.events.filter((e) => e.case_id === rawId).reverse());
    case 'GET /cases/{id}/proposals': return list(db.proposals.filter((p) => p.case_id === rawId));
    case 'GET /cases/{id}/valuation': return json(200, valuation(found!));
    case 'GET /cases/{id}/activity': return json(200, activity(rawId));
    case 'GET /documents/{id}/content': {
      const file = db.files.get(rawId);
      return file ? new Response(await file.arrayBuffer(), { headers: { 'Content-Type': file.type || 'application/octet-stream' } }) : fail(404, 'not_found', 'This document does not exist.');
    }
    case 'POST /cases/{id}/documents': {
      const form = init.body as FormData;
      const file = form.get('file') as File | null;
      const type = String(form.get('type') ?? '');
      if (!file || !type) return fail(400, 'invalid_request', 'A file and a document type are needed.');
      const id = newId('D');
      const created_at = now();
      db.files.set(id, file);
      db.documents.push({ id, case_id: rawId, type, created_at });
      log(rawId, me.id, 'document_added', { document_id: id, type });
      return json(201, { id, case_id: rawId, storage_key: `${rawId}/${id}`, type, checksum: await sha256(await file.arrayBuffer()), created_at });
    }
    case 'POST /claims/import': {
      const claim = JSON.parse(String(init.body)) as ClaimImport;
      if (db.cases.some((c) => c.claim_id === claim.id)) return fail(409, 'conflict', `Claim ${claim.id} already has a case.`);
      const c: CaseDetail = {
        id: newId('C'), claim_id: claim.id, stage: 'detect', owner_id: me.id, limitation_date: null, third_party_fault_pct: null, recoverable_minor: null,
        expected_net_minor: null, recovered_minor: 0, currency: 'INR', stop_reason: null, created_at: now(), parties: [], facts: [], demands: [], payments: [],
      };
      db.cases.push(c);
      db.claims[c.id] = { paid: claim.paid_minor, deductible: claim.deductible_minor, salvage: claim.salvage_minor, probability_pct: 60, remaining_cost: 800000 }; // Same testing values as the local API.
      log(c.id, me.id, 'claim_imported', { claim_id: claim.id });
      return json(201, row(c));
    }
    case 'POST /proposals/{id}/decision': return decide(rawId, me.id, me.role, JSON.parse(String(init.body)) as DecisionRequest);
    case 'GET /metrics/portfolio': return json(200, metrics());
    default: return fail(404, 'not_found', 'The mock API has no such address.');
  }
}

async function decide(id: string, userId: string, role: Role, body: DecisionRequest) {
  const p = db.proposals.find((x) => x.id === id);
  if (!p) return fail(404, 'not_found', 'This suggestion does not exist.');
  if (p.status !== 'pending') return fail(409, 'conflict', 'A decision was already recorded for this suggestion.');
  if (!p.decision_type || !APPROVERS[p.decision_type].includes(role)) return fail(403, 'not_allowed', `Your role (${role}) cannot decide this. Nothing was changed.`);
  if (body.decision === 'change' && !body.changed_output) return fail(400, 'invalid_request', 'The changed version is missing.');

  p.status = body.decision === 'approve' ? 'approved' : body.decision === 'change' ? 'changed' : 'rejected';
  const approved = body.changed_output ?? p.output.proposal;
  p.output = { ...p.output, proposal: approved } as Proposal['output'];
  const approval: Approval = {
    id: newId('A'), proposal_id: id, approver_id: userId, decision: body.decision, reason: body.reason,
    // Mock hash only. The real one is packages/case_model/payload_hash.py.
    payload_hash: await sha256(new TextEncoder().encode(JSON.stringify(approved))), expires_at: new Date(Date.now() + 7 * 864e5).toISOString(), created_at: now(),
  };
  log(p.case_id, userId, 'decision_recorded', { proposal_id: id, decision: body.decision, reason: body.reason });
  if (body.decision !== 'reject') advance(p.case_id, p.decision_type, approved, approval.id);
  return json(201, approval);
}

function moveTo(c: CaseDetail, stage: Stage, reason: string | null = null) {
  Object.assign(c, { stage, stop_reason: reason });
  log(c.id, 'worker', 'stage_changed', { stage, reason });
}
const sent = (c: CaseDetail, action_type: string, approvalId: string) =>
  log(c.id, 'worker', 'action_result', { action_type, unique_key: `${action_type}:${approvalId}`, status: 'sent', reason: null });

/** What the workflow would do next, with fixed replies in place of the rules. */
function advance(caseId: string, type: DecisionType, approved: object, approvalId: string) {
  const c = db.cases.find((x) => x.id === caseId)!;
  if (type === 'fault_split') {
    c.third_party_fault_pct = (approved as LiabilityProposal).third_party_fault_pct;
    moveTo(c, 'value');
    if (c.id === 'C-1042' && c.third_party_fault_pct === 70) void valueAndAsk(c);
  } else if (type === 'demand_issue') {
    sent(c, 'send_demand', approvalId);
    c.demands.push({ id: newId('DM'), case_id: c.id, amount_minor: (approved as NegotiationProposal).amount_minor, currency: 'INR', status: 'sent', sent_at: now(), created_at: now() });
    moveTo(c, 'negotiate');
  } else if (type === 'reply_issue') sent(c, 'send_reply', approvalId);
  else if (type === 'write_off') moveTo(c, 'stopped', 'Written off: the cost is more than the expected recovery.');
  else if (type === 'eligibility_unclear') moveTo(c, 'prove');
  else if (type === 'payment_mismatch') moveTo(c, 'negotiate');
}

async function valueAndAsk(c: CaseDetail) {
  const [value, ask] = seed.next1042();
  Object.assign(c, { recoverable_minor: 12600000, expected_net_minor: 6760000 });
  await runAgent(value);
  moveTo(c, 'demand');
  await runAgent(ask);
}

/** Shows the agent as running for a few seconds, then saves its prepared suggestion. Tests do not wait. */
async function runAgent(p: Proposal) {
  const started_at = now();
  if (!TESTING) {
    db.running.set(p.case_id, { agent: p.agent, started_at, documents: documentsAt(p.case_id, started_at) });
    await wait(seed.SECONDS[p.agent] * 1000);
    db.running.delete(p.case_id);
  }
  db.started.set(p.id, started_at);
  db.proposals.push({ ...p, created_at: now() });
  log(p.case_id, `agent:${p.agent}`, 'proposal_saved', { proposal_id: p.id, status: p.output.status, decision_type: p.decision_type });
}

// ------------------------------------------------------------------ endpoints proposed by role A (see types.ts)

/** An agent gets every document that was in the case when it started. */
const documentsAt = (caseId: string, time: string): ReadDocument[] =>
  db.documents.filter((d) => d.case_id === caseId && Date.parse(d.created_at) <= Date.parse(time)).map(({ id, type }) => ({ id, type }));

function activity(caseId: string): Activity {
  const runs = db.proposals.filter((p) => p.case_id === caseId).map((p): AgentRun => {
    const started_at = db.started.get(p.id) ?? seed.later(p.created_at, -seed.SECONDS[p.agent]);
    return { agent: p.agent, proposal_id: p.id, status: p.output.status, started_at, finished_at: p.created_at, documents: documentsAt(caseId, started_at) };
  });
  return { running: db.running.get(caseId) ?? null, runs };
}

/** Percent of an amount, half up to a whole paisa, like percent_of() in packages/rules. */
const percentOf = (minor: number, pct: number) => Math.floor((minor * pct + 50) / 100);

function valuation(c: CaseDetail): Valuation {
  const claim = db.claims[c.id];
  const lines: ValuationLine[] = [];
  let position = 0;
  const change = (key: ValuationLine['key'], amount: number) => {
    lines.push({ key, kind: 'change', amount_minor: amount, from_minor: position, to_minor: position + amount });
    position += amount;
  };
  const total = (key: ValuationLine['key']) => lines.push({ key, kind: 'total', amount_minor: position, from_minor: 0, to_minor: position });

  position = claim.paid;
  total('paid');
  change('deductible', claim.deductible);
  change('salvage', -claim.salvage);
  total('loss');
  const fault_pct = c.third_party_fault_pct;
  // A fault split with no prepared amounts stops here: the mock has no rule result for it.
  if (fault_pct === null || c.recoverable_minor === null) return { case_id: c.id, currency: 'INR', fault_pct, probability_pct: null, lines };

  change('our_share', percentOf(position, fault_pct) - position);
  if (c.recovered_minor) change('recovered', -c.recovered_minor);
  total('recoverable');
  change('chance', percentOf(position, claim.probability_pct) - position);
  change('remaining_cost', -claim.remaining_cost);
  total('expected_net');
  return { case_id: c.id, currency: 'INR', fault_pct, probability_pct: claim.probability_pct, lines };
}

const OPEN_STAGES = ['detect', 'check', 'prove', 'value', 'demand', 'negotiate', 'payment'] as const;
const DAY = 864e5;
const sum = (amounts: (number | null)[]) => amounts.reduce<number>((a, b) => a + (b ?? 0), 0);

function metrics(): PortfolioMetrics {
  const today = now().slice(0, 10);
  const open = db.cases.filter((c) => c.stage !== 'closed' && c.stage !== 'stopped');
  const payments = db.cases.flatMap((c) => c.payments);
  const months = [5, 4, 3, 2, 1, 0].map((back) => new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - back, 1)).toISOString().slice(0, 7));
  const daysToClose = db.cases.filter((c) => c.stage === 'closed').map((c) => {
    const closed = db.events.find((e) => e.case_id === c.id && e.action === 'stage_changed' && e.details.stage === 'closed')!;
    return Math.floor((Date.parse(closed.created_at) - Date.parse(c.created_at)) / DAY);
  });
  const waiting = new Map<DecisionType, number>();
  for (const p of db.proposals) if (p.status === 'pending' && p.decision_type) waiting.set(p.decision_type, (waiting.get(p.decision_type) ?? 0) + 1);

  return {
    as_of: today,
    recovered_minor: sum(db.cases.map((c) => c.recovered_minor)),
    open_recoverable_minor: sum(open.map((c) => c.recoverable_minor)),
    open_cases: open.length,
    missed_cases: open.filter((c) => c.limitation_date && c.limitation_date < today).length,
    average_days_to_close: daysToClose.length ? Math.floor(sum(daysToClose) / daysToClose.length) : null,
    recovered_by_month: months.map((month) => ({ month, amount_minor: sum(payments.filter((p) => p.created_at.startsWith(month)).map((p) => p.amount_minor)) })),
    open_by_stage: OPEN_STAGES.map((stage) => {
      const here = open.filter((c) => c.stage === stage);
      return { stage, count: here.length, recoverable_minor: sum(here.map((c) => c.recoverable_minor)) };
    }),
    // No known limit sorts first, because an empty text comes before every date.
    deadlines: [...open].sort((a, b) => (a.limitation_date ?? '').localeCompare(b.limitation_date ?? '')).slice(0, 6).map((c) => ({
      case_id: c.id, limitation_date: c.limitation_date, recoverable_minor: c.recoverable_minor,
      days_left: c.limitation_date ? (Date.parse(c.limitation_date) - Date.parse(today)) / DAY : null,
    })),
    waiting: [...waiting].map(([decision_type, count]) => ({ decision_type, count })).sort((a, b) => b.count - a.count),
  };
}
