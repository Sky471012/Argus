import { motion, useReducedMotion } from 'framer-motion';

const PARTICLES = [
  { left: '8%', top: '18%', size: 3, dx: 34, dy: 26, dur: 30, opacity: 0.28 },
  { left: '18%', top: '28%', size: 2, dx: -26, dy: 34, dur: 36, opacity: 0.2 },
  { left: '24%', top: '36%', size: 3, dx: 30, dy: -22, dur: 33, opacity: 0.26 },
  { left: '16%', top: '52%', size: 2, dx: 24, dy: 30, dur: 40, opacity: 0.18 },
  { left: '12%', top: '60%', size: 4, dx: -30, dy: -24, dur: 44, opacity: 0.3 },
  { left: '66%', top: '30%', size: 3, dx: -32, dy: 28, dur: 32, opacity: 0.27 },
  { left: '76%', top: '42%', size: 2, dx: 26, dy: -30, dur: 38, opacity: 0.2 },
  { left: '82%', top: '50%', size: 3, dx: -24, dy: 32, dur: 35, opacity: 0.26 },
  { left: '78%', top: '66%', size: 2, dx: 28, dy: 24, dur: 42, opacity: 0.18 },
  { left: '72%', top: '76%', size: 4, dx: -34, dy: -26, dur: 46, opacity: 0.3 },
  { left: '44%', top: '70%', size: 2, dx: 22, dy: -28, dur: 37, opacity: 0.17 },
  { left: '50%', top: '18%', size: 3, dx: -28, dy: 24, dur: 34, opacity: 0.22 },
];

export default function BgFX() {
  const reduced = useReducedMotion();

  return (
    <div className="lp-bg-fx" aria-hidden="true">
      <svg className="lp-bg-net" viewBox="0 0 100 100" preserveAspectRatio="none">
        <line x1="6" y1="14" x2="24" y2="34" />
        <line x1="24" y1="34" x2="14" y2="58" />
        <line x1="64" y1="26" x2="82" y2="48" />
        <line x1="82" y1="48" x2="72" y2="76" />
      </svg>
      {PARTICLES.map((p, i) => (
        <motion.span
          key={i}
          className="lp-bg-dot"
          style={{ left: p.left, top: p.top, width: p.size, height: p.size }}
          initial={{ opacity: p.opacity }}
          animate={
            reduced
              ? { opacity: p.opacity }
              : {
                  x: [0, p.dx, 0],
                  y: [0, p.dy, 0],
                  opacity: [p.opacity, Math.min(0.45, p.opacity * 1.5), p.opacity],
                }
          }
          transition={
            reduced
              ? undefined
              : { duration: p.dur, delay: i * 1.4, repeat: Infinity, ease: 'easeInOut' }
          }
        />
      ))}
    </div>
  );
}
