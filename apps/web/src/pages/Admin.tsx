import { users } from '../api/mockData';
import { Table } from '../components/ui';

// No admin API exists in contract 1.0. These pages show sample data until the team agrees one.
const Sample = () => <p className="notice">Sample data. There is no API for this page yet, so nothing here is live.</p>;
const rows = (r: string[][]) => r.map((c) => <tr key={c.join()}>{c.map((x, i) => <td key={i}>{x}</td>)}</tr>);

const People = () => <><h1>People and access</h1><Sample />
  <div className="panel" style={{ padding: '4px 8px' }}><Table head={['Name', 'Email', 'Role', 'Settlement limit']}>{rows(users.map((u) => [u.name, u.email, u.role, 'Not decided']))}</Table></div>
  <div className="panel"><h2>Who approves what</h2><Table head={['Decision', 'Approver']}>{rows([['Unclear eligibility', 'Legal'], ['Fault split, write-off, demand, reply', 'Specialist'], ['Settlement', 'Anyone whose limit covers the amount'], ['Legal action', 'Legal and manager, both'], ['Payment mismatch', 'Finance']])}</Table></div></>;

const Activity = () => <><h1>Activity log</h1><Sample />
  <div className="panel" style={{ padding: '4px 8px' }}><Table head={['Time (UTC)', 'Case', 'Who', 'What happened']}>{rows([['2026-12-23 06:10', 'C-1031', 'Connectors', 'Refused: the reply had no valid approval'], ['2026-12-23 05:42', 'C-1042', 'Prove agent', 'Suggested a fault split'], ['2026-12-23 05:36', 'C-1042', 'Asha Menon', 'Imported claim CL-1042']])}</Table></div></>;

const Settings = () => <><h1>Settings</h1><Sample />
  <div className="panel" style={{ padding: '4px 8px' }}><Table head={['Setting', 'Value', 'State']}>{rows([['Jurisdiction', 'DEMO', 'Testing only'], ['Legal time limit', '1,095 days from loss', 'Testing only'], ['Approval expires after', '7 days', 'Testing only'], ['Authority limits', '', 'Open'], ['Login provider', 'Mock login', 'Open'], ['Data retention', '', 'Open']])}</Table></div></>;

const Health = () => <><h1>System health</h1><Sample />
  <div className="panel" style={{ padding: '4px 8px' }}><Table head={['Service', 'State', 'Note']}>{rows([['API', 'Running', ''], ['Worker', 'Running', ''], ['Connectors', 'Running', '1 action refused today'], ['Document storage', 'Slow', 'Files may take longer to open']])}</Table></div></>;

export const ADMIN = { people: People, activity: Activity, settings: Settings, health: Health };
