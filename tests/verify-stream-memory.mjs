/* Synthetic streams only; observe live promise subscriptions without heap snapshots. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = new TextDecoder('utf-8', { fatal: true }).decode(
  await readFile(new URL('../web/translation-stream.js', import.meta.url)));
const encoder = new TextEncoder();
const frame = (text, finish = null) => encoder.encode('data: ' + JSON.stringify({
  choices: [{ delta: { content: text }, finish_reason: finish }]
}) + '\n\n');
const heartbeat = encoder.encode(': keep-alive\n\n');

function fixture({ chunks = 4096, pending = false, json = false, fetchPending = false } = {}) {
  let subscriptions = 0, maximum = 0, atLastRead = 0, reads = 0, cancelled = 0, released = 0;
  let fetched = 0, networkSignal, timerSequence = 0;
  const timers = new Map(), subscriptionsAtRead = [];
  class ObservedPromise extends Promise {
    then(onFulfilled, onRejected) {
      subscriptions++;
      maximum = Math.max(maximum, subscriptions);
      let active = true;
      const consume = () => { if (active) { active = false; subscriptions--; } };
      return super.then(value => {
        consume();
        return onFulfilled ? onFulfilled(value) : value;
      }, error => {
        consume();
        if (onRejected) return onRejected(error);
        throw error;
      });
    }
  }
  const reader = {
    read() {
      reads++;
      atLastRead = subscriptions;
      subscriptionsAtRead.push(subscriptions);
      if (reads <= chunks) return Promise.resolve({ value: heartbeat, done: false });
      if (pending) return new Promise(() => {});
      if (reads === chunks + 1) return Promise.resolve({ value: frame('synthetic text'), done: false });
      if (reads === chunks + 2) return Promise.resolve({ value: frame('', 'stop'), done: false });
      return Promise.resolve({ done: true });
    },
    cancel() { cancelled++; return Promise.resolve(); },
    releaseLock() { released++; }
  };
  const response = {
    ok: true,
    headers: { get: () => json ? 'application/json' : 'text/event-stream' },
    body: json ? null : { getReader: () => reader },
    json: () => pending ? new Promise(() => {}) : Promise.resolve({
      choices: [{ message: { content: 'synthetic JSON text' }, finish_reason: 'stop' }]
    })
  };
  const context = vm.createContext({
    window: {}, Promise: ObservedPromise, performance, AbortController, TextDecoder,
    setTimeout(callback) { const id = ++timerSequence; timers.set(id, callback); return id; },
    clearTimeout(id) { timers.delete(id); },
    fetch(_url, options) {
      fetched++;
      networkSignal = options.signal;
      return fetchPending ? new Promise(() => {}) : Promise.resolve(response);
    }
  });
  vm.runInContext(source, context);
  return {
    request: options => context.window.ItTranslationStream.request('https://synthetic.invalid', {}, options),
    stats: () => ({ subscriptions, maximum, atLastRead, reads, cancelled, released, fetched,
      aborted: networkSignal && networkSignal.aborted, timers: timers.size, subscriptionsAtRead }),
    timeout() {
      assert.equal(timers.size, 1, 'There is only one request deadline');
      timers.values().next().value();
    }
  };
}

async function flushUntil(predicate) {
  for (let turn = 0; turn < 100000; turn++) {
    if (predicate()) return;
    await Promise.resolve();
  }
  assert.fail('Synthetic transport did not reach the expected wait');
}

{
  const test = fixture();
  const result = await test.request();
  assert.equal(result.text, 'synthetic text', 'Thousands of network chunks preserve the complete response');
  assert.ok(test.stats().atLastRead <= 8,
    `Live promise subscriptions stay bounded during a long stream (observed ${test.stats().atLastRead})`);
  assert.equal(test.stats().cancelled, 1);
  assert.equal(test.stats().timers, 0);
  console.log(`4096-chunk stream: ${test.stats().atLastRead} live promise subscriptions at the final read.`);
}

for (const mode of ['abort', 'timeout']) {
  const test = fixture({ chunks: 4096, pending: true });
  const controller = new AbortController();
  const request = test.request({ signal: controller.signal });
  const rejected = assert.rejects(request, mode === 'abort' ? { name: 'AbortError' } : /超时/);
  await flushUntil(() => test.stats().reads === 4097);
  assert.ok(test.stats().atLastRead <= 8,
    'A pending read retains a constant number of promise subscriptions after many chunks');
  if (mode === 'abort') controller.abort();
  else test.timeout();
  await rejected;
  assert.equal(test.stats().cancelled, 1, `${mode} cancels the reader once`);
  assert.equal(test.stats().aborted, true, `${mode} also aborts fetch`);
  assert.equal(test.stats().timers, 0, `${mode} clears the request deadline`);
}

for (const options of [{ fetchPending: true }, { chunks: 0, pending: true, json: true }]) {
  const test = fixture(options);
  const controller = new AbortController();
  const request = test.request({ signal: controller.signal });
  const rejected = assert.rejects(request, { name: 'AbortError' });
  await flushUntil(() => test.stats().fetched === 1);
  await Promise.resolve();
  controller.abort();
  await rejected;
  assert.equal(test.stats().aborted, true, 'Pending fetch/JSON reads are cancellable');
  assert.equal(test.stats().timers, 0);
}

{
  const test = fixture();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(test.request({ signal: controller.signal }), { name: 'AbortError' });
  assert.equal(test.stats().fetched, 0, 'A pre-aborted request never starts a fetch');
  assert.equal(test.stats().timers, 0);
}

console.log('Translation stream memory and cancellation checks passed.');
