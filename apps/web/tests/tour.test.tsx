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
