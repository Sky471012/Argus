import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { Pagination, SearchBox, useListPage } from '../components/ListTools';
import { IconRadar } from '../components/landing/icons';

const TYPES = ['threshold', 'process_match', 'device_offline'];
const SEVERITIES = ['low', 'medium', 'high', 'critical'];

const EMPTY = {
  name: '',
  type: 'threshold',
  severity: 'medium',
  description: '',
  config: { metric: 'cpuPct', threshold: 90, forSamples: 3 },
};

function defaultConfig(type) {
  if (type === 'threshold') return { metric: 'cpuPct', threshold: 90, forSamples: 3 };
  if (type === 'process_match') return { names: ['mimikatz.exe'] };
  return { minutes: 15 };
}

function configSummary(rule) {
  const c = rule.config || {};
  if (rule.type === 'threshold') return `${c.metric} > ${c.threshold}% for ${c.forSamples} sample(s)`;
  if (rule.type === 'process_match') return (c.names || []).join(', ');
  if (rule.type === 'device_offline') return `no heartbeat for ${c.minutes} min`;
  return '';
}

export default function Rules() {
  const { user } = useAuth();
  const isAdmin = user.role === 'admin';
  const [rules, setRules] = useState([]);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');
  const [form, setForm] = useState(null); // null = closed
  const [editingId, setEditingId] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api('/api/rules')
      .then((res) => setRules(res.rules))
      .catch((err) => setError(err.message));
  }, []);

  useEffect(load, [load]);

  function setField(key, value) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function setConfig(key, value) {
    setForm((f) => ({ ...f, config: { ...f.config, [key]: value } }));
  }

  function openCreate() {
    setEditingId(null);
    setForm({ ...EMPTY, config: { ...EMPTY.config } });
  }

  function openEdit(rule) {
    setEditingId(rule.id);
    setForm({
      name: rule.name,
      type: rule.type,
      severity: rule.severity,
      description: rule.description || '',
      config: { ...rule.config },
    });
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = {
        name: form.name,
        type: form.type,
        severity: form.severity,
        description: form.description || undefined,
        config: form.config,
      };
      if (editingId) {
        await api(`/api/rules/${editingId}`, { method: 'PATCH', body });
      } else {
        await api('/api/rules', { method: 'POST', body });
      }
      setForm(null);
      setEditingId(null);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function toggle(rule) {
    setError(null);
    try {
      await api(`/api/rules/${rule.id}`, { method: 'PATCH', body: { enabled: !rule.enabled } });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove(rule) {
    if (!window.confirm(`Delete rule “${rule.name}”? Existing alerts keep their snapshots.`)) return;
    setError(null);
    try {
      await api(`/api/rules/${rule.id}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  const { filtered, pageItems, page, totalPages, setPage, rangeLabel } = useListPage(
    rules,
    query,
    (r) => `${r.name} ${r.type} ${r.severity} ${r.description || ''} ${configSummary(r)}`
  );

  return (
    <>
      <h1>
        <IconRadar width={20} height={20} className="page-title-icon" /> Detection rules
      </h1>
      {error && <div className="error-box">{error}</div>}
      <div className="toolbar">
        {isAdmin && (
          <button className="btn" onClick={form ? () => setForm(null) : openCreate}>
            {form ? 'Cancel' : 'New rule'}
          </button>
        )}
        <SearchBox value={query} onChange={setQuery} placeholder="Search name, type, description…" />
        <span className="muted">
          {rules.filter((r) => r.enabled).length} of {rules.length} enabled
          {query && ` · ${filtered.length} match${filtered.length === 1 ? '' : 'es'}`}
        </span>
      </div>

      {form && (
        <form className="form form-wide" onSubmit={submit}>
          <h3 style={{ margin: '0 0 4px' }}>{editingId ? 'Edit rule' : 'New rule'}</h3>
          <div className="form-grid">
            <div>
              <label>Name</label>
              <input
                className="input"
                value={form.name}
                onChange={(e) => setField('name', e.target.value)}
                required
                maxLength={80}
              />
            </div>
            <div>
              <label>Type</label>
              <select
                className="input"
                value={form.type}
                onChange={(e) => setField('type', e.target.value)}
                disabled={!!editingId}
              >
                {TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label>Severity</label>
              <select
                className="input"
                value={form.severity}
                onChange={(e) => setField('severity', e.target.value)}
              >
                {SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label>Description</label>
          <input
            className="input"
            value={form.description}
            onChange={(e) => setField('description', e.target.value)}
            maxLength={300}
            placeholder="optional"
          />

          <label>Condition</label>
          {form.type === 'threshold' && (
            <div className="form-grid">
              <div>
                <label>Metric</label>
                <select
                  className="input"
                  value={form.config.metric}
                  onChange={(e) => setConfig('metric', e.target.value)}
                >
                  <option value="cpuPct">CPU %</option>
                  <option value="memUsedPct">Memory %</option>
                </select>
              </div>
              <div>
                <label>Threshold (%)</label>
                <input
                  className="input"
                  type="number"
                  min="1"
                  max="100"
                  value={form.config.threshold}
                  onChange={(e) => setConfig('threshold', Number(e.target.value))}
                  required
                />
              </div>
              <div>
                <label>Consecutive samples</label>
                <input
                  className="input"
                  type="number"
                  min="1"
                  max="60"
                  value={form.config.forSamples}
                  onChange={(e) => setConfig('forSamples', Number(e.target.value))}
                  required
                />
              </div>
            </div>
          )}
          {form.type === 'process_match' && (
            <div>
              <label>Process names (comma-separated, case-insensitive)</label>
              <input
                className="input"
                value={(form.config.names || []).join(', ')}
                onChange={(e) =>
                  setConfig(
                    'names',
                    e.target.value
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean)
                  )
                }
                placeholder="mimikatz.exe, psexec.exe"
                required
              />
            </div>
          )}
          {form.type === 'device_offline' && (
            <div>
              <label>Minutes without heartbeat</label>
              <input
                className="input"
                type="number"
                min="1"
                max="1440"
                value={form.config.minutes}
                onChange={(e) => setConfig('minutes', Number(e.target.value))}
                required
              />
            </div>
          )}

          <div style={{ marginTop: 16 }}>
            <button className="btn" type="submit" disabled={busy}>
              {busy ? 'Saving…' : editingId ? 'Save changes' : 'Create rule'}
            </button>
          </div>
        </form>
      )}

      <div className="panel">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Type</th>
              <th>Severity</th>
              <th>Condition</th>
              <th>Enabled</th>
              {isAdmin && <th />}
            </tr>
          </thead>
          <tbody>
            {pageItems.map((r) => (
              <tr key={r.id}>
                <td>
                  <strong>{r.name}</strong>
                  {r.description && <div className="muted">{r.description}</div>}
                </td>
                <td className="mono muted">{r.type}</td>
                <td>
                  <span className={`badge sev-${r.severity}`}>{r.severity}</span>
                </td>
                <td className="muted mono">{configSummary(r)}</td>
                <td>
                  <span className={`badge status-${r.enabled ? 'resolved' : 'open'}`}>
                    {r.enabled ? 'on' : 'off'}
                  </span>
                </td>
                {isAdmin && (
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <button className="btn btn-small btn-ghost" onClick={() => toggle(r)}>
                      {r.enabled ? 'Disable' : 'Enable'}
                    </button>
                    <button className="btn btn-small" onClick={() => openEdit(r)}>
                      Edit
                    </button>
                    <button className="btn btn-small btn-danger" onClick={() => remove(r)}>
                      Delete
                    </button>
                  </td>
                )}
              </tr>
            ))}
            {pageItems.length === 0 && (
              <tr>
                <td colSpan={6} className="muted">
                  {query ? 'No rules match.' : 'No rules.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {rules.length > 0 && (
        <Pagination page={page} totalPages={totalPages} setPage={setPage} rangeLabel={rangeLabel} />
      )}
    </>
  );
}
