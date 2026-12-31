import { createContext, useContext, useEffect, useState } from 'react';
import { api, clearSession, getStoredUser, getToken, setSession } from './api';
import { connectSocket, disconnectSocket } from './socket';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => getStoredUser());
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Validate the stored token once on load; /me reflects role/status changes.
    const token = getToken();
    if (!token) {
      setReady(true);
      return;
    }
    api('/api/auth/me')
      .then((res) => {
        setUser({ ...res.user, org: res.org });
        connectSocket();
      })
      .catch(() => {
        clearSession();
        setUser(null);
      })
      .finally(() => setReady(true));
  }, []);

  async function login(email, password) {
    const res = await api('/api/auth/login', { method: 'POST', body: { email, password }, token: null });
    const nextUser = { ...res.user, org: res.org };
    setSession(res.token, nextUser);
    setUser(nextUser);
    connectSocket();
    return nextUser;
  }

  function logout() {
    clearSession();
    disconnectSocket();
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, ready, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
