import { useEffect, useState } from 'react';
import { api } from '../api';

const ACTIONS = [
  '',
  'user.registered',
  'user.created',
  'user.role_changed',
  'user.disabled',
  'org.renamed',
  'enrollment.created',
  'enrollment.cancelled',
  'device.enrolled',
  'device.approved',
  'device.rejected',
  'device.suspended',
  'device.resumed',
  'device.revoked',
  'rule.created',
  'rule.updated',
  'rule.deleted',
  'alert.acknowledged',
  'alert.resolved',
  'alert.investigated',
];

export default function Audit() {
  const [items, setItems] = useState([]);
  const [action, setAction] = useState('');
  const [error, setError] = useState(null);

  useEffect(() => {
    const query = action ? `?action=${encodeURIComponent(action)}&limit=100` : '?limit=100';
    api(`/api/audit-logs${query}`)
      .then((res) => setItems(res.items))
      .catch((err) => setError(err.message));
  }, [action]);

  return (
    <>
      <h1>Audit log</h1>
      {error && <div className="error-box">{error}</div>}
      <div className="toolbar">
        <select className="input" value={action} onChange={(e) => setAction(e.target.value)}>
          {ACTIONS.map((a) => (
            <option key={a} value={a}>
              {a || 'All actions'}
            </option>
          ))}
        </select>
        <span className="muted">{items.length} entries</span>
      </div>
      <div className="panel">
        <table>
          <thead>
            <tr>
              <th>Time</th>
              <th>Action</th>
              <th>Actor</th>
              <th>Target</th>
              <th>IP</th>
            </tr>
          </thead>
          <tbody>
            {items.map((e) => (
              <tr key={e.id}>
                <td className="muted">{new Date(e.createdAt).toLocaleString()}</td>
                <td className="mono">{e.action}</td>
                <td>
                  {e.actorName || '—'} <span className="muted">({e.actorType})</span>
                </td>
                <td className="muted">
                  {e.targetName || e.targetType || '—'}
                </td>
                <td className="mono muted">{e.ip || '—'}</td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td colSpan={5} className="muted">
                  No entries.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
