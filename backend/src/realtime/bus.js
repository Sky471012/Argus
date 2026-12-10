'use strict';

const { EventEmitter } = require('events');

/**
 * In-process event bus between request/worker code and the Socket.IO layer.
 * Publishers never touch sockets directly — they publish here; socket.js
 * fans events out to each org's room. Keeps realtime testable in isolation
 * and avoids circular imports between routes and the socket server.
 *
 * Events:
 *   metrics:new    { orgId, deviceId, points }
 *   device:changed { orgId, device }
 *   device:seen    { orgId, deviceId, lastSeenAt }
 *   alert:new      { orgId, alert }            (Phase 7)
 */
const bus = new EventEmitter();
bus.setMaxListeners(50);

function publish(event, payload) {
  bus.emit(event, payload);
}

function subscribe(event, handler) {
  bus.on(event, handler);
  return () => bus.off(event, handler);
}

module.exports = { publish, subscribe, bus };
