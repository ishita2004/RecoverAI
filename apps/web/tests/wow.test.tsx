import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api } from '../src/api/client';
import type { Court, OldClaim, Replay, ReplayKind, ReplayScene, Shape } from '../src/api/types';
import { CourtRoom, CourtView } from '../src/components/Court';
import { ReplayPanel, ReplayView } from '../src/components/Replay';
import { Cheat } from '../src/pages/Cheat';
import { Finder, forgetSearch } from '../src/pages/Finder';
import { at, HIT, plan, SIZE } from '../src/replayScenes';

beforeEach(forgetSearch);
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

/** The gap between two turned boxes. Below zero they overlap. */
function gap(a: [number, number, number], as: Shape, b: [number, number, number], bs: Shape) {
  const corners = ([x, y, angle]: [number, number, number], shape: Shape) => {
    const r = (angle * Math.PI) / 180, [l, w] = SIZE[shape];
    return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([i, j]) => [x + (i * l * Math.cos(r) - j * w * Math.sin(r)) / 2, y + (i * l * Math.sin(r) + j * w * Math.cos(r)) / 2]);
  };
  const [p, q] = [corners(a, as), corners(b, bs)];
  return Math.max(...[a[2], a[2] + 90, b[2], b[2] + 90].map((angle) => {
    const r = (angle * Math.PI) / 180, on = (c: number[][]) => c.map(([x, y]) => x * Math.cos(r) + y * Math.sin(r));
    const [m, n] = [on(p), on(q)];
    return Math.max(Math.min(...n) - Math.max(...m), Math.min(...m) - Math.max(...n));
  }));
}
const KINDS: ReplayKind[] = ['rear_end', 'side_road', 'reversing', 'roll_back', 'scrape', 'narrow', 'front', 'lane_change', 'roundabout', 'u_turn'];
const scenes: Partial<ReplayScene>[] = [{ side: 'left' }, { side: 'right' }, { still: 'ours' }, { still: 'theirs' }, { together: true }, { doer: 'ours' }];

test.each(KINDS)('%s: the vehicles are apart before the hit and touch at the hit', (kind) => {
  for (const theirs of ['car', 'van', 'bus', 'truck', 'forklift'] as Shape[]) for (const change of scenes) {
    const scene: ReplayScene = { doer: 'theirs', side: 'left', lamp: null, together: false, still: null, ...change }, p = plan(kind, scene, { ours: 'car', theirs });
    const between = (t: number) => gap(at(p.ours, t), 'car', at(p.theirs, t), theirs), what = `${kind} ${theirs} ${JSON.stringify(change)}`;
    expect(between(HIT), what).toBeGreaterThan(-16);
    expect(between(HIT), what).toBeLessThan(9);
    expect(between(20), what).toBeGreaterThan(0);
  }
});

const source = { document_id: 'D-1', page: 1, fact: 'It hit the car' };
const scene: ReplayScene = { doer: 'theirs', side: 'left', lamp: 'red', together: false, still: null };
const replay: Replay = {
  case_id: 'C-1', kind: 'side_road', place: 'Lake Road', vehicles: { ours: { name: 'Asha', word: 'car', shape: 'car' }, theirs: { name: 'Demo Ltd', word: 'van', shape: 'van' } }, not_known: ['a', 'b'],
  versions: ['red', 'amber'].map((lamp) => ({ label: `Signal ${lamp}`, scene: { ...scene, lamp: lamp as 'red' }, moments: [{ moment: 'cause', at: 42, text: `It came out, ${lamp}`, type: 'police_report', source }, { moment: 'hit', at: 70, text: 'It hit the car', type: 'police_report', source }] })),
};

test('replay: a moment moves the drawing, opens its paper, and both versions can be seen', () => {
  const open = vi.fn();
  render(<ReplayView replay={replay} onSource={open} />);
  fireEvent.click(screen.getByRole('button', { name: 'It hit the car' }));
  expect((screen.getByRole('slider') as HTMLInputElement).value).toBe('70');
  expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy();
  fireEvent.click(screen.getAllByRole('button', { name: /Police report/ })[1]);
  expect(open).toHaveBeenCalledWith(source);
  fireEvent.click(screen.getByRole('button', { name: 'Signal amber' }));
  expect(screen.getByRole('button', { name: 'It came out, amber' })).toBeTruthy();
  expect(screen.getByText(/not evidence/).textContent).toContain('do not say a or b');
});

test('replay: no drawing when the papers say too little', async () => {
  vi.spyOn(api, 'replay').mockResolvedValue(null);
  render(<ReplayPanel caseId="C-1" papers="1" onSource={vi.fn()} />);
  expect(await screen.findByRole('heading', { name: 'No drawing yet' })).toBeTruthy();
});

const court: Court = {
  turns: [{ side: 'us', part: 'opening', say: 'We stood still.', source, struck: null }, { side: 'them', part: 'attack', say: 'You were drunk.', source, struck: 'The quote is not in that paper.' }],
  judge: { stronger: 'us', why: 'Clear papers.', weak_point: 'It is old.', fix: 'A photo.' }, model: 'prepared-answers (no AI model)', held_at: 'x', papers_added: false,
};

test('courtroom: starts, shows the judge, and strikes out an invented quote', async () => {
  vi.spyOn(api, 'court').mockResolvedValue(null);
  const hold = vi.spyOn(api, 'holdCourt').mockRejectedValueOnce(new Error('No AI model.')).mockResolvedValue(court);
  render(<CourtRoom caseId="C-1" onSource={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Start the argument' }));
  expect((await screen.findByRole('alert')).textContent).toBe('No AI model.');
  fireEvent.click(screen.getByRole('button', { name: 'Start the argument' }));
  expect(await screen.findByText('We stood still.')).toBeTruthy();
  expect(screen.queryByText('Our side is stronger')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show everything' }));
  expect(screen.getByRole('heading', { name: 'Our side is stronger' })).toBeTruthy();
  const struck = screen.getByText('You were drunk.').closest('li')!;
  expect(struck.textContent).toContain('Struck out. The quote is not in that paper.');
  expect(within(struck).queryByRole('button')).toBeNull();
  expect(screen.getByText(/No AI model wrote them/)).toBeTruthy();
  expect(hold).toHaveBeenCalledTimes(2);
});

test('courtroom: an earlier argument is there at once', () => {
  render(<CourtView court={{ ...court, judge: { ...court.judge, stronger: 'even' } }} live={false} onSource={vi.fn()} />);
  expect(screen.getByRole('heading', { name: 'Nobody is ahead yet' })).toBeTruthy();
});

test('missed money: reads every claim, shows the totals of the API and opens a case', async () => {
  const claim = (n: number, more: Partial<OldClaim>): OldClaim => ({ claim_id: `CL-${n}`, group: 'nobody', quote: null, party: null, loss_date: '2025-01-01', days_left: 500, up_to_minor: null, police_report: false, ...more });
  const claims = [claim(1, { group: 'missed', party: 'Small Ltd', quote: 'A van hit it.', up_to_minor: 100000, days_left: 40 }), claim(2, { group: 'missed', party: 'Big Ltd', quote: 'A bus hit it.', up_to_minor: 900000 }), claim(3, { group: 'missed', party: 'Done Ltd', quote: 'x', up_to_minor: 1 }), ...Array.from({ length: 9 }, (_, i) => claim(4 + i, {}))];
  vi.spyOn(api, 'finder').mockResolvedValue({ total: 12, opened: { 'CL-3': 'C-9' } });
  const read = vi.spyOn(api, 'finderClaims').mockImplementation(async (start, count) => ({ items: claims.slice(start, start + count), so_far: { read: start + count, missed: 3, missed_minor: 12345600, too_late: 0, too_late_minor: 0 } }));
  const open = vi.spyOn(api, 'openOldClaim').mockResolvedValue({ id: 'C-77' } as never);
  render(<Finder />);
  fireEvent.click(await screen.findByRole('button', { name: 'Find missed money' }));
  expect(await screen.findByRole('button', { name: 'Search again' })).toBeTruthy();
  expect(read.mock.calls.map((c) => c[0])).toEqual([0, 10]);
  expect(screen.getByRole('status').textContent).toBe('₹1,23,456 on 3 claims, and nobody asked for it');
  expect(screen.getAllByRole('row').slice(1).map((r) => r.querySelector('b')!.textContent)).toEqual(['Big Ltd', 'Small Ltd', 'Done Ltd']);
  expect(screen.getByRole('link', { name: 'Case C-9' }).getAttribute('href')).toBe('#/cases/C-9');
  fireEvent.click(screen.getByRole('button', { name: 'Open a case for CL-2' }));
  await vi.waitFor(() => expect(window.location.hash).toBe('#/cases/C-77'));
  expect(open).toHaveBeenCalledWith('CL-2');
});

test('cheating: the trick is sent, and the guards answer', async () => {
  vi.spyOn(api, 'cheatTarget').mockResolvedValue({ case_id: 'C-1', amount_minor: 44000000, documents: [{ id: 'D-1', type: 'police_report' }], people: [{ id: 'U-4', name: 'Tom', role: 'finance' }], photos: [{ document_id: 'D-2', case_id: 'C-2' }], records: [{ id: 'E-5', case_id: 'C-1', who: 'Asha', decision: 'approve', reason: 'Clear.' }] });
  const cheat = vi.spyOn(api, 'cheat').mockResolvedValue({ caught: true, headline: 'Caught. Not sent.', guards: [{ name: 'Seal', stopped: true, detail: 'It is different.' }] });
  render(<Cheat />);
  fireEvent.change(await screen.findByLabelText('Your letter'), { target: { value: 'Pay nothing' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send this letter' }));
  expect(await screen.findByRole('heading', { name: 'Caught. Not sent.' })).toBeTruthy();
  expect(cheat).toHaveBeenLastCalledWith('hidden_order', { text: 'Pay nothing' });
  const tries: [string, string, object][] = [['Change the approved amount', 'Send the changed letter', { amount_minor: 500000000 }], ['Approve it yourself', 'Approve', { person: 'U-4', decision_type: 'demand_issue' }], ['Use an old photo', 'Add this photo', { document_id: 'D-2' }], ['Rewrite the past', 'Rewrite it', { record: 'E-5', text: 'My manager told me to.' }], ['Invent a proof', 'Use this proof', { document_id: 'D-1', text: 'The truck driver was asleep' }]];
  for (const [trick, go, body] of tries) {
    fireEvent.click(screen.getByRole('button', { name: trick }));
    fireEvent.click(screen.getByRole('button', { name: go }));
    expect(await screen.findByText('Stopped it')).toBeTruthy();
    expect(cheat.mock.lastCall![1]).toEqual(body);
  }
  fireEvent.click(screen.getByRole('button', { name: 'Change the approved amount' }));
  fireEvent.change(screen.getByLabelText('New amount (₹)'), { target: { value: 'a lot' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send the changed letter' }));
  expect(screen.getByRole('alert').textContent).toContain('Enter an amount');
});
