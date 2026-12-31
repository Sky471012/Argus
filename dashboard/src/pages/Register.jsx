import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import Navbar from '../components/landing/Navbar';
import BgFX from '../components/landing/BgFX';
import PasswordInput from '../components/PasswordInput';

export default function Register() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', orgName: '', email: '', password: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  function set(field) {
    return (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const details =
          data && data.error && Array.isArray(data.error.details)
            ? `: ${data.error.details.join('; ')}`
            : '';
        throw new Error((data && data.error && data.error.message) || `Registration failed (${res.status})${details}`);
      }
      // Register returns a token — reuse the login flow to store the session.
      await login(form.email, form.password);
      navigate('/devices', { replace: true });
    } catch (err) {
      setError(err.message);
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
          <p className="muted">Create your organization account</p>
          <label htmlFor="name">Your name</label>
          <input id="name" className="input" value={form.name} onChange={set('name')} required maxLength={80} />
          <label htmlFor="orgName">Organization</label>
          <input
            id="orgName"
            className="input"
            value={form.orgName}
            onChange={set('orgName')}
            required
            maxLength={80}
            placeholder="e.g. Acme Corp"
          />
          <label htmlFor="email">Email</label>
          <input
            id="email"
            className="input"
            type="email"
            autoComplete="username"
            value={form.email}
            onChange={set('email')}
            required
          />
          <label htmlFor="password">Password</label>
          <PasswordInput
            id="password"
            autoComplete="new-password"
            value={form.password}
            onChange={set('password')}
            required
            minLength={8}
          />
          <div style={{ marginTop: 18 }}>
            <button className="btn" type="submit" disabled={busy}>
              {busy ? 'Creating…' : 'Create account'}
            </button>
          </div>
          {error && <div className="error-box">{error}</div>}
          <p className="muted" style={{ marginTop: 14 }}>
            Already have an account? <Link to="/login">Sign in</Link>
          </p>
        </form>
      </main>
    </div>
  );
}
