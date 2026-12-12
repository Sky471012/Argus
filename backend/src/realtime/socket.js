'use strict';

const { Server } = require('socket.io');
const { verifyToken } = require('../lib/tokens');
const { subscribe } = require('./bus');
const User = require('../models/User');

const ORG_ROOM = (orgId) => `org:${orgId}`;

/**
 * Attaches Socket.IO to the HTTP server.
 *
 * Handshake auth: { auth: { token: <jwt> } }. The user is re-read from the
 * database at connect time (same principle as HTTP middleware — role/status
 * changes apply immediately, not at token expiry). Events are only ever
 * delivered to the room of the authenticated org.
 *
 * Returns { io, close } — close() unsubscribes the bus and shuts IO down.
 */
function attachSocket(httpServer, { env, logger }) {
  const io = new Server(httpServer, {
    cors: { origin: env.corsOrigins, methods: ['GET', 'POST'] },
    // Keep payload tiny — events are small JSON objects.
    maxHttpBufferSize: 64 * 1024,
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth && socket.handshake.auth.token;
      if (!token) return next(new Error('UNAUTHENTICATED'));

      const payload = verifyToken(env, token);
      const user = await User.findById(payload.sub);
      if (!user) return next(new Error('UNAUTHENTICATED'));
      if (user.status !== 'active') return next(new Error('UNAUTHENTICATED'));
      if (String(user.orgId) !== payload.orgId) return next(new Error('UNAUTHENTICATED'));

      socket.data.user = {
        id: String(user._id),
        orgId: String(user.orgId),
        role: user.role,
        name: user.name,
      };
      next();
    } catch {
      next(new Error('UNAUTHENTICATED'));
    }
  });

  io.on('connection', (socket) => {
    const { orgId, role, name } = socket.data.user;
    socket.join(ORG_ROOM(orgId));
    logger.debug('socket connected', { orgId, role, name });
    socket.on('disconnect', () => logger.debug('socket disconnected', { orgId }));
  });

  // Fan bus events out to the owning org's room only.
  const unsubscribers = [
    subscribe('metrics:new', ({ orgId, deviceId, points }) => {
      io.to(ORG_ROOM(orgId)).emit('metrics:new', { deviceId, points });
    }),
    subscribe('device:changed', ({ orgId, device }) => {
      io.to(ORG_ROOM(orgId)).emit('device:changed', { device });
    }),
    subscribe('device:seen', ({ orgId, deviceId, lastSeenAt }) => {
      io.to(ORG_ROOM(orgId)).emit('device:seen', { deviceId, lastSeenAt });
    }),
    subscribe('alert:new', ({ orgId, alert }) => {
      io.to(ORG_ROOM(orgId)).emit('alert:new', { alert });
    }),
    subscribe('alert:updated', ({ orgId, alert }) => {
      io.to(ORG_ROOM(orgId)).emit('alert:updated', { alert });
    }),
  ];

  return {
    io,
    close: () =>
      new Promise((resolve) => {
        for (const off of unsubscribers) off();
        io.close(() => resolve());
      }),
  };
}

module.exports = { attachSocket, ORG_ROOM };
