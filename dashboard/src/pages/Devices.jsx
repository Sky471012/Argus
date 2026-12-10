import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { connectSocket } from '../socket';
import StatusBadge from '../components/StatusBadge';

function formatSeen(iso) {
  if (!iso) return 'never';
  const delta = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (delta < 60) return `${delta}s ago`;
  if (delta < 3600) return `${Math.floor(delta / 60)}m ago`;
  return new Date(iso).toLocaleString();
}

export default function Devices() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [devices, setDevices] = useState([]);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState('');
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

  const visible = devices.filter((d) => {
    if (!filter) return true;
    const hay = `${d.name} ${d.hostname || ''} ${d.os || ''}`.toLowerCase();
    return hay.includes(filter.toLowerCase());
  });

  return (
    <>
      <h1>
        <span className="live-dot" title="live updates connected" /> Devices
      </h1>
      {error && <div className="error-box">{error}</div>}
      <div className="toolbar">
        <input
          className="input"
          placeholder="Filter by name, host, OS…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <span className="muted">
          {visible.length} of {devices.length}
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
            {visible.map((d) => (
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
            {visible.length === 0 && (
              <tr>
                <td colSpan={6} className="muted">
                  No devices match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
