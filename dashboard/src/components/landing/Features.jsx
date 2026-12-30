import Reveal from './Reveal';
import {
  IconActivity,
  IconBell,
  IconDashboard,
  IconRadar,
  IconShieldCheck,
  IconSparkles,
} from './icons';

const FEATURES = [
  {
    icon: IconActivity,
    title: 'Real-Time Endpoint Monitoring',
    text: 'Monitor CPU, memory, system information, running processes and device health.',
  },
  {
    icon: IconRadar,
    title: 'Intelligent Threat Detection',
    text: 'Identify suspicious processes, sustained resource usage and offline devices using configurable detection rules.',
  },
  {
    icon: IconBell,
    title: 'Real-Time Security Alerts',
    text: 'Receive and manage alerts with open, acknowledged and resolved states.',
  },
  {
    icon: IconSparkles,
    title: 'AI-Assisted Investigation',
    text: 'Enrich alerts with AI-generated investigation notes using configurable OpenAI-compatible API endpoints.',
  },
  {
    icon: IconShieldCheck,
    title: 'Security-First Architecture',
    text: 'Ed25519 device signing, JWT authentication, organization isolation, role-based access and replay protection.',
  },
  {
    icon: IconDashboard,
    title: 'Live Security Dashboard',
    text: 'Real-time device, telemetry and alert updates using Socket.IO.',
  },
];

export default function Features() {
  return (
    <section id="features" className="lp-sec" aria-labelledby="features-title">
      <Reveal>
        <div className="lp-sec-head">
          <div className="lp-kicker">Platform</div>
          <h2 id="features-title">Everything you need to monitor and protect your endpoints.</h2>
        </div>
      </Reveal>
      <div className="lp-features-grid">
        {FEATURES.map((f, i) => {
          const Icon = f.icon;
          return (
            <Reveal key={f.title} delay={i * 70}>
              <article className="lp-fcard">
                <div className="lp-fcard-icon">
                  <Icon width={22} height={22} />
                </div>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </article>
            </Reveal>
          );
        })}
      </div>
    </section>
  );
}
