import { useState } from 'react';
import { api } from '../api/client';
import type { Proposal } from '../api/types';
import { AGENTS } from '../format';
import { useMay } from '../roles';

/** True if the case waits because this newest suggestion was blocked, or a person said no to it. */
export const canTryAgain = (p: Proposal) => p.output.status === 'blocked'
  || (p.status === 'rejected' && (p.decision_type === 'fault_split' || p.decision_type === 'demand_issue' || p.decision_type === 'reply_issue'));

export function TryAgain({ proposal: p, onStarted }: { proposal: Proposal; onStarted: (message: string) => void }) {
  const { may } = useMay();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = AGENTS[p.agent], blocked = p.output.status === 'blocked', letter = p.agent === 'negotiation';

  async function start(how: 'agent' | 'plain') {
    setBusy(true);
    setError(null);
    try {
      await api.tryAgain(p.case_id, p.id, how);
      onStarted(how === 'plain' ? 'The plain letter is being made. It appears below in a moment.' : `The ${name} agent tries again.`);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  if (!may('try_again')) return null;
  return <div className="try-again">
    <h3>What you can do now</h3>
    <p>{p.agent === 'payment' ? 'The agent looks at the same payment once more.' : blocked ? 'The agent is told why its answer was not used, so it can correct it.' : 'The agent is told what you wrote when you rejected it.'}
      {letter && ' Or take a plain letter: it lists the facts you approved, without AI. You can edit it before you approve it.'}</p>
    {error && <div className="error" role="alert">{error}</div>}
    <div className="btns"><button className="btn main" disabled={busy} onClick={() => start('agent')}>Try again</button>
      {letter && <button className="btn" disabled={busy} onClick={() => start('plain')}>Make a plain letter without AI</button>}</div>
  </div>;
}
