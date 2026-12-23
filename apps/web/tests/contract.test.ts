// Checks every request and reply of the web app against role B's contracts/ folder.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { beforeEach, expect, test } from 'vitest';
import { mockFetch, resetMock } from '../src/api/mock';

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
