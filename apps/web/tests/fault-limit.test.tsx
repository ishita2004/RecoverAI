import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../src/api/client';
import { users } from '../src/api/mockData';
import type { FaultLimit, Proposal } from '../src/api/types';
import { ProposalCard } from '../src/components/ProposalCard';
import { Me } from '../src/roles';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const card = (pct: number, limit: FaultLimit | null) => {
  const p = { id: 'P-1', case_id: 'C-1', agent: 'liability', decision_type: 'fault_split', status: 'pending', created_at: '2026-12-29T10:00:00Z', versions: { model: 'm', prompt: 'p', rules: 'r' },
    output: { case_id: 'C-1', agent: 'liability', status: 'needs_review', proposal: { third_party_fault_pct: pct, checklist: [] }, evidence: [], conflicts: [], versions: { model: 'm', prompt: 'p', rules: 'r' } } } as unknown as Proposal;
  render(<Me.Provider value={users.find((u) => u.id === 'U-1')!}><ProposalCard proposal={p} names={{}} source={null} onSource={vi.fn()} onDecided={vi.fn()} draft={{}} limit={limit} /></Me.Provider>);
};
const limit = (more: Partial<FaultLimit> = {}): FaultLimit => ({ proposal_id: 'P-1', pct: 80, score: 67, level: 'medium', lowered: null, ...more });

test('a lowered share says what the AI said first, and is approved with one click', async () => {
  const decide = vi.spyOn(api, 'decide').mockResolvedValue({} as never);
  card(80, limit({ lowered: { said_pct: 100, pct: 80, score: 67, level: 'medium' } }));
  expect(screen.getByText('The AI first said 100%.').parentElement!.textContent).toContain('67 out of 100 (medium), and that supports 80% at most');
  fireEvent.click(screen.getByRole('button', { name: 'Approve 80%' }));
  await vi.waitFor(() => expect(decide).toHaveBeenCalled());
});

test('an older suggestion above the limit needs a reason', () => {
  const decide = vi.spyOn(api, 'decide').mockResolvedValue({} as never);
  card(100, limit());
  expect(screen.getByText('This is more than the papers support.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Approve 100%' }));
  expect(screen.getByRole('alert').textContent).toContain('support 80% at most');
  expect(decide).not.toHaveBeenCalled();
});

test('a share within the limit only names the limit', () => {
  card(60, limit());
  expect(screen.getByText('The confidence is 67 out of 100 (medium), so the AI may suggest 80% at most.')).toBeTruthy();
});
