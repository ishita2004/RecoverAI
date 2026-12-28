import { useCallback } from 'react';
import { api } from '../api/client';
import type { Evidence } from '../api/types';
import { useLoad } from '../hooks';

/** Beside our first letter: what the other side may say against it. It only informs. A person can always decide without it. */
export function BeforeSend({ proposalId, papers, onSource }: { proposalId: string; papers: number; onSource: (e: Evidence) => void }) {
  const { data, error, reload } = useLoad(useCallback(async () => ({ papers, found: await api.beforeSend(proposalId) }), [proposalId, papers]));
  if (data && !data.found) return null; // This API does not have it.
  const found = data?.papers === papers ? data.found : null; // After a new paper the old answer is out of date.
  return <section className="before-send" aria-label="Before you send" aria-busy={!found && !error}>
    <h3>Before you send</h3>
    {error ? <><p role="status">{error}</p><button className="btn" onClick={reload}>Ask again</button></>
      : !found ? <p role="status">Looking for what the other side may say against us.</p>
      : <><dl>
        <div><dt>What they may say</dt><dd>{found.say ? `“${found.say}”` : 'The check found nothing strong against us.'}
          {found.source && <button className="link" onClick={() => onSource(found.source!)}>See it in {found.source.document_id}, page {found.source.page}</button>}</dd></div>
        <div><dt>Our weak point</dt><dd>{found.weak_point}</dd></div>
        <div><dt>What would help</dt><dd>{found.help}</dd></div></dl>
        <p className="muted small">Only our team sees this. {/prepared/i.test(found.model) ? 'Prepared in advance for this sample case.' : `The AI model ${found.model} read the papers, so it can be wrong.`}</p></>}
  </section>;
}
