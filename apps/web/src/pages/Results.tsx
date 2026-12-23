import { api, usingMock } from '../api/client';
import { Facts, Status } from '../components/ui';
import { inr, words } from '../format';
import { useLoad } from '../hooks';

const show = (key: string, v: unknown) => (v === null ? 'None yet' : key.endsWith('_minor') && typeof v === 'number' ? inr(v) : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** The fields are still open (Q-O2), so this page shows whatever the API returns. */
export function Results() {
  const { data, error, reload } = useLoad(api.metrics);
  if (!data) return <Status error={error} retry={reload} />;
  return <><h1>Results</h1>{usingMock && <p className="notice">Sample figures. The team has not agreed the fields for this page yet.</p>}
    <div className="panel"><Facts items={Object.entries(data).map(([k, v]) => [words(k.replace(/_minor$/, '')), show(k, v)])} /></div></>;
}
