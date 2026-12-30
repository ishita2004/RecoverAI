import { useCallback, useEffect } from 'react';
import { api } from '../api/client';
import type { OtherSide, PaperFile } from '../api/types';
import { DocumentViewer } from '../components/DocumentViewer';
import { Logo } from '../components/Logo';
import { addedText, NewTab, removedText } from '../components/Papers';
import { Status } from '../components/ui';
import '../desk.css';
import { words } from '../format';
import { useLoad } from '../hooks';

/** The other side and their insurer. This is not a file, so it shows what we know and where the papers say it. */
function OtherSideDetails({ caseId, them, policy }: { caseId: string; them: OtherSide; policy?: PaperFile }) {
  const rows = [['Their insurer', them.insurer ?? 'Not given'], ['Their policy number', them.policy_no ?? 'Not given'], ['Other side', them.name ?? 'Not given'], ['Contact', them.contact ?? 'Not given'],
    ['Insured with our company too', them.same_company === null ? 'Not known' : them.same_company ? 'Yes' : 'No']];
  return <section className="panel them-view"><dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
    <div><dt>Their insurance policy</dt><dd>{policy ? <NewTab className="link" caseId={caseId} paper={policy.id}>Open {policy.id}</NewTab> : 'No file yet'}</dd></div></dl>
    <h2>What the papers say</h2>
    {them.lines.length === 0 ? <p className="muted">No paper names them. {them.typed && 'The details were typed in on the New claim page, so please check them.'}</p>
      : <><p className="muted">{them.typed ? 'The details were typed in on the New claim page. ' : ''}These lines name the other side, their insurer or their policy.</p>
        <ul>{them.lines.map((l) => <li key={`${l.document_id} ${l.page} ${l.fact}`}><q>{l.fact}</q><NewTab className="link" caseId={caseId} paper={l.document_id} page={l.page} quote={l.fact}>{words(l.type)} {l.document_id}, page {l.page}</NewTab></li>)}</ul></>}</section>;
}

/** One paper, or the details of the other side, alone in its own browser tab. */
export function PaperTab({ caseId, paper, page, quote }: { caseId: string; paper: string; page: number; quote: string }) {
  const { data, error, reload } = useLoad(useCallback(async () => ({ papers: await api.papers(caseId) }), [caseId]));
  const details = paper === 'other-side', file = data?.papers?.files?.find((f) => f.id === paper), old = data?.papers?.removed?.find((r) => r.id === paper), them = data?.papers?.other_side;
  const name = details ? 'Third-party insurer details' : file || old ? words((file ?? old)!.type) : 'Paper';
  useEffect(() => { const before = document.title; document.title = `${name}, ${details ? caseId : paper}`; return () => { document.title = before; }; }, [name, details, caseId, paper]);
  return <><header className="top"><div className="top-in"><span className="brand"><Logo />RecoverAI</span></div></header>
    <main className="paper-tab"><h1>{name}</h1><p className="muted">Case {caseId}{file && `, ${addedText(file)}`}</p>
      {old && <p className="notice">This paper is not on the case any more. {removedText(old)}</p>}
      {!details ? <DocumentViewer source={{ document_id: paper, page, fact: quote }} />
        : !data ? <Status error={error} retry={reload} /> : them ? <OtherSideDetails caseId={caseId} them={them} policy={data.papers?.files?.find((f) => f.type === 'third_party_policy')} /> : <section className="panel"><p className="muted">Nothing is known about the other side yet.</p></section>}</main></>;
}
