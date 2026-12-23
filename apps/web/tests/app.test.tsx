import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../src/App';
import { api } from '../src/api/client';
import { resetMock } from '../src/api/mock';
import { inr, toMinor } from '../src/format';

beforeEach(() => { resetMock(); sessionStorage.clear(); window.location.hash = ''; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function signIn(who: string) {
  render(<App />);
  await userEvent.selectOptions(screen.getByLabelText('Mock user'), who);
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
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
  expect(screen.getByText('₹1,26,000', { selector: 'dd' })).toBeTruthy();
  await userEvent.click(send);
  await userEvent.click(await screen.findByRole('tab', { name: 'Money' }));
  expect((await screen.findAllByText('₹67,600')).length).toBeGreaterThan(0);
  expect(await screen.findByText('Sent')).toBeTruthy();
});

test('an edited letter is sent as a change and keeps every other field', async () => {
  const decide = vi.spyOn(api, 'decide');
  await signIn('Asha Menon, specialist');
  await openCase('C-1038');
  const box = (await screen.findByLabelText('Letter')) as HTMLTextAreaElement;
  fireEvent.change(box, { target: { value: `${box.value} Thank you.` } });
  const button = screen.getByRole('button', { name: 'Approve edited letter' });
  await userEvent.click(button);
  expect(screen.getByRole('alert').textContent).toBe('Add a reason first.');
  expect(decide).not.toHaveBeenCalled();
  await userEvent.type(screen.getByLabelText('Reason'), 'More polite');
  await userEvent.click(button);
  await waitFor(() => expect(decide).toHaveBeenCalledOnce());
  const body = decide.mock.calls[0][1];
  expect(body).toMatchObject({ decision: 'change', reason: 'More polite', changed_output: { kind: 'demand', amount_minor: 44000000, attachment_ids: ['D-3'] } });
  expect((body.changed_output as { letter_text: string }).letter_text).toMatch(/Thank you\.$/);
});

test('the API refuses a person without the right role, and the screen shows why', async () => {
  await signIn('Tom Dsouza, finance');
  await openCase('C-1042');
  await userEvent.click(await screen.findByRole('button', { name: 'Approve 70%' }));
  expect((await screen.findByRole('alert')).textContent).toContain('cannot decide this');
  expect(screen.getByRole('button', { name: 'Approve 70%' })).toBeTruthy();
});

test('new claim: checks the form, creates the case and adds a document', async () => {
  await signIn('Asha Menon, specialist');
  await userEvent.click(await screen.findByRole('button', { name: 'New claim' }));
  await userEvent.click(screen.getByRole('button', { name: 'Create case' }));
  expect(screen.getByText('Choose the date of loss.')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Fill with sample data' }));
  await userEvent.click(screen.getByRole('button', { name: 'Create case' }));
  await screen.findByText(/was created/);
  await userEvent.upload(screen.getByLabelText(/^File/), new File(['notes'], 'notes.txt', { type: 'text/plain' }));
  await userEvent.type(screen.getByLabelText('What is it?'), 'claim notes');
  await userEvent.click(screen.getByRole('button', { name: 'Add document' }));
  await screen.findByText(/notes.txt was added/);
  await userEvent.click(screen.getByRole('link', { name: 'Open the case' }));
  await screen.findByText('No suggestions yet');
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
