import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import type { Evidence } from '../api/types';
import { useLoad } from '../hooks';
import { Status } from './ui';

/** Opens the original file and marks the quoted fact. Document text is only ever shown as text, never run as HTML. */
export function DocumentViewer({ source }: { source: Evidence }) {
  const load = useCallback(async () => {
    const blob = await api.documentContent(source.document_id);
    return { blob, text: blob.type.startsWith('text/plain') ? await blob.text() : null };
  }, [source.document_id]);
  const { data, error, reload } = useLoad(load);
  const [page, setPage] = useState(source.page);
  useEffect(() => setPage(source.page), [source.document_id, source.page, source.fact]);

  // Only PDFs and images are shown in the page. Any other type is offered as a download.
  const safe = data && (data.blob.type === 'application/pdf' || /^image\/(png|jpeg|webp|gif)$/.test(data.blob.type));
  const url = useMemo(() => (data && data.text === null ? URL.createObjectURL(data.blob) : null), [data]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  let body;
  if (!data) body = <Status error={error} retry={reload} />;
  else if (data.text !== null) {
    const pages = data.text.split('\f');
    const text = pages[page - 1] ?? '';
    const at = text.toLowerCase().indexOf(source.fact.toLowerCase());
    const whole = !source.fact; // Opened from the list of papers, so there is no quote to mark.
    const marked = !whole && page === source.page && at >= 0;
    body = <>
      <div className="page">{marked ? <>{text.slice(0, at)}<mark>{text.slice(at, at + source.fact.length)}</mark>{text.slice(at + source.fact.length)}</> : text}</div>
      {page === source.page && !marked && !whole && <p className="notice" style={{ marginTop: 12 }}>These exact words are not on this page. The agent may have shortened them, so please read the original.</p>}
      {pages.length > 1 && <div className="pager"><button className="btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous page</button>
        <span>Page {page} of {pages.length}</span><button className="btn" disabled={page >= pages.length} onClick={() => setPage(page + 1)}>Next page</button></div>}
    </>;
  } else if (safe) body = data.blob.type === 'application/pdf'
    ? <iframe className="file" title={`Document ${source.document_id}`} src={`${url}#page=${source.page}`} />
    : <img src={url!} alt={`Document ${source.document_id}`} style={{ maxWidth: '100%' }} />;
  else body = <a className="btn" href={url!} download={source.document_id}>Download the file</a>;

  return <section className="panel"><h2>Document <span className="id muted">{source.document_id}, page {page}</span></h2>{body}</section>;
}
