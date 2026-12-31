import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth';
import { LogoFull } from './Logo';
import {
  IconActivity,
  IconDashboard,
  IconDownload,
  IconInfo,
  IconLogOut,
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

function scrollToSectionHeading(id) {
  const sec = document.getElementById(id);
  const target = (sec && sec.querySelector('.lp-sec-head')) || sec;
  if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export default function Navbar() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { user, logout } = useAuth();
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
    if (onLanding) {
      scrollToSectionHeading(id);
      window.history.replaceState(null, '', `#${id}`);
    } else {
      navigate('/');
      window.setTimeout(() => scrollToSectionHeading(id), 80);
    }
  }

  function goHome(e) {
    if (!onLanding) return;
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleSignOut() {
    logout();
    setOpen(false);
    navigate('/');
  }

  const authActions = user ? (
    <>
      <Link to="/devices" className="btn">
        <IconDashboard width={14} height={14} />
        Go to Dashboard
      </Link>
      <button type="button" className="btn btn-ghost" onClick={handleSignOut}>
        <IconLogOut width={14} height={14} />
        Sign out
      </button>
    </>
  ) : (
    <>
      <Link to="/login" className="lp-nav-signin">
        Sign In
      </Link>
      <Link to="/register" className="btn">
        Get Started
      </Link>
    </>
  );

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
        <div className="lp-nav-actions">{authActions}</div>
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
        <div className="lp-nav-mobile-actions">{authActions}</div>
      </div>
    </header>
  );
}
