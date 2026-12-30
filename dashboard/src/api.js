const TOKEN_KEY = 'argus.token';
const USER_KEY = 'argus.user';

// Same-origin by default (Vercel rewrites /api → backend). Set VITE_API_URL
// at build time to point the dashboard straight at the backend instead.
const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function getStoredUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY));
  } catch {
    return null;
  }
}

/**
 * fetch wrapper: attaches the bearer token, parses JSON, and throws an
 * Error carrying { status, code, details } on non-2xx responses.
 */
export async function api(path, { method = 'GET', body, token = getToken() } = {}) {
  const res = await fetch(API_BASE + path, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }

  if (!res.ok) {
    const err = new Error((data && data.error && data.error.message) || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data && data.error ? data.error.code : undefined;
    err.details = data && data.error ? data.error.details : undefined;
    if (res.status === 401) clearSession();
    throw err;
  }
  return data;
}
