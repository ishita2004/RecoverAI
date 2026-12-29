import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api, ApiError } from '../src/api/client';
import type { AssistantAnswer, User } from '../src/api/types';
import { AskPanel } from '../src/components/AskPanel';

const me = { id: 'U-2', name: 'Imran Shaikh', role: 'manager' } as User;
const answer = (more: Partial<AssistantAnswer> = {}): AssistantAnswer => ({
  kind: 'ai', answer: [{ text: 'They offered ₹1,80,000.', sources: [1] }, { text: 'Our customer was a little too fast.', sources: [2] }],
  sources: [{ n: 1, label: 'Case C-1031, their offer', text: 'K. Verma offered ₹1,80,000.', path: 'cases/C-1031', case_id: 'C-1031', source: null },
    { n: 2, label: 'Police report, page 1', text: 'Our customer may carry a part of the fault.', path: 'cases/C-1031/papers', case_id: 'C-1031', source: { document_id: 'D-1', page: 1, fact: 'Vehicle 1 was a little above the limit' } }],
  note: null, ask: [], follow: ['Is their offer good?'], case_id: 'C-1031', ...more });
let asked: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  window.location.hash = '';
  vi.spyOn(api, 'assistant').mockImplementation(async (c) => ({ about: 'I help you judge offers.', questions: ['What needs my attention today?'], case_id: c ?? null }));
  asked = vi.spyOn(api, 'askAssistant').mockResolvedValue(answer());
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const open = async (openCase?: string) => {
  const view = render(<AskPanel user={me} openCase={openCase} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ask a question' }));
  return view;
};
const type = (text: string) => { fireEvent.change(screen.getByLabelText('Your question'), { target: { value: text } }); fireEvent.click(screen.getByRole('button', { name: 'Send the question' })); };

test('a question gets an answer, and every number opens its source', async () => {
  await open('C-1031');
  type('Tell me about the offer');
  expect(await screen.findByText(/They offered/)).toBeTruthy();
  expect(asked).toHaveBeenCalledWith('Tell me about the offer', 'C-1031', undefined);
  expect(screen.getByText('Written by AI from these sources')).toBeTruthy();
  vi.spyOn(api, 'documentContent').mockResolvedValue(new Blob(['Vehicle 1 was a little above the limit.'], { type: 'text/plain' }));
  fireEvent.click(screen.getByRole('button', { name: 'Source 2, Police report, page 1' }));
  fireEvent.click(screen.getByRole('button', { name: 'See it in the paper' }));
  expect(await screen.findByText(/Document/, { selector: 'h2' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Back to the answer' }));
  fireEvent.click(screen.getByRole('button', { name: 'Source 1, Case C-1031, their offer' }));
  fireEvent.click(screen.getByRole('button', { name: 'Open this page' }));
  expect(window.location.hash).toBe('#/cases/C-1031');
});

test('the questions on the buttons can be clicked, and "why" goes along with the question before it', async () => {
  await open('C-1031');
  fireEvent.click(screen.getByRole('button', { name: 'What needs my attention today?' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Is their offer good?' }));
  await waitFor(() => expect(asked).toHaveBeenLastCalledWith('Is their offer good?', 'C-1031', 'What needs my attention today?'));
});

test('a no names the people who can help, and a problem is shown', async () => {
  asked.mockResolvedValueOnce(answer({ kind: 'refused', answer: [{ text: 'Your role does not see claims.', sources: [] }], sources: [], ask: [{ name: 'Asha Menon', role: 'specialist' }] }));
  await open();
  type('Who pays the claim?');
  expect(await screen.findByText('Asha Menon, specialist')).toBeTruthy();
  asked.mockRejectedValueOnce(new ApiError(0, 'unreachable', 'The API did not answer.'));
  type('And now?');
  expect((await screen.findByRole('alert')).textContent).toBe('The API did not answer.');
});

test('Escape closes the panel, and the talk is still there', async () => {
  await open();
  type('Tell me more');
  await screen.findByText(/They offered/);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('complementary', { name: 'Ask RecoverAI' })).toBeNull();
  expect(document.body.classList.contains('asking')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Ask a question' }));
  expect(within(screen.getByRole('complementary', { name: 'Ask RecoverAI' })).getByText('Tell me more')).toBeTruthy();
});

test('an API without the assistant shows no button', async () => {
  vi.spyOn(api, 'assistant').mockResolvedValue(null);
  render(<AskPanel user={me} />);
  await act(async () => {});
  expect(screen.queryByRole('button', { name: 'Ask a question' })).toBeNull();
});
