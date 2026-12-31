import { Link } from 'react-router-dom';
import Navbar from '../components/landing/Navbar';
import Footer from '../components/landing/Footer';
import Reveal from '../components/landing/Reveal';
import BgFX from '../components/landing/BgFX';
import { IconDownload, IconTerminal } from '../components/landing/icons';
import '../landing.css';

const STEPS = [
  {
    n: 1,
    title: 'Prerequisites',
    body: (
      <>
        <p>
          On the Windows endpoint you need <strong>Node.js 20+</strong>, a one-time{' '}
          <strong>enrollment token</strong> from the console (admin → Enrollments), and the backend
          URL of your deployment.
        </p>
      </>
    ),
  },
  {
    n: 2,
    title: 'Extract and install dependencies',
    body: (
      <>
        <p>Unzip the package, then install its single runtime dependency:</p>
        <pre className="lp-code">
          {`cd argus-agent
npm install`}
        </pre>
      </>
    ),
  },
  {
    n: 3,
    title: 'Enroll the device',
    body: (
      <>
        <p>
          Exchanges the token for a device identity and an Ed25519 keypair (sealed with DPAPI on
          disk):
        </p>
        <pre className="lp-code">
          {`node src/index.js enroll \\
  --server https://argus-sqrl.onrender.com \\
  --token <ONE-TIME-TOKEN> \\
  --name "DEV-LAPTOP-01"`}
        </pre>
      </>
    ),
  },
  {
    n: 4,
    title: 'Approve in the console',
    body: (
      <p>
        Open <strong>Devices</strong> in the console and approve the new device. Until approval the
        agent keeps running but telemetry is rejected with <code>DEVICE_PENDING</code>.
      </p>
    ),
  },
  {
    n: 5,
    title: 'Run the agent',
    body: (
      <>
        <p>Foreground mode (first telemetry batch is flushed immediately):</p>
        <pre className="lp-code">{`node src/index.js run`}</pre>
        <p>
          Check enrollment state, server URL and key fingerprint any time with{' '}
          <code>node src/index.js status</code>.
        </p>
      </>
    ),
  },
  {
    n: 6,
    title: 'Start at logon (optional)',
    body: (
      <>
        <p>Register a Windows scheduled task so the agent starts with your session:</p>
        <pre className="lp-code">{`powershell -ExecutionPolicy Bypass -File install-autostart.ps1`}</pre>
        <p>
          Remove it later with <code>uninstall-autostart.ps1</code>. Identity and queued telemetry
          survive restarts — no re-enrollment after reboot.
        </p>
      </>
    ),
  },
];

const TROUBLE = [
  { sym: 'DEVICE_PENDING', cause: 'Device not yet approved in the console.' },
  { sym: 'DEVICE_SUSPENDED / DEVICE_REVOKED', cause: 'Admin action — resume the device in the console.' },
  { sym: '401 on every call', cause: 'Clock skew > 5 min, or a stale state file from an old identity.' },
  { sym: 'Nothing in console after approval', cause: 'Run node src/index.js status; the agent flushes every 10 s.' },
];

export default function Download() {
  return (
    <div className="landing">
      <BgFX />
      <Navbar />
      <main className="lp-dl">
        <section className="lp-dl-hero" aria-labelledby="dl-title">
          <Reveal>
            <span className="lp-eyebrow">Agent download</span>
            <h1 id="dl-title">
              Deploy the <span className="lp-grad">Argus agent</span>
            </h1>
            <p className="lp-hero-desc">
              Lightweight Node.js agent for Windows endpoints — CPU, memory, process snapshots and
              heartbeats, authenticated with Ed25519 request signing.
            </p>
            <div className="lp-hero-cta">
              <a href="/downloads/argus-agent.zip" download className="btn lp-btn-lg">
                <IconDownload width={16} height={16} style={{ verticalAlign: '-3px', marginRight: 8 }} />
                Download agent.zip
              </a>
              <Link to="/register" className="btn btn-ghost lp-btn-lg">
                Create an account
              </Link>
            </div>
            <p className="lp-hero-note">
              Source package · ~29 KB · Node.js 20+ required · no installer — see the guide below
            </p>
          </Reveal>
        </section>

        <section className="lp-dl-guide" aria-labelledby="guide-title">
          <Reveal>
            <div className="lp-sec-head">
              <div className="lp-kicker">Install guide</div>
              <h2 id="guide-title">From download to live telemetry in six steps.</h2>
            </div>
          </Reveal>
          <ol className="lp-dl-steps">
            {STEPS.map((s, i) => (
              <Reveal key={s.n} delay={i * 60}>
                <li className="lp-dl-step">
                  <div className="lp-dl-step-num">{s.n}</div>
                  <div className="lp-dl-step-body">
                    <h3>{s.title}</h3>
                    {s.body}
                  </div>
                </li>
              </Reveal>
            ))}
          </ol>

          <Reveal>
            <div className="lp-dl-verify">
              <div className="lp-dl-verify-icon">
                <IconTerminal width={20} height={20} />
              </div>
              <div>
                <h3>Verify</h3>
                <p>
                  After starting, <code>node src/index.js status</code> prints the device id, server
                  URL and key fingerprint. In the console you should see the device go{' '}
                  <strong>active</strong> and live metrics streaming within ~60 seconds.
                </p>
              </div>
            </div>
          </Reveal>

          <Reveal>
            <div className="lp-dl-trouble">
              <h3>Troubleshooting</h3>
              <table>
                <thead>
                  <tr>
                    <th>Symptom</th>
                    <th>Likely cause</th>
                  </tr>
                </thead>
                <tbody>
                  {TROUBLE.map((t) => (
                    <tr key={t.sym}>
                      <td className="mono">{t.sym}</td>
                      <td className="muted">{t.cause}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Reveal>

          <Reveal>
            <p className="lp-dl-links">
              <a href="https://github.com/Sky471012/Argus" target="_blank" rel="noreferrer">
                View source on GitHub →
              </a>
              <Link to="/">← Back to home</Link>
            </p>
          </Reveal>
        </section>
      </main>
      <Footer />
    </div>
  );
}
