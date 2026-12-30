import { Link } from 'react-router-dom';
import { useAuth } from '../../auth';
import Chart from '../Chart';
import StatusBadge from '../StatusBadge';
import Reveal from './Reveal';

const POINTS = [
  { at: '2026-12-30T10:00:00Z', cpuPct: 28, memUsedPct: 44 },
  { at: '2026-12-30T10:05:00Z', cpuPct: 34, memUsedPct: 45 },
  { at: '2026-12-30T10:10:00Z', cpuPct: 31, memUsedPct: 46 },
  { at: '2026-12-30T10:15:00Z', cpuPct: 47, memUsedPct: 47 },
  { at: '2026-12-30T10:20:00Z', cpuPct: 62, memUsedPct: 49 },
  { at: '2026-12-30T10:25:00Z', cpuPct: 58, memUsedPct: 51 },
  { at: '2026-12-30T10:30:00Z', cpuPct: 44, memUsedPct: 50 },
  { at: '2026-12-30T10:35:00Z', cpuPct: 37, memUsedPct: 48 },
  { at: '2026-12-30T10:40:00Z', cpuPct: 33, memUsedPct: 47 },
  { at: '2026-12-30T10:45:00Z', cpuPct: 36, memUsedPct: 47 },
];

const DEVICES = [
  { name: 'WS-ALPHA-01', status: 'active', cpu: 34 },
  { name: 'WS-BRAVO-02', status: 'active', cpu: 67 },
  { name: 'SRV-CORE-01', status: 'active', cpu: 22 },
  { name: 'LAPTOP-DELTA', status: 'pending', cpu: 0 },
];

const ALERTS = [
  { sev: 'critical', rule: 'Suspicious process', dev: 'WS-BRAVO-02' },
  { sev: 'high', rule: 'High CPU sustained', dev: 'SRV-CORE-01' },
  { sev: 'medium', rule: 'Device offline', dev: 'LAPTOP-DELTA' },
];

const ACTIVITY = [
  { t: '10:42:03', text: 'Suspicious process → alert raised', dev: 'WS-BRAVO-02' },
  { t: '10:38:17', text: 'High CPU threshold matched', dev: 'SRV-CORE-01' },
  { t: '10:31:02', text: 'Missed heartbeats → device offline', dev: 'LAPTOP-DELTA' },
];

function HeroVisual() {
  return (
    <div className="lp-visual">
      <div
        className="lp-visual-win"
        role="img"
        aria-label="Illustrative preview of the Argus console: endpoint status, resource charts, security alerts and detection activity"
      >
        <div className="lp-visual-chrome">
          <span className="lp-cdot lp-cdot-r" />
          <span className="lp-cdot lp-cdot-y" />
          <span className="lp-cdot lp-cdot-g" />
          <span className="lp-visual-url">console.argus.local/devices</span>
          <span className="lp-chip">Sample data</span>
        </div>
        <div className="lp-visual-body">
          <div className="lp-visual-head">
            <span className="lp-visual-title">Endpoint overview</span>
            <span className="lp-live">
              <span className="live-dot" /> Live
            </span>
          </div>
          <div className="lp-visual-stats">
            <div className="lp-vstat">
              <div className="label">Endpoints</div>
              <div className="value">12</div>
            </div>
            <div className="lp-vstat">
              <div className="label">Online</div>
              <div className="value lp-c-green">11</div>
            </div>
            <div className="lp-vstat">
              <div className="label">Open alerts</div>
              <div className="value lp-c-red">3</div>
            </div>
            <div className="lp-vstat">
              <div className="label">Avg CPU</div>
              <div className="value">36%</div>
            </div>
          </div>
          <div className="lp-visual-grid">
            <div className="lp-vcard">
              <div className="lp-vcard-head">
                <span>Devices</span>
                <span>12 total</span>
              </div>
              {DEVICES.map((d) => (
                <div className="lp-vdev" key={d.name}>
                  <span className="lp-vdev-name">{d.name}</span>
                  <StatusBadge status={d.status} />
                  <span className="lp-bar" aria-hidden="true">
                    <i style={{ width: `${d.cpu}%` }} />
                  </span>
                </div>
              ))}
            </div>
            <div className="lp-vcard">
              <div className="lp-vcard-head">
                <span>Resource usage</span>
                <span>60 min</span>
              </div>
              <Chart points={POINTS} height={118} />
            </div>
            <div className="lp-vcard">
              <div className="lp-vcard-head">
                <span>Security alerts</span>
                <span>3 open</span>
              </div>
              {ALERTS.map((a) => (
                <div className="lp-valert" key={a.rule}>
                  <span className={`badge sev-${a.sev}`}>{a.sev}</span>
                  <span className="lp-valert-rule">{a.rule}</span>
                  <span className="muted">{a.dev}</span>
                </div>
              ))}
              <div className="lp-sev-legend" aria-hidden="true">
                <span><i className="lp-sd lp-sd-low" /> low</span>
                <span><i className="lp-sd lp-sd-med" /> medium</span>
                <span><i className="lp-sd lp-sd-high" /> high</span>
                <span><i className="lp-sd lp-sd-crit" /> critical</span>
              </div>
            </div>
            <div className="lp-vcard">
              <div className="lp-vcard-head">
                <span>Detection activity</span>
                <span>Rules engine</span>
              </div>
              {ACTIVITY.map((a) => (
                <div className="lp-vact" key={a.t}>
                  <span className="mono lp-vact-t">{a.t}</span>
                  <span className="lp-vact-text">{a.text}</span>
                  <span className="muted">{a.dev}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="lp-float lp-float-1">
        <span className="live-dot" /> 11/12 agents connected
      </div>
      <div className="lp-float lp-float-2">
        Socket.IO · real-time
      </div>
    </div>
  );
}

export default function Hero() {
  const { user } = useAuth();
  const exploreTo = user ? '/devices' : '/login';

  return (
    <section className="lp-hero" aria-labelledby="hero-title">
      <div className="lp-hero-copy">
        <Reveal>
          <span className="lp-eyebrow">Endpoint security &amp; intelligence</span>
        </Reveal>
        <Reveal delay={80}>
          <h1 id="hero-title">
            Complete Visibility.
            <br />
            <span className="lp-grad">Intelligent Threat Detection.</span>
          </h1>
        </Reveal>
        <Reveal delay={160}>
          <p className="lp-hero-desc">
            Monitor your endpoints, detect suspicious activity, and respond to security threats from
            one centralized platform.
          </p>
        </Reveal>
        <Reveal delay={240}>
          <div className="lp-hero-cta">
            <Link to="/register" className="btn lp-btn-lg">
              Get Started
            </Link>
            <Link to={exploreTo} className="btn btn-ghost lp-btn-lg">
              Explore Dashboard
            </Link>
          </div>
          <p className="lp-hero-note">
            <Link to="/download" className="lp-hero-dl">
              <IconDownloadSmall /> Download the Windows agent
            </Link>
          </p>
          <p className="lp-hero-support">One platform. Every endpoint. Complete visibility.</p>
        </Reveal>
      </div>
      <Reveal delay={200} className="lp-hero-visual-wrap">
        <HeroVisual />
      </Reveal>
    </section>
  );
}

function IconDownloadSmall() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3v12" />
      <path d="M7 11l5 5 5-5" />
      <path d="M4 21h16" />
    </svg>
  );
}
