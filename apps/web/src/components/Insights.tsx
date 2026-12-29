import { useState } from 'react';
import { api } from '../api/client';
import type { Confidence, Evidence, Insights, Level } from '../api/types';
import { AGENTS, words } from '../format';
import { Meter } from './charts';
import { LEVEL_TONE as TONE, Ring, Table } from './ui';

const FOUND = { exact: 'Word for word', close: 'In other words', missing: 'Not found, check by hand' };

export const LevelTag = ({ level }: { level: Level }) => <span className={`tag ${TONE[level]}`}>{words(level)}</span>;

/** Asks the API for the PDF and saves it as a file. */
export function ReportButton({ caseId }: { caseId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function download() {
    setBusy(true);
    setError(null);
    try {
      const url = URL.createObjectURL(await api.report(caseId));
      const a = Object.assign(document.createElement('a'), { href: url, download: `RecoverAI-report-${caseId}.pdf` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  return <><button className="btn main" disabled={busy} onClick={download}>{busy ? 'Making the report' : 'Download report (PDF)'}</button>
    {error && <div className="error" role="alert">{error}</div>}</>;
}

/** The score at the top of a case. The API works it out with fixed checks. Nothing is calculated here. */
export function ConfidencePanel({ insights, onWhy }: { insights: Insights; onWhy: () => void }) {
  const c = insights.confidence;
  return <section className={`panel conf ${c ? TONE[c.level] : ''}`} aria-label="Confidence">
    {c && <Ring score={c.score} level={c.level} size={92} />}
    <div className="conf-score"><h2>Confidence in the evidence</h2>
      {c ? <><p className="conf-number">{c.score} out of 100 <LevelTag level={c.level} /></p>{c.summary && <p className="muted conf-means">{c.summary}</p>}{insights.fault_limit && <p className="muted conf-means">At this score the AI may put {insights.fault_limit.pct}% of the fault on the other side at most.</p>}</> : <p className="muted">{insights.no_score_reason}</p>}</div>
    <div className="btns">{c && <button className="btn" onClick={onWhy}>See why</button>}<ReportButton caseId={insights.case_id} /></div>
  </section>;
}

function Checks({ c }: { c: Confidence }) {
  return <section className="panel"><h2>Why {c.score} out of 100?</h2>
    <ul className="checks">{c.checks.map((k) => <li key={k.key}><div><b>{k.label}</b><span className="muted">{k.detail}{k.why && ` ${k.why}`}</span></div><span className="num">{k.points} of {k.max_points}</span><Meter value={k.points} max={k.max_points} />
      {!!k.issues?.length && <ol className="check-issues">{k.issues.map((x) => <li key={x.title + x.text}><b>{x.title}</b><span>{x.text}</span><span className="muted">What to do: {x.action}</span></li>)}</ol>}</li>)}</ul>
    <p className="muted small" style={{ margin: 0 }}>Fixed checks work out this score from the documents. It is not the AI's own opinion, and it is not the chance of getting the money back. {c.scale} The AI may suggest up to 100% fault at a high score, 80% at medium and 50% at low.</p></section>;
}

export function InsightsView({ insights, onSource }: { insights: Insights; onSource: (proposalId: string, source: Evidence) => void }) {
  const { confidence, notes, agents } = insights;
  const sources = agents.flatMap((a) => a.sources.map((s) => ({ ...s, agent: a.agent, proposal: a.proposal_id })));
  // The same fact can be used by several agents. Show it once, and the ones to check by hand first.
  const order = { missing: 0, close: 1, exact: 2 };
  const unique = [...new Map(sources.map((s) => [`${s.document_id} ${s.page} ${s.fact}`, s])).values()].sort((a, b) => order[a.match] - order[b.match]);
  return <><div className="two">
    {confidence ? <Checks c={confidence} /> : <section className="panel"><h2>No score yet</h2><p className="muted">{insights.no_score_reason}</p></section>}
    <section className="panel"><h2>What stands out</h2>
      {notes.length ? <ul className="notes">{notes.map((n) => <li key={n.text} className={n.tone}>{n.tone === 'warn' && <b>Look at this: </b>}{n.text}</li>)}</ul> : <p className="muted">Nothing yet.</p>}</section></div>
    {agents.length > 0 && <section className="panel"><h2>Agent by agent</h2><p className="muted small">How many facts each agent used, and how many of them really stand in the papers.</p><Table head={['Agent', 'Sources', 'Word for word', 'In other words', 'Not found', 'Disagreements']}>
      {agents.map((a) => { const of = (m: keyof typeof FOUND) => a.sources.filter((s) => s.match === m).length;
        return <tr key={a.agent}><td>{AGENTS[a.agent]}</td>{a.status === 'blocked' ? <td colSpan={5}><span className="tag bad">Could not finish</span></td> : a.agent === 'payment' ? <td colSpan={5} className="muted">Fixed rules match the payment, so it needs no source.</td>
          : <><td>{a.sources.length}</td><td>{of('exact')}</td><td>{of('close')}</td><td>{of('missing')}</td><td>{a.conflicts.length}</td></>}</tr>; })}</Table></section>}
    {unique.length > 0 && <section className="panel"><h2>Every source, checked</h2><p className="muted small">Word for word: the paper says exactly this. In other words: the paper says the same in a different way. Not found: check it by hand. Click a fact to see it in the document.</p><Table head={['Fact', 'Where', 'Check']}>
      {unique.map((s) => <tr key={`${s.document_id} ${s.page} ${s.fact}`}><td><button className="link fact" onClick={() => onSource(s.proposal, { document_id: s.document_id, page: s.page, fact: s.fact })}>{s.fact}</button></td>
        <td>{words(s.type)} <span className="id">{s.document_id}</span>, page {s.page}</td><td><span className={`tag ${s.match === 'missing' ? 'bad' : s.match === 'close' ? 'wait' : 'good'}`}>{FOUND[s.match]}</span></td></tr>)}</Table></section>}
  </>;
}
