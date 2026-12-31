import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import BgFX from './landing/BgFX';
import { LogoFull } from './landing/Logo';
import {
  IconActivity,
  IconBell,
  IconDownload,
  IconInfo,
  IconKey,
  IconList,
  IconLogOut,
  IconMonitor,
  IconRadar,
  IconShieldCheck,
  IconTerminal,
} from './landing/icons';

const NAV_SECTIONS = [
  { hash: '#features', label: 'Features', Icon: IconActivity },
  { hash: '#how-it-works', label: 'How It Works', Icon: IconTerminal },
  { hash: '#security', label: 'Security', Icon: IconShieldCheck },
  { hash: '#about', label: 'About', Icon: IconInfo },
];

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate('/login');
  }

  const canViewDevices = user.role === 'admin' || user.role === 'analyst';
  const canViewAudit = canViewDevices;

  return (
    <div className="shell ambient-bg">
      <BgFX />
      <div className="dash-frame">
        <aside className="dash-side">
          <Link to="/" className="dash-brand" aria-label="Argus home">
            <LogoFull height={22} />
          </Link>

          <div className="dash-side-group">
            <div className="dash-side-title">Dashboard</div>
            <nav aria-label="Dashboard">
              {canViewDevices && (
                <NavLink to="/devices">
                  <IconMonitor width={16} height={16} />
                  Devices
                </NavLink>
              )}
              {canViewDevices && (
                <NavLink to="/alerts">
                  <IconBell width={16} height={16} />
                  Alerts
                </NavLink>
              )}
              {canViewDevices && (
                <NavLink to="/rules">
                  <IconRadar width={16} height={16} />
                  Rules
                </NavLink>
              )}
              {user.role === 'admin' && (
                <NavLink to="/enrollments">
                  <IconKey width={16} height={16} />
                  Enrollments
                </NavLink>
              )}
              {canViewAudit && (
                <NavLink to="/audit">
                  <IconList width={16} height={16} />
                  Audit
                </NavLink>
              )}
            </nav>
          </div>

          <div className="dash-side-group">
            <div className="dash-side-title">Explore</div>
            <nav aria-label="Explore">
              {NAV_SECTIONS.map(({ hash, label, Icon }) => (
                <Link key={hash} to={`/${hash}`}>
                  <Icon width={16} height={16} />
                  {label}
                </Link>
              ))}
              <Link to="/download">
                <IconDownload width={16} height={16} />
                Download
              </Link>
            </nav>
          </div>

          <div className="dash-user">
            <div
              className="dash-user-card"
              tabIndex={0}
              aria-label={`${user.name}, ${user.email}, ${user.role}, ${user.org?.name || 'no organization'}`}
            >
              <div className="dash-user-info">
                <span className="dash-user-name">{user.name}</span>
                <span className="role-pill">{user.role}</span>
              </div>
              <div className="dash-user-pop" role="tooltip">
                <span className="dash-user-pop-name">{user.name}</span>
                <span className="dash-user-pop-email">{user.email}</span>
                <span className="dash-user-pop-role">{user.role}</span>
                <span className="dash-user-pop-org">
                  <span className="dash-user-pop-org-label">Organization</span>
                  <span className="dash-user-pop-org-value">{user.org?.name || '—'}</span>
                </span>
              </div>
            </div>
            <button className="btn btn-ghost" onClick={handleLogout} aria-label="Sign out">
              <IconLogOut width={14} height={14} />
              <span className="dash-side-btn-label">Sign out</span>
            </button>
          </div>

          <div className="dash-side-copy">
            <span className="dash-side-copy-c">©</span> 2026 Argus
          </div>
        </aside>
        <main className="dash-main">
          <div className="content">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
