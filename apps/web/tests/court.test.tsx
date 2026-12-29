import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../src/api/client';
import { users } from '../src/api/mockData';
import type { AdminOverview, CaseDetail, CourtState } from '../src/api/types';
import { AgentView } from '../src/components/AgentView';
import { CourtPanel } from '../src/components/Court';
import { ADMIN } from '../src/pages/Admin';
import { Me } from '../src/roles';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const LETTER = 'This matter has been escalated to court.';
const NONE: CourtState = { case_id: 'C-1', why_not: null, letter: LETTER, court: null };
const ASKED: CourtState = { case_id: 'C-1', why_not: 'This was already done.', letter: null, court: { state: 'asked', proposal_id: 'P-9', reason: 'They never pay', problem: null, letter: LETTER, asked_by: 'Imran Shaikh', asked_at: '2026-12-29T10:00:00Z', sent_at: null,
  waits_for: ['legal'], people: [{ name: 'Leela Nair', role: 'legal' }], approved: [{ name: 'Imran Shaikh', role: 'manager' }] } };
const as = (n: number) => users.find((u) => u.id === `U-${n}`)!;
const show = (n: number, data: CourtState, done = vi.fn()) => { render(<Me.Provider value={as(n)}><CourtPanel caseId="C-1" data={data} over={false} onChanged={done} /></Me.Provider>); return done; };

test('escalate asks "are you sure" first, and shows the letter', async () => {
  const ask = vi.spyOn(api, 'askCourt').mockResolvedValue(ASKED);
  const done = show(2, NONE);
  fireEvent.click(screen.getByRole('button', { name: 'Escalate to court' }));
  const box = screen.getByRole('dialog', { name: 'Are you sure?' });
  expect(within(box).getByText(LETTER)).toBeTruthy();
  fireEvent.click(within(box).getByRole('button', { name: 'No, go back' }));
  expect(ask).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Escalate to court' }));
  fireEvent.click(screen.getByRole('button', { name: 'Yes, escalate to court' }));
  await screen.findByText('Saved. It now waits for Leela Nair (legal). Nothing is sent before that.');
  expect(done).toHaveBeenCalledTimes(1);
});

test('legal approves with one more question, and a no needs a reason', async () => {
  const decide = vi.spyOn(api, 'decide').mockResolvedValue({} as never);
  vi.spyOn(api, 'court').mockResolvedValue({ ...ASKED, court: { ...ASKED.court!, state: 'sent', waits_for: [] } });
  const done = show(3, ASKED);
  fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reject' }));
  expect(screen.getByRole('alert').textContent).toContain('Write why');
  expect(decide).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'No, go back' }));
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
  expect(screen.getByRole('dialog').textContent).toContain('cannot be taken back');
  fireEvent.click(screen.getByRole('button', { name: 'Yes, approve' }));
  await screen.findByText('Approved. The court notice was sent to the other side.');
  expect(done).toHaveBeenCalledTimes(1);
});

test('others see who must decide, without buttons, and finance does not see the ask', () => {
  show(1, ASKED);
  expect(screen.getByText(/It waits for Leela Nair \(legal\)/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  cleanup();
  show(4, NONE);
  expect(screen.queryByText('Escalate to court')).toBeNull();
  cleanup();
  show(1, { ...NONE, why_not: 'The other side must get our first letter before this.', letter: null });
  expect(screen.getByRole('button', { name: 'Escalate to court' })).toHaveProperty('disabled', true);
});

test('the admin removes a person with the key', async () => {
  const data: AdminOverview = { users: users.map((u) => ({ ...u, removed: null, only_one: true, open_cases: u.id === 'U-1' ? 2 : 0 })), can_remove: true, approvers: [], events: [], settings: [], services: [] };
  vi.spyOn(api, 'admin').mockResolvedValue(data);
  const change = vi.spyOn(api, 'changeAccess').mockRejectedValueOnce(new Error('The key is wrong. Nothing was changed.')).mockResolvedValue({} as never);
  render(<Me.Provider value={as(6)}><ADMIN.people /></Me.Provider>);
  fireEvent.click(await screen.findByRole('button', { name: 'Remove Asha Menon' }));
  expect(screen.queryByRole('button', { name: 'Remove Dev Rao' })).toBeNull();
  const box = screen.getByRole('dialog', { name: 'Remove Asha Menon?' });
  expect(box.textContent).toContain('Nobody else is specialist');
  expect(box.textContent).toContain('2 open cases belong to Asha Menon');
  const go = within(box).getByRole('button', { name: 'Remove' });
  fireEvent.click(go);
  expect(change).not.toHaveBeenCalled();
  fireEvent.change(within(box).getByLabelText('Key'), { target: { value: 'nope' } });
  fireEvent.click(go);
  await within(box).findByText('The key is wrong. Nothing was changed.');
  expect(within(box).getByLabelText('Key')).toHaveProperty('value', '');
  fireEvent.change(within(box).getByLabelText('Key'), { target: { value: 'right' } });
  fireEvent.click(go);
  await screen.findByText('Asha Menon was removed and cannot sign in any more.');
  expect(change).toHaveBeenLastCalledWith('U-1', { action: 'removed', key: 'right', reason: '' });
  cleanup();
  render(<Me.Provider value={as(5)}><ADMIN.people /></Me.Provider>); // compliance only reads
  await screen.findAllByText('Asha Menon');
  expect(screen.queryByRole('button', { name: 'Remove Asha Menon' })).toBeNull();
});

test('the Ask agent shows who still has to approve, and then that the case was escalated to the court', () => {
  const c = { id: 'C-1', stage: 'negotiate', demands: [{ sent_at: '2026-12-20T10:00:00Z' }], parties: [], third_party_fault_pct: 80, recovered_minor: 0 } as unknown as CaseDetail;
  const view = (stage: string, court: CourtState['court']) => { cleanup(); render(<AgentView c={{ ...c, stage } as CaseDetail} court={court} proposals={[]} activity={null} onShow={vi.fn()} />); };
  const ask = () => screen.getAllByRole('listitem')[4].textContent;
  const asked = ASKED.court!, both = [{ name: 'Imran Shaikh', role: 'manager' as const }, { name: 'Leela Nair', role: 'legal' as const }];
  view('negotiate', { ...asked, waits_for: ['manager', 'legal'], approved: [] });
  expect(ask()).toContain('It still needs approval from manager and legal');
  view('negotiate', asked);
  expect(screen.getByRole('status').textContent).toContain('Waiting for approval to go to court');
  expect(ask()).toContain('Imran Shaikh (manager) approved. It still needs approval from legal');
  view('negotiate', { ...asked, state: 'sent', waits_for: [], approved: both });
  expect(screen.getByRole('status').textContent).toContain('This case has been escalated to the court');
  expect(ask()).toMatch(/Escalated to court.*Approved by Imran Shaikh \(manager\) and Leela Nair \(legal\)/);
  view('closed', { ...asked, state: 'sent', waits_for: [], approved: both }); // They paid in the end.
  expect(screen.getByRole('status').textContent).toContain('This case is closed');
  expect(ask()).toContain('Escalated to court');
  view('negotiate', { ...asked, state: 'rejected' });
  expect(screen.getByRole('status').textContent).toContain('Waiting for the other side');
});
