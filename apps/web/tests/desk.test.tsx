import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { MyDay as Day, PaperCheck, User } from '../src/api/types';

vi.stubEnv('VITE_API_URL', 'http://localhost:8000'); // My day needs a real API address.
const { api } = await import('../src/api/client');
const { MyDay } = await import('../src/pages/MyDay');
const { PapersPanel } = await import('../src/components/Papers');
const { PaperTab } = await import('../src/pages/PaperTab');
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
  const added = vi.fn();
  render(<PapersPanel caseId="C-1" over={false} onAdded={added} />);
  expect(await screen.findByText('2 still missing')).toBeTruthy();
  expect(screen.getAllByRole('listitem')[0].textContent).toContain('Who may have it: the repair shop.');
  expect(screen.queryByLabelText('Add third-party insurer details')).toBeNull(); // Not a paper, so there is no file to add.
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
  fireEvent.change(screen.getByLabelText('Add their insurance policy'), { target: { files: [file] } });
  await waitFor(() => expect(add).toHaveBeenLastCalledWith('C-1', file, 'third_party_policy'));
});

const file = (id: string, type: string, added_by: string | null) => ({ id, type, pages: 2, added_at: added_by && '2026-12-28T10:00:00Z', added_by });
const all: PaperCheck = { ...before, items: [police, { ...insurer, here: true }], files: [file('D-7', 'police_report', 'Asha Menon'), file('D-8', 'policy', null), file('D-9', 'letter', 'The other side')],
  other_side: { name: 'Palm Builders', insurer: 'Demo Trade Insurance', policy_no: 'DTI-55', contact: null, same_company: false, typed: true, lines: [{ document_id: 'D-7', type: 'police_report', page: 2, fact: 'Owned by Palm/Builders, 100% sure' }] } };

test('every file is on the list and opens in a new tab, which keeps the sign-in', async () => {
  vi.spyOn(api, 'papers').mockResolvedValue(all);
  render(<PapersPanel caseId="C-1" over onAdded={vi.fn()} />);
  expect(await screen.findByText('2 pages, added on 28 Dec 2026 by Asha Menon')).toBeTruthy();
  expect(screen.getByText('2 pages, added on 28 Dec 2026 by the other side')).toBeTruthy();
  const links = screen.getAllByRole('link');
  expect(links.map((l) => l.getAttribute('href'))).toEqual(['#/paper/C-1/D-7/1/', '#/paper/C-1/other-side/1/', '#/paper/C-1/D-7/1/', '#/paper/C-1/D-8/1/', '#/paper/C-1/D-9/1/']);
  expect(links.every((l) => l.getAttribute('target') === '_blank' && l.getAttribute('rel') === 'opener')).toBe(true);
  expect(screen.getByRole('link', { name: 'Open third-party insurer details in a new tab' })).toBeTruthy();
});

test('the new tab shows the insurer details, and a line leads to the paper with that line marked', async () => {
  vi.spyOn(api, 'papers').mockResolvedValue(all);
  const { unmount } = render(<PaperTab caseId="C-1" paper="other-side" page={1} quote="" />);
  expect(await screen.findByText('Demo Trade Insurance')).toBeTruthy();
  expect([...document.querySelectorAll('.them-view dl div')].map((d) => d.textContent)).toEqual(['Their insurerDemo Trade Insurance', 'Their policy numberDTI-55', 'Other sidePalm Builders', 'ContactNot given', 'Insured with our company tooNo', 'Their insurance policyNo file yet']);
  const address = screen.getByRole('link', { name: 'Police report D-7, page 2' }).getAttribute('href')!;
  expect(document.title).toBe('Third-party insurer details, C-1');
  unmount();
  const [, , caseId, paper, page, quote] = address.split('/').map(decodeURIComponent);
  vi.spyOn(api, 'documentContent').mockResolvedValue(Object.assign(new Blob(['x'], { type: 'text/plain' }), { text: async () => 'First page\fThe van. Owned by Palm/Builders, 100% sure' }));
  render(<PaperTab caseId={caseId} paper={paper} page={Number(page)} quote={quote} />);
  await waitFor(() => expect(document.querySelector('mark')?.textContent).toBe('Owned by Palm/Builders, 100% sure'));
  expect(await screen.findByRole('heading', { level: 1, name: 'Police report' })).toBeTruthy();
});

test('a finished case asks for nothing', async () => {
  vi.spyOn(api, 'papers').mockResolvedValue(before);
  render(<PapersPanel caseId="C-1" over onAdded={vi.fn()} />);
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

test('a wrong paper is edited in its row, and a reason is needed once the agents have read it', async () => {
  const files = [{ ...file('D-7', 'police_report', 'Asha Menon'), read: true }, { ...file('D-8', 'policy', null), read: false }];
  vi.spyOn(api, 'papers').mockResolvedValue({ ...all, files, locked: null, removed: [], read_again: null });
  const edit = vi.spyOn(api, 'editDocument').mockResolvedValue({ document_id: 'D-12' });
  const done = vi.fn();
  render(<PapersPanel caseId="C-1" over={false} onAdded={done} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Edit police report D-7' }));
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save the change' }));
  save();
  expect(screen.getByRole('alert').textContent).toBe('Choose the right file first.');
  const right = new File(['x'], 'right.pdf', { type: 'application/pdf' });
  fireEvent.change(screen.getByLabelText('The right file'), { target: { files: [right] } });
  save();
  expect(screen.getByRole('alert').textContent).toContain('write why');
  expect(edit).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Why?'), { target: { value: 'Another accident' } });
  save();
  expect((await screen.findByText('D-7 was replaced by D-12.'))).toBeTruthy();
  expect(edit).toHaveBeenCalledWith('C-1', 'D-7', { action: 'replace', reason: 'Another accident', type: 'police_report', file: right });
  expect(done).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Edit policy D-8' }));
  fireEvent.click(screen.getByRole('radio', { name: /does not belong/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Take it off this case' })); // Nobody read it, so no reason is needed.
  await waitFor(() => expect(edit).toHaveBeenLastCalledWith('C-1', 'D-8', { action: 'remove', reason: '', type: undefined, file: undefined }));
});

test('after our letter nothing can be edited, and old papers stay readable', async () => {
  vi.spyOn(api, 'papers').mockResolvedValue({ ...all, locked: 'Our letter relied on these papers.', read_again: null, removed: [{ id: 'D-3', type: 'photo', pages: 1, at: '2026-12-29T10:00:00Z', by: 'Asha Menon', reason: 'Other car', new_id: 'D-9' }] });
  render(<PapersPanel caseId="C-1" over={false} onAdded={vi.fn()} />);
  expect(await screen.findByText('Our letter relied on these papers.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^Edit/ })).toBeNull();
  expect(screen.getByText('D-9 replaced it on 29 Dec 2026 by Asha Menon. “Other car”')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Open photo D-3 in a new tab' })).toBeTruthy();
});

test('the agents read the papers again only when a person asks, and a refusal is shown', async () => {
  vi.spyOn(api, 'papers').mockResolvedValue({ ...all, locked: null, removed: [], read_again: { text: 'D-7 was replaced.', why_not: null } });
  const again = vi.spyOn(api, 'readAgain').mockRejectedValueOnce(new Error('The AI model does not answer, so nothing was changed.')).mockResolvedValue({ starts_in_seconds: 20 });
  const started = vi.fn();
  render(<PapersPanel caseId="C-1" over onAdded={vi.fn()} onAgain={started} />);
  const press = await screen.findByRole('button', { name: 'Read the papers again' });
  fireEvent.click(press);
  expect((await screen.findByRole('alert')).textContent).toContain('nothing was changed');
  expect(started).not.toHaveBeenCalled();
  fireEvent.click(press);
  await waitFor(() => expect(started).toHaveBeenCalledWith('The agents read the papers again. They start in about 20 seconds.'));
  expect(again).toHaveBeenCalledTimes(2);
});
