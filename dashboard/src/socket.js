import { io } from 'socket.io-client';
import { getToken } from './api';

let socket = null;

/** Connects (or reuses) the authenticated socket. Same-origin via Vite proxy. */
export function connectSocket() {
  if (socket && socket.connected) return socket;
  if (socket) socket.disconnect();
  socket = io('/', {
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
