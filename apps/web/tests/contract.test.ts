// Checks every request and reply of the web app against role B's contracts/ folder.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { beforeEach, expect, test } from 'vitest';
import { mockFetch, resetMock } from '../src/api/mock';
import type { Activity, Case, CaseDetail, CaseEvent, PortfolioMetrics, Proposal, Valuation } from '../src/api/types';
import { inr } from '../src/format';

const read = (f: string) => JSON.parse(readFileSync(resolve(__dirname, '../../../contracts', f), 'utf8'));
const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
['enums.json', 'common.schema.json', 'agents/agent_output.schema.json', 'api/schemas.json'].forEach((f) => ajv.addSchema(read(f)));
const BASE = 'https://contracts.recoverai.invalid/';
function check(ref: string, data: unknown) {
  const ok = ajv.validate({ $ref: BASE + ref }, data);
  expect(ok, `${ref}: ${ajv.errorsText()}`).toBe(true);
}
const call = async (path: string, body?: object | FormData, user = 'U-1') => {
  const res = await mockFetch(path, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer mock-${user}` }, body: body instanceof FormData ? body : body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const approve = (proposal: string, user = 'U-1') => call(`/proposals/${proposal}/decision`, { decision: 'approve', reason: '', changed_output: null }, user);
const allCases = async (): Promise<CaseDetail[]> => Promise.all((await call('/cases')).body.items.map(async (c: Case) => (await call(`/cases/${c.id}`)).body));
const isOpen = (c: Case) => c.stage !== 'closed' && c.stage !== 'stopped';
const sum = (amounts: (number | null)[]) => amounts.reduce<number>((a, b) => a + (b ?? 0), 0);
beforeEach(resetMock);

test('the checker itself rejects a wrong reply', () => {
  expect(ajv.validate({ $ref: `${BASE}common.schema.json#/$defs/case` }, { id: 'C-1' })).toBe(false);
});

test('all GET replies match the contract', async () => {
  check('api/schemas.json#/$defs/me', (await call('/me')).body);
  const cases = (await call('/cases')).body;
  check('api/schemas.json#/$defs/list_page', cases);
  expect(cases.items.length).toBeGreaterThan(0);
  let proposals = 0;
  for (const c of cases.items) {
    check('common.schema.json#/$defs/case', c);
    check('api/schemas.json#/$defs/case_detail', (await call(`/cases/${c.id}`)).body);
    for (const e of (await call(`/cases/${c.id}/events`)).body.items) check('common.schema.json#/$defs/event', e);
    for (const p of (await call(`/cases/${c.id}/proposals`)).body.items) {
      check('common.schema.json#/$defs/proposal', p);
      check('agents/agent_output.schema.json', p.output);
      proposals++;
    }
  }
  expect(proposals).toBeGreaterThan(5);
});

test('every quoted fact is really on the page it names', async () => {
  for (const c of (await call('/cases')).body.items) for (const p of (await call(`/cases/${c.id}/proposals`)).body.items) for (const e of p.output.evidence) {
    const res = await mockFetch(`/documents/${e.document_id}/content`, { headers: { Authorization: 'Bearer mock-U-1' } });
    expect((await res.text()).split('\f')[e.page - 1], `${e.document_id} page ${e.page}`).toContain(e.fact);
  }
});

test('sample claim C-1042: approving 70% returns the agreed amounts', async () => {
  const { claim, expected } = read('examples/sample_claim.json');
  const body = { decision: 'approve', reason: '', changed_output: null };
  check('api/schemas.json#/$defs/decision_request', body);
  const res = await call('/proposals/P-3/decision', body);
  expect(res.status).toBe(201);
  check('common.schema.json#/$defs/approval', res.body);
  const c = (await call('/cases/C-1042')).body;
  check('api/schemas.json#/$defs/case_detail', c);
  expect(c).toMatchObject({ ...expected, claim_id: claim.id, third_party_fault_pct: 70 });
  const all = (await call('/cases/C-1042/proposals')).body.items;
  all.forEach((p: { output: unknown }) => check('agents/agent_output.schema.json', p.output));
  expect(all.at(-1).output.proposal.amount_minor).toBe(expected.recoverable_minor);
});

test('claim import and document upload match the contract', async () => {
  const { created_at: _, ...claim } = read('examples/sample_claim.json').claim;
  const body = { ...claim, id: 'CL-9' };
  check('api/schemas.json#/$defs/claim_import_request', body);
  const res = await call('/claims/import', body);
  expect(res.status).toBe(201);
  check('common.schema.json#/$defs/case', res.body);
  const form = new FormData();
  form.set('file', new File(['hello'], 'notes.txt', { type: 'text/plain' }));
  form.set('type', 'claim_notes');
  const d = await call(`/cases/${res.body.id}/documents`, form);
  expect(d.status).toBe(201);
  check('common.schema.json#/$defs/document', d.body);
});

test.each([
  ['no permission', '/proposals/P-3/decision', { decision: 'approve', reason: '', changed_output: null }, 'U-4', 403, 'not_allowed'],
  ['change without a new version', '/proposals/P-3/decision', { decision: 'change', reason: 'x', changed_output: null }, 'U-1', 400, 'invalid_request'],
  ['unknown case', '/cases/C-0', undefined, 'U-1', 404, 'not_found'],
  ['not signed in', '/me', undefined, 'nobody', 401, 'not_signed_in'],
])('error format: %s', async (_n, path, body, user, status, code) => {
  const res = await call(path, body, user);
  expect([res.status, res.body.error.code]).toEqual([status, code]);
  check('api/schemas.json#/$defs/error', res.body);
});

// ------------------------------------------------------------------ sample data: every case tells one story

test('each history is in order and ends where the case is now', async () => {
  const ids = new Set<string>();
  for (const c of await allCases()) {
    const events: CaseEvent[] = (await call(`/cases/${c.id}/events`)).body.items.reverse(); // the API sends the newest first
    const proposals: Proposal[] = (await call(`/cases/${c.id}/proposals`)).body.items;
    const times = events.map((e) => Date.parse(e.created_at));
    expect(times, c.id).toEqual([...times].sort((a, b) => a - b));
    expect(events[0]).toMatchObject({ action: 'claim_imported', created_at: c.created_at });
    expect(events.filter((e) => e.action === 'stage_changed').at(-1)?.details.stage ?? 'detect', c.id).toBe(c.stage);
    expect(events.filter((e) => e.action === 'proposal_saved').map((e) => e.details.proposal_id), c.id).toEqual(proposals.map((p) => p.id));
    expect(events.filter((e) => e.action === 'decision_recorded').map((e) => e.details.proposal_id), c.id).toEqual(proposals.filter((p) => ['approved', 'changed', 'rejected'].includes(p.status)).map((p) => p.id));
    expect(sum(c.payments.map((p) => p.amount_minor)), c.id).toBe(c.recovered_minor);
    for (const p of proposals) if (p.output.agent === 'negotiation') expect(p.output.proposal.letter_text).toContain(`repay ${inr(p.output.proposal.amount_minor)}.`);
    for (const id of [...events, ...proposals].map((x) => x.id)) { expect(ids.has(id), id).toBe(false); ids.add(id); }
  }
});

test('every known fact is really on the page it names', async () => {
  for (const c of await allCases()) for (const f of c.facts) {
    const res = await mockFetch(`/documents/${f.document_id}/content`, { headers: { Authorization: 'Bearer mock-U-1' } });
    expect((await res.text()).split('\f')[f.page - 1], f.id).toContain(f.value);
  }
});

// ------------------------------------------------------------------ endpoints proposed by role A, not in contract 1.0

const LOSS = ['paid', 'deductible', 'salvage', 'loss'];
const shape = (v: Valuation) => v.lines.map((l) => [l.key, l.kind, l.amount_minor]);

test('valuation: the lines join up and the totals match the case', async () => {
  for (const c of await allCases()) {
    const v: Valuation = (await call(`/cases/${c.id}/valuation`)).body;
    expect(v).toMatchObject({ case_id: c.id, currency: 'INR', fault_pct: c.third_party_fault_pct });
    expect(v.lines.map((l) => l.key), c.id).toEqual(c.recoverable_minor === null ? LOSS
      : [...LOSS, 'our_share', ...(c.recovered_minor ? ['recovered'] : []), 'recoverable', 'chance', 'remaining_cost', 'expected_net']);
    let position = v.lines[0].amount_minor; // the paid amount is the start
    for (const l of v.lines) {
      expect(l, c.id).toMatchObject(l.kind === 'total' ? { from_minor: 0, amount_minor: position } : { from_minor: position });
      expect(l.to_minor, `${c.id} ${l.key}`).toBe(l.from_minor + l.amount_minor);
      expect(Number.isInteger(l.amount_minor)).toBe(true);
      position = l.to_minor;
    }
    const amount = (key: string) => v.lines.find((l) => l.key === key)?.amount_minor ?? null;
    expect([amount('recoverable'), amount('expected_net')], c.id).toEqual([c.recoverable_minor, c.expected_net_minor]);
    expect(v.probability_pct === null, c.id).toBe(c.recoverable_minor === null);
  }
});

test('valuation of C-1042 before and after the fault split is approved', async () => {
  const loss = [['paid', 'total', 19000000], ['deductible', 'change', 1000000], ['salvage', 'change', -2000000], ['loss', 'total', 18000000]];
  const before: Valuation = (await call('/cases/C-1042/valuation')).body;
  expect(before).toMatchObject({ fault_pct: null, probability_pct: null });
  expect(shape(before)).toEqual(loss);
  await approve('P-3');
  const after: Valuation = (await call('/cases/C-1042/valuation')).body;
  expect(after).toMatchObject({ fault_pct: 70, probability_pct: 60 });
  expect(shape(after)).toEqual([...loss, ['our_share', 'change', -5400000], ['recoverable', 'total', 12600000],
    ['chance', 'change', -5040000], ['remaining_cost', 'change', -800000], ['expected_net', 'total', 6760000]]);
});

test('a fault split with no prepared amounts stops at the loss, and the changed version is kept', async () => {
  const { output } = (await call('/cases/C-1042/proposals')).body.items[2];
  await call('/proposals/P-3/decision', { decision: 'change', reason: 'x', changed_output: { ...output.proposal, third_party_fault_pct: 50 } });
  const v: Valuation = (await call('/cases/C-1042/valuation')).body;
  expect(v.fault_pct).toBe(50);
  expect(v.lines.map((l) => l.key)).toEqual(LOSS);
  expect((await call('/cases/C-1042/proposals')).body.items[2]).toMatchObject({ status: 'changed', output: { proposal: { third_party_fault_pct: 50 } } });
});

test('activity: one run per suggestion, in order, with the documents it used', async () => {
  for (const c of await allCases()) {
    const a: Activity = (await call(`/cases/${c.id}/activity`)).body;
    const proposals: Proposal[] = (await call(`/cases/${c.id}/proposals`)).body.items;
    expect(a.running).toBeNull();
    expect(a.runs.map((r) => [r.proposal_id, r.agent, r.status, r.finished_at])).toEqual(proposals.map((p) => [p.id, p.agent, p.output.status, p.created_at]));
    a.runs.forEach((r, i) => {
      const seconds = (Date.parse(r.finished_at) - Date.parse(r.started_at)) / 1000;
      expect(seconds > 0 && seconds < 15, r.proposal_id).toBe(true);
      if (i) expect(Date.parse(r.started_at), r.proposal_id).toBeGreaterThan(Date.parse(a.runs[i - 1].finished_at));
      for (const e of proposals[i].output.evidence) expect(r.documents.map((d) => d.id), r.proposal_id).toContain(e.document_id);
    });
  }
  await approve('P-3');
  const { runs }: Activity = (await call('/cases/C-1042/activity')).body;
  expect(runs.map((r) => r.agent)).toEqual(['detection', 'eligibility', 'liability', 'valuation', 'negotiation']);
  expect(runs.at(-1)!.documents).toEqual([{ id: 'D-1', type: 'claim_notes' }, { id: 'D-7', type: 'police_report' }]);
});

async function checkMetrics(): Promise<PortfolioMetrics> {
  const m: PortfolioMetrics = (await call('/metrics/portfolio')).body;
  const cases = await allCases();
  const open = cases.filter(isOpen);
  const today = new Date().toISOString().slice(0, 10);
  expect(m.as_of).toBe(today);
  expect(m.recovered_minor).toBe(sum(cases.map((c) => c.recovered_minor)));
  expect([m.open_cases, m.open_recoverable_minor]).toEqual([open.length, sum(open.map((c) => c.recoverable_minor))]);
  expect(m.missed_cases).toBe(open.filter((c) => c.limitation_date && c.limitation_date < today).length);

  expect(m.open_by_stage.map((s) => s.stage)).toEqual(['detect', 'check', 'prove', 'value', 'demand', 'negotiate', 'payment']);
  for (const s of m.open_by_stage) expect([s.count, s.recoverable_minor]).toEqual([open.filter((c) => c.stage === s.stage).length, sum(open.filter((c) => c.stage === s.stage).map((c) => c.recoverable_minor))]);

  const months = m.recovered_by_month.map((x) => x.month);
  expect(months).toHaveLength(6);
  expect(months.at(-1)).toBe(today.slice(0, 7));
  months.forEach((x, i) => { if (i) expect(Number(x.slice(0, 4)) * 12 + Number(x.slice(5)) - Number(months[i - 1].slice(0, 4)) * 12 - Number(months[i - 1].slice(5))).toBe(1); });
  const payments = cases.flatMap((c) => c.payments);
  for (const x of m.recovered_by_month) expect(x.amount_minor, x.month).toBe(sum(payments.filter((p) => p.created_at.startsWith(x.month)).map((p) => p.amount_minor)));

  expect(m.deadlines).toHaveLength(Math.min(6, open.length));
  const limits = m.deadlines.map((d) => d.limitation_date ?? '');
  expect(limits).toEqual(open.map((c) => c.limitation_date ?? '').sort().slice(0, 6));
  for (const d of m.deadlines) {
    expect(cases.find((c) => c.id === d.case_id)).toMatchObject({ limitation_date: d.limitation_date, recoverable_minor: d.recoverable_minor });
    expect(d.days_left).toBe(d.limitation_date ? (Date.parse(d.limitation_date) - Date.parse(today)) / 864e5 : null);
  }
  const pending = (await Promise.all(cases.map(async (c) => (await call(`/cases/${c.id}/proposals`)).body.items as Proposal[]))).flat().filter((p) => p.status === 'pending');
  expect(sum(m.waiting.map((w) => w.count))).toBe(pending.length);
  for (const w of m.waiting) expect(w.count).toBe(pending.filter((p) => p.decision_type === w.decision_type).length);
  return m;
}

test('metrics add up to the case list, and change after a decision', async () => {
  const before = await checkMetrics();
  expect(before.average_days_to_close).toBe(87); // 74 days for C-1008 and 100 for C-1012
  await approve('P-3');
  const valued = await checkMetrics();
  expect(valued.open_recoverable_minor - before.open_recoverable_minor).toBe(12600000);
  await approve('P-8');
  expect((await checkMetrics()).open_cases).toBe(before.open_cases - 1);
});
