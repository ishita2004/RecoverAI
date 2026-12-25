import { useState } from 'react';
import { api } from '../api/client';
import type { FinderPage, FoundGroup, OldClaim } from '../api/types';
import '../wow.css';
import { Icon } from '../components/icons';
import { Status, Table } from '../components/ui';
import { inr } from '../format';
import { go, useLoad } from '../hooks';

const AT_ONCE = 10;
const GROUPS: Record<FoundGroup, string> = { missed: 'Nobody asked for the money', too_late: 'Too late now', asked: 'Money was already asked for', own_fault: 'Our customer was at fault', nobody: 'Nobody to ask' };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let kept: { found: OldClaim[]; sum: FinderPage['so_far'] } | null = null; // The last search stays when the person opens a case and comes back.
export const forgetSearch = () => { kept = null; };

/** In a box, so an API without this page (null) is not mistaken for a page that is still loading. */
const load = async () => ({ answer: await api.finder() });

export function Finder() {
  const { data: box, error, reload } = useLoad(load);
  const [found, setFound] = useState<OldClaim[]>(kept?.found ?? []);
  const [sum, setSum] = useState<FinderPage['so_far'] | null>(kept?.sum ?? null);
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  if (error || !box) return <Status error={error} retry={reload} />;
  const data = box.answer;
  if (data === null) return <section className="hero"><p className="big">Missed money<span>This page needs the API on this computer.</span></p></section>;
  const { total, opened } = data;

  const search = async () => {
    setBusy(true); setProblem(null); setFound([]); setSum(null);
    let all: OldClaim[] = [];
    try {
      while (all.length < total) { // Each request really reads the next claims. The short wait only lets people follow it.
        const page = await api.finderClaims(all.length, AT_ONCE);
        if (!page.items.length) break;
        all = [...all, ...page.items];
        setFound(all); setSum(page.so_far); kept = { found: all, sum: page.so_far };
        await wait(70);
      }
    } catch (e) { setProblem((e as Error).message); } finally { setBusy(false); }
  };
  const open = async (claim: string) => {
    setOpening(claim); setProblem(null);
    try { go(`cases/${(await api.openOldClaim(claim)).id}`); } catch (e) { setProblem((e as Error).message); setOpening(null); }
  };
  const done = !busy && found.length > 0;
  const missed = found.filter((c) => c.group === 'missed').sort((a, b) => b.up_to_minor! - a.up_to_minor!);
  const soon = missed.filter((c) => c.days_left !== null && c.days_left <= 90).length;

  return <>
    <section className="hero hunt">
      <div className="hunt-what"><p className="next-top">Old closed claims</p>
        <p className="hunt-sum" role="status">{sum ? <><b>{inr(sum.missed_minor)}</b> on {sum.missed} {sum.missed === 1 ? 'claim' : 'claims'}, and nobody asked for it</> : <><b>Did we miss any money?</b> Search {total} claims that were paid and closed.</>}</p>
        <div className="btns"><button className="btn main" disabled={busy} onClick={search}><Icon name="search" size={18} />{busy ? `Reading claim ${found.length} of ${total}` : done ? 'Search again' : 'Find missed money'}</button></div></div>
      <div className="dots" aria-hidden="true">{Array.from({ length: total }, (_, i) => <i key={i} className={found[i]?.group} />)}</div>
    </section>
    {problem && <div className="error" role="alert">{problem}</div>}
    {found.length > 0 && <ul className="dot-key">{(Object.keys(GROUPS) as FoundGroup[]).map((g) => <li key={g} className={g}><b>{found.filter((c) => c.group === g).length}</b> {GROUPS[g]}</li>)}</ul>}
    {done && <>
      <div className="head"><div><h1>Worth a second look</h1><p className="muted">{soon > 0 && `${soon} of them reach the time limit within 90 days. `}{!!sum?.too_late && `${inr(sum.too_late_minor)} on ${sum.too_late} more claims is already too late.`}</p></div></div>
      <div className="panel old-claims"><Table head={['Claim', 'What the notes say', 'Time left', '#Up to', '']}>
        {missed.map((c) => <tr key={c.claim_id}><td><b>{c.party}</b><span className="id line-id">{c.claim_id}</span></td>
          <td className="said">“{c.quote}”<span className="muted small">{c.police_report ? 'With a police report' : 'Only our own notes'}</span></td>
          <td className="nowrap">{c.days_left === null ? 'Not known' : <span className={c.days_left <= 90 ? 'soon' : undefined}>{c.days_left} days</span>}</td><td className="num strong">{inr(c.up_to_minor)}</td>
          <td className="num">{opened[c.claim_id] ? <a href={`#/cases/${opened[c.claim_id]}`}>Case {opened[c.claim_id]}</a> : <button className="btn" disabled={opening !== null} aria-label={`Open a case for ${c.claim_id}`} onClick={() => open(c.claim_id)}>{opening === c.claim_id ? 'Opening' : 'Open a case'}</button>}</td></tr>)}
      </Table></div></>}
    <p className="muted small">The claims are invented. Fixed checks read the notes, not the AI, so a person must look at each one. “Up to” is before anybody agreed who was at fault. The time limit is a testing value.</p></>;
}
