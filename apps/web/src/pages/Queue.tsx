import { useState, type CSSProperties } from 'react';
import { api } from '../api/client';
import type { Case, CaseScore, CourtState, DecisionType, PortfolioMetrics, Proposal, Role } from '../api/types';
import { CountUp } from '../components/CountUp';
import { LevelTag } from '../components/Insights';
import { Icon, type IconName } from '../components/icons';
import { Empty, Ring, Status, Steps, Table } from '../components/ui';
import { DECISIONS, day, daysLeft, inr, stepName } from '../format';
import { go, useLoad } from '../hooks';
import { useMay } from '../roles';

interface Row { /** An offer waits for compliance. */ offer?: boolean; /** A signed settlement waits for the manager. */ signed?: boolean; court?: CourtState['court']; c: Case; name: string | null; waiting?: Proposal; score?: CaseScore; days: number | null }
const isOver = (c: Case) => c.stage === 'closed' || c.stage === 'stopped';

// GET /cases does not say which cases wait for a decision, or the other side's name, so we also ask for each case's proposals.
// Two fields on the case would replace these extra requests (see handoffs/a-phase-1.md).
async function load(): Promise<{ rows: Row[]; metrics: Partial<PortfolioMetrics> | null }> {
  // The scores and the figures are an extra, so the queue still opens without them.
  const [cases, scores, metrics] = await Promise.all([api.cases(), api.scores().catch(() => null), api.metrics().catch(() => null)]);
  const deadlines = Array.isArray(metrics?.deadlines) ? metrics.deadlines : [];
  const rows = await Promise.all(cases.map(async (c): Promise<Row> => {
    const proposals = await api.proposals(c.id);
    const found = proposals.findLast((p) => p.agent === 'detection')?.output;
    const settles = proposals.some((p) => p.status === 'pending' && p.decision_type === 'settlement');
    return {
      c, signed: settles && (await api.agreement(c.id).catch(() => null))?.agreement?.state === 'manager', offer: c.stage === 'negotiate' && !!(await api.extras(c.id).catch(() => null))?.offer?.waiting, court: c.stage === 'negotiate' ? (await api.court(c.id).catch(() => null))?.court : null, score: scores?.find((s) => s.case_id === c.id), waiting: isOver(c) ? undefined : proposals.find((p) => p.status === 'pending'),
      name: (found?.agent === 'detection' && found.proposal.third_party_name) || null, days: deadlines.find((d) => d.case_id === c.id)?.days_left ?? null,
    };
  }));
  return { rows, metrics };
}

/** What waits on this case. The court needs two people, so it is shown first to a person who still has to decide it. */
const decisionOf = ({ court, waiting, offer }: Row, role?: Role): DecisionType | null => (court?.state === 'asked' && (!waiting || (!!role && court.waits_for.includes(role))) ? 'legal_action' : offer ? 'settlement' : waiting?.decision_type ?? null);

function Next({ row, role }: { row: Row; role?: Role }) {
  const { c, name, score, days } = row;
  return <section className="hero next">
    <div className="next-what"><p className="next-top"><span className="id">{c.id}</span> Next decision</p>
      <h2 className="big">{DECISIONS[decisionOf(row, role)!]}<span>{name ?? `Claim ${c.claim_id}`}</span></h2>
      <a className="btn main" href={`#/cases/${c.id}`}>Open case <Icon name="arrow" size={18} /></a></div>
    <dl className="next-facts">
      {c.recoverable_minor !== null && <div className="wide"><dt>We can ask for</dt><dd><CountUp minor={c.recoverable_minor} /></dd></div>}
      <div><dt>Time limit</dt><dd>{days !== null && days <= 90 ? daysLeft(days) : c.limitation_date ? day(c.limitation_date) : 'Not known, so urgent'}</dd></div>
      {score?.level && <div><dt>Confidence</dt><dd>{score.score} of 100</dd></div>}</dl>
  </section>;
}

const Stat = ({ icon, value, label, tone = '' }: { icon: IconName; value: string; label: string; tone?: string }) =>
  <li className={tone}><span className="stat-icon"><Icon name={icon} /></span><span><b>{value}</b>{label}</span></li>;

type Show = 'mine' | 'all' | 'waiting' | 'closer' | 'finished';

export function Queue() {
  const { data, error, reload } = useLoad(load, ({ rows }) => rows.some((r) => !isOver(r.c) && !decisionOf(r)));
  const { me, may, mayDecide } = useMay();
  const [picked, setShow] = useState<Show | null>(null);
  const [search, setSearch] = useState('');
  if (!data) return <Status error={error} retry={reload} />;
  const { rows, metrics } = data;
  const forMe = (r: Row) => (decisionOf(r, me?.role) === 'legal_action' ? !!me && !!r.court?.waits_for.includes(me.role) : r.signed ? me?.role === 'manager' : r.offer ? me?.role === 'compliance' : !!r.waiting?.decision_type && mayDecide(r.waiting.decision_type, r.waiting.output.agent === 'negotiation' ? r.waiting.output.proposal.amount_minor : 0));
  const mine = me ? rows.filter(forMe) : [], waitingRows = rows.filter((r) => decisionOf(r));
  const first = me ? mine[0] : waitingRows[0];
  const scored = rows.some((x) => x.score);
  const groups: Record<Show, [label: string, rows: Row[]]> = {
    mine: ['For you', mine], all: ['All cases', rows], waiting: ['Needs a decision', waitingRows],
    closer: ['Look closer', rows.filter((r) => r.score?.cautions?.length)], finished: ['Finished', rows.filter((r) => isOver(r.c))],
  };
  // Legal, finance and the manager decide only a few cases, so those come first.
  const show = picked ?? (mine.length && me?.role !== 'specialist' ? 'mine' : 'all');
  const text = search.trim().toLowerCase();
  const shown = groups[show][1].filter((r) => !text || [r.c.id, r.c.claim_id, r.name ?? ''].some((v) => v.toLowerCase().includes(text)));
  const nearest = metrics?.deadlines?.find((d) => typeof d.days_left === 'number')?.days_left;

  return <>
    {first ? <Next row={first} role={me?.role} /> : <section className="hero"><p className="big">{waitingRows.length ? 'Nothing waits for you.' : 'Nothing is waiting for a decision.'}<span>{waitingRows.length ? `${waitingRows.length} ${waitingRows.length === 1 ? 'decision waits' : 'decisions wait'} for other people.` : 'New decisions will appear here.'}</span></p></section>}
    <ul className="stats">
      <Stat icon="hand" value={String(groups.waiting[1].length)} label="Waiting for a person" tone={groups.waiting[1].length ? 'hot' : ''} />
      {typeof nearest === 'number' && <Stat icon="clock" value={nearest < 0 ? 'Overdue' : nearest === 1 ? '1 day' : `${nearest} days`} label="To the nearest time limit" tone={nearest < 30 ? 'hot' : ''} />}
      {typeof metrics?.open_recoverable_minor === 'number' && <Stat icon="open" value={inr(metrics.open_recoverable_minor)} label="Still open" />}
      {typeof metrics?.recovered_minor === 'number' && <Stat icon="payment" value={inr(metrics.recovered_minor)} label="Recovered so far" tone="good" />}</ul>

    <div className="head"><div><h1>Case queue</h1><p className="muted">The cases worth the most come first, finished ones last.</p></div>{may('new_claim') && <a className="btn" href="#/new-claim">New claim</a>}</div>
    <div className="filters">{(Object.keys(groups) as Show[]).filter((g) => (g !== 'closer' && g !== 'mine') || groups[g][1].length).map((g) =>
      <button key={g} aria-pressed={show === g} aria-label={groups[g][0]} onClick={() => setShow(g)}>{groups[g][0]} <span>{groups[g][1].length}</span></button>)}
      <label className="search"><Icon name="search" size={18} /><span className="hidden">Search the cases</span><input type="search" value={search} placeholder="Case, claim or name" onChange={(e) => setSearch(e.target.value)} /></label></div>
    <div className="panel cases"><Table head={['Case', 'Step', 'Waiting for', ...(scored ? ['Confidence'] : []), 'Time limit', '#Recoverable', '#Expected net']}>
      {shown.map((r) => ({ ...r, asks: decisionOf(r, me?.role) })).map(({ c, name, asks, score, days }, i) => <tr key={c.id} style={{ '--i': Math.min(i, 12) } as CSSProperties} onClick={(e) => { if (!(e.target as HTMLElement).closest('a')) go(`cases/${c.id}`); }}>
        <td><a className="case-link" href={`#/cases/${c.id}`} aria-label={c.id}><b>{name ?? 'Other side not known yet'}</b><span className="id">{c.id}</span></a></td>
        <td><span className="step">{stepName(c.stage)}<Steps stage={c.stage} /></span></td>
        <td>{asks ? <span className="tag wait">{DECISIONS[asks]}</span> : <span className="muted">{isOver(c) ? 'Finished' : 'No decision yet'}</span>}
          {!!score?.cautions?.length && !isOver(c) && <span className="closer"><Icon name="warn" size={16} />{score.cautions.join('. ')}</span>}</td>
        {scored && <td>{score?.level ? <span className="score"><Ring score={score.score!} level={score.level} /> <LevelTag level={score.level} /></span> : <span className="muted">No score yet</span>}</td>}
        <td>{c.limitation_date ? <>{day(c.limitation_date)}{days !== null && days <= 90 && !isOver(c) && <span className="soon">{daysLeft(days)}</span>}</> : <span className="tag bad">Not known</span>}</td>
        <td className="num strong">{c.recoverable_minor === null ? <span className="muted">{isOver(c) ? 'Finished' : 'Not valued yet'}</span> : inr(c.recoverable_minor)}</td>
        <td className="num">{c.expected_net_minor === null ? <span className="muted">{isOver(c) ? 'Finished' : 'Not valued yet'}</span> : inr(c.expected_net_minor)}</td></tr>)}
    </Table>{shown.length === 0 && <Empty big mood={text ? 'sorry' : 'happy'} title={text ? `No case matches “${search.trim()}”.` : rows.length ? 'No cases to show.' : 'There are no cases yet.'}>{text ? <p>Try the case number, the claim number or a name.</p> : !rows.length && may('new_claim') && <p>Add one with New claim.</p>}</Empty>}</div></>;
}
