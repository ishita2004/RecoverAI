import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../src/api/client';
import { users } from '../src/api/mockData';
import type { Extras } from '../src/api/types';
import { InjuryPanel, SettlementPanel } from '../src/components/Settlement';
import { Me } from '../src/roles';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const offer: NonNullable<Extras['offer']> = {
  id: 'O-1', amount_minor: 18000000, status: 'open', document_id: 'D-9', created_at: '2026-12-23T06:00:00Z', gives_up_minor: 6000000,
  keep_asking: { recoverable_minor: 24000000, probability_pct: 65, remaining_cost_minor: 1200000, expected_net_minor: 14400000 }, better_by_minor: 3600000, approvers: ['Priya Das, compliance'], waiting: true,
};
const as = (n: number) => users.find((u) => u.id === `U-${n}`)!;
const nothing: Extras = { case_id: 'C-1', offer: null, injury: null };

test('an offer: compliance sees both ways and picks one', async () => {
  const choose = vi.spyOn(api, 'chooseOffer').mockResolvedValue({}), refuse = vi.spyOn(api, 'refuseOffer').mockResolvedValue({}), changed = vi.fn();
  render(<Me.Provider value={as(5)}><SettlementPanel caseId="C-1" offer={offer} over={false} onChanged={changed} /></Me.Provider>);
  const panel = screen.getByLabelText('Offer').textContent;
  for (const text of ['offers ₹1,80,000', 'We give up ₹60,000', '₹1,44,000', '65% chance', '₹36,000 more']) expect(panel).toContain(text);
  fireEvent.click(screen.getByRole('button', { name: 'Take the offer' })); // No reason is needed.
  await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
  expect(choose).toHaveBeenCalledWith('C-1', 'O-1', '');
  fireEvent.change(screen.getByLabelText('Note (not needed)'), { target: { value: ' Too low ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Keep asking for all of it' }));
  await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(2));
  expect(refuse).toHaveBeenCalledWith('C-1', 'O-1', 'Too low');
});

test.each([1, 2, 3, 4])('person %i only reads that compliance decides', (n) => {
  render(<Me.Provider value={as(n)}><SettlementPanel caseId="C-1" offer={offer} over={false} onChanged={vi.fn()} /></Me.Provider>);
  expect(screen.getByText(/Compliance decides about this offer/)).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByText('Keep asking for all of it')).toBeNull();
});

test('an offer that is worse, already chosen or on a closed case', () => {
  const { rerender } = render(<SettlementPanel caseId="C-1" offer={{ ...offer, better_by_minor: -500000, approvers: [] }} over={false} onChanged={vi.fn()} />);
  expect(screen.getByLabelText('Offer').textContent).toMatch(/₹5,000 less.*above the limit of compliance/);
  expect((screen.getByRole('button', { name: 'Take the offer' }) as HTMLButtonElement).disabled).toBe(true);
  rerender(<SettlementPanel caseId="C-1" offer={{ ...offer, status: 'chosen' }} over={false} onChanged={vi.fn()} />);
  expect(screen.queryByRole('button')).toBeNull();
  rerender(<SettlementPanel caseId="C-1" offer={{ ...offer, status: 'accepted' }} over onChanged={vi.fn()} />);
  expect(screen.getByRole('heading', { name: 'Settled for ₹1,80,000' })).toBeTruthy();
});

test('injury money: enter it, then legal decides, and a refusal is shown', async () => {
  const add = vi.spyOn(api, 'addInjury').mockResolvedValue(nothing), changed = vi.fn();
  const { rerender } = render(<InjuryPanel caseId="C-1" extras={nothing} over={false} onChanged={changed} />);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByRole('alert').textContent).toContain('Enter an amount');
  fireEvent.change(screen.getByLabelText(/What did we pay/), { target: { value: '50,000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await vi.waitFor(() => expect(add).toHaveBeenCalledWith('C-1', 5000000));

  vi.spyOn(api, 'decideInjury').mockRejectedValue(new Error('Your role (specialist) cannot decide this.'));
  rerender(<InjuryPanel key="2" caseId="C-1" extras={{ ...nothing, injury: { paid_minor: 5000000, share_minor: null, decision: null, reason: null } }} over={false} onChanged={changed} />);
  fireEvent.change(screen.getByLabelText('Reason, for legal'), { target: { value: 'x' } });
  fireEvent.click(screen.getByRole('button', { name: 'Leave it out' }));
  expect((await screen.findByRole('alert')).textContent).toContain('cannot decide this');
});
