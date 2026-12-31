import { Fragment, useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { connectSocket } from '../socket';
import { formatSeen } from '../time';
import { Pagination, SearchBox, useListPage } from '../components/ListTools';
import { IconBell } from '../components/landing/icons';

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
  const [query, setQuery] = useState('');
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [expandedId, setExpandedId] = useState(null);
  const [investigatingId, setInvestigatingId] = useState(null);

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

  async function investigate(id) {
    setInvestigatingId(id);
    setError(null);
    try {
      const res = await api(`/api/alerts/${id}/investigate`, { method: 'POST' });
      setItems((prev) => prev.map((a) => (a.id === id ? res.alert : a)));
    } catch (err) {
      setError(err.message);
    } finally {
      setInvestigatingId(null);
    }
  }

  const total = counts.open + counts.acknowledged + counts.resolved;
  const { filtered, pageItems, page, totalPages, setPage, rangeLabel } = useListPage(
    items,
    query,
    (a) =>
      `${a.severity} ${a.ruleName} ${a.type} ${a.deviceName || ''} ${a.message} ${a.status}`
  );

  return (
    <>
      <h1>
        <span className="live-dot" title="live updates connected" /> <IconBell width={20} height={20} className="page-title-icon" /> Alerts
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
        <SearchBox value={query} onChange={setQuery} placeholder="Search rule, device, message…" />
        <span className="muted">
          {filtered.length} of {items.length}
        </span>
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
            {pageItems.map((a) => (
              <Fragment key={a.id}>
                <tr
                  className="clickable"
                  onClick={() => setExpandedId((prev) => (prev === a.id ? null : a.id))}
                >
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
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }} onClick={(e) => e.stopPropagation()}>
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
                {expandedId === a.id && (
                  <tr className="detail-row">
                    <td colSpan={8}>
                      <div className="detail-grid">
                        <div>
                          <div className="detail-label">Evidence</div>
                          <pre className="detail-pre">{JSON.stringify(a.evidence, null, 2)}</pre>
                        </div>
                        <div>
                          <div className="detail-label">
                            AI investigation
                            {a.aiAnalyzedAt && (
                              <span className="muted"> — {a.aiModel}, {new Date(a.aiAnalyzedAt).toLocaleString()}</span>
                            )}
                          </div>
                          {a.aiSummary ? (
                            <div className="ai-summary">{a.aiSummary}</div>
                          ) : (
                            <div className="muted">Not analyzed yet.</div>
                          )}
                          <button
                            className="btn btn-small"
                            style={{ marginTop: 8 }}
                            disabled={investigatingId === a.id}
                            onClick={() => investigate(a.id)}
                          >
                            {investigatingId === a.id
                              ? 'Analyzing…'
                              : a.aiSummary
                                ? 'Re-analyze'
                                : 'Investigate'}
                          </button>
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
            {pageItems.length === 0 && (
              <tr>
                <td colSpan={8} className="muted">
                  No alerts match.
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
