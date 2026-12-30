import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import type { Evidence } from '../api/types';
import { AgreementPanel } from '../components/Agreement';
import { AgentView } from '../components/AgentView';
import { Cautions } from '../components/Cautions';
import { CaseStory } from '../components/CaseStory';
import { CountUp } from '../components/CountUp';
import { DocumentUpload } from '../components/DocumentUpload';
import { DocumentViewer } from '../components/DocumentViewer';
import { CourtPanel } from '../components/Court';
import { ConfidencePanel, InsightsView } from '../components/Insights';
import { LettersPanel } from '../components/Letters';
import { NextStep } from '../components/NextStep';
import { MoneyPicture } from '../components/MoneyPicture';
import { BlockedCard, ProposalCard, type Draft } from '../components/ProposalCard';
import { PapersPanel } from '../components/Papers';
import { ReplayPanel } from '../components/Replay';
import { InjuryPanel, SettlementPanel } from '../components/Settlement';
import { SealedHistory } from '../components/SealedHistory';
import { Empty, Facts, Status, Table } from '../components/ui';
import { WhatIfPanel } from '../components/WhatIf';
import { howTo, OFFER_STEPS, TAB_HELP } from '../explain';
import { AGENTS, day, inr, stepName, time, words } from '../format';
import { useLoad } from '../hooks';
import { calm } from '../move';

const TABS = { decision: 'Evidence and decision', letters: 'Letters', papers: 'Papers', accident: 'Accident', insights: 'Insights', money: 'Money', history: 'History' };

/** Loads the money picture again whenever `version` changes, which happens when the case changes. */
function Picture({ id, version, stopped }: { id: string; version: string; stopped: boolean }) {
  const { data, error, reload } = useLoad(useCallback(() => api.valuation(id), [id, version]));
  return error ? <Status error={error} retry={reload} /> : data && <MoneyPicture valuation={data} stopped={stopped} />;
}

type Tab = keyof typeof TABS;
const asTab = (name?: string): Tab => (name && Object.hasOwn(TABS, name) ? name as Tab : 'decision');

/** `open` is the tab in the address, for example #/cases/C-1038/accident. */
export function CasePage({ id, open }: { id: string; open?: string }) {
  const loading = useRef(false);
  const { data, error, reload } = useLoad(useCallback(async () => {
    loading.current = true;
    try {
      const [c, proposals, events, activity] = await Promise.all([api.case(id), api.proposals(id), api.events(id), api.activity(id)]);
      return { c, proposals, events, activity };
    } finally { loading.current = false; }
  }, [id]), ({ c, activity }) => !activity?.running && c.stage !== 'closed' && c.stage !== 'stopped');
  // While an agent works, look every second. A slow answer is never cut off by the next question.
  const running = !!data?.activity?.running;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => { if (!document.hidden && !loading.current) reload(); }, 1000);
    return () => clearInterval(t);
  }, [running, reload]);
  // Asked again whenever the case or a suggestion changes. A failure here never hides the rest of the case.
  const version = data && JSON.stringify([data.c, data.proposals.map((p) => p.id + p.status)]);
  const { data: insights, error: noInsights, reload: again } = useLoad(useCallback(async () => (version ? api.insights(id) : null), [id, version, data?.events.length])); // A changed paper is an event too.
  const { data: extras, reload: extrasAgain } = useLoad(useCallback(async () => (version ? api.extras(id) : null), [id, version]));
  const { data: court, reload: courtAgain } = useLoad(useCallback(async () => (version ? api.court(id) : null), [id, version, running, data?.events.length]));
  const { data: agreement, reload: agreementAgain } = useLoad(useCallback(async () => (version ? api.agreement(id) : null), [id, version, data?.events.length]));
  const { data: talk } = useLoad(useCallback(async () => (version ? api.letters(id) : null), [id, version, data?.events.length]));
  const [tab, setTab] = useState<Tab>(asTab(open));
  useEffect(() => { if (open) setTab(asTab(open)); }, [open]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [picked, setPicked] = useState<Evidence | null>(null);
  const drafts = useRef<Record<string, Draft>>({}); // Typed text for each suggestion, kept while another one is shown.
  const [turn, setTurn] = useState(0);
  const [message, setMessage] = useState<string | null>(null);

  const back = <a className="link" href="#/">Back to queue</a>;
  if (!data) return <>{back}<Status error={error} retry={reload} /></>;
  const { c, proposals, events, activity } = data;
  const current = proposals.find((p) => p.id === chosen) ?? proposals.find((p) => p.status === 'pending') ?? proposals.at(-1);
  const source = picked ?? current?.output.evidence[0] ?? null;
  const names = Object.fromEntries(c.parties.map((p) => [p.id, p.insurer ? `${p.name}, ${p.insurer}` : p.name]));
  const name = c.parties.find((p) => p.role === 'third_party')?.name;

  const over = c.stage === 'closed' || c.stage === 'stopped';
  const show = (p: string) => { setChosen(p); setPicked(null); setMessage(null); setTab('decision'); };

  // The decision buttons are gone now, so take the person to the agents to see what happens next.
  const decided = (text: string) => {
    setMessage(text); setChosen(null); setPicked(null); reload();
    const agents = document.querySelector<HTMLElement>('.agents');
    agents?.focus({ preventScroll: true });
    agents?.scrollIntoView?.({ block: 'start', behavior: calm() ? 'auto' : 'smooth' });
  };

  const offered = !over && extras?.offer?.waiting ? extras.offer.amount_minor : null; // Compliance decides about it first.
  const signed = agreement?.agreement?.state === 'manager' ? agreement.agreement.proposal_id : null; // It waits for the manager.
  const toDecision = (p: string) => {
    const place = p === court?.court?.proposal_id ? 'court' : p === signed ? 'agreement' : offered !== null ? 'offer' : null;
    if (place) { const box = document.getElementById(place); box?.focus({ preventScroll: true }); box?.scrollIntoView?.({ block: 'center' }); return; }
    show(p); requestAnimationFrame(() => document.querySelector('.two')?.scrollIntoView?.({ block: 'start', behavior: calm() ? 'auto' : 'smooth' })); };

  // A share that was tried out on the Money tab goes into the decision that waits. The card is made again, so it takes the new number.
  const useShare = (p: string, pct: number) => { (drafts.current[p] ??= {}).fault = pct; setTurn((n) => n + 1); toDecision(p); };

  const changed = (text: string) => { decided(text); extrasAgain(); courtAgain(); agreementAgain(); };
  // Only the newest suggestion can be tried again, and only while nobody works on it.
  const retry = current && current.id === proposals.at(-1)?.id && !over && !running ? decided : undefined;
  const hurt = extras?.injury || insights?.cautions?.some((x) => x.key === 'injury');

  return <>{back}
    <header className={`case-top ${c.stage}`}><div><p className="id">{c.id}, claim {c.claim_id}</p><h1>{name ?? 'New case'}</h1></div>
      <dl><div className={c.recoverable_minor === null ? undefined : 'lead'}><dt>{c.stage === 'closed' ? 'Recovered' : 'We can ask for'}</dt><dd>{c.stage === 'stopped' && c.recoverable_minor === null ? 'Nothing' : <CountUp minor={c.stage === 'closed' ? c.recovered_minor : c.recoverable_minor} />}</dd></div>
        <div><dt>Step</dt><dd>{stepName(c.stage)}</dd></div>
        <div><dt>Other side's fault</dt><dd>{c.third_party_fault_pct === null ? 'Not confirmed' : `${c.third_party_fault_pct}%`}</dd></div>
        <div><dt>Time limit</dt><dd>{c.limitation_date ? day(c.limitation_date) : proposals.length || activity?.running ? 'Not known, urgent for legal' : 'Not checked yet'}</dd></div></dl></header>
    {c.stop_reason && <p className="notice">{c.stop_reason}</p>}
    {error && <div className="error" role="alert">{error}</div>}
    {!over && !running && <NextStep caseId={c.id} version={`${version} ${events.length}`} steps={signed ? [] : offered !== null ? OFFER_STEPS : howTo(proposals.find((p) => p.status === 'pending'), insights?.reason_needed)} onGo={toDecision} />}
    {court && <CourtPanel caseId={c.id} data={court} over={over} onChanged={() => { reload(); extrasAgain(); courtAgain(); }} />}
    {agreement && <AgreementPanel caseId={c.id} data={agreement} onChanged={() => { reload(); extrasAgain(); agreementAgain(); }} />}
    <AgentView c={c} offered={offered} agreement={agreement?.agreement} court={court?.court} proposals={proposals} activity={activity} shown={current} onShow={show} />
    {insights?.cautions && !over && <Cautions items={insights.cautions} onSource={(s) => { setPicked(s); setTab('decision'); }} />}
    {extras?.offer && <SettlementPanel key={extras.offer.id + extras.offer.status} caseId={c.id} offer={extras.offer} over={over} onChanged={changed} />}
    {extras && hurt && <InjuryPanel key={JSON.stringify(extras.injury)} caseId={c.id} extras={extras} over={over} onChanged={changed} />}
    {insights && <ConfidencePanel insights={insights} onWhy={() => setTab('insights')} />}
    <div className="tabs" role="tablist">{(Object.keys(TABS) as (keyof typeof TABS)[]).filter((t) => (t !== 'insights' || insights || noInsights) && (t !== 'letters' || talk?.talk.length)).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{TABS[t]}</button>)}</div>
    {TAB_HELP[tab] && <p className="muted small tab-help">{TAB_HELP[tab]}</p>}
    {message && <div className="ok" role="status">{message}</div>}

    {/* Kept on the page while another tab is open, so text typed in the letter or reason is not lost. */}
    <div className="tab-in" hidden={tab !== 'decision'}>
      <div className="two">
        {source ? <DocumentViewer source={source} /> : <section className="panel"><h2>Document</h2><p className="muted">This suggestion has no source document.</p></section>}
        {current?.output.status === 'blocked' ? <BlockedCard key={current.id} proposal={current} onAgain={retry} /> : current ? <ProposalCard key={`${current.id}${current.status}${turn}`} proposal={current} draft={(drafts.current[current.id] ??= {})} names={names} source={source} onSource={setPicked} onDecided={decided} onAgain={retry} agreement={agreement} onHold={offered !== null && current.decision_type === 'reply_issue'} talk={talk} papers={data.events.filter((e) => e.action === 'document_added').length} reasonNeeded={current.status === 'pending' && insights?.reason_needed} limit={insights?.fault_limit?.proposal_id === current.id ? insights.fault_limit : null} />
          : <section className="panel"><Empty heading title="No suggestions yet" mood="thinking"><p>No agent has finished yet. Add a document, such as the claim notes, if there is none.</p></Empty></section>}
      </div>
      {proposals.length > 1 && <details className="panel all"><summary>All {proposals.length} suggestions</summary><p className="muted small">Everything the agents said on this case. Open an older one to read it.</p><Table head={['Agent', 'Suggestion', 'State', '']}>
        {proposals.map((p) => <tr key={p.id}><td>{AGENTS[p.agent]}</td><td className="id">{p.id}</td><td><span className={`tag ${p.status === 'pending' ? 'wait' : p.status === 'rejected' || p.output.status === 'blocked' ? 'bad' : ''}`}>{p.output.status === 'blocked' ? 'Blocked' : p.status === 'not_required' ? 'No decision needed' : words(p.status)}</span></td>
          <td>{p === current ? 'Showing' : <button className="link" onClick={() => show(p.id)}>Show {p.id}</button>}</td></tr>)}</Table></details>}
      <DocumentUpload caseId={c.id} onAdded={reload} waiting={proposals.some((p) => p.status === 'pending' && ['fault_split', 'demand_issue', 'reply_issue'].includes(p.decision_type ?? ''))} />
    </div>

    {tab !== 'decision' && <div key={tab} className="tab-in">
    {tab === 'letters' && talk && <LettersPanel talk={talk} name={name} caseId={c.id} />}
    {tab === 'papers' && <PapersPanel caseId={c.id} over={over} onAdded={reload} onAgain={decided} />}
    {tab === 'accident' && <ReplayPanel caseId={c.id} papers={version} onSource={(s) => { setPicked(s); setTab('decision'); }} />}

    {tab === 'insights' && (insights ? <InsightsView insights={insights} onSource={(p, s) => { show(p); setPicked(s); }} /> : <Status error={noInsights} retry={again} />)}

    {tab === 'money' && <>
      <WhatIfPanel caseId={c.id} version={version} onUse={useShare} onChanged={changed} />
      <Picture id={c.id} version={JSON.stringify([c, proposals.at(-1)?.id])} stopped={c.stage === 'stopped'} />
      <div className="panel"><Facts items={[['Still recoverable', inr(c.recoverable_minor)], ...(c.stage === 'closed' ? [] : [['Expected net', inr(c.expected_net_minor)] as [string, string]]), ['Recovered so far', inr(c.recovered_minor)], ["Other side's fault", c.third_party_fault_pct === null ? 'Not confirmed' : `${c.third_party_fault_pct}%`]]} />{!over && <p className="muted small" style={{ margin: '14px 0 0' }}>Still recoverable is what we can still ask for. Expected net is what should be left after the risk and the cost.</p>}</div>
      <div className="panel"><h2>Demands</h2><p className="muted small">Our letters that ask for money.</p>{c.demands.length ? <Table head={['Demand', 'Status', 'Sent (UTC)', '#Amount']}>{c.demands.map((d) => <tr key={d.id}><td className="id">{d.id}</td><td>{words(d.status)}</td><td className="id">{d.sent_at ? time(d.sent_at) : 'Not sent'}</td><td className="num">{inr(d.amount_minor)}</td></tr>)}</Table> : <Empty title="No demand yet."><p>The Ask agent writes the first letter when the amount is known.</p></Empty>}</div>
      <div className="panel"><h2>Payments</h2><p className="muted small">Money that came in from the other side.</p>{c.payments.length ? <Table head={['Payment', 'Bank reference', 'Match', '#Amount']}>{c.payments.map((p) => <tr key={p.id}><td className="id">{p.id}</td><td className="id">{p.bank_reference}</td><td>{words(p.match_status)}</td><td className="num">{inr(p.amount_minor)}</td></tr>)}</Table> : <Empty title="No payment yet."><p>I will show it here when the other side pays.</p></Empty>}</div></>}

    {tab === 'history' && <><CaseStory c={c} proposals={[...(activity?.earlier ?? []), ...proposals]} events={events} /><SealedHistory /></>}
    </div>}
  </>;
}
