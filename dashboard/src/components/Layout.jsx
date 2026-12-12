import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';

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
      <header className="topbar">
        <div className="brand">ARGUS</div>
        <nav>
          {canViewDevices && <NavLink to="/devices">Devices</NavLink>}
          {canViewDevices && <NavLink to="/alerts">Alerts</NavLink>}
          {canViewDevices && <NavLink to="/rules">Rules</NavLink>}
          {user.role === 'admin' && <NavLink to="/enrollments">Enrollments</NavLink>}
          {canViewAudit && <NavLink to="/audit">Audit</NavLink>}
        </nav>
        <div className="topbar-right">
          <span className="who">
            {user.name} <span className="role-pill">{user.role}</span>
          </span>
          <button className="btn btn-ghost" onClick={handleLogout}>
            Sign out
          </button>
        </div>
      </header>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
