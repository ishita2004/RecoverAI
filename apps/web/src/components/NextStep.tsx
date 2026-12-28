import { useCallback } from 'react';
import { api, otherSideUrl } from '../api/client';
import { initials } from '../format';
import { useLoad } from '../hooks';

/** What the case waits for, and who must act. `version` changes whenever the case changes. */
export function NextStep({ caseId, version, steps = [], onGo }: { caseId: string; version: string; steps?: string[]; onGo: (proposalId: string) => void }) {
  const { data: n } = useLoad(useCallback(() => api.nextStep(caseId), [caseId, version]));
  if (!n?.step) return null;
  const { kind, title, text, who, you, proposal_id: proposal, they_wrote: wrote } = n.step;
  const others = kind === 'decide' && !you;
  return <section className={`whats-next ${kind === 'other_side' || others ? 'calm' : ''}`} aria-label="What happens next">
    <div role="status"><p className="whats-next-label">{you ? 'Your turn' : others ? 'Someone else must decide' : 'What happens next'}</p><h2>{title}</h2>{wrote && <blockquote>“{wrote.length > 220 ? `${wrote.slice(0, 220)}…` : wrote}”</blockquote>}<p className="whats-next-text">{text}</p>{you && kind === 'decide' && steps.length > 0 && <ol aria-label="What to do">{steps.map((s) => <li key={s}>{s}</li>)}</ol>}</div>
    <div className="whats-next-do">
      {others && (who.length ? <ul>{who.map((u) => <li key={u.name}><span className="face" aria-hidden="true">{initials(u.name)}</span><span><b>{u.name}</b>{u.role}</span></li>)}</ul> : <p>Nobody has this right yet.</p>)}
      {proposal && <button className={`btn ${others ? '' : 'main'}`} onClick={() => onGo(proposal)}>{others ? 'Look at it' : 'Take me there'}</button>}
      {kind === 'other_side' && otherSideUrl && <a className="btn" href={`${otherSideUrl}#${caseId}`} target="_blank" rel="noreferrer">Play the other side</a>}
    </div>
  </section>;
}
