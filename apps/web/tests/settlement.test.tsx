import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../src/api/client';
import type { Extras } from '../src/api/types';
import { InjuryPanel, SettlementPanel } from '../src/components/Settlement';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const offer: NonNullable<Extras['offer']> = {
  id: 'O-1', amount_minor: 18000000, status: 'open', document_id: 'D-9', created_at: '2026-12-23T06:00:00Z', gives_up_minor: 6000000,
  keep_asking: { recoverable_minor: 24000000, probability_pct: 65, remaining_cost_minor: 1200000, expected_net_minor: 14400000 }, better_by_minor: 3600000, approvers: ['Asha Menon, specialist'],
};
const nothing: Extras = { case_id: 'C-1', offer: null, injury: null };

test('an offer: both ways are shown, and a reason is needed', async () => {
  const choose = vi.spyOn(api, 'chooseOffer').mockResolvedValue({}), changed = vi.fn();
  render(<SettlementPanel caseId="C-1" offer={offer} over={false} onChanged={changed} />);
  const panel = screen.getByLabelText('Offer').textContent;
  for (const text of ['offers ₹1,80,000', 'We give up ₹60,000', '₹1,44,000', '65% chance', '₹36,000 more', 'Asha Menon, specialist']) expect(panel).toContain(text);
  const button = screen.getByRole('button', { name: 'Prepare a settlement letter' });
  fireEvent.click(button);
  expect(screen.getByRole('alert').textContent).toContain('Write why');
  expect(choose).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Why take this offer?'), { target: { value: ' Good enough ' } });
  fireEvent.click(button);
  await vi.waitFor(() => expect(changed).toHaveBeenCalled());
  expect(choose).toHaveBeenCalledWith('C-1', 'O-1', 'Good enough');
});

test('an offer that is worse, already chosen or on a closed case', () => {
  const { rerender } = render(<SettlementPanel caseId="C-1" offer={{ ...offer, better_by_minor: -500000, approvers: [] }} over={false} onChanged={vi.fn()} />);
  expect(screen.getByLabelText('Offer').textContent).toMatch(/₹5,000 less.*a higher limit than anyone has now/);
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
