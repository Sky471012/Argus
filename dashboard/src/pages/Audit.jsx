import { useEffect, useState } from 'react';
import { api } from '../api';
import { Pagination, SearchBox, useListPage } from '../components/ListTools';
import { IconList } from '../components/landing/icons';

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
  const [query, setQuery] = useState('');
  const [error, setError] = useState(null);

  useEffect(() => {
    const query = action ? `?action=${encodeURIComponent(action)}&limit=100` : '?limit=100';
    api(`/api/audit-logs${query}`)
      .then((res) => setItems(res.items))
      .catch((err) => setError(err.message));
  }, [action]);

  const { filtered, pageItems, page, totalPages, setPage, rangeLabel } = useListPage(
    items,
    query,
    (e) =>
      `${e.action} ${e.actorName || ''} ${e.actorType || ''} ${e.targetName || ''} ${e.targetType || ''} ${e.ip || ''} ${new Date(e.createdAt).toLocaleString()}`
  );

  return (
    <>
      <h1>
        <IconList width={20} height={20} className="page-title-icon" /> Audit log
      </h1>
      {error && <div className="error-box">{error}</div>}
      <div className="toolbar">
        <select className="input" value={action} onChange={(e) => setAction(e.target.value)}>
          {ACTIONS.map((a) => (
            <option key={a} value={a}>
              {a || 'All actions'}
            </option>
          ))}
        </select>
        <SearchBox value={query} onChange={setQuery} placeholder="Search action, actor, target, IP…" />
        <span className="muted">
          {filtered.length} of {items.length} entries
        </span>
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
            {pageItems.map((e) => (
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
            {pageItems.length === 0 && (
              <tr>
                <td colSpan={5} className="muted">
                  {query ? 'No entries match.' : 'No entries.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {items.length > 0 && (
        <Pagination page={page} totalPages={totalPages} setPage={setPage} rangeLabel={rangeLabel} />
      )}
    </>
  );
}
