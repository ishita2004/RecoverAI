import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { MyDay as Day, PaperCheck, User } from '../src/api/types';

vi.stubEnv('VITE_API_URL', 'http://localhost:8000'); // My day needs a real API address.
const { api } = await import('../src/api/client');
const { MyDay } = await import('../src/pages/MyDay');
const { PapersPanel } = await import('../src/components/Papers');
const { DocumentViewer } = await import('../src/components/DocumentViewer');
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const asha: User = { id: 'U-1', email: 'a@example.com', name: 'Asha Menon', role: 'specialist', authority_limit_minor: 0, created_at: '' };
const row = { case_id: 'C-1038', name: 'Northline Logistics', days_left: 28, recoverable_minor: 44000000 };
const none: Day = { decide: [], settle: [], limits: [], news: [], missing: [], others: [] };
const show = (d: Day | null) => { vi.spyOn(api, 'myDay').mockResolvedValue(d); render(<MyDay user={asha} />); };

test('my day starts with the first decision and shows why each one matters', async () => {
  show({ ...none, limits: [{ ...row, case_id: 'C-1047', name: null, days_left: null }, row],
    decide: [{ ...row, decision_type: 'demand_issue', waiting_days: 9, look_closer: [] }, { ...row, case_id: 'C-1064', name: 'Coral Travels', days_left: 965, recoverable_minor: null, decision_type: 'fault_split', waiting_days: 1, look_closer: ['The papers do not match'] }],
    news: [{ case_id: 'C-1031', name: 'K. Verma', kind: 'offer', amount_minor: 18000000, days_ago: 1 }] });
  expect((await screen.findByRole('heading', { level: 1 })).textContent).toContain('Asha, 2 things need you today.');
  expect(screen.getByRole('link', { name: 'Start' }).getAttribute('href')).toBe('#/cases/C-1038');
  const mine = within(screen.getByRole('region', { name: 'Your decisions' })).getAllByRole('listitem').map((x) => x.textContent);
  expect(mine[0]).toMatch(/Approve the demand letter.*₹4,40,000.*Waiting for 9 days.*28 days left/);
  expect(mine[1]).toContain('The papers do not match');
  expect(mine[1]).not.toContain('days left');
  expect(screen.getByRole('region', { name: 'Time limits' }).textContent).toContain('Time limit not known, so urgent');
  expect(screen.getByRole('region', { name: 'News' }).textContent).toContain('K. Verma offered ₹1,80,000');
});

test('a person with no work sees who the others are waiting for', async () => {
  show({ ...none, others: [{ who: 'Leela Nair, legal', count: 1 }] });
  expect((await screen.findByRole('heading', { level: 1 })).textContent).toContain('nothing needs you today.1 decision waits for other people.');
  expect(screen.getByText('Leela Nair, legal')).toBeTruthy();
  expect(screen.queryByRole('region', { name: 'Your decisions' })).toBeNull();
});

test('a long list of cases with missing papers starts short, and leads to the papers', async () => {
  show({ ...none, missing: Array.from({ length: 7 }, (_, i) => ({ ...row, case_id: `C-${i}`, items: ['Police report', 'Witness statement'] })) });
  const part = within(await screen.findByRole('region', { name: 'Papers to ask for' }));
  expect(part.getAllByRole('listitem')).toHaveLength(5);
  expect(part.getAllByRole('link')[0].getAttribute('href')).toBe('#/cases/C-0/papers');
  expect(part.getAllByRole('listitem')[0].textContent).toContain('Police report and witness statement');
  fireEvent.click(part.getByRole('button', { name: 'Show all 7' }));
  expect(part.getAllByRole('listitem')).toHaveLength(7);
});

test('a decision that is a question keeps its question mark', async () => {
  show({ ...none, decide: [{ ...row, decision_type: 'eligibility_unclear', waiting_days: 0, look_closer: [] }] });
  expect((await screen.findByRole('heading', { level: 1 })).textContent).toMatch(/1 thing needs you today\.Start with Northline Logistics: can we recover\?$/);
});

test('an API without this page says so', async () => { show(null); expect(await screen.findByText(/needs the API/)).toBeTruthy(); });

const police = { item: 'Police report', here: true, type: 'police_report', why: 'A record.', ask: 'The police', documents: [{ id: 'D-7', type: 'police_report' }], added_later: false };
const bill = { item: 'Repair bill', here: false, type: 'repair_bill', why: 'It backs up the amount.', ask: 'The repair shop', documents: [], added_later: false };
const insurer = { item: 'Third-party insurer details', here: false, type: null, why: 'For the letter.', ask: 'The other driver', documents: [], added_later: false };
const before: PaperCheck = { case_id: 'C-1', items: [police, bill, insurer], here: 1, total: 3 };

test('missing papers come first, and adding one saves it as the right type', async () => {
  vi.spyOn(api, 'papers').mockResolvedValueOnce(before).mockResolvedValue({ ...before, items: [police, { ...bill, here: true, added_later: true, documents: [{ id: 'D-9', type: 'repair_bill' }] }, insurer], here: 2 });
  const add = vi.spyOn(api, 'addDocument').mockRejectedValueOnce(new Error('The file is larger than 10 MB.')).mockResolvedValue({ id: 'D-9' } as never);
  const added = vi.fn(), open = vi.fn();
  render(<PapersPanel caseId="C-1" over={false} onSource={open} onAdded={added} />);
  expect(await screen.findByText('2 still missing')).toBeTruthy();
  expect(screen.getAllByRole('listitem')[0].textContent).toContain('Who may have it: the repair shop.');
  expect(screen.queryByLabelText('Add third-party insurer details')).toBeNull(); // Not a paper, so there is no file to add.
  fireEvent.click(screen.getByRole('button', { name: 'Open D-7' }));
  expect(open).toHaveBeenCalledWith({ document_id: 'D-7', page: 1, fact: '' });
  const file = new File(['x'], 'bill.pdf', { type: 'application/pdf' });
  fireEvent.change(screen.getByLabelText('Add repair bill'), { target: { files: [file] } });
  expect((await screen.findByRole('alert')).textContent).toContain('larger than 10 MB');
  expect(added).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Add repair bill'), { target: { files: [file] } });
  expect((await screen.findByRole('status')).textContent).toBe('bill.pdf was added as D-9.');
  expect(add).toHaveBeenLastCalledWith('C-1', file, 'repair_bill');
  await waitFor(() => expect(screen.getByText('1 still missing')).toBeTruthy());
  expect(screen.getByText(/did not count for the suggested fault share/)).toBeTruthy();
  expect(added).toHaveBeenCalledOnce();
});

test('a finished case asks for nothing', async () => {
  vi.spyOn(api, 'papers').mockResolvedValue(before);
  render(<PapersPanel caseId="C-1" over onSource={vi.fn()} onAdded={vi.fn()} />);
  expect(await screen.findByText('Papers on this case')).toBeTruthy();
  expect(screen.queryByLabelText(/^Add/)).toBeNull();
});

test('a paper opened from the list has no mark and no warning about a quote', async () => {
  vi.spyOn(api, 'documentContent').mockResolvedValue(Object.assign(new Blob(['The whole paper'], { type: 'text/plain' }), { text: async () => 'The whole paper' }));
  const { container } = render(<DocumentViewer source={{ document_id: 'D-7', page: 1, fact: '' }} />);
  expect(await screen.findByText('The whole paper')).toBeTruthy();
  expect(container.querySelector('mark')).toBeNull();
  expect(screen.queryByText(/exact words/)).toBeNull();
});
