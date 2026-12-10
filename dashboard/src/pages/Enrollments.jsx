import { useEffect, useState } from 'react';
import { api } from '../api';

export default function Enrollments() {
  const [items, setItems] = useState([]);
  const [rawToken, setRawToken] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  function load() {
    api('/api/enrollments')
      .then((res) => setItems(res.items))
      .catch((err) => setError(err.message));
  }

  useEffect(load, []);

  async function createToken() {
    setBusy(true);
    setError(null);
    try {
      const res = await api('/api/enrollments', { method: 'POST' });
      setRawToken(res.token);
      setCopied(false);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function cancel(id) {
    setError(null);
    try {
      await api(`/api/enrollments/${id}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function copyToken() {
    try {
      await navigator.clipboard.writeText(rawToken);
      setCopied(true);
    } catch {
      setError('Clipboard unavailable — select the token manually');
    }
  }

  return (
    <>
      <h1>Enrollments</h1>
      {error && <div className="error-box">{error}</div>}

      {rawToken && (
        <div className="info-box">
          <strong>One-time enrollment token</strong> — copy it now, it is never shown again.
          <div className="mono" style={{ margin: '8px 0' }}>
            {rawToken}
          </div>
          <button className="btn btn-small" onClick={copyToken}>
            {copied ? 'Copied ✓' : 'Copy'}
          </button>
          <button className="btn btn-small btn-ghost" onClick={() => setRawToken(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="toolbar">
        <button className="btn" onClick={createToken} disabled={busy}>
          {busy ? 'Creating…' : 'Create enrollment token'}
        </button>
        <span className="muted">Tokens expire after 10 minutes and work exactly once.</span>
      </div>

      <div className="panel">
        <table>
          <thead>
            <tr>
              <th>Created</th>
              <th>Expires</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((t) => (
              <tr key={t.id}>
                <td className="muted">{new Date(t.createdAt).toLocaleString()}</td>
                <td className="muted">{new Date(t.expiresAt).toLocaleString()}</td>
                <td style={{ textAlign: 'right' }}>
                  <button className="btn btn-small btn-danger" onClick={() => cancel(t.id)}>
                    Cancel
                  </button>
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td colSpan={3} className="muted">
                  No outstanding invitations.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
