import { Link } from 'react-router-dom';
import Reveal from './Reveal';

export default function FinalCTA() {
  return (
    <section className="lp-sec" aria-labelledby="cta-title">
      <Reveal>
        <div className="lp-cta">
          <h2 id="cta-title">Your Endpoints. Your Visibility. Your Control.</h2>
          <p>
            Take control of your endpoint security with centralized monitoring and intelligent threat
            detection.
          </p>
          <div className="lp-cta-actions">
            <Link to="/register" className="btn lp-btn-lg">
              Get Started
            </Link>
            <Link to="/login" className="btn btn-ghost lp-btn-lg">
              Sign In
            </Link>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
