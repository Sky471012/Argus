import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogoText } from './Logo';
import { IconGithub } from './icons';

export default function Footer() {
  const location = useLocation();
  const navigate = useNavigate();
  const onLanding = location.pathname === '/';

  function goSection(e, id) {
    e.preventDefault();
    const scroll = () => {
      const sec = document.getElementById(id);
      const target = (sec && sec.querySelector('.lp-sec-head')) || sec;
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    if (onLanding) {
      scroll();
    } else {
      navigate('/');
      window.setTimeout(scroll, 80);
    }
  }

  return (
    <footer className="lp-footer">
      <div className="lp-footer-inner">
        <div className="lp-footer-brand">
          <LogoText height={22} />
          <p className="lp-footer-desc">
            Endpoint monitoring and threat detection — real-time telemetry, configurable detection
            rules and AI-assisted investigation from one console.
          </p>
        </div>
        <div>
          <h4>Features</h4>
          <ul className="lp-footer-links">
            <li>
              <a href="#features" onClick={(e) => goSection(e, 'features')}>
                Features
              </a>
            </li>
            <li>
              <a href="#how-it-works" onClick={(e) => goSection(e, 'how-it-works')}>
                How It Works
              </a>
            </li>
            <li>
              <a href="#about" onClick={(e) => goSection(e, 'about')}>
                About
              </a>
            </li>
            <li>
              <Link to="/download">Download Agent</Link>
            </li>
          </ul>
        </div>
        <div>
          <h4>Security</h4>
          <ul className="lp-footer-links">
            <li>
              <a href="#security" onClick={(e) => goSection(e, 'security')}>
                Security model
              </a>
            </li>
            <li>
              <Link to="/download">Agent install guide</Link>
            </li>
            <li>
              <Link to="/register">Get Started</Link>
            </li>
            <li>
              <Link to="/login">Sign In</Link>
            </li>
          </ul>
        </div>
        <div>
          <h4>Resources</h4>
          <ul className="lp-footer-links">
            <li>
              <a
                href="https://github.com/Sky471012/Argus"
                target="_blank"
                rel="noreferrer"
                className="lp-footer-gh"
              >
                <IconGithub width={16} height={16} /> GitHub
              </a>
            </li>
          </ul>
        </div>
      </div>
      <div className="lp-footer-bottom">
        <span>© 2026 Argus. Endpoint monitoring &amp; threat detection.</span>
        <span className="lp-footer-bottom-note">Open source · MIT</span>
      </div>
    </footer>
  );
}
