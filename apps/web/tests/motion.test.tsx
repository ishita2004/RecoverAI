import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Activity, CaseDetail, Proposal } from '../src/api/types';
import { AgentView } from '../src/components/AgentView';
import { CountUp } from '../src/components/CountUp';
import { Movement } from '../src/components/Movement';
import { Steps } from '../src/components/ui';
import { applyMovement, calm } from '../src/move';

const T = '2026-12-14T05:00:00Z';
const caseWith = (more: Partial<CaseDetail> = {}) => ({ id: 'C-1', claim_id: 'CL-1', stage: 'negotiate', recovered_minor: 0, third_party_fault_pct: null, parties: [], facts: [], demands: [], payments: [], ...more }) as unknown as CaseDetail;
const motion = (on: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: !on }));

beforeEach(() => { sessionStorage.clear(); vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

test('an amount counts up and ends on exactly the amount from the API, also when it changes', () => {
  motion(true);
  const { container, rerender } = render(<CountUp minor={12345678} />);
  expect(container.textContent).toBe('₹0');
  act(() => { vi.advanceTimersByTime(400); });
  expect(container.textContent).not.toBe('₹0'); expect(container.textContent).not.toBe('₹1,23,456.78');
  act(() => { vi.advanceTimersByTime(2000); });
  expect(container.textContent).toBe('₹1,23,456.78');
  rerender(<CountUp minor={5000000} />);
  act(() => { vi.advanceTimersByTime(2000); });
  expect(container.textContent).toBe('₹50,000');
  rerender(<CountUp minor={null} />);
  expect(container.textContent).toBe('Not valued yet');
});

test('an amount is right at once for a person who asked for less motion, and in a tab in the background', () => {
  motion(false);
  expect(render(<CountUp minor={44000000} />).container.textContent).toBe('₹4,40,000');
  cleanup(); motion(true);
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  expect(render(<CountUp minor={44000000} />).container.textContent).toBe('₹4,40,000');
  hidden.mockRestore();
});

test('only the agent that has just finished shows its findings one after the other', () => {
  motion(true);
  const found = { id: 'P-1', case_id: 'C-1', agent: 'detection', decision_type: null, status: 'not_required', created_at: T, versions: { prompt: 'x', model: 'test' }, output: { case_id: 'C-1', agent: 'detection', status: 'ready', evidence: [], conflicts: [], proposal: { recovery_flag: true, third_party_name: 'R. Pillai' } } } as unknown as Proposal;
  const works = (agent: string | null) => ({ running: agent && { agent, started_at: T, documents: [] }, runs: [], earlier: [] }) as unknown as Activity;
  const view = (list: Proposal[], agent: string | null) => <AgentView c={caseWith({ stage: 'check' })} proposals={list} activity={works(agent)} onShow={() => {}} />;
  const { container, rerender } = render(view([], 'detection'));
  expect(container.querySelector('.fresh')).toBeNull();
  rerender(view([found], 'eligibility'));
  expect([...container.querySelectorAll('.fresh .agent-name')].map((n) => n.textContent)).toEqual(['Find']);
  cleanup();
  expect(render(view([found], null)).container.querySelector('.fresh')).toBeNull(); // Opening a case plays nothing.
});

test('the six dots show how far a case is', () => {
  const dots = (stage: CaseDetail['stage']) => [...render(<Steps stage={stage} />).container.querySelectorAll('i')].map((i) => i.className);
  expect(dots('prove')).toEqual(['done', 'done', 'now', '', '', '']);
  expect(dots('closed')).toEqual(Array(6).fill('done'));
  expect(dots('stopped')).toEqual(Array(6).fill(''));
});

test('a person can turn the movement on where the computer asks for less, and off again', () => {
  motion(false); localStorage.clear();
  document.head.innerHTML = '<style>@media (prefers-reduced-motion:reduce){.x{animation:none}} @media (max-width:820px){.y{color:red}}</style>';
  const rules = () => [...document.styleSheets[0].cssRules].map((r) => (r as CSSMediaRule).media.mediaText);
  applyMovement();
  const before = rules();
  expect(before[0]).toContain('reduced-motion'); expect(calm()).toBe(true);
  render(<Movement />);
  fireEvent.click(screen.getByRole('button', { name: 'Turn movement on' }));
  expect(calm()).toBe(false); expect(rules()).toEqual(['not all', before[1]]);
  fireEvent.click(screen.getByRole('button', { name: 'Turn movement off' }));
  expect(calm()).toBe(true); expect(rules()).toEqual(before);
  document.head.innerHTML = '';
});

test('the switch is not shown on a computer that does not ask for less movement', () => {
  motion(true);
  expect(render(<Movement />).container.textContent).toBe('');
});
