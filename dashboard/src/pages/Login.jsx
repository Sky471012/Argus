import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import Navbar from '../components/landing/Navbar';
import BgFX from '../components/landing/BgFX';
import PasswordInput from '../components/PasswordInput';

export default function Login() {
  const { login, user } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  if (user) {
    navigate('/devices', { replace: true });
    return null;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(email, password);
      navigate('/devices', { replace: true });
    } catch (err) {
      const details = Array.isArray(err.details) ? `: ${err.details.join('; ')}` : '';
      setError(err.message + details);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="landing auth-page">
      <BgFX />
      <Navbar />
      <main className="auth-main">
        <form className="form panel" onSubmit={handleSubmit}>
          <h1>ARGUS</h1>
          <p className="muted">Sign in to the monitoring console</p>
          <label htmlFor="email">Email</label>
          <input
            id="email"
            className="input"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <label htmlFor="password">Password</label>
          <PasswordInput
            id="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <div style={{ marginTop: 18 }}>
            <button className="btn" type="submit" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </div>
          {error && <div className="error-box">{error}</div>}
          <p className="muted" style={{ marginTop: 14 }}>
            No account yet? <Link to="/register">Create one</Link>
          </p>
        </form>
      </main>
    </div>
  );
}
