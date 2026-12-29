import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api } from '../src/api/client';
import type { Activity, Agent, AgentRun, CaseDetail, CaseEvent, Proposal, ProposalStatus } from '../src/api/types';
import { AgentView } from '../src/components/AgentView';
import { CaseStory } from '../src/components/CaseStory';
import { CasePage } from '../src/pages/CasePage';

// Small fixed data, so these tests do not depend on the mock API's sample cases.
const T = '2026-12-14T05:00:00Z';
const caseWith = (more: Partial<CaseDetail> = {}): CaseDetail => ({
  id: 'C-1', claim_id: 'CL-1', stage: 'prove', owner_id: 'U-1', limitation_date: '2029-01-01', third_party_fault_pct: null, recoverable_minor: null,
  expected_net_minor: null, recovered_minor: 0, currency: 'INR', stop_reason: null, created_at: T,
  parties: [{ id: 'PT-1', case_id: 'C-1', role: 'third_party', name: 'R. Pillai', insurer: null, contact: null, created_at: T }], facts: [], demands: [], payments: [], ...more,
});
const PROPOSALS: Record<Agent, object> = {
  detection: { recovery_flag: true, third_party_name: 'R. Pillai', reason: 'Another car was involved.' },
  eligibility: { result: 'eligible', clause: 'Clause 9, right to recover' },
  liability: { third_party_fault_pct: 70, checklist: [] },
  valuation: { recommendation: 'pursue', explanation: 'Good evidence.' },
  negotiation: { kind: 'demand', recipient: 'PT-1', amount_minor: 12600000, currency: 'INR', letter_text: 'Please pay.', attachment_ids: [] },
  payment: { payment_id: 'PY-1', demand_id: 'DM-1', match: 'partial', balance_minor: 2600000 },
};
const DECIDES: Partial<Record<Agent, Proposal['decision_type']>> = { liability: 'fault_split', negotiation: 'demand_issue', payment: 'payment_mismatch' };
const made = (agent: Agent, status: ProposalStatus = 'not_required', output: object = {}): Proposal => ({
  id: `P-${agent}`, case_id: 'C-1', agent, decision_type: DECIDES[agent] ?? null, status, created_at: T, versions: { prompt: `${agent}-1`, model: 'test' },
  output: { case_id: 'C-1', agent, status: 'ready', evidence: [], conflicts: [], versions: { prompt: `${agent}-1`, model: 'test' }, proposal: PROPOSALS[agent], ...output },
} as unknown as Proposal);
const ran = (agent: Agent, seconds: number): AgentRun => ({
  agent, proposal_id: `P-${agent}`, status: 'ready', started_at: T, finished_at: new Date(Date.parse(T) + seconds * 1000).toISOString(),
  documents: [{ id: 'D-1', type: 'claim_notes' }, { id: 'D-7', type: 'police_report' }],
});
const proving = (status: ProposalStatus = 'pending') => [made('detection'), made('eligibility'), made('liability', status, { conflicts: ['Witness 1: green', 'Witness 2: red'] })];
const event = (n: number, actor: string, action: string, details: CaseEvent['details'] = {}): CaseEvent => ({ id: `E-${n}`, case_id: 'C-1', actor, action, details, created_at: `2026-12-${10 + n}T05:00:00Z` });

const view = (c: CaseDetail, proposals: Proposal[], activity: Activity | null, onShow = vi.fn()) => { render(<AgentView c={c} proposals={proposals} activity={activity} shown={proposals.at(-1)} onShow={onShow} />); return onShow; };
/** The list item of one agent, by its place in the line. */
const agentAt = (n: number) => screen.getAllByRole('listitem')[n].textContent;
const serve = (c: CaseDetail, proposals: Proposal[], activity: Activity | null, events: CaseEvent[] = []) => {
  vi.spyOn(api, 'case').mockResolvedValue(c); vi.spyOn(api, 'events').mockResolvedValue(events); vi.spyOn(api, 'valuation').mockResolvedValue(null);
  return { proposals: vi.spyOn(api, 'proposals').mockResolvedValue(proposals), activity: vi.spyOn(api, 'activity').mockResolvedValue(activity) };
};

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true, now: Date.parse(T) + 60000 }));
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

test('agent view: a new case waits, and nothing can be replayed', () => {
  view(caseWith({ stage: 'detect', parties: [] }), [], { running: null, runs: [] });
  expect(screen.getByText('The agents are ready')).toBeTruthy();
  expect(agentAt(0)).toContain('Waiting');
  expect(screen.queryByRole('button')).toBeNull();
});

test('agent view: the running agent shows its documents and the seconds, and finished ones show their time', () => {
  view(caseWith(), [made('detection'), made('eligibility')], { running: { agent: 'liability', started_at: new Date(Date.now() - 7000).toISOString(), documents: [{ id: 'D-7', type: 'police_report' }] }, runs: [ran('detection', 3), ran('eligibility', 0.4)] });
  expect(screen.getByText('Prove is working now')).toBeTruthy();
  expect(agentAt(2)).toMatch(/Working now7 s.*Reading 1 document.*Police report D-7/);
  act(() => { vi.advanceTimersByTime(2000); });
  expect(agentAt(2)).toContain('9 s');
  expect(agentAt(0)).toMatch(/^FindDoneR\. Pillai may be at fault.*3 s, read 2 documents$/);
  expect(agentAt(1)).toMatch(/Clause 9 lets us recover.*under 1 s/);
  expect(screen.queryByRole('button', { name: 'Replay' })).toBeNull();
});

test('agent view: every finished box shows what was found and from which paper, different papers first', () => {
  const said = (fact: string, document_id: string, page = 1) => ({ document_id, page, fact });
  const evidence = [said('He did not stop', 'D-7', 2), said('The light was red', 'D-7'), said('It was raining', 'D-7'), said('He hit our car', 'D-1')];
  const runs = [ran('detection', 3), ran('liability', 3)];
  view(caseWith(), [made('detection', 'not_required', { evidence }), made('eligibility'), made('liability', 'pending', { evidence })], { running: null, runs });
  expect(agentAt(0)).toMatch(/He did not stopFromPolice report D-7Claim notes D-1/);
  expect(agentAt(0)).not.toContain('It was raining');
  expect(agentAt(1)).toContain('No quote from a paper');
  expect(agentAt(2)).toMatch(/What it foundHe did not stopPolice report D-7, page 2He hit our carClaim notes D-1, page 1The light was red.*and 1 more below/);
  expect(agentAt(3)).not.toContain('From');
  expect(screen.getByRole('button', { name: /^Find agent, done.*From Police report D-7, Claim notes D-1\./ })).toBeTruthy();
});

test('agent view: a decision is needed, and a click opens the latest suggestion', async () => {
  const onShow = view(caseWith(), proving(), { running: null, runs: [] });
  expect(agentAt(2)).toMatch(/Needs a decision70% on the other side, 2 witnesses disagree/);
  expect(screen.getByText('Next: confirm the fault split')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /^Check agent, done/ }));
  expect(onShow).toHaveBeenCalledWith('P-eligibility');
});

test('agent view: blocked with an empty proposal, stopped, closed, and waiting for the other side', () => {
  view(caseWith({ stage: 'check' }), [made('detection'), made('eligibility', 'not_required', { status: 'blocked', proposal: {}, conflicts: ['blocked: no policy'] })], null);
  expect(agentAt(1)).toMatch(/BlockedCould not finish/);
  cleanup();
  view(caseWith({ stage: 'stopped' }), [made('detection')], null);
  expect([agentAt(0), agentAt(3)]).toEqual([expect.stringContaining('Done'), expect.stringContaining('Not needed')]);
  cleanup();
  view(caseWith({ stage: 'closed', recovered_minor: 12600000 }), [made('payment', 'approved', { proposal: { payment_id: 'PY-1', demand_id: 'DM-1', match: 'full', balance_minor: 0 } })], null);
  expect(screen.getByText('₹1,26,000 was recovered.')).toBeTruthy();
  expect(agentAt(5)).toContain('DonePaid in full');
  cleanup();
  const demands = [{ id: 'DM-1', case_id: 'C-1', amount_minor: 12600000, currency: 'INR' as const, status: 'sent', sent_at: T, created_at: T }];
  view(caseWith({ stage: 'negotiate', demands }), [made('negotiation', 'approved')], null);
  expect(screen.getByText('Waiting for the other side')).toBeTruthy();
  expect(agentAt(4)).toContain('Letter for ₹1,26,000. Waiting for an answer');
});

test('agent view without the activity endpoint: stage and suggestions only, no times and no replay', () => {
  view(caseWith({ stage: 'value', third_party_fault_pct: 80 }), [], null);
  expect(agentAt(0)).toContain('DoneR. Pillai may be at fault');
  expect(agentAt(2)).toContain('Done80% on the other side');
  expect(agentAt(3)).toContain('Waiting');
  expect(document.body.textContent).not.toMatch(/\d s|document/);
  expect(screen.queryByRole('button', { name: 'Replay' })).toBeNull();
});

test('replay is labelled, plays the recorded runs in order, can be stopped, and sends nothing to the API', () => {
  const calls = Object.keys(api).map((k) => vi.spyOn(api, k as 'case'));
  const onShow = view(caseWith(), proving(), { running: null, runs: [ran('detection', 3), ran('eligibility', 4), ran('liability', 9)] });
  fireEvent.click(screen.getByRole('button', { name: 'Replay' }));
  expect(screen.getByText('Replay: Find is working')).toBeTruthy();
  expect(screen.getByText(/recorded runs, sped up. Nothing is running now/)).toBeTruthy();
  expect(agentAt(2)).toContain('Waiting');
  act(() => { vi.advanceTimersByTime(1900); });
  expect(agentAt(0)).toContain('Done');
  expect(screen.getByText('Replay: Check is working')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Stop replay' }));
  expect(agentAt(2)).toContain('Needs a decision');
  fireEvent.click(screen.getByRole('button', { name: 'Replay' }));
  for (let i = 0; i < 3; i++) act(() => { vi.advanceTimersByTime(1900); });
  expect(screen.getByText('Recorded times: Find 3 s, Check 4 s, Prove 9 s.')).toBeTruthy();
  for (const c of calls) expect(c).not.toHaveBeenCalled();
  expect(onShow).not.toHaveBeenCalled();
});

test('with reduced motion the replay goes straight to its result', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  view(caseWith(), proving(), { running: null, runs: [ran('detection', 3)] });
  fireEvent.click(screen.getByRole('button', { name: 'Replay' }));
  expect(screen.getByText('The replay has ended')).toBeTruthy();
});

test('typed text survives polling and a visit to another tab', async () => {
  const letter = [made('negotiation', 'pending')];
  const served = serve(caseWith({ stage: 'demand' }), letter, { running: { agent: 'negotiation', started_at: T, documents: [] }, runs: [] });
  render(<CasePage id="C-1" />);
  fireEvent.change(await screen.findByLabelText('Letter'), { target: { value: 'My own words' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add a note' }));
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Clearer' } });
  const before = served.activity.mock.calls.length;
  for (let i = 0; i < 4; i++) await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(served.activity.mock.calls.length).toBeGreaterThanOrEqual(before + 3);
  fireEvent.click(screen.getByRole('tab', { name: 'History' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Evidence and decision' }));
  expect((screen.getByLabelText('Letter') as HTMLTextAreaElement).value).toBe('My own words');
  expect((screen.getByLabelText('Reason') as HTMLTextAreaElement).value).toBe('Clearer');
});

test('a new decision appears by itself when the agent finishes, and polling stops only when the case is closed', async () => {
  const served = serve(caseWith(), proving().slice(0, 2), { running: { agent: 'liability', started_at: T, documents: [] }, runs: [] });
  render(<CasePage id="C-1" />);
  await screen.findByText('Prove is working now');
  expect(screen.queryByRole('button', { name: 'Approve 70%' })).toBeNull();
  served.proposals.mockResolvedValue(proving());
  served.activity.mockResolvedValue({ running: null, runs: [] });
  await act(() => vi.advanceTimersByTimeAsync(1200));
  expect(await screen.findByRole('button', { name: 'Approve 70%' })).toBeTruthy();
  // Someone else decides: this page must notice it too.
  served.proposals.mockResolvedValue(proving('approved'));
  vi.spyOn(api, 'case').mockResolvedValue(caseWith({ stage: 'closed' }));
  await act(() => vi.advanceTimersByTimeAsync(2500));
  expect(screen.queryByRole('button', { name: 'Approve 70%' })).toBeNull();
  const calls = served.proposals.mock.calls.length;
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(served.proposals.mock.calls.length).toBe(calls);
});

test('typed text is kept while another agent is shown', async () => {
  serve(caseWith({ stage: 'demand' }), [...proving('approved'), made('negotiation', 'pending')], null);
  render(<CasePage id="C-1" />);
  fireEvent.change(await screen.findByLabelText('Letter'), { target: { value: 'Mine' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add a note' }));
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Clearer' } });
  fireEvent.click(screen.getByRole('button', { name: /^Prove agent/ }));
  expect(screen.queryByLabelText('Letter')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^Ask agent/ }));
  expect((screen.getByLabelText('Letter') as HTMLTextAreaElement).value).toBe('Mine');
  expect((screen.getByLabelText('Reason') as HTMLTextAreaElement).value).toBe('Clearer');
});

test('a finished replay does not start again when new runs arrive', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true })); // Reduced motion: the replay ends at once.
  const show = (proposals: Proposal[], runs: AgentRun[]) => <AgentView c={caseWith({ stage: 'demand' })} proposals={proposals} activity={{ running: null, runs }} onShow={vi.fn()} />;
  const { rerender } = render(show(proving(), [ran('detection', 1)]));
  fireEvent.click(screen.getByRole('button', { name: 'Replay' }));
  expect(screen.getByText('The replay has ended')).toBeTruthy();
  rerender(show([...proving('approved'), made('negotiation', 'pending')], [ran('detection', 1), ran('valuation', 1), ran('negotiation', 1)]));
  expect(screen.getByText('Ask is done. Now a person decides.')).toBeTruthy();
});

test('screens say truthfully what a person decided and what could not finish', () => {
  const unclear = { ...made('eligibility', 'approved', { proposal: { result: 'unclear', clause: null } }), decision_type: 'eligibility_unclear' as const };
  view(caseWith(), [made('detection'), unclear], null);
  expect(agentAt(1)).toContain('A person confirmed that we may recover');
  cleanup();
  render(<CaseStory c={caseWith()} proposals={[made('negotiation', 'not_required', { status: 'blocked' })]} events={[event(1, 'negotiation', 'proposal_saved', { proposal_id: 'P-negotiation' })]} />);
  expect(screen.getByRole('heading', { name: 'The Ask agent could not write' })).toBeTruthy();
  expect(screen.getByText('Agents have not made a suggestion.')).toBeTruthy();
});

test('story: groups both actor formats into chapters, and names the person who decided', () => {
  const events = [ // Newest first, as the API sends them.
    event(9, 'worker', 'stage_changed', { stage: 'negotiate' }), event(8, 'worker', 'action_result', { action_type: 'send_demand', status: 'sent' }),
    event(7, 'U-1', 'decision_recorded', { proposal_id: 'P-negotiation', decision: 'approve', reason: '' }), event(6, 'negotiation', 'proposal_created', { proposal_id: 'P-negotiation' }),
    event(5, 'U-3', 'decision_recorded', { proposal_id: 'P-liability', decision: 'approve', reason: 'The police report is clear' }), event(4, 'agent:liability', 'proposal_saved', { proposal_id: 'P-liability' }),
    event(3, 'U-1', 'document_added', { document_id: 'D-7', type: 'police_report' }), event(2, 'U-1', 'document_added', { document_id: 'D-1', type: 'claim_notes' }), event(1, 'U-1', 'claim_imported', { claim_id: 'CL-1' }),
  ];
  const demands = [{ id: 'DM-1', case_id: 'C-1', amount_minor: 12600000, currency: 'INR' as const, status: 'sent', sent_at: '2026-12-18T05:00:00Z', created_at: T }];
  render(<CaseStory c={caseWith({ stage: 'negotiate', third_party_fault_pct: 70, demands })} proposals={[...proving('approved'), made('negotiation', 'approved')]} events={events} />);
  expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(['Claim opened', 'Fault agreed', 'Letter sent']);
  const decision = screen.getByText('Agreed that the other side was 70% at fault').closest('.decision') as HTMLElement;
  expect(within(decision).getByText('Leela Nair')).toBeTruthy();
  expect(within(decision).getByText('“The police report is clear”')).toBeTruthy();
  expect(screen.getByText('Prove agent').closest('.decision')).toBeNull();
  expect(screen.getByText('Added 2 documents: claim notes, police report')).toBeTruthy();
  expect(screen.getAllByText('The letter was sent')).toHaveLength(1);
  expect(screen.getByText('People made 2 decisions.', { exact: false })).toBeTruthy();
});

test('story: an unknown event is shown plainly, and the full log keeps every entry', async () => {
  const events = [event(3, 'worker', 'stage_changed', { stage: 'check' }), event(2, 'night_shift', 'file_sent_to_archive', { box: 12, value_minor: 500 }), event(1, 'U-1', 'claim_imported', { claim_id: 'CL-1' })];
  render(<CaseStory c={caseWith({ stage: 'check' })} proposals={[]} events={events} />);
  expect(screen.getByText('File sent to archive')).toBeTruthy();
  expect(screen.getByText('Night shift')).toBeTruthy();
  expect(screen.queryByRole('table')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show every entry (3)' }));
  const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1).map((r) => [...r.children].map((x) => x.textContent));
  expect(rows).toEqual([
    ['2026-12-13 05:00', 'Worker', 'Stage changed', 'Stage: check'],
    ['2026-12-12 05:00', 'Night shift', 'File sent to archive', 'Box: 12. Value: ₹5'],
    ['2026-12-11 05:00', 'U-1', 'Claim imported', 'Claim id: CL-1'],
  ]);
});

test('story: one event, and money that has no event of its own', () => {
  render(<CaseStory c={caseWith({ stage: 'detect', parties: [] })} proposals={[]} events={[event(1, 'U-1', 'claim_imported', { claim_id: 'CL-1' })]} />);
  expect(screen.getByText('Opened the case from claim CL-1')).toBeTruthy();
  expect(screen.getByText(/The case is open, at step Find/)).toBeTruthy();
  cleanup();
  const payments = [{ id: 'PY-1', case_id: 'C-1', bank_reference: 'NEFT-1', amount_minor: 7500000, currency: 'INR' as const, match_status: 'full', created_at: T }];
  render(<CaseStory c={caseWith({ stage: 'closed', recovered_minor: 7500000, payments })} proposals={[]} events={[]} />);
  expect(screen.getByText('₹75,000 arrived')).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Case closed' })).toBeTruthy();
});

test('a letter with a mistake cannot be approved until it is fixed', async () => {
  serve(caseWith({ stage: 'demand' }), [made('negotiation', 'pending')], null);
  const check = vi.spyOn(api, 'checkLetter').mockImplementation(async (_p, text) => (text.includes('Dear') ? { items: [], fixed: null }
    : { items: [{ level: 'must', title: 'A space was never filled in', help: 'Our name goes here.', quote: '[Name]', easy: true }], fixed: 'Dear Sir or Madam, please pay.' }));
  render(<CasePage id="C-1" />);
  expect(await screen.findByText('Fix 1 thing before you approve')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Approve letter' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', { name: 'Reject' }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Fix the easy ones for me' }));
  expect((screen.getByLabelText('Letter') as HTMLTextAreaElement).value).toBe('Dear Sir or Madam, please pay.');
  expect(await screen.findByText('The letter check found no mistakes')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Approve edited letter' }) as HTMLButtonElement).disabled).toBe(false);
  expect(check).toHaveBeenLastCalledWith('P-negotiation', 'Dear Sir or Madam, please pay.');
});

test('a blocked agent can try again, and only a letter can be made without AI', async () => {
  const stuck = { status: 'blocked', proposal: {}, conflicts: ['blocked: wrong paper'] };
  serve(caseWith({ stage: 'negotiate' }), [made('negotiation', 'not_required', stuck)], null);
  const start = vi.spyOn(api, 'tryAgain').mockRejectedValueOnce(new Error('The agent is already working on it.')).mockResolvedValue({});
  render(<CasePage id="C-1" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('The agent is already working on it.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Make a plain letter without AI' }));
  expect(await screen.findByText(/The plain letter is being made/)).toBeTruthy();
  expect(start.mock.calls).toEqual([['C-1', 'P-negotiation', 'agent'], ['C-1', 'P-negotiation', 'plain']]);
  cleanup();
  serve(caseWith({ stage: 'check' }), [made('eligibility', 'not_required', stuck)], null);
  render(<CasePage id="C-1" />);
  expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /without AI/ })).toBeNull();
  cleanup();
  serve(caseWith({ stage: 'closed' }), [made('negotiation', 'not_required', stuck)], null);
  render(<CasePage id="C-1" />);
  await screen.findByText('wrong paper');
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});

test('the case says what happens next and who must act', async () => {
  serve(caseWith({ stage: 'negotiate' }), [made('negotiation', 'pending')], null);
  const next = vi.spyOn(api, 'nextStep').mockResolvedValue({ step: { kind: 'decide', title: 'Check the payment that arrived', text: '₹10 arrived.', who: [{ name: 'Tom Dsouza', role: 'finance' }], you: false, proposal_id: 'P-negotiation' } });
  render(<CasePage id="C-1" />);
  const box = within(await screen.findByRole('region', { name: 'What happens next' }));
  expect(box.getByText('Someone else must decide')).toBeTruthy();
  expect(box.getByText('Tom Dsouza')).toBeTruthy();
  fireEvent.click(box.getByRole('button', { name: 'Look at it' }));
  expect(screen.getByRole('tab', { name: 'Evidence and decision' }).getAttribute('aria-selected')).toBe('true');
  cleanup();
  next.mockClear();
  serve(caseWith({ stage: 'closed' }), [made('negotiation', 'approved')], null);
  render(<CasePage id="C-1" />);
  await screen.findByText('This case is closed');
  expect(screen.queryByRole('region', { name: 'What happens next' })).toBeNull();
  expect(next).not.toHaveBeenCalled();
});

test('the letter of the other side is shown above our answer, and all letters are in their own tab', async () => {
  serve(caseWith({ stage: 'negotiate' }), [made('negotiation', 'pending', { proposal: { ...PROPOSALS.negotiation, kind: 'reply' } })], null);
  const entry = { amount_minor: null, attached: [], document_id: null, at: T };
  vi.spyOn(api, 'letters').mockResolvedValue({ answers: { 'P-negotiation': 'D-9' }, talk: [
    { ...entry, from: 'us', kind: 'send_demand', text: 'Please pay.', attached: [{ id: 'D-7', type: 'police_report' }] },
    { ...entry, from: 'them', kind: 'reply', text: 'Please send <b>the</b> report.', document_id: 'D-9' }] });
  render(<CasePage id="C-1" />);
  const wrote = within(await screen.findByRole('region', { name: 'What the other side wrote' }));
  expect(wrote.getByText('Please send <b>the</b> report.')).toBeTruthy();
  expect(screen.getByLabelText('Our answer')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: 'Letters' }));
  expect(screen.getByText('Our demand letter')).toBeTruthy();
  expect(screen.getByText('Police report D-7')).toBeTruthy();
  expect(screen.getByText('Their reply')).toBeTruthy();
});

test('the page says so when the model wrote the answer in a sample case', async () => {
  const sample = { ...made('detection', 'approved'), versions: { model: 'prepared-sample', prompt: 'x', rules: 'x' } };
  const answer = { ...made('negotiation', 'pending', { proposal: { ...PROPOSALS.negotiation, kind: 'reply' } }), versions: { model: 'gpt-5.4-nano', prompt: 'x', rules: 'x' } };
  serve(caseWith({ stage: 'negotiate' }), [sample, answer], null);
  render(<CasePage id="C-1" />);
  expect(await screen.findByText(/by the AI model gpt-5.4-nano/)).toBeTruthy();
  expect(screen.queryByText(/No AI model wrote them/)).toBeNull();
});
