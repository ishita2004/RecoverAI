import { useState, type ReactNode } from 'react';
import { api, pageUrl } from '../api/client';
import { users } from '../api/mockData';
import type { AdminOverview, AdminPerson, CaseEvent, Stage, User } from '../api/types';
import { Confirm } from '../components/Confirm';
import { SealedHistory } from '../components/SealedHistory';
import { Status, Table } from '../components/ui';
import { AGENTS, DECISIONS, initials, stepName, time, words } from '../format';
import { useLoad } from '../hooks';
import { mayOpen, useMay, WORK } from '../roles';

// No admin API exists in contract 1.0. The local API has a proposed one. Without it, these pages show marked sample data.
const SAMPLE: AdminOverview = {
  users, approvers: [{ decision_type: 'eligibility_unclear', roles: ['legal'] }, { decision_type: 'fault_split', roles: ['specialist'] }, { decision_type: 'payment_mismatch', roles: ['finance'] }],
  events: ([['E-3', 'C-1031', 'connectors', 'action_refused', 'The reply had no valid approval'], ['E-2', 'C-1042', 'agent:liability', 'proposal_saved', ''], ['E-1', 'C-1042', 'U-1', 'claim_imported', '']] as const)
    .map(([id, case_id, actor, action, reason], i): CaseEvent => ({ id, case_id, actor, action, details: reason ? { reason } : {}, created_at: `2026-12-23T0${6 - i}:10:00Z` })),
  settings: [{ name: 'Time limit in DEMO', value: '1,095 days from the loss' }, { name: 'An approval expires after', value: '7 days' }],
  services: [{ name: 'API', ok: true, note: '' }, { name: 'Workflow', ok: true, note: '' }, { name: 'AI model', ok: false, note: 'It does not answer.' }],
};

function Page({ title, about, children }: { title: string; about: string; children: (d: AdminOverview, reload: () => void) => ReactNode }) {
  const { data, error, reload } = useLoad(load);
  return <><h1>{title}</h1><p className="muted">{about}</p>
    {!data ? <Status error={error} retry={reload} /> : <>{data === SAMPLE && <p className="notice">Sample data. There is no API for this page yet, so nothing here is live.</p>}{children(data, reload)}</>}</>;
}
const load = async () => (await api.admin()) ?? SAMPLE;

const who = (actor: string, people: User[]) => {
  const agent = actor.replace(/^agent:/, '');
  return people.find((u) => u.id === actor)?.name ?? (Object.hasOwn(AGENTS, agent) ? `${AGENTS[agent as keyof typeof AGENTS]} agent` : actor === 'worker' ? 'System' : words(actor));
};
const detail = ({ details: d }: CaseEvent) => [d.reason, d.stage && `Step: ${stepName(d.stage as Stage)}`, d.decision && words(String(d.decision)), d.type && words(String(d.type)), d.claim_id].filter((x) => typeof x === 'string' && x).join('. ');

/** Takes the access away or gives it back. It needs the key from the .env file. Nobody is deleted, so the history keeps every name. */
function Access({ u, ready, onDone }: { u: AdminPerson; ready: boolean; onDone: (text: string) => void }) {
  const [open, setOpen] = useState(false), [key, setKey] = useState(''), [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const back = !!u.removed;
  const stop = () => { setOpen(false); setKey(''); setReason(''); setError(null); };
  async function yes() {
    if (!key.trim()) return setError('Type the key first.');
    setBusy(true);
    setError(null);
    try { await api.changeAccess(u.id, { action: back ? 'back' : 'removed', key, reason }); stop(); onDone(back ? `${u.name} can sign in again.` : `${u.name} was removed and cannot sign in any more.`); } catch (e) { setError((e as Error).message); setKey(''); }
    setBusy(false);
  }
  return <><button className="access" aria-label={`${back ? 'Bring back' : 'Remove'} ${u.name}`} onClick={() => setOpen(true)}>{back ? 'Bring back' : 'Remove'}</button>
    {open && <Confirm title={back ? `Bring ${u.name} back?` : `Remove ${u.name}?`} yes={back ? 'Bring back' : 'Remove'} danger={!back} busy={busy} error={error} onYes={yes} onNo={stop}>
      {back ? <p>{u.name} can sign in again, with the same role.</p> : <><p>{u.name} loses access at once. The name stays in the history, and you can bring this person back.</p>
        {(u.only_one || !!u.open_cases) && <div className="conflict"><strong>Before you do this</strong><ul>{u.only_one && <li>Nobody else is {u.role}. Decisions for {u.role} will wait until you bring this person back.</li>}{!!u.open_cases && <li>{u.open_cases} open {u.open_cases === 1 ? 'case belongs' : 'cases belong'} to {u.name}.</li>}</ul></div>}</>}
      {!ready && <p className="notice">No key is set yet. Add REMOVE_PERSON_KEY to the .env file and start the app again.</p>}
      <label htmlFor="access-key">Key</label><input id="access-key" className="field" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /><p className="muted small">REMOVE_PERSON_KEY in the .env file.</p>
      {!back && <><label htmlFor="access-reason">Reason (not needed)</label><input id="access-reason" className="field" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></>}</Confirm>}</>;
}

function PeopleList({ d, reload }: { d: AdminOverview; reload: () => void }) {
  const { me } = useMay();
  const [done, setDone] = useState<string | null>(null);
  const may = d.can_remove !== undefined && me?.role === 'admin';
  return <>{done && <div className="ok" role="status">{done}</div>}<ul className="people grid">{d.users.map((u) => <li key={u.id} className={u.removed ? 'gone' : undefined}><span className="face" aria-hidden="true">{initials(u.name)}</span><span><b>{u.name}</b><span>{words(u.role)}</span><span className="id">{u.email}</span>{u.removed && <span className="gone-note">Removed by {u.removed.by} on {time(u.removed.at)}{u.removed.reason && `: ${u.removed.reason}`}</span>}</span>{may && u.id !== me?.id && <Access u={u} ready={!!d.can_remove} onDone={(t) => { setDone(t); reload(); }} />}</li>)}</ul></>;
}

const People = () => <Page title="People and access" about="Who works here, and who may decide what.">{(d, reload) => <>
  <PeopleList d={d} reload={reload} />
  <div className="panel"><h2>What each role sees</h2><Table head={['Role', 'Pages', 'What they do']}>{Object.entries(WORK).map(([role, w]) => <tr key={role}><td><b>{words(role)}</b></td><td>{w.pages.map(([, name]) => name).join(', ')}</td><td>{w.does}</td></tr>)}</Table></div>
  <div className="panel"><h2>Who approves what</h2><Table head={['Decision', 'Approver']}>{d.approvers.map((a) => <tr key={a.decision_type}><td>{DECISIONS[a.decision_type]}</td><td>{a.roles.map((r) => words(r)).join(' and ')}</td></tr>)}
    <tr><td>{DECISIONS.settlement}</td><td>Compliance signs, then a manager approves. The limit is on the Settings page.</td></tr></Table></div></>}</Page>;

/** The admin sees that something happened on a case, but does not open the case. */
function CaseLink({ id }: { id: string }) {
  const { me } = useMay();
  return me && !mayOpen(me.role, 'cases') ? <span className="id">{id}</span> : <a className="link id" href={`#/cases/${id}`}>{id}</a>;
}

const Activity = () => <Page title="Activity log" about="The newest entries of all cases. Times are UTC.">{(d) => <><SealedHistory />
  <div className="panel"><Table head={['Time', 'Case', 'Who', 'What happened', 'Details']}>{d.events.map((e) => <tr key={e.id}><td className="id">{time(e.created_at)}</td><td><CaseLink id={e.case_id} /></td><td>{who(e.actor, d.users)}</td><td>{words(e.action)}</td><td className="muted">{detail(e)}</td></tr>)}</Table></div></>}</Page>;

const Settings = () => <Page title="Settings" about="The values the rules use now. They are testing values, and they are changed in the code, not here.">{(d) =>
  <div className="panel"><Table head={['Setting', 'Value']}>{d.settings.map((s) => <tr key={s.name}><td>{s.name}</td><td><b>{s.value}</b></td></tr>)}</Table></div>}</Page>;

const Health = () => <Page title="System health" about="Checked when you opened this page.">{(d) =>
  <><ul className="services">{d.services.map((s) => <li key={s.name} className={s.ok ? 'good' : 'bad'}><span className={`tag ${s.ok ? 'good' : 'bad'}`}>{s.state ?? (s.ok ? 'Running' : 'Not answering')}</span><b>{s.name}</b><p>{s.note}</p></li>)}</ul>
    {!!d.tools?.length && <section className="panel tools"><h2>Tools</h2><p className="muted">Each one opens in a new tab.</p><ul>{d.tools.map((t) => <li key={t.name}><a className="link" href={pageUrl(t.url)} target="_blank" rel="noreferrer">{t.name}</a><span>{t.about}</span></li>)}</ul></section>}</>}</Page>;

export const ADMIN = { people: People, activity: Activity, settings: Settings, health: Health };
