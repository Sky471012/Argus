import { Link } from 'react-router-dom';
import Reveal from './Reveal';

const STEPS = [
  {
    n: 1,
    title: 'Deploy the Agent',
    text: 'Install and enroll the Argus agent on Windows endpoints.',
    link: true,
  },
  {
    n: 2,
    title: 'Collect Telemetry',
    text: 'Collect system metrics, process snapshots and device health information.',
  },
  {
    n: 3,
    title: 'Detect Threats',
    text: 'Process telemetry and evaluate configurable detection rules in the backend.',
  },
  {
    n: 4,
    title: 'Investigate & Respond',
    text: 'Review real-time security alerts and optional AI investigation notes.',
  },
];

export default function HowItWorks() {
  return (
    <section id="how-it-works" className="lp-sec" aria-labelledby="how-title">
      <Reveal>
        <div className="lp-sec-head center">
          <div className="lp-kicker">Process</div>
          <h2 id="how-title">From endpoint to actionable intelligence.</h2>
        </div>
      </Reveal>
      <div className="lp-steps">
        {STEPS.map((s, i) => (
          <Reveal key={s.n} delay={i * 90}>
            <div className="lp-step">
              <div className="lp-step-num" aria-hidden="true">
                {s.n}
              </div>
              <div className="lp-step-body">
                <h3>{s.title}</h3>
                <p>{s.text}</p>
                {s.link && (
                  <Link to="/download" className="lp-step-link">
                    Download the agent →
                  </Link>
                )}
              </div>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}
