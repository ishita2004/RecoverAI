import { cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../src/api/client';
import type { WhatIf } from '../src/api/types';
import { Guide, STOPS, useGuide } from '../src/components/Guide';
import { SealedHistory } from '../src/components/SealedHistory';
import { WhatIfPanel } from '../src/components/WhatIf';

afterEach(() => { cleanup(); vi.restoreAllMocks(); sessionStorage.clear(); window.location.hash = ''; });

const data = (chance: number): WhatIf => ({
  now_pct: 100, confirmed: true, chance_pct: chance, real_chance_pct: 75, remaining_cost_minor: 1000, worth_from_pct: 5,
  rows: Array.from({ length: 101 }, (_, n) => ({ fault_pct: n, recoverable_minor: n * 100000, expected_net_minor: (n - 4) * chance * 100, go_on: n > 4 })),
});

test('what if: the sliders only show amounts of the API, and can go back', async () => {
  const ask = vi.spyOn(api, 'whatIf').mockImplementation(async (_, chance) => data(chance ?? 75));
  render(<WhatIfPanel caseId="C-1" version="1" />);
  const fault = await screen.findByLabelText(/Other side's fault/);
  expect(screen.getByText('₹1,00,000')).toBeTruthy();
  fireEvent.change(fault, { target: { value: '70' } });
  expect(screen.getByText('₹70,000')).toBeTruthy();
  expect(screen.getByText('Worth going on.')).toBeTruthy();
  fireEvent.change(fault, { target: { value: '2' } });
  expect(screen.getByText(/Better to stop/)).toBeTruthy();
  expect(ask).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByLabelText(/Chance that they pay/), { target: { value: '50' } });
  await vi.waitFor(() => expect(ask).toHaveBeenLastCalledWith('C-1', 50));
  fireEvent.click(screen.getByRole('button', { name: 'Back to this case' }));
  expect(screen.getByText('₹1,00,000')).toBeTruthy();
});

test('sealed history: fine, and then changed', async () => {
  vi.spyOn(api, 'checkHistory').mockResolvedValueOnce({ records: 9, ok: true, last_seal: 'abcdef0123456789', wrong: null })
    .mockResolvedValue({ records: 9, ok: false, last_seal: 'x', wrong: { id: 'E-4', case_id: 'C-1', action: 'decision_recorded' } });
  render(<SealedHistory />);
  expect(await screen.findByText('Nobody changed the history')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
  expect(await screen.findByText('The history was changed')).toBeTruthy();
  expect(screen.getByRole('status').textContent).toContain('E-4 in case C-1');
});

test('guided demo: goes to each page, keeps its place and ends', () => {
  const { result, rerender } = renderHook(() => useGuide());
  expect(result.current.at).toBeNull();
  const { rerender: draw } = render(<Guide at={0} show={result.current.show} />);
  for (let n = 0; n < STOPS.length - 1; n++) {
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    rerender();
    expect(result.current.at).toBe(n + 1);
    expect(window.location.hash).toBe(`#/${STOPS[n + 1].path}`);
    draw(<Guide at={n + 1} show={result.current.show} />);
    expect(screen.getByText(STOPS[n + 1].say)).toBeTruthy();
  }
  expect(renderHook(() => useGuide()).result.current.at).toBe(STOPS.length - 1); // After a refresh.
  fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
  rerender();
  expect(result.current.at).toBeNull();
});

const share = (more: Partial<WhatIf>): WhatIf => ({ ...data(75), now_pct: 80, suggested_pct: 80, confirmed_by: 'Asha Menon', proposal_id: null, why_not: null, ...more });
const move = async (pct: string) => fireEvent.change(await screen.findByLabelText(/Other side's fault/), { target: { value: pct } });

test('a fault share that seems biased: tried out on the Money tab, then used in the decision', async () => {
  vi.spyOn(api, 'whatIf').mockResolvedValue(share({ confirmed: false, confirmed_by: null, change: 'decision', proposal_id: 'P-9' }));
  const use = vi.fn();
  render(<WhatIfPanel caseId="C-1" version="1" onUse={use} />);
  expect(await screen.findByText(/The AI suggests that the other side was 80% at fault. Nobody has confirmed it yet./)).toBeTruthy();
  await move('60');
  fireEvent.click(screen.getByRole('button', { name: 'Use 60% in my decision' }));
  expect(use).toHaveBeenCalledWith('P-9', 60);
});

test('a confirmed fault share is changed only with a reason', async () => {
  vi.spyOn(api, 'whatIf').mockResolvedValue(share({ change: 'now' }));
  const save = vi.spyOn(api, 'changeFault').mockResolvedValue({ pct: 60, worth_it: false }), done = vi.fn();
  render(<WhatIfPanel caseId="C-1" version="1" onChanged={done} />);
  expect(await screen.findByText(/Asha Menon confirmed that the other side was 80% at fault/)).toBeTruthy();
  await move('60');
  const press = () => fireEvent.click(screen.getByRole('button', { name: 'Change it to 60%' }));
  press();
  expect(screen.getByRole('alert').textContent).toBe('Write why the share is not right.');
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Why is 80% not right?'), { target: { value: 'The witness knows the driver' } });
  press();
  await vi.waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(save).toHaveBeenCalledWith('C-1', 60, 'The witness knows the driver');
  expect(done.mock.calls[0]![0]).toContain('costs more than it brings');
});

test('after our letter the fault share stays, and the page says why', async () => {
  vi.spyOn(api, 'whatIf').mockResolvedValue(share({ change: null, now_pct: 60, why_not: 'Our letter was approved with 60%.' }));
  render(<WhatIfPanel caseId="C-1" version="1" />);
  expect(await screen.findByText('Our letter was approved with 60%.')).toBeTruthy();
  expect(screen.getByText(/The AI suggested 80%. Asha Menon changed it to 60%./)).toBeTruthy();
  await move('30');
  expect(screen.queryByRole('button', { name: /Change it|Use/ })).toBeNull();
});
