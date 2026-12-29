import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../src/api/client';
import type { DecisionType, Insights, NextStep as Next, Proposal } from '../src/api/types';
import { ConfidencePanel, InsightsView } from '../src/components/Insights';
import { NextStep } from '../src/components/NextStep';
import { afterwards, howTo } from '../src/explain';
import { DECISIONS } from '../src/format';

const waits = (type: DecisionType, output: object = { agent: 'liability', proposal: {} }) => ({ id: 'P-1', status: 'pending', decision_type: type, output }) as unknown as Proposal;

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test('every decision that the workflow can ask for has its steps and says what each button does', () => {
  for (const type of (Object.keys(DECISIONS) as DecisionType[]).filter((t) => t !== 'legal_action')) {
    expect(howTo(waits(type)).length, type).toBe(3);
    expect(afterwards(waits(type))?.every((t) => t.endsWith('.')), type).toBe(true);
  }
  expect(howTo(undefined)).toEqual([]);
  expect(howTo(waits('fault_split'), true)).toContain('Write a short reason. It is needed here.');
  expect(howTo(waits('fault_split'), false)).toContain('Press Approve. A reason is only needed if you reject it or change the share.');
  expect(afterwards(waits('payment_mismatch', { agent: 'payment', proposal: { match: 'partial' } }))![0]).toContain('stays open for the rest');
  expect(afterwards(waits('payment_mismatch', { agent: 'payment', proposal: { match: 'unmatched' } }))![0]).toContain('finance');
});

test('the steps are only shown to the person who must decide', async () => {
  const step = { kind: 'decide', title: 'Decide who was at fault', text: 'The amount depends on it.', who: [{ name: 'Asha Menon', role: 'specialist' }], you: true, proposal_id: 'P-1' } as NonNullable<Next['step']>;
  const next = vi.spyOn(api, 'nextStep').mockResolvedValue({ step });
  const { unmount } = render(<NextStep caseId="C-1" version="1" steps={['Read the sources.', 'Press Approve.']} onGo={() => {}} />);
  expect((await screen.findByRole('list', { name: 'What to do' })).textContent).toBe('Read the sources.Press Approve.');
  unmount();
  next.mockResolvedValue({ step: { ...step, you: false } });
  render(<NextStep caseId="C-1" version="1" steps={['Read the sources.']} onGo={() => {}} />);
  await screen.findByText('Someone else must decide');
  expect(screen.queryByText('Read the sources.')).toBeNull();
});

test('the score says what it means and why each check got its points', () => {
  const data: Insights = { case_id: 'C-1', no_score_reason: null, missing: [], agents: [], notes: [], confidence: { score: 77, level: 'medium', summary: 'Look at the weak points.', scale: '80 or more is high.', checks: [
    { key: 'agreement', label: 'Do the papers agree?', detail: '1 point is not in every paper.', why: 'That costs 20 points.', points: 10, max_points: 30 }] } };
  render(<><ConfidencePanel insights={data} onWhy={() => {}} /><InsightsView insights={data} onSource={() => {}} /></>);
  expect(screen.getByLabelText('Confidence').textContent).toContain('Look at the weak points.');
  expect(screen.getByText(/That costs 20 points\./)).toBeTruthy();
  expect(screen.getByText(/80 or more is high\./)).toBeTruthy();
});
