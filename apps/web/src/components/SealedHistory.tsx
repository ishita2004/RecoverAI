import { useState } from 'react';
import { api } from '../api/client';
import { words } from '../format';
import { useLoad } from '../hooks';
import '../wow.css';
import { Icon } from './icons';

/** Every record of the history has a seal. The API compares them again each time. */
export function SealedHistory() {
  const { data, error, reload } = useLoad(api.checkHistory);
  const [checked, setChecked] = useState(false);
  if (!data && !error) return null; // Still loading, or an API without this check.
  return <section className={`panel sealed ${data && !data.ok ? 'broken' : ''}`} aria-label="Sealed history"><span className="guard-icon"><Icon name={data?.ok ? 'lock' : 'warn'} size={24} /></span>
    <div role="status">{error || !data ? <><b>The history could not be checked</b><p>{error}</p></>
      : data.ok ? <><b>Nobody changed the history</b><p className="muted">{checked && 'Checked again just now. '}All {data.records} records of all cases fit their seals. Newest seal: <span className="id">{data.last_seal.slice(0, 10)}</span></p></>
        : <><b>The history was changed</b><p>{data.wrong ? <>The first wrong record is <span className="id">{data.wrong.id}</span> in case {data.wrong.case_id}: {words(data.wrong.action)}.</> : 'Records at the end are missing.'}</p></>}</div>
    <button className="btn" onClick={() => { setChecked(true); reload(); }}>Check again</button></section>;
}
