import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { connectSocket } from '../socket';
import { formatSeen } from '../time';
import Chart from '../components/Chart';
import StatusBadge from '../components/StatusBadge';
import { IconMonitor } from '../components/landing/icons';

export default function DeviceDetail() {
  const { id } = useParams();
  const [device, setDevice] = useState(null);
  const [points, setPoints] = useState([]);
  const [snapshots, setSnapshots] = useState([]);
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  // Tick so "Last seen" ages visibly (12s ago → 13s ago …) without any event.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);

  const loadStatic = useCallback(() => {
    api(`/api/devices/${id}`)
      .then((res) => setDevice(res.device))
      .catch((err) => {
        if (err.status === 404) setNotFound(true);
        else setError(err.message);
      });
    api(`/api/devices/${id}/metrics?limit=200`)
      .then((res) => setPoints([...res.points].reverse())) // oldest → newest for chart
      .catch((err) => setError(err.message));
    api(`/api/devices/${id}/processes?limit=5`)
      .then((res) => setSnapshots(res.snapshots))
      .catch(() => {});
    api(`/api/devices/${id}/system`)
      .then((res) => setProfile(res.profile))
      .catch(() => setProfile(null));
  }, [id]);

  useEffect(() => {
    loadStatic();
    const socket = connectSocket();

    const onMetrics = (payload) => {
      if (payload.deviceId !== id) return;
      setPoints((prev) => {
        const known = new Set(prev.map((p) => p.at));
        const fresh = payload.points.filter((p) => !known.has(p.at));
        return fresh.length ? [...prev, ...fresh].slice(-400) : prev;
      });
    };
    const onSeen = ({ deviceId, lastSeenAt }) => {
      if (deviceId === id) setDevice((d) => (d ? { ...d, lastSeenAt } : d));
    };
    const onChanged = ({ device: d }) => {
      if (d.id === id) setDevice(d);
    };

    socket.on('metrics:new', onMetrics);
    socket.on('device:seen', onSeen);
    socket.on('device:changed', onChanged);
    return () => {
      socket.off('metrics:new', onMetrics);
      socket.off('device:seen', onSeen);
      socket.off('device:changed', onChanged);
    };
  }, [id, loadStatic]);

  if (notFound) {
    return (
      <div className="panel">
        <h1>Device not found</h1>
        <p className="muted">
          <Link to="/devices">← Back to devices</Link>
        </p>
      </div>
    );
  }

  if (!device) return <div className="page-loading">Loading…</div>;

  const latest = points[points.length - 1];
  const latestProc = snapshots[0];

  return (
    <>
      <p className="muted">
        <Link to="/devices">← Devices</Link>
      </p>
      <h1>
        <IconMonitor width={20} height={20} className="page-title-icon" />
        {device.name} <StatusBadge status={device.status} />{' '}
        <span className="muted" style={{ fontWeight: 400, fontSize: 14 }}>
          {device.hostname || ''} · {device.os}
        </span>
      </h1>
      {error && <div className="error-box">{error}</div>}

      <div className="stat-grid" style={{ marginBottom: 16 }}>
        <div className="stat">
          <div className="label">CPU</div>
          <div className="value">{latest ? `${latest.cpuPct}%` : '—'}</div>
        </div>
        <div className="stat">
          <div className="label">Memory</div>
          <div className="value">{latest ? `${latest.memUsedPct}%` : '—'}</div>
        </div>
        <div className="stat">
          <div className="label">Last seen</div>
          <div
            className="value"
            style={{ fontSize: 14 }}
            title={device.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString() : undefined}
          >
            {device.lastSeenAt ? formatSeen(device.lastSeenAt, now) : 'never'}
          </div>
        </div>
        <div className="stat">
          <div className="label">Processes</div>
          <div className="value">{latestProc ? latestProc.count : '—'}</div>
        </div>
        <div className="stat">
          <div className="label">Agent</div>
          <div className="value" style={{ fontSize: 14 }}>
            {device.agentVersion || '—'}
          </div>
        </div>
      </div>

      <div className="panel">
        <h2>CPU & memory — live</h2>
        <Chart points={points} />
      </div>

      <div className="row">
        <div className="panel">
          <h2>Latest processes</h2>
          {latestProc ? (
            <table>
              <thead>
                <tr>
                  <th>PID</th>
                  <th>Name</th>
                  <th>Memory</th>
                </tr>
              </thead>
              <tbody>
                {[...latestProc.processes]
                  .sort((a, b) => b.memBytes - a.memBytes)
                  .slice(0, 20)
                  .map((p) => (
                    <tr key={`${latestProc.at}-${p.pid}`}>
                      <td className="mono">{p.pid}</td>
                      <td>{p.name}</td>
                      <td className="muted">{(p.memBytes / 1024 / 1024).toFixed(1)} MB</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          ) : (
            <p className="muted">No process snapshots yet.</p>
          )}
        </div>

        <div className="panel">
          <h2>System</h2>
          {profile ? (
            <table>
              <tbody>
                <tr>
                  <td className="muted">Platform</td>
                  <td>
                    {profile.platform} {profile.release || ''}
                  </td>
                </tr>
                <tr>
                  <td className="muted">Hostname</td>
                  <td>{profile.hostname}</td>
                </tr>
                <tr>
                  <td className="muted">CPU</td>
                  <td>
                    {profile.cpuModel || '—'} ({profile.cpuCount || '?'} cores)
                  </td>
                </tr>
                <tr>
                  <td className="muted">Memory</td>
                  <td>{profile.totalMemBytes ? `${(profile.totalMemBytes / 1024 ** 3).toFixed(1)} GB` : '—'}</td>
                </tr>
                <tr>
                  <td className="muted">Arch</td>
                  <td>{profile.arch || '—'}</td>
                </tr>
                <tr>
                  <td className="muted">Interfaces</td>
                  <td className="mono">
                    {(profile.networkInterfaces || []).map((i) => `${i.name} ${i.address}`).join(', ') || '—'}
                  </td>
                </tr>
              </tbody>
            </table>
          ) : (
            <p className="muted">System profile not yet reported.</p>
          )}
        </div>
      </div>
    </>
  );
}
