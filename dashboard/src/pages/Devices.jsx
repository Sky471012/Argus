import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { connectSocket } from '../socket';
import { formatSeen } from '../time';
import StatusBadge from '../components/StatusBadge';
import { Pagination, SearchBox, useListPage } from '../components/ListTools';
import { IconMonitor } from '../components/landing/icons';

export default function Devices() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [devices, setDevices] = useState([]);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');
  const isAdmin = user.role === 'admin';

  const load = useCallback(() => {
    api('/api/devices')
      .then((res) => setDevices(res.devices))
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    load();
    const socket = connectSocket();

    const onChanged = ({ device }) => {
      setDevices((prev) => {
        const idx = prev.findIndex((d) => d.id === device.id);
        if (idx === -1) return [device, ...prev];
        const next = [...prev];
        next[idx] = device;
        return next;
      });
    };
    const onSeen = ({ deviceId, lastSeenAt }) => {
      setDevices((prev) =>
        prev.map((d) => (d.id === deviceId ? { ...d, lastSeenAt } : d))
      );
    };

    socket.on('device:changed', onChanged);
    socket.on('device:seen', onSeen);
    return () => {
      socket.off('device:changed', onChanged);
      socket.off('device:seen', onSeen);
    };
  }, [load]);

  async function act(id, action, method = 'POST') {
    setError(null);
    try {
      await api(`/api/devices/${id}${action ? `/${action}` : ''}`, { method });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  const { filtered, pageItems, page, totalPages, setPage, rangeLabel } = useListPage(
    devices,
    query,
    (d) => `${d.name} ${d.hostname || ''} ${d.os || ''} ${d.status} ${d.agentVersion || ''}`
  );

  return (
    <>
      <h1>
        <span className="live-dot" title="live updates connected" /><IconMonitor width={20} height={20} className="page-title-icon" /> Devices
      </h1>
      {error && <div className="error-box">{error}</div>}
      <div className="toolbar">
        <SearchBox value={query} onChange={setQuery} placeholder="Search name, host, OS…" />
        <span className="muted">
          {filtered.length} of {devices.length}
        </span>
      </div>
      <div className="panel">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Status</th>
              <th>OS</th>
              <th>Last seen</th>
              <th>Agent</th>
              {isAdmin && <th>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {pageItems.map((d) => (
              <tr key={d.id} className="clickable" onClick={() => navigate(`/devices/${d.id}`)}>
                <td>
                  <strong>{d.name}</strong>
                  <div className="muted mono">{d.hostname || d.id}</div>
                </td>
                <td>
                  <StatusBadge status={d.status} />
                </td>
                <td className="muted">{d.os}</td>
                <td className="muted">{formatSeen(d.lastSeenAt)}</td>
                <td className="muted">{d.agentVersion || '—'}</td>
                {isAdmin && (
                  <td onClick={(e) => e.stopPropagation()}>
                    {d.status === 'pending' && (
                      <>
                        <button className="btn btn-small" onClick={() => act(d.id, 'approve')}>
                          Approve
                        </button>
                        <button className="btn btn-small btn-danger" onClick={() => act(d.id, 'reject')}>
                          Reject
                        </button>
                      </>
                    )}
                    {d.status === 'active' && (
                      <button className="btn btn-small btn-ghost" onClick={() => act(d.id, 'suspend')}>
                        Suspend
                      </button>
                    )}
                    {d.status === 'suspended' && (
                      <button className="btn btn-small" onClick={() => act(d.id, 'resume')}>
                        Resume
                      </button>
                    )}
                    {d.status !== 'revoked' && (
                      <button className="btn btn-small btn-danger" onClick={() => act(d.id, '', 'DELETE')}>
                        Revoke
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
            {pageItems.length === 0 && (
              <tr>
                <td colSpan={6} className="muted">
                  No devices match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {devices.length > 0 && (
        <Pagination page={page} totalPages={totalPages} setPage={setPage} rangeLabel={rangeLabel} />
      )}
    </>
  );
}
