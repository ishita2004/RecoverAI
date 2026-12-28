import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { ApiError, api, setToken } from '../src/api/client';
import type { Insights } from '../src/api/types';
import { ConfidencePanel, InsightsView, ReportButton } from '../src/components/Insights';
import { ADMIN } from '../src/pages/Admin';
import { CasePage } from '../src/pages/CasePage';
import { Queue } from '../src/pages/Queue';

const source = (fact: string, match: 'exact' | 'close' | 'missing') => ({ document_id: 'D-7', page: 1, fact, type: 'police_report', match });
const DATA: Insights = {
  case_id: 'C-1042', no_score_reason: null, missing: ['Photos of the damage'],
  confidence: { score: 67, level: 'medium', checks: [
    { key: 'sources', label: 'Sources are really in the documents', detail: '1 source word for word, 1 not found on the page.', points: 20, max_points: 40 },
    { key: 'agreement', label: 'Do the papers agree?', detail: '1 disagreement to look at.', points: 0, max_points: 30 }] },
  agents: [{ agent: 'detection', proposal_id: 'P-1', status: 'ready', sources: [source('It was raining', 'exact')], conflicts: [] },
    { agent: 'liability', proposal_id: 'P-3', status: 'needs_review', sources: [source('It was raining', 'exact'), source('The van was red', 'missing')], conflicts: ['Red or green?'] }],
  notes: [{ tone: 'warn', text: 'Red or green?' }, { tone: 'info', text: '90 days left.' }],
};
const none: Insights = { ...DATA, confidence: null, no_score_reason: 'No agent has finished yet.', agents: [], notes: [] };

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); setToken(null); });

test('the score shows its level in words, and a case without one says why', () => {
  const why = vi.fn();
  const { rerender } = render(<ConfidencePanel insights={DATA} onWhy={why} />);
  expect(screen.getByLabelText('Confidence').textContent).toContain('67 out of 100 Medium');
  fireEvent.click(screen.getByText('See why'));
  expect(why).toHaveBeenCalledOnce();
  rerender(<ConfidencePanel insights={none} onWhy={why} />);
  expect(screen.getByText('No agent has finished yet.')).toBeTruthy();
  expect(screen.queryByText('See why')).toBeNull();
});

test('insights: points, notes, and each fact once with the ones to check first', () => {
  const open = vi.fn();
  render(<InsightsView insights={DATA} onSource={open} />);
  expect(screen.getByText('20 of 40')).toBeTruthy();
  expect(screen.getAllByText('Look at this:')).toHaveLength(1);
  const facts = within(screen.getByText('Every source, checked').closest('section')!).getAllByRole('button').map((b) => b.textContent);
  expect(facts).toEqual(['The van was red', 'It was raining']);
  fireEvent.click(screen.getByText('The van was red'));
  expect(open).toHaveBeenCalledWith('P-3', { document_id: 'D-7', page: 1, fact: 'The van was red' });
});

test('the report is saved as a PDF with the case number, and a failure is shown', async () => {
  const saved: string[] = [];
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download); });
  const report = vi.spyOn(api, 'report').mockResolvedValue(new Blob(['%PDF'], { type: 'application/pdf' }));
  render(<ReportButton caseId="C-1042" />);
  fireEvent.click(screen.getByRole('button'));
  await waitFor(() => expect(saved).toEqual(['RecoverAI-report-C-1042.pdf']));
  report.mockRejectedValue(new ApiError(503, 'not_ready', 'The report needs one more package.'));
  fireEvent.click(await screen.findByText('Download report (PDF)'));
  expect((await screen.findByRole('alert')).textContent).toContain('one more package');
  expect(saved).toHaveLength(1);
});

test('case page: the tab opens the insights, and a source leads back to its document', async () => {
  setToken('mock-U-1');
  vi.spyOn(api, 'insights').mockResolvedValue(DATA);
  render(<CasePage id="C-1042" />);
  fireEvent.click(await screen.findByText('See why'));
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Insights');
  fireEvent.click(screen.getByText('The van was red'));
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Evidence and decision');
});

test('an API without the new endpoints: no panel, no tab, no queue column, and the rest still works', async () => {
  setToken('mock-U-1');
  render(<CasePage id="C-1042" />);
  await screen.findByRole('tab', { name: 'Money' });
  expect(screen.queryByRole('tab', { name: 'Insights' })).toBeNull();
  expect(screen.queryByText('Confidence in the evidence')).toBeNull();
  cleanup();
  render(<Queue />);
  await screen.findByText('Case queue');
  expect(screen.queryByText('Confidence')).toBeNull();
});

test('special situations: shown with what to do, and the decision needs a reason', async () => {
  setToken('mock-U-1');
  const decide = vi.spyOn(api, 'decide');
  const caution = { key: 'no_proof' as const, title: 'Not enough proof yet', text: 'Only statements.', action: 'Ask for photos.', who: 'specialist' as const, sources: [{ document_id: 'D-7', page: 2, fact: 'I had stopped' }] };
  vi.spyOn(api, 'insights').mockResolvedValue({ ...DATA, cautions: [caution], reason_needed: true });
  render(<CasePage id="C-1042" />);
  expect((await screen.findByLabelText('Look closer')).textContent).toContain('What to do. SpecialistAsk for photos.');
  fireEvent.click(screen.getByRole('button', { name: /I had stopped/ }));
  expect(screen.getByRole('heading', { name: /D-7, page 2/ })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Approve 70%' }));
  expect(screen.getByRole('alert').textContent).toContain('write a reason first');
  expect(decide).not.toHaveBeenCalled();
});

test('admin: live values from the API, without the sample note', async () => {
  setToken('mock-U-6');
  vi.spyOn(api, 'admin').mockResolvedValue({ users: [], approvers: [], events: [], settings: [], services: [{ name: 'AI model', ok: false, note: 'It does not answer.' }] });
  render(<ADMIN.health />);
  expect((await screen.findByText('Not answering')).closest('li')!.textContent).toContain('AI model');
  expect(screen.queryByText(/^Sample data/)).toBeNull();
});

test('queue: shows the score of each case, also when there is none yet', async () => {
  setToken('mock-U-1');
  vi.spyOn(api, 'scores').mockResolvedValue([{ case_id: 'C-1042', score: 67, level: 'medium' }]);
  render(<Queue />);
  const row = (await screen.findByRole('link', { name: 'C-1042' })).closest('tr')!;
  expect(row.textContent).toContain('67 Medium');
  expect(screen.getAllByText('No score yet').length).toBeGreaterThan(0);
});
