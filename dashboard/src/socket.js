import { io } from 'socket.io-client';
import { getToken } from './api';

let socket = null;

// Same-origin by default (proxied by Vite in dev and by the Vercel rewrite
// in prod). Set VITE_API_URL to connect to a backend on another origin.
const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

/** Connects (or reuses) the authenticated socket. */
export function connectSocket() {
  if (socket && socket.connected) return socket;
  if (socket) socket.disconnect();
  socket = io(API_BASE || '/', {
    auth: { token: getToken() },
    autoConnect: false,
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
  });
  socket.connect();
  return socket;
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}
