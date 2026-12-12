import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { connectSocket } from '../socket';
import { formatSeen } from '../time';

const SEVERITIES = ['low', 'medium', 'high', 'critical'];
const STATUSES = ['open', 'acknowledged', 'resolved'];

function severityClass(sev) {
  return `badge sev-${SEVERITIES.includes(sev) ? sev : 'low'}`;
}

export default function Alerts() {
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({ open: 0, acknowledged: 0, resolved: 0 });
  const [status, setStatus] = useState('open');
  const [severity, setSeverity] = useState('');
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(() => {
    const params = new URLSearchParams({ limit: '100' });
    if (status) params.set('status', status);
    if (severity) params.set('severity', severity);
    api(`/api/alerts?${params}`)
      .then((res) => {
        setItems(res.items);
        setCounts(res.counts);
      })
      .catch((err) => setError(err.message));
  }, [status, severity]);

  useEffect(() => {
    load();
    const socket = connectSocket();
    const onAlert = () => load();
    socket.on('alert:new', onAlert);
    socket.on('alert:updated', onAlert);
    return () => {
      socket.off('alert:new', onAlert);
      socket.off('alert:updated', onAlert);
    };
  }, [load]);

  async function transition(id, next) {
    setBusyId(id);
    setError(null);
    try {
      await api(`/api/alerts/${id}`, { method: 'PATCH', body: { status: next } });
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  const total = counts.open + counts.acknowledged + counts.resolved;

  return (
    <>
      <h1>
        <span className="live-dot" title="live updates connected" /> Alerts
      </h1>
      {error && <div className="error-box">{error}</div>}
      <div className="toolbar">
        {[...STATUSES, ''].map((s) => (
          <button
            key={s || 'all'}
            className={`btn btn-small${status === s ? '' : ' btn-ghost'}`}
            onClick={() => setStatus(s)}
          >
            {s ? `${s[0].toUpperCase()}${s.slice(1)}` : 'All'} ({s ? counts[s] : total})
          </button>
        ))}
        <select className="input" value={severity} onChange={(e) => setSeverity(e.target.value)}>
          <option value="">All severities</option>
          {SEVERITIES.map((s) => (
            <option key={s} value={s}>
              {s[0].toUpperCase() + s.slice(1)}
            </option>
          ))}
        </select>
      </div>
      <div className="panel">
        <table>
          <thead>
            <tr>
              <th>Severity</th>
              <th>Rule</th>
              <th>Device</th>
              <th>Message</th>
              <th>Hits</th>
              <th>Last seen</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((a) => (
              <tr key={a.id}>
                <td>
                  <span className={severityClass(a.severity)}>{a.severity}</span>
                </td>
                <td>
                  <strong>{a.ruleName}</strong>
                  <div className="muted mono">{a.type}</div>
                </td>
                <td className="muted">{a.deviceName || '—'}</td>
                <td className="muted">{a.message}</td>
                <td className="mono">{a.count}</td>
                <td className="muted" title={new Date(a.lastSeenAt).toLocaleString()}>
                  {formatSeen(a.lastSeenAt)}
                </td>
                <td>
                  <span className={`badge status-${a.status}`}>{a.status}</span>
                </td>
                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                  {a.status === 'open' && (
                    <button
                      className="btn btn-small"
                      disabled={busyId === a.id}
                      onClick={() => transition(a.id, 'acknowledged')}
                    >
                      Acknowledge
                    </button>
                  )}
                  {a.status !== 'resolved' && (
                    <button
                      className="btn btn-small btn-ghost"
                      disabled={busyId === a.id}
                      onClick={() => transition(a.id, 'resolved')}
                    >
                      Resolve
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td colSpan={8} className="muted">
                  No alerts match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
