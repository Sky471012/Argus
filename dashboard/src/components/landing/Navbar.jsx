import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth';
import { LogoFull } from './Logo';
import {
  IconActivity,
  IconDownload,
  IconInfo,
  IconMenu,
  IconShieldCheck,
  IconTerminal,
  IconX,
} from './icons';

const SECTIONS = [
  { id: 'features', label: 'Features', Icon: IconActivity },
  { id: 'how-it-works', label: 'How It Works', Icon: IconTerminal },
  { id: 'security', label: 'Security', Icon: IconShieldCheck },
  { id: 'about', label: 'About', Icon: IconInfo },
];

const DASH_ROUTES = ['/devices', '/alerts', '/rules', '/enrollments', '/audit'];

export default function Navbar() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const onLanding = location.pathname === '/';
  const onDash = DASH_ROUTES.some((r) => location.pathname.startsWith(r));

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [location]);

  function goSection(e, id) {
    e.preventDefault();
    setOpen(false);
    const scroll = () => {
      const el = document.getElementById(id);
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    };
    if (onLanding) {
      scroll();
      window.history.replaceState(null, '', `#${id}`);
    } else {
      navigate('/');
      window.setTimeout(scroll, 80);
    }
  }

  function goHome(e) {
    if (!onLanding) return;
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <header className={`lp-nav${scrolled ? ' is-scrolled' : ''}${open ? ' is-open' : ''}`}>
      <div className="lp-nav-inner">
        <Link to="/" className="lp-nav-brand" onClick={goHome} aria-label="Argus home">
          <LogoFull height={24} />
        </Link>
        <nav className="lp-nav-links" aria-label="Primary">
          {SECTIONS.map(({ id, label, Icon }) => (
            <a key={id} href={`#${id}`} onClick={(e) => goSection(e, id)}>
              <Icon width={15} height={15} />
              {label}
            </a>
          ))}
          <Link to="/download">
            <IconDownload width={15} height={15} />
            Download
          </Link>
        </nav>
        <div className="lp-nav-actions">
          {!user && (
            <>
              <Link to="/login" className="lp-nav-signin">
                Sign In
              </Link>
              <Link to="/register" className="btn">
                Get Started
              </Link>
            </>
          )}
          {user && !onDash && (
            <Link to="/devices" className="btn">
              Go to Dashboard
            </Link>
          )}
          <button
            type="button"
            className="lp-burger"
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <IconX width={18} height={18} /> : <IconMenu width={18} height={18} />}
          </button>
        </div>
      </div>
      <div className="lp-nav-mobile">
        {SECTIONS.map(({ id, label, Icon }) => (
          <a key={id} href={`#${id}`} onClick={(e) => goSection(e, id)}>
            <Icon width={16} height={16} />
            {label}
          </a>
        ))}
        <Link to="/download">
          <IconDownload width={16} height={16} />
          Download Agent
        </Link>
        {(!user || !onDash) && (
          <div className="lp-nav-mobile-actions">
            {!user && (
              <>
                <Link to="/login" className="lp-nav-signin">
                  Sign In
                </Link>
                <Link to="/register" className="btn">
                  Get Started
                </Link>
              </>
            )}
            {user && !onDash && (
              <Link to="/devices" className="btn">
                Go to Dashboard
              </Link>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
