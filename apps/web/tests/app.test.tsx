import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../src/App';
import { api } from '../src/api/client';
import { resetMock } from '../src/api/mock';
import { guessType } from '../src/components/DocumentUpload';
import { inr, toMinor } from '../src/format';

beforeEach(() => { resetMock(); sessionStorage.clear(); window.location.hash = '#/sign-in'; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function signIn(who: string) {
  render(<App />);
  await userEvent.click(screen.getByRole('button', { name: `Sign in as ${who}` }));
}
const openCase = async (id: string) => userEvent.click(await screen.findByRole('link', { name: id }));

test('money is shown and read without losing paise', () => {
  expect(inr(12600000)).toBe('₹1,26,000');
  expect(inr(null)).toBe('Not valued yet');
  expect([toMinor('1,90,000'), toMinor('0.1'), toMinor('19.99'), toMinor('0')]).toEqual([19000000, 10, 1999, 0]);
  expect([toMinor(''), toMinor('-5'), toMinor('1.234'), toMinor('abc')]).toEqual([null, null, null, null]);
});

test('specialist confirms the fault split, then approves the demand letter', async () => {
  await signIn('Asha Menon, specialist');
  await openCase('C-1042');
  expect((await screen.findByText('Third party failed to give way', { selector: 'mark' }))).toBeTruthy();
  expect(screen.getByText('The evidence disagrees')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Approve 70%' }));
  const send = await screen.findByRole('button', { name: 'Approve letter' });
  await waitFor(() => expect(screen.getAllByText('₹1,26,000', { selector: 'dd, dd .count' })).toHaveLength(2), { timeout: 4000 }); // The top of the case, which counts up, and the letter.
  await userEvent.click(send);
  await userEvent.click(await screen.findByRole('tab', { name: 'Money' }));
  expect((await screen.findAllByText('₹67,600')).length).toBeGreaterThan(0);
  expect(await screen.findByText('Sent')).toBeTruthy();
});

test('an edited letter needs no reason, is sent as a change and keeps every other field', async () => {
  const decide = vi.spyOn(api, 'decide');
  await signIn('Asha Menon, specialist');
  await openCase('C-1038');
  const box = (await screen.findByLabelText('Letter')) as HTMLTextAreaElement;
  fireEvent.change(box, { target: { value: `${box.value} Thank you.` } });
  const button = screen.getByRole('button', { name: 'Approve edited letter' });
  expect(screen.queryByLabelText('Reason')).toBeNull();
  await userEvent.click(button);
  await waitFor(() => expect(decide).toHaveBeenCalledOnce());
  const body = decide.mock.calls[0][1];
  expect(body).toMatchObject({ decision: 'change', reason: '', changed_output: { kind: 'demand', amount_minor: 44000000, attachment_ids: ['D-3'] } });
  expect((body.changed_output as { letter_text: string }).letter_text).toMatch(/Thank you\.$/);
});

test('another role reads a waiting decision, but gets no buttons', async () => {
  await signIn('Tom Dsouza, finance');
  await userEvent.click(await screen.findByRole('button', { name: 'All cases' }));
  await openCase('C-1042');
  expect((await screen.findByText(/^This waits for specialist/)).textContent).toContain('signed in as finance');
  expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
});

test('new claim: checks the form, creates the case and adds a document', async () => {
  await signIn('Asha Menon, specialist');
  await userEvent.click(await screen.findByRole('button', { name: 'New claim' }));
  await userEvent.click(screen.getByRole('button', { name: 'Create case' }));
  expect(screen.getByText('Choose the date of loss.')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Fill with sample data' }));
  await userEvent.click(screen.getByRole('button', { name: 'Create case' }));
  await screen.findByText(/was created/);
  const add = vi.spyOn(api, 'addDocument');
  await userEvent.upload(screen.getByLabelText('Files'), [new File(['notes'], 'notes.txt', { type: 'text/plain' }), new File(['x'], 'D-7_police_report.txt', { type: 'text/plain' }), new File(['?'], 'scan 4.txt', { type: 'text/plain' })]);
  await userEvent.click(screen.getByRole('button', { name: 'Add 3 documents' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Say what this file is first.');
  expect(add).not.toHaveBeenCalled(); // Nothing is sent until every file has a type.
  await userEvent.type(screen.getByLabelText('What is scan 4.txt?'), 'Witness statement');
  await userEvent.click(screen.getByRole('button', { name: 'Add 3 documents' }));
  await screen.findByText(/scan 4.txt was added/);
  expect(add.mock.calls.map((x) => x[2])).toEqual(['claim_notes', 'police_report', 'witness_statement']);
  await userEvent.click(screen.getByRole('link', { name: 'Open the case' }));
  await screen.findByText('No suggestions yet');
});

test('new claim: the menu opens an empty form again after a case was created', async () => {
  await signIn('Asha Menon, specialist');
  const menu = await screen.findByRole('button', { name: 'New claim' });
  await userEvent.click(menu);
  await userEvent.click(screen.getByRole('button', { name: 'Fill with sample data' }));
  await userEvent.click(screen.getByRole('button', { name: 'Create case' }));
  await screen.findByText(/was created/);
  await userEvent.click(menu);
  expect((screen.getByLabelText('Claim ID') as HTMLInputElement).value).toBe('');
});

test('new claim: details about the other side are sent, and a failure does not hide the new case', async () => {
  const details = vi.spyOn(api, 'addDetails').mockRejectedValue(new Error('no'));
  await signIn('Asha Menon, specialist');
  await userEvent.click(await screen.findByRole('button', { name: 'New claim' }));
  await userEvent.click(screen.getByRole('button', { name: 'Fill with sample data' }));
  await userEvent.type(screen.getByLabelText('Their policy number'), 'RIV-1');
  await userEvent.type(screen.getByLabelText('Their contact (email or phone)'), 'claims@example.com');
  await userEvent.upload(screen.getByLabelText('Their insurance policy'), new File(['x'], 'scan.pdf', { type: 'application/pdf' }));
  await userEvent.click(screen.getByLabelText('They are insured with our company too'));
  await userEvent.click(screen.getByLabelText('Yes'));
  await userEvent.click(screen.getByRole('button', { name: 'Create case' }));
  await screen.findByText(/was created/);
  expect(details.mock.calls[0][1]).toEqual({ third_party_name: '', third_party_insurer: '', third_party_policy_no: 'RIV-1', third_party_contact: 'claims@example.com', same_company: true, injury: 'yes' });
  expect((screen.getByLabelText('What is scan.pdf?') as HTMLInputElement).value).toBe('third party policy'); // Waits in the list, so the agents do not start too early.
  expect(screen.getByText(/could not be saved/)).toBeTruthy();
});

test('the type of a file is guessed from its name', () => {
  expect(['D-9_third_party_policy.txt', 'D-2_customer_policy.txt', 'claim file.txt', 'D-8_repair_invoice.pdf', 'IMG_2031.jpg', 'other driver statement.pdf', 'witness-1.pdf', 'scan.pdf'].map(guessType))
    .toEqual(['third party policy', 'policy', 'claim notes', 'repair bill', 'photo', 'other driver statement', 'witness statement', '']);
});

test('queue: search and filters', async () => {
  await signIn('Asha Menon, specialist');
  await userEvent.type(await screen.findByLabelText('Search the cases'), 'northline');
  expect(screen.getAllByRole('row')).toHaveLength(2); // The heading and one case.
  await userEvent.type(screen.getByLabelText('Search the cases'), 'xyz');
  expect(screen.getByText('No case matches “northlinexyz”.')).toBeTruthy();
  await userEvent.clear(screen.getByLabelText('Search the cases'));
  await userEvent.click(screen.getByRole('button', { name: 'Finished' }));
  expect(screen.queryByRole('link', { name: 'C-1042' })).toBeNull();
});

test('admin sees the four admin pages, each marked as sample data', async () => {
  await signIn('Dev Rao, admin');
  const nav = await screen.findByRole('navigation');
  for (const name of ['People and access', 'Activity log', 'Settings', 'System health']) {
    await userEvent.click(within(nav).getByRole('button', { name }));
    await screen.findByRole('heading', { name, level: 1 });
    expect(screen.getByText(/^Sample data/)).toBeTruthy();
  }
});

test('a blocked agent with an empty proposal shows its reason and no buttons', async () => {
  const [p] = await (async () => { sessionStorage.setItem('recoverai_token', 'mock-U-1'); return api.proposals('C-1042'); })();
  sessionStorage.clear();
  const blocked = { ...p, output: { ...p.output, status: 'blocked', proposal: {}, evidence: [], conflicts: ['blocked: No AI model is connected'] } } as unknown as typeof p;
  vi.spyOn(api, 'proposals').mockResolvedValue([blocked]);
  await signIn('Asha Menon, specialist');
  await openCase('C-1042');
  expect(await screen.findByText('No AI model is connected')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Approve/ })).toBeNull();
});

test('document text is never run as HTML', async () => {
  vi.spyOn(api, 'documentContent').mockResolvedValue(new Blob(['page 1\f<img src=x onerror=alert(1)>'], { type: 'text/plain' }));
  await signIn('Asha Menon, specialist');
  await openCase('C-1042');
  expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeTruthy();
  expect(document.querySelector('img')).toBeNull();
});

test('a reason is asked only to reject or to change the fault share', async () => {
  const decide = vi.spyOn(api, 'decide');
  await signIn('Asha Menon, specialist');
  await openCase('C-1042');
  const approve = await screen.findByRole('button', { name: 'Approve 70%' });
  expect(screen.queryByLabelText('Reason')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Reject' }));
  expect(screen.getByRole('alert').textContent).toBe('Write why you reject it, then press Reject again.');
  expect(screen.getByLabelText('Reason')).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/Other side's share/), { target: { value: '60' } });
  await userEvent.click(screen.getByRole('button', { name: 'Change to 60%' }));
  expect(screen.getByRole('alert').textContent).toBe('Write why you changed the share.');
  expect(decide).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText(/Other side's share/), { target: { value: '70' } });
  await userEvent.click(approve);
  await waitFor(() => expect(decide).toHaveBeenCalledWith(expect.any(String), { decision: 'approve', reason: '', changed_output: null }));
});
