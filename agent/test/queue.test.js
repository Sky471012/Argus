'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { QueueStore } = require('../src/queue/store');

function tmpFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-queue-'));
  return path.join(dir, 'queue.json');
}

test('enqueue/peek/ack is FIFO', () => {
  const q = new QueueStore({ filePath: tmpFile(), max: 10 });
  q.enqueue({ type: 'a', n: 1 });
  q.enqueue({ type: 'a', n: 2 });
  q.enqueue({ type: 'a', n: 3 });

  const batch = q.peek(2);
  assert.deepEqual(batch.map((i) => i.n), [1, 2]);
  assert.equal(q.size, 3, 'peek does not remove');

  q.ack(2);
  assert.equal(q.size, 1);
  assert.equal(q.peek(10)[0].n, 3, 'oldest remaining is next');
});

test('queue survives a restart (durable persistence)', () => {
  const file = tmpFile();
  const q1 = new QueueStore({ filePath: file, max: 100 });
  q1.enqueue({ type: 'metrics', v: 1 });
  q1.enqueue({ type: 'metrics', v: 2 });

  const q2 = new QueueStore({ filePath: file, max: 100 });
  assert.equal(q2.size, 2);
  assert.equal(q2.peek(1)[0].v, 1, 'order preserved across restart');
});

test('capacity cap drops the oldest items', () => {
  const q = new QueueStore({ filePath: tmpFile(), max: 3 });
  for (let i = 1; i <= 5; i++) q.enqueue({ i });
  assert.equal(q.size, 3);
  assert.deepEqual(q.peek(3).map((x) => x.i), [3, 4, 5], 'oldest dropped first');
  assert.equal(q.dropped, 2);
});

test('ack removes exactly n items', () => {
  const q = new QueueStore({ filePath: tmpFile(), max: 10 });
  for (let i = 1; i <= 4; i++) q.enqueue({ i });
  q.ack(0);
  assert.equal(q.size, 4, 'ack(0) is a no-op');
  q.ack(10);
  assert.equal(q.size, 0, 'ack(n>size) drains everything');
});

test('corrupt queue file yields an empty queue instead of crashing', () => {
  const file = tmpFile();
  fs.writeFileSync(file, '{not json');
  const q = new QueueStore({ filePath: file, max: 10 });
  assert.equal(q.size, 0);
  q.enqueue({ ok: true });
  assert.equal(q.size, 1);
  // file is now valid again
  const reloaded = new QueueStore({ filePath: file, max: 10 });
  assert.equal(reloaded.size, 1);
});
