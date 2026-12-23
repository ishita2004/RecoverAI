import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../src/api/client';
import type { PortfolioMetrics, Valuation, ValuationLine } from '../src/api/types';
import { MoneyPicture } from '../src/components/MoneyPicture';
import { inr } from '../src/format';
import { Results } from '../src/pages/Results';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const line = (key: ValuationLine['key'], kind: ValuationLine['kind'], amount_minor: number, from_minor: number, to_minor: number): ValuationLine => ({ key, kind, amount_minor, from_minor, to_minor });
const FULL: Valuation = { case_id: 'C-1', currency: 'INR', fault_pct: 70, probability_pct: 60, lines: [
  line('paid', 'total', 19000000, 0, 19000000), line('deductible', 'change', 1000000, 19000000, 20000000), line('salvage', 'change', -2000000, 20000000, 18000000),
  line('loss', 'total', 18000000, 0, 18000000), line('our_share', 'change', -5400000, 18000000, 12600000), line('recovered', 'change', 0, 12600000, 12600000),
  line('recoverable', 'total', 12600000, 0, 12600000), line('chance', 'change', -5040000, 12600000, 7560000), line('remaining_cost', 'change', -800000, 7560000, 6760000),
  line('expected_net', 'total', 6760000, 0, 6760000)] };
const METRICS: PortfolioMetrics = {
  as_of: '2026-12-23', recovered_minor: 900000050, open_recoverable_minor: 700000000, open_cases: 9, missed_cases: 1, average_days_to_close: 64,
  recovered_by_month: [{ month: '2026-11', amount_minor: 0 }, { month: '2026-12', amount_minor: 300000000 }],
  open_by_stage: [{ stage: 'demand', count: 3, recoverable_minor: 500000000 }, { stage: 'negotiate', count: 2, recoverable_minor: 200000000 }],
  deadlines: [{ case_id: 'C-7', limitation_date: null, days_left: null, recoverable_minor: null }, { case_id: 'C-8', limitation_date: '2026-12-18', days_left: -5, recoverable_minor: 41000000 },
    { case_id: 'C-9', limitation_date: '2026-12-24', days_left: 1, recoverable_minor: 12000000 }],
  waiting: [{ decision_type: 'fault_split', count: 3 }, { decision_type: 'settlement', count: 0 }],
};
const open = async (metrics: object) => { vi.spyOn(api, 'metrics').mockResolvedValue(metrics); const page = render(<Results />); await screen.findByRole('heading', { name: 'Results' }); return page; };

/** Every rupee amount on the screen must be one the API sent. Signs are removed: a change shows its own sign. */
const printed = () => [...new Set([...document.querySelectorAll('b, p, span, td')].flatMap((e) => [...e.childNodes].flatMap((n) => (n.nodeType === Node.TEXT_NODE ? n.textContent!.match(/₹[\d,]+(\.\d\d)?/g) ?? [] : []))))].sort();
const sent = (amounts: number[]) => [...new Set(amounts.map((a) => inr(Math.abs(a))))].sort();
const bar = (name: RegExp) => within(screen.getByRole('list', { name: 'How the amount changes, step by step' })).getAllByRole('listitem').find((li) => name.test(li.textContent!))!;

test('the money picture shows every line with its own amount from the API', () => {
  render(<MoneyPicture valuation={FULL} />);
  expect(printed()).toEqual(sent(FULL.lines.map((l) => l.amount_minor)));
  expect(bar(/^We can ask for/).querySelector('.ch-value')!.textContent).toBe('₹1,26,000');
  expect(bar(/^We expect to keep/).className).toContain('ch-main');
  expect(bar(/^Customer's own share/).textContent).toContain('+₹10,000');
  expect(bar(/^Our share of the fault/).textContent).toContain("Other side's fault: 70%");
  expect(bar(/^Chance it does not succeed/).textContent).toContain('Chance of success: 60%');
  expect(screen.getByText(/fixed rules, not from the AI/)).toBeTruthy();
  expect(screen.queryByText(/once the fault split is approved/)).toBeNull();
});

test('the paid amount is the start of the picture, even when the API calls it a change', () => {
  render(<MoneyPicture valuation={{ ...FULL, lines: [{ ...FULL.lines[0], kind: 'change' }, ...FULL.lines.slice(1)] }} />);
  expect(bar(/^We paid the customer/).className).toBe('ch-base');
  expect(bar(/^We paid the customer/).querySelector('.ch-value')!.textContent).toBe('₹1,90,000');
});

test('bars are placed from from_minor and to_minor', () => {
  render(<MoneyPicture valuation={FULL} />);
  const at = (li: HTMLElement, name: string) => Number(li.style.getPropertyValue(name));
  expect([at(bar(/^Customer's/), '--low'), at(bar(/^Customer's/), '--high')]).toEqual([0.95, 1]);
  expect([at(bar(/^Total loss/), '--low'), at(bar(/^Total loss/), '--high')]).toEqual([0, 0.9]);
});

test('before the fault split is approved, the picture says what is missing', () => {
  render(<MoneyPicture valuation={{ ...FULL, fault_pct: null, probability_pct: null, lines: FULL.lines.slice(0, 4) }} />);
  expect(screen.getByText(/appears once the fault split is approved/)).toBeTruthy();
  expect(screen.queryByText('Result')).toBeNull();
  expect(printed()).toEqual(sent([19000000, 1000000, 2000000, 18000000]));
});

test('a negative expected net crosses zero and is explained', () => {
  const lines = [line('recoverable', 'total', 1000000, 0, 1000000), line('remaining_cost', 'change', -4000000, 1000000, -3000000), line('expected_net', 'total', -3000000, 0, -3000000)];
  render(<MoneyPicture valuation={{ ...FULL, lines }} />);
  const net = bar(/^We expect to keep/);
  expect(net.querySelector('.ch-value')!.textContent).toBe('-₹30,000');
  expect([net.style.getPropertyValue('--low'), net.style.getPropertyValue('--high'), net.style.getPropertyValue('--zero')]).toEqual(['0', '0.75', '0.75']);
  expect(screen.getByText('Going on would cost more than we expect to get back.')).toBeTruthy();
});

test('a missing line leaves a gap instead of a false connection, and no lines at all is fine', () => {
  const page = render(<MoneyPicture valuation={{ ...FULL, lines: FULL.lines.filter((l) => l.key !== 'our_share') }} />);
  expect(bar(/^Already recovered/).querySelector('.ch-in')).toBeNull();
  expect(bar(/^We can ask for/).querySelector('.ch-in')).toBeTruthy();
  page.rerender(<MoneyPicture valuation={{ ...FULL, lines: [] }} />);
  expect(screen.getByText('There are no amounts for this case yet.')).toBeTruthy();
});

test('the dashboard shows only amounts the API sent', async () => {
  await open(METRICS);
  expect(screen.getByText('₹90,00,000.50')).toBeTruthy();
  expect(printed()).toEqual(sent([METRICS.recovered_minor, METRICS.open_recoverable_minor, ...METRICS.recovered_by_month.map((m) => m.amount_minor),
    ...METRICS.open_by_stage.map((s) => s.recoverable_minor), ...METRICS.deadlines.flatMap((d) => d.recoverable_minor ?? [])]));
  expect(screen.getAllByText('Nov 2026').length).toBe(2); // The chart and the table view.
  expect(screen.getAllByText('Ask: letter').length).toBe(2);
  expect(screen.getAllByText('Ask: reply').length).toBe(2);
  expect(screen.getAllByText('Confirm the fault split').length).toBe(2);
  expect(screen.queryByText('Approve the settlement')).toBeNull(); // Nothing of this type is waiting.
  expect(screen.getByText('64 days')).toBeTruthy();
});

test('time limits: not known is urgent, overdue looks different, and each case has a link', async () => {
  await open(METRICS);
  const row = (id: string) => screen.getByRole('link', { name: new RegExp(id) });
  expect(row('C-7').className).toBe('ch-unknown');
  expect(row('C-7').textContent).toContain('Not known Urgent.');
  expect(row('C-8').className).toBe('ch-overdue');
  expect(row('C-8').textContent).toContain('5 days overdue');
  expect(row('C-9').textContent).toContain('1 day Left to act.');
  expect(row('C-9').getAttribute('href')).toBe('#/cases/C-9');
});

test('missing or unexpected fields leave out only their own part', async () => {
  const page = await open({ recovered_minor: 6000000, open_cases: 4, missed_cases: 0, average_days_to_close: null, extra: 'ignored' });
  expect(screen.getByText('₹60,000')).toBeTruthy();
  expect(screen.getByText('4 open cases')).toBeTruthy();
  expect(screen.getByText(/No case is closed yet/)).toBeTruthy();
  for (const h of ['Money recovered each month', 'Nearest time limits', 'Decisions waiting for a person']) expect(screen.queryByText(h)).toBeNull();
  page.unmount();
  const odd = await open({ recovered_by_month: [null, { month: 5 }], waiting: 'many', open_by_stage: null, deadlines: [{ case_id: 'C-1' }], missed_cases: 'two' });
  expect(screen.getByRole('link', { name: /C-1/ })).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/NaN|undefined/);
  odd.unmount();
  await open({ something: 1 });
  expect(screen.getByText('The API did not return any figures that this page knows.')).toBeTruthy();
});

test('all zeros is a calm page, not a broken one', async () => {
  await open({ ...METRICS, recovered_minor: 0, open_recoverable_minor: 0, open_cases: 0, missed_cases: 0, average_days_to_close: null, deadlines: [], waiting: [],
    recovered_by_month: METRICS.recovered_by_month.map((m) => ({ ...m, amount_minor: 0 })), open_by_stage: METRICS.open_by_stage.map((s) => ({ ...s, count: 0, recoverable_minor: 0 })) });
  expect(printed()).toEqual(['₹0']);
  expect(screen.getByText('Nothing is waiting for a decision.')).toBeTruthy();
  expect(screen.getByText('No open case has a time limit to show.')).toBeTruthy();
  expect(document.body.innerHTML).not.toMatch(/NaN|Infinity/);
});
