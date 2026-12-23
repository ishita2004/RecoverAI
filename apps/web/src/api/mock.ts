// Stands in for the real API until role B's is ready. It takes the same requests and returns the same
// JSON as contracts/api/openapi.yaml. Set VITE_API_URL to stop using it.
import * as seed from './mockData';
import type { Approval, CaseDetail, CaseEvent, ClaimImport, DecisionRequest, DecisionType, LiabilityProposal, NegotiationProposal, Role } from './types';

const fresh = () => ({
  cases: seed.cases(), proposals: seed.proposals(), events: seed.events(),
  files: new Map<string, Blob>(Object.entries(seed.documents).map(([k, t]) => [k, new Blob([t], { type: 'text/plain' })])),
  next: 100,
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
  await new Promise((r) => setTimeout(r, import.meta.env.MODE === 'test' ? 0 : 150));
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
      db.files.set(id, file);
      log(rawId, me.id, 'document_added', { document_id: id, type });
      return json(201, { id, case_id: rawId, storage_key: `${rawId}/${id}`, type, checksum: await sha256(await file.arrayBuffer()), created_at: now() });
    }
    case 'POST /claims/import': {
      const claim = JSON.parse(String(init.body)) as ClaimImport;
      if (db.cases.some((c) => c.claim_id === claim.id)) return fail(409, 'conflict', `Claim ${claim.id} already has a case.`);
      const c: CaseDetail = {
        id: newId('C'), claim_id: claim.id, stage: 'detect', owner_id: me.id, limitation_date: null, third_party_fault_pct: null, recoverable_minor: null,
        expected_net_minor: null, recovered_minor: 0, currency: 'INR', stop_reason: null, created_at: now(), parties: [], facts: [], demands: [], payments: [],
      };
      db.cases.push(c);
      log(c.id, me.id, 'claim_imported', { claim_id: claim.id });
      return json(201, row(c));
    }
    case 'POST /proposals/{id}/decision': return decide(rawId, me.id, me.role, JSON.parse(String(init.body)) as DecisionRequest);
    case 'GET /metrics/portfolio': // Fields are open (Q-O2). These names are role A's proposal.
      return json(200, { recovered_minor: 6000000, average_days_to_close: null, missed_cases: 0, open_cases: db.cases.filter((c) => c.stage !== 'closed' && c.stage !== 'stopped').length });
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
  const approval: Approval = {
    id: newId('A'), proposal_id: id, approver_id: userId, decision: body.decision, reason: body.reason,
    // Mock hash only. The real one is packages/case_model/payload_hash.py.
    payload_hash: await sha256(new TextEncoder().encode(JSON.stringify(approved))), expires_at: new Date(Date.now() + 7 * 864e5).toISOString(), created_at: now(),
  };
  log(p.case_id, userId, 'decision_recorded', { proposal_id: id, decision: body.decision, reason: body.reason });
  if (body.decision !== 'reject') advance(p.case_id, p.decision_type, approved);
  return json(201, approval);
}

/** What the workflow would do next, with fixed replies in place of the rules. */
function advance(caseId: string, type: DecisionType, approved: object) {
  const c = db.cases.find((x) => x.id === caseId)!;
  if (type === 'fault_split') {
    c.third_party_fault_pct = (approved as LiabilityProposal).third_party_fault_pct;
    c.stage = 'value';
    if (c.id === 'C-1042' && c.third_party_fault_pct === 70) {
      Object.assign(c, { recoverable_minor: 12600000, expected_net_minor: 6760000, stage: 'demand' });
      db.proposals.push(...seed.demand1042());
      log(c.id, 'system', 'case_valued', { recoverable_minor: 12600000, expected_net_minor: 6760000 });
    }
  } else if (type === 'demand_issue') {
    c.stage = 'negotiate';
    c.demands.push({ id: newId('DM'), case_id: c.id, amount_minor: (approved as NegotiationProposal).amount_minor, currency: 'INR', status: 'sent', sent_at: now(), created_at: now() });
    log(c.id, 'system', 'demand_sent', {});
  } else if (type === 'write_off') Object.assign(c, { stage: 'stopped', stop_reason: 'Written off: the cost is more than the expected recovery.' });
  else if (type === 'eligibility_unclear') c.stage = 'prove';
  else if (type === 'payment_mismatch') c.stage = 'negotiate';
}
