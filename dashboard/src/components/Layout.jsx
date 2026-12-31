import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import Navbar from './landing/Navbar';
import { IconBell, IconDashboard, IconKey, IconList, IconRadar } from './landing/icons';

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
    <div className="shell">
      <Navbar />
      <div className="dash-frame">
        <aside className="dash-side">
          <nav aria-label="Dashboard">
            {canViewDevices && (
              <NavLink to="/devices">
                <IconDashboard width={16} height={16} />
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
          <div className="dash-user">
            <div className="dash-user-info">
              <span className="dash-user-name" title={user.name}>
                {user.name}
              </span>
              <span className="role-pill">{user.role}</span>
            </div>
            <button className="btn btn-ghost" onClick={handleLogout}>
              Sign out
            </button>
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
