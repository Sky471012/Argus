import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth';
import { LogoFull } from './Logo';
import { IconMenu, IconX } from './icons';

const SECTIONS = [
  { id: 'features', label: 'Features' },
  { id: 'how-it-works', label: 'How It Works' },
  { id: 'security', label: 'Security' },
  { id: 'about', label: 'About' },
];

export default function Navbar() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const onLanding = location.pathname === '/';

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
          <LogoFull height={26} />
        </Link>
        <nav className="lp-nav-links" aria-label="Primary">
          {SECTIONS.map((s) => (
            <a key={s.id} href={`#${s.id}`} onClick={(e) => goSection(e, s.id)}>
              {s.label}
            </a>
          ))}
          <Link to="/download" className="lp-nav-download">
            Download
          </Link>
        </nav>
        <div className="lp-nav-actions">
          <Link to="/login" className="lp-nav-signin">
            Sign In
          </Link>
          <Link to="/register" className="btn lp-btn-nav">
            Get Started
          </Link>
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
        {SECTIONS.map((s) => (
          <a key={s.id} href={`#${s.id}`} onClick={(e) => goSection(e, s.id)}>
            {s.label}
          </a>
        ))}
        <Link to="/download">Download Agent</Link>
        <Link to="/login" className="lp-nav-signin">
          Sign In
        </Link>
        <Link to="/register" className="btn">
          Get Started
        </Link>
        {user && (
          <Link to="/devices" className="lp-nav-console">
            Open console →
          </Link>
        )}
      </div>
    </header>
  );
}
