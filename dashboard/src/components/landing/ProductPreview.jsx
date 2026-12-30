import Chart from '../Chart';
import StatusBadge from '../StatusBadge';
import Reveal from './Reveal';
import { LogoMark } from './Logo';

const POINTS = [
  { at: '2026-12-30T09:00:00Z', cpuPct: 32, memUsedPct: 48 },
  { at: '2026-12-30T09:10:00Z', cpuPct: 38, memUsedPct: 49 },
  { at: '2026-12-30T09:20:00Z', cpuPct: 55, memUsedPct: 52 },
  { at: '2026-12-30T09:30:00Z', cpuPct: 71, memUsedPct: 56 },
  { at: '2026-12-30T09:40:00Z', cpuPct: 63, memUsedPct: 54 },
  { at: '2026-12-30T09:50:00Z', cpuPct: 47, memUsedPct: 51 },
  { at: '2026-12-30T10:00:00Z', cpuPct: 41, memUsedPct: 50 },
  { at: '2026-12-30T10:10:00Z', cpuPct: 36, memUsedPct: 49 },
];

const DEVICES = [
  { name: 'WS-ALPHA-01', host: 'win-alpha', status: 'active', os: 'Windows 11 Pro', seen: '12s ago', agent: '0.1.0' },
  { name: 'WS-BRAVO-02', host: 'win-bravo', status: 'active', os: 'Windows 10 Enterprise', seen: '8s ago', agent: '0.1.0' },
  { name: 'SRV-CORE-01', host: 'win-core', status: 'active', os: 'Windows Server 2022', seen: '15s ago', agent: '0.1.0' },
  { name: 'LAPTOP-DELTA', host: 'win-delta', status: 'pending', os: 'Windows 11 Pro', seen: '4m ago', agent: '—' },
];

const ALERTS = [
  { sev: 'critical', rule: 'Suspicious process', dev: 'WS-BRAVO-02', status: 'open' },
  { sev: 'high', rule: 'High CPU sustained', dev: 'SRV-CORE-01', status: 'open' },
  { sev: 'medium', rule: 'Device offline', dev: 'LAPTOP-DELTA', status: 'acknowledged' },
];

const RULES = [
  { name: 'High CPU sustained', type: 'threshold', cond: 'cpu > 90% for 5 min' },
  { name: 'High memory', type: 'threshold', cond: 'mem > 92% for 5 min' },
  { name: 'Suspicious process', type: 'process_match', cond: 'powershell -enc, mimikatz' },
  { name: 'Device offline', type: 'device_offline', cond: 'no heartbeat for 3 min' },
];

export default function ProductPreview() {
  return (
    <section id="about" className="lp-sec" aria-labelledby="preview-title">
      <Reveal>
        <div className="lp-sec-head center">
          <div className="lp-kicker">About the console</div>
          <h2 id="preview-title">Inside the Argus dashboard.</h2>
          <p className="lp-sec-sub">
            Argus is an endpoint monitoring and threat detection platform: Windows agents ship
            telemetry to a central backend that evaluates detection rules, raises alerts and streams
            everything to this console in real time.
          </p>
        </div>
      </Reveal>
      <Reveal delay={120}>
        <div className="lp-mock" role="img" aria-label="Illustrative preview of the Argus dashboard showing device inventory, charts, alerts and detection rules">
          <div className="lp-mock-chrome">
            <span className="lp-cdot lp-cdot-r" />
            <span className="lp-cdot lp-cdot-y" />
            <span className="lp-cdot lp-cdot-g" />
            <span className="lp-visual-url">argus-indol.vercel.app/devices</span>
            <span className="lp-chip">Sample data</span>
          </div>
          <div className="lp-mock-topbar">
            <span className="lp-mock-brand">
              <LogoMark size={18} />
              <span className="brand">ARGUS</span>
            </span>
            <nav className="lp-mock-nav" aria-hidden="true">
              <span className="on">Devices</span>
              <span>Alerts</span>
              <span>Rules</span>
              <span>Enrollments</span>
              <span>Audit</span>
            </nav>
            <span className="who">
              Avery Chen <span className="role-pill">admin</span>
            </span>
          </div>
          <div className="lp-mock-body">
            <h1>
              <span className="live-dot" /> Devices
            </h1>
            <div className="stat-grid">
              <div className="stat">
                <div className="label">Endpoints</div>
                <div className="value">12</div>
              </div>
              <div className="stat">
                <div className="label">Online</div>
                <div className="value" style={{ color: 'var(--green)' }}>11</div>
              </div>
              <div className="stat">
                <div className="label">Open alerts</div>
                <div className="value" style={{ color: 'var(--red)' }}>3</div>
              </div>
              <div className="stat">
                <div className="label">Rules</div>
                <div className="value">4</div>
              </div>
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
                  </tr>
                </thead>
                <tbody>
                  {DEVICES.map((d) => (
                    <tr key={d.name}>
                      <td>
                        <strong>{d.name}</strong>
                        <div className="muted mono">{d.host}</div>
                      </td>
                      <td>
                        <StatusBadge status={d.status} />
                      </td>
                      <td className="muted">{d.os}</td>
                      <td className="muted">{d.seen}</td>
                      <td className="muted">{d.agent}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row">
              <div className="panel">
                <h2>Resource usage</h2>
                <Chart points={POINTS} height={150} />
              </div>
              <div className="panel">
                <h2>Security alerts</h2>
                {ALERTS.map((a) => (
                  <div className="lp-malert" key={a.rule}>
                    <span className={`badge sev-${a.sev}`}>{a.sev}</span>
                    <span className="lp-malert-rule">
                      <strong>{a.rule}</strong>
                      <span className="muted"> · {a.dev}</span>
                    </span>
                    <span className={`badge status-${a.status}`}>{a.status}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="panel">
              <h2>Detection rules</h2>
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Type</th>
                    <th>Condition</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {RULES.map((r) => (
                    <tr key={r.name}>
                      <td>
                        <strong>{r.name}</strong>
                      </td>
                      <td className="mono muted">{r.type}</td>
                      <td className="mono muted">{r.cond}</td>
                      <td>
                        <span className="badge badge-active">enabled</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </Reveal>
      <Reveal>
        <p className="lp-mock-caption">Illustrative sample data — visual preview of the Argus console.</p>
      </Reveal>
    </section>
  );
}
