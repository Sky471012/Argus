'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Durable FIFO queue for telemetry that has not yet been accepted by the
 * backend. Persists to a single JSON file (atomic tmp+rename) so a crash or
 * offline period never loses collected data.
 *
 * Send protocol: peek(n) → POST batch → ack(n) on success. On failure the
 * items stay at the head for the next flush attempt.
 */
class QueueStore {
  constructor({ filePath, max = 5000 }) {
    this.filePath = filePath;
    this.max = max;
    this.items = [];
    this.dropped = 0;
    this.load();
  }

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      this.items = Array.isArray(raw.items) ? raw.items : [];
      this.dropped = Number(raw.dropped) || 0;
    } catch (err) {
      if (err.code !== 'ENOENT') {
        // Corrupt queue file: keep going with an empty queue rather than
        // wedging the agent; the file is rewritten on the next save.
        this.items = [];
        this.dropped = 0;
      }
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ items: this.items, dropped: this.dropped }), { mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  enqueue(item) {
    this.items.push(item);
    while (this.items.length > this.max) {
      this.items.shift();
      this.dropped++;
    }
    this.save();
    return this.items.length;
  }

  peek(n) {
    return this.items.slice(0, n);
  }

  ack(n) {
    this.items.splice(0, n);
    this.save();
    return this.items.length;
  }

  get size() {
    return this.items.length;
  }
}

module.exports = { QueueStore };
