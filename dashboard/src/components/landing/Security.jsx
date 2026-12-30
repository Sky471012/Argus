import Reveal from './Reveal';
import {
  IconClock,
  IconKey,
  IconList,
  IconPen,
  IconRepeat,
  IconShieldCheck,
  IconUserCheck,
  IconUsers,
} from './icons';

const LEFT = [
  {
    icon: IconPen,
    title: 'Ed25519-signed device requests',
    text: 'Every agent request is signed over method, path, timestamp, nonce and body hash.',
  },
  {
    icon: IconKey,
    title: 'DPAPI-protected device private keys',
    text: 'Keypairs are generated on-device and sealed with Windows DPAPI — they never leave the endpoint.',
  },
  {
    icon: IconRepeat,
    title: 'Nonce-based replay protection',
    text: 'Single-use nonces enforced by a unique index make replayed requests fail with 403.',
  },
  {
    icon: IconUserCheck,
    title: 'JWT authentication',
    text: 'Signed tokens with immediate role and status re-checks on every API call and socket handshake.',
  },
];

const RIGHT = [
  {
    icon: IconUsers,
    title: 'Role-based access control',
    text: 'Admin, analyst and viewer roles gate every route and live action.',
  },
  {
    icon: IconShieldCheck,
    title: 'Organization-level data isolation',
    text: 'All queries are scoped by orgId from the verified token — no cross-tenant reads.',
  },
  {
    icon: IconClock,
    title: 'API rate limiting',
    text: 'Per-route budgets plus a shared /api token bucket blunt brute-force and abuse.',
  },
  {
    icon: IconList,
    title: 'Audit logging',
    text: 'Sign-ins, device lifecycle, rule changes and alert transitions are recorded with actor and IP.',
  },
];

function Shield() {
  return (
    <div className="lp-shield-wrap" aria-hidden="true">
      <span className="lp-ring lp-ring-1" />
      <span className="lp-ring lp-ring-2" />
      <svg className="lp-shield-svg" viewBox="0 0 120 140" role="presentation">
        <defs>
          <linearGradient id="lp-shield-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#4da3ff" />
            <stop offset="1" stopColor="#a371f7" />
          </linearGradient>
        </defs>
        <path
          d="M60 6 L108 26 V64 C108 96 86 122 60 132 C34 122 12 96 12 64 V26 Z"
          fill="rgba(77,163,255,0.06)"
          stroke="url(#lp-shield-grad)"
          strokeWidth="3"
        />
        <path
          d="M30 66 Q60 42 90 66 Q60 90 30 66 Z"
          fill="none"
          stroke="#4da3ff"
          strokeWidth="2.5"
        />
        <circle cx="60" cy="66" r="10" fill="rgba(77,163,255,0.25)" stroke="#4da3ff" strokeWidth="2.5" />
        <circle cx="60" cy="66" r="4" fill="#4da3ff" />
      </svg>
    </div>
  );
}

function Card({ item, delay }) {
  const Icon = item.icon;
  return (
    <Reveal delay={delay}>
      <article className="lp-scard">
        <div className="lp-scard-icon">
          <Icon width={20} height={20} />
        </div>
        <h3>{item.title}</h3>
        <p>{item.text}</p>
      </article>
    </Reveal>
  );
}

export default function Security() {
  return (
    <section id="security" className="lp-sec" aria-labelledby="security-title">
      <Reveal>
        <div className="lp-sec-head center">
          <div className="lp-kicker">Defense in depth</div>
          <h2 id="security-title">Security is built into every layer.</h2>
        </div>
      </Reveal>
      <Reveal>
        <div className="lp-sec-panel">
          <div className="lp-sec-grid">
            <div className="lp-sec-col">
              {LEFT.map((item, i) => (
                <Card key={item.title} item={item} delay={i * 60} />
              ))}
            </div>
            <div className="lp-sec-shield-col">
              <Shield />
              <p className="lp-shield-caption">Zero-trust from endpoint to console</p>
            </div>
            <div className="lp-sec-col">
              {RIGHT.map((item, i) => (
                <Card key={item.title} item={item} delay={i * 60} />
              ))}
            </div>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
