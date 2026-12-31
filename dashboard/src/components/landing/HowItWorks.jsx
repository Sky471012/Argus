import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { animate, motion, useMotionValue, useReducedMotion } from 'framer-motion';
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

const TRAVEL = 4.2;
const HOLD = 1.1;
const FADE = 0.45;
const GAP = 0.25;
const NODE_EPS = 1e-6;

const PARTICLES = Array.from({ length: 16 }, (_, i) => ({
  size: [3, 4.5, 2.5, 5, 3.5][i % 5],
  dur: 3.6 + (i % 4) * 0.85,
  delay: i * 0.38,
  opacity: 0.4 + (i % 3) * 0.2,
}));

export default function HowItWorks() {
  const reduced = useReducedMotion();
  const containerRef = useRef(null);
  const numRefs = useRef([]);
  const [geo, setGeo] = useState(null);
  const [fractions, setFractions] = useState([0, 1 / 3, 2 / 3, 1]);
  const [activeIdx, setActiveIdx] = useState(-1);
  const progress = useMotionValue(0);
  const lineOpacity = useMotionValue(1);

  useEffect(() => {
    const measure = () => {
      const container = containerRef.current;
      const nums = numRefs.current;
      if (!container || nums.length !== 4 || nums.some((n) => !n)) return;
      const vertical = window.matchMedia('(max-width: 880px)').matches;
      const centers = nums.map((n) => {
        let x = n.offsetLeft + n.offsetWidth / 2;
        let y = n.offsetTop + n.offsetHeight / 2;
        let el = n.offsetParent;
        while (el && el !== container) {
          x += el.offsetLeft;
          y += el.offsetTop;
          el = el.offsetParent;
        }
        if (el !== container) {
          const cr = container.getBoundingClientRect();
          const nr = n.getBoundingClientRect();
          return {
            x: nr.left + nr.width / 2 - cr.left,
            y: nr.top + nr.height / 2 - cr.top,
          };
        }
        return { x, y };
      });
      const span = vertical
        ? Math.max(1, centers[3].y - centers[0].y)
        : Math.max(1, centers[3].x - centers[0].x);
      if (vertical) {
        setGeo({ vertical: true, x: centers[0].x - 1, y: centers[0].y, length: span });
        setFractions(centers.map((c) => (c.y - centers[0].y) / span));
      } else {
        setGeo({ vertical: false, x: centers[0].x, y: centers[0].y, length: span });
        setFractions(centers.map((c) => (c.x - centers[0].x) / span));
      }
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(containerRef.current);
    window.addEventListener('resize', measure);
    const mq = window.matchMedia('(max-width: 880px)');
    mq.addEventListener('change', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
      mq.removeEventListener('change', measure);
    };
  }, []);

  useEffect(() => {
    if (reduced) return undefined;
    const unsubscribe = progress.on('change', (v) => {
      let idx = -1;
      for (let i = 0; i < fractions.length; i += 1) {
        if (v >= fractions[i] - NODE_EPS) idx = i;
      }
      setActiveIdx((prev) => (prev === idx ? prev : idx));
    });
    return unsubscribe;
  }, [progress, fractions, reduced]);

  useEffect(() => {
    if (reduced) {
      progress.set(0);
      lineOpacity.set(1);
      setActiveIdx(-1);
      return undefined;
    }
    let alive = true;
    const timers = [];
    const sleep = (ms) =>
      new Promise((resolve) => {
        timers.push(setTimeout(resolve, ms));
      });

    (async () => {
      progress.set(0);
      lineOpacity.set(1);
      setActiveIdx(-1);
      await sleep(600);
      while (alive) {
        await animate(progress, 1, { duration: TRAVEL, ease: [0.4, 0, 0.2, 1] });
        if (!alive) break;
        await sleep(HOLD);
        if (!alive) break;
        await animate(lineOpacity, 0, { duration: FADE, ease: 'easeOut' });
        if (!alive) break;
        progress.set(0);
        setActiveIdx(-1);
        lineOpacity.set(1);
        await sleep(GAP);
      }
    })();

    return () => {
      alive = false;
      timers.forEach(clearTimeout);
      progress.stop();
      lineOpacity.stop();
    };
  }, [reduced, progress, lineOpacity]);

  return (
    <section id="how-it-works" className="lp-sec" aria-labelledby="how-title">
      <Reveal>
        <div className="lp-sec-head center">
          <div className="lp-kicker">Process</div>
          <h2 id="how-title">From endpoint to actionable intelligence.</h2>
        </div>
      </Reveal>
      <div className="lp-steps" ref={containerRef}>
        {!reduced && geo && (
          <motion.div
            key={geo.vertical ? 'track-v' : 'track-h'}
            className={`lp-steps-progress${geo.vertical ? ' is-vertical' : ''}`}
            aria-hidden="true"
            style={
              geo.vertical
                ? {
                    left: geo.x,
                    top: geo.y,
                    width: 1,
                    height: geo.length,
                    scaleY: progress,
                    transformOrigin: 'top center',
                    opacity: lineOpacity,
                  }
                : {
                    left: geo.x,
                    top: geo.y,
                    width: geo.length,
                    height: 1,
                    scaleX: progress,
                    transformOrigin: 'left center',
                    opacity: lineOpacity,
                  }
            }
          />
        )}
        {!reduced && geo && (
          <div
            key={geo.vertical ? 'parts-v' : 'parts-h'}
            className="lp-steps-particles"
            aria-hidden="true"
            style={
              geo.vertical
                ? { left: geo.x, top: geo.y, width: 1, height: geo.length }
                : { left: geo.x, top: geo.y, width: geo.length, height: 1 }
            }
          >
            {PARTICLES.map((p, i) => (
              <motion.span
                key={i}
                className="lp-particle"
                style={
                  geo.vertical
                    ? { width: p.size, height: p.size, left: '50%', x: -p.size / 2 }
                    : { width: p.size, height: p.size, top: '50%', y: -p.size / 2 }
                }
                initial={{ opacity: 0 }}
                animate={
                  geo.vertical
                    ? {
                        y: [-p.size / 2, geo.length - p.size / 2],
                        opacity: [0, p.opacity, p.opacity * 0.8, 0],
                      }
                    : {
                        x: [-p.size / 2, geo.length - p.size / 2],
                        opacity: [0, p.opacity, p.opacity * 0.8, 0],
                      }
                }
                transition={{
                  x: { duration: p.dur, delay: p.delay, repeat: Infinity, ease: 'linear' },
                  y: { duration: p.dur, delay: p.delay, repeat: Infinity, ease: 'linear' },
                  opacity: {
                    duration: p.dur,
                    delay: p.delay,
                    repeat: Infinity,
                    ease: 'linear',
                    times: [0, 0.14, 0.84, 1],
                  },
                }}
              />
            ))}
          </div>
        )}
        {STEPS.map((s, i) => (
          <Reveal key={s.n} delay={i * 90}>
            <div className="lp-step">
              <div
                ref={(el) => {
                  numRefs.current[i] = el;
                }}
                className={`lp-step-num${activeIdx >= i ? ' is-lit' : ''}`}
                aria-hidden="true"
              >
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
