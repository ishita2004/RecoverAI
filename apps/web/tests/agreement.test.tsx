import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../src/api/client';
import { users } from '../src/api/mockData';
import type { AgreementState, CaseDetail, Proposal } from '../src/api/types';
import { AgentView } from '../src/components/AgentView';
import { AgreementPanel } from '../src/components/Agreement';
import { ProposalCard } from '../src/components/ProposalCard';
import { Me } from '../src/roles';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const TEXT = 'The other side pays ₹1,80,000.', as = (n: number) => ({ ...users.find((u) => u.id === `U-${n}`)!, ...(n === 5 && { authority_limit_minor: 100000000 }) });
const signed = (more: Partial<NonNullable<AgreementState['agreement']>> = {}): AgreementState => ({ case_id: 'C-1', draft: null, agreement: {
  id: 'AG-1', state: 'their_signature', proposal_id: 'P-1', amount_minor: 18000000, text: TEXT, code: 'ab12cd34ef56ab78ffff', theirs: null, check: null,
  ours: { name: 'Priya Das', role: 'compliance', at: '2026-12-30T10:00:00Z', strokes: [[1, 2, 30, 40]] }, ...more } });
const letter = { id: 'P-1', case_id: 'C-1', agent: 'negotiation', decision_type: 'settlement', status: 'pending', created_at: '2026-12-30T09:00:00Z', versions: { prompt: 'x', model: 'y' },
  output: { case_id: 'C-1', agent: 'negotiation', status: 'ready', evidence: [], conflicts: [], versions: { prompt: 'x', model: 'y' }, proposal: { kind: 'settlement', recipient: 'PT-1', amount_minor: 18000000, currency: 'INR', letter_text: 'We accept.', attachment_ids: [] } } } as unknown as Proposal;
const card = (n: number, agreement: AgreementState, done = vi.fn()) => { render(<Me.Provider value={as(n)}><ProposalCard proposal={letter} names={{}} source={null} onSource={vi.fn()} onDecided={done} draft={{}} agreement={agreement} /></Me.Provider>); return done; };

test('everybody can read who signed, and nobody decides there', () => {
  const { rerender } = render(<AgreementPanel caseId="C-1" data={signed()} onChanged={vi.fn()} />);
  expect(screen.getByRole('img', { name: 'Signature of Priya Das' })).toBeTruthy();
  expect(screen.getByText('not signed yet')).toBeTruthy();
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Download as PDF']);
  rerender(<AgreementPanel caseId="C-1" data={signed({ state: 'complete', theirs: { name: 'Meera Joshi', role: null, at: '2026-12-30T11:00:00Z', strokes: [] } })} onChanged={vi.fn()} />);
  expect(screen.getByRole('heading', { name: 'Settlement agreement, signed by both sides' })).toBeTruthy();
});

test('a settlement is signed: the name and the tick are needed, the drawing goes along', async () => {
  const sign = vi.spyOn(api, 'sign').mockResolvedValue(signed()), decide = vi.spyOn(api, 'decide');
  Object.assign(SVGElement.prototype, { setPointerCapture: vi.fn() }); // The test browser has no real pointer.
  const done = card(5, { case_id: 'C-1', draft: TEXT, agreement: null });
  fireEvent.click(screen.getByRole('button', { name: 'Sign the settlement' }));
  const box = within(await screen.findByRole('dialog', { name: 'Sign the settlement agreement' })), send = () => fireEvent.click(box.getByRole('button', { name: 'Sign and send to the manager' }));
  expect(box.getByText(TEXT)).toBeTruthy();
  send();
  expect(box.getByRole('alert').textContent).toContain('Priya Das');
  fireEvent.change(box.getByLabelText('Type your full name'), { target: { value: 'priya das' } });
  send();
  expect(box.getByRole('alert').textContent).toContain('Tick the box');
  const pad = box.getByRole('img', { name: 'Box to draw your signature in' });
  fireEvent.pointerDown(pad, { clientX: 10, clientY: 10 });
  fireEvent.pointerMove(pad, { clientX: 60, clientY: 40 });
  fireEvent.pointerUp(pad);
  fireEvent.click(box.getByRole('checkbox'));
  send();
  await vi.waitFor(() => expect(done).toHaveBeenCalled());
  const body = sign.mock.calls[0][1];
  expect(body).toMatchObject({ name: 'priya das', agree: true, changed_output: null });
  expect(body.strokes).toHaveLength(1);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(decide).not.toHaveBeenCalled();
});

test('a settlement always has the sign button, also before the agreement has loaded', async () => {
  const load = vi.spyOn(api, 'agreement').mockResolvedValueOnce(null).mockResolvedValueOnce({ case_id: 'C-1', draft: TEXT, agreement: null });
  render(<Me.Provider value={as(5)}><ProposalCard proposal={letter} names={{}} source={null} onSource={vi.fn()} onDecided={vi.fn()} draft={{}} agreement={null} /></Me.Provider>);
  expect(screen.queryByRole('button', { name: /approve/i })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Sign the settlement' }));
  expect((await screen.findByRole('alert')).textContent).toContain('could not be opened');
  fireEvent.click(screen.getByRole('button', { name: 'Sign the settlement' }));
  expect(within(await screen.findByRole('dialog')).getByText(TEXT)).toBeTruthy();
  expect(load).toHaveBeenCalledWith('C-1');
});

const waits = () => signed({ state: 'manager' });
const panel = (n: number, done = vi.fn()) => { render(<Me.Provider value={as(n)}><AgreementPanel caseId="C-1" data={waits()} onChanged={done} /></Me.Provider>); return done; };

test('the manager approves after "are you sure", and a no needs a reason', async () => {
  const decide = vi.spyOn(api, 'decideAgreement').mockResolvedValue(signed()), done = panel(2);
  fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
  const box = within(screen.getByRole('dialog'));
  fireEvent.click(box.getByRole('button', { name: 'Reject' }));
  expect(box.getByRole('alert').textContent).toContain('Write why');
  fireEvent.click(box.getByRole('button', { name: /No/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
  expect(decide).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Yes, approve' }));
  expect(await screen.findByText(/go to the other side\.$/)).toBeTruthy();
  expect(decide).toHaveBeenCalledWith('C-1', 'approve', '');
  expect(done).toHaveBeenCalled();
});

test.each([1, 3, 4, 5])('person %i cannot approve for the manager', (n) => {
  panel(n);
  expect(screen.getByText(/waits for the manager/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: /approve|reject/i })).toBeNull();
  cleanup();
  card(n, waits());
  expect(screen.queryByRole('button', { name: /sign|approve|reject/i })).toBeNull();
});

test.each([1, 2])('person %i cannot sign or reject a settlement', (n) => {
  card(n, { case_id: 'C-1', draft: TEXT, agreement: null });
  expect(screen.getByText(/This waits for compliance/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: /sign|approve|reject/i })).toBeNull();
});

test('while compliance decides about an offer, the usual answer waits and the Ask box says so', () => {
  const reply = { ...letter, decision_type: 'reply_issue' } as Proposal;
  render(<Me.Provider value={as(1)}><ProposalCard proposal={reply} names={{}} source={null} onSource={vi.fn()} onDecided={vi.fn()} draft={{}} onHold /></Me.Provider>);
  expect(screen.getByText(/Compliance decides about their offer first/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: /approve|reject/i })).toBeNull();
  cleanup();
  const c = { id: 'C-1', stage: 'negotiate', demands: [], payments: [], parties: [], third_party_fault_pct: 100 } as unknown as CaseDetail;
  render(<AgentView c={c} offered={18000000} proposals={[reply]} activity={null} onShow={vi.fn()} />);
  expect(screen.getByRole('button', { name: /Ask agent, waiting for compliance/ })).toBeTruthy();
});
