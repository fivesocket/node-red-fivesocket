import assert from 'node:assert/strict';
import test from 'node:test';
import {
  executeFiveSocketRequest,
  FiveSocketApiError,
  formatStatusError,
  getSuccessStatus,
  MAX_RETRY_AFTER_MS,
  parseRetryAfterMs,
} from '../dist/client.js';

function jsonResponse(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

test('parseRetryAfterMs handles seconds, HTTP dates, body fallback, and cap', () => {
  assert.equal(parseRetryAfterMs('3'), 3000);
  assert.equal(parseRetryAfterMs('1.5'), 1500);
  assert.equal(parseRetryAfterMs('999'), MAX_RETRY_AFTER_MS);

  const now = Date.UTC(2026, 11, 24, 14, 0, 0);
  assert.equal(parseRetryAfterMs('Thu, 24 Dec 2026 14:00:05 GMT', now), 5000);
  assert.equal(parseRetryAfterMs('Thu, 24 Dec 2026 13:59:50 GMT', now), 0);
  assert.equal(parseRetryAfterMs(null, now, 4), 4000);
  assert.equal(parseRetryAfterMs(null, now), undefined);
});

test('executeFiveSocketRequest sends Bearer token and returns parsed JSON', async () => {
  let capturedUrl = '';
  let capturedAuth = '';
  const result = await executeFiveSocketRequest({
    baseUrl: 'https://api.fivesocket.com/v1',
    apiKey: 'test-key-value',
    request: { method: 'GET', path: '/v1/accounts' },
    fetchImpl: async (url, init) => {
      capturedUrl = String(url);
      capturedAuth = init.headers.Authorization;
      return jsonResponse(200, { data: [{ id: 'acc_1' }] });
    },
  });
  assert.equal(capturedUrl, 'https://api.fivesocket.com/v1/accounts');
  assert.equal(capturedAuth, 'Bearer test-key-value');
  assert.equal(result.status, 200);
  assert.equal(result.attempts, 1);
  assert.deepEqual(result.data, { data: [{ id: 'acc_1' }] });
});

test('retries 202, 429, and 503 honouring Retry-After up to twice then succeeds', async () => {
  const sleeps = [];
  const retryEvents = [];
  const responses = [
    jsonResponse(
      202,
      { error: { code: 'session_warming', message: 'Warming up', requestId: 'r1' } },
      { 'retry-after': '2' },
    ),
    jsonResponse(
      429,
      { error: { code: 'rate_limited', message: 'Too many requests', requestId: 'r2' } },
      { 'retry-after': '4' },
    ),
    jsonResponse(200, { balance: '10000.00', currency: 'USD' }),
  ];

  const result = await executeFiveSocketRequest({
    baseUrl: 'https://api.fivesocket.com',
    apiKey: 'test-key-value',
    request: { method: 'GET', path: '/v1/accounts/acc_1/balance' },
    fetchImpl: async () => responses.shift(),
    sleepImpl: async (ms) => {
      sleeps.push(ms);
    },
    onRetry: (info) => retryEvents.push(info),
  });

  assert.equal(result.attempts, 3);
  assert.deepEqual(sleeps, [2000, 4000]);
  assert.equal(retryEvents.length, 2);
  assert.equal(retryEvents[0].status, 202);
  assert.equal(retryEvents[1].status, 429);
  assert.deepEqual(result.data, { balance: '10000.00', currency: 'USD' });
});

test('stops after 2 retries on persistent 202 or 503 and never hides error', async () => {
  let calls = 0;
  const sleeps = [];

  await assert.rejects(
    () =>
      executeFiveSocketRequest({
        baseUrl: 'https://api.fivesocket.com',
        apiKey: 'test-key-value',
        request: { method: 'GET', path: '/v1/accounts/acc_1/balance' },
        fetchImpl: async () => {
          calls += 1;
          return jsonResponse(
            202,
            { error: { code: 'session_warming', message: 'Still warming', requestId: `req-${calls}` } },
            { 'retry-after': '1' },
          );
        },
        sleepImpl: async (ms) => {
          sleeps.push(ms);
        },
      }),
    (err) => {
      assert.ok(err instanceof FiveSocketApiError);
      assert.equal(err.status, 202);
      assert.equal(err.code, 'session_warming');
      assert.equal(err.requestId, 'req-3');
      assert.equal(err.attempts, 3);
      return true;
    },
  );

  assert.equal(calls, 3);
  assert.deepEqual(sleeps, [1000, 1000]);
});

test('non-retryable errors fail immediately without retry and include code and requestId', async () => {
  let calls = 0;
  await assert.rejects(
    () =>
      executeFiveSocketRequest({
        baseUrl: 'https://api.fivesocket.com',
        apiKey: 'test-key-value',
        request: { method: 'GET', path: '/v1/accounts/acc_1/prop-status' },
        fetchImpl: async () => {
          calls += 1;
          return jsonResponse(409, {
            error: {
              code: 'prop_program_not_set',
              message: 'No prop program configured for this account',
              requestId: 'req-409',
            },
          });
        },
      }),
    (err) => {
      assert.ok(err instanceof FiveSocketApiError);
      assert.equal(err.status, 409);
      assert.equal(err.code, 'prop_program_not_set');
      assert.equal(err.requestId, 'req-409');
      assert.equal(err.attempts, 1);
      assert.equal(formatStatusError(err), '409 prop_program_not_set');
      return true;
    },
  );
  assert.equal(calls, 1);
});

test('getSuccessStatus reports yellow status for loading history, more pages, and missing symbols', () => {
  assert.deepEqual(
    getSuccessStatus('listDeals', { data: [], historyState: 'unsettled', nextCursor: null }),
    { fill: 'yellow', shape: 'dot', text: 'history loading' },
  );
  assert.deepEqual(
    getSuccessStatus('listOrders', { data: [], historySynced: true, nextCursor: 'cur_2' }),
    { fill: 'yellow', shape: 'dot', text: 'more pages' },
  );
  assert.deepEqual(
    getSuccessStatus('listDeals', { data: [], historyState: 'unsettled', nextCursor: 'cur_2' }),
    { fill: 'yellow', shape: 'dot', text: 'history loading, more pages' },
  );
  assert.deepEqual(
    getSuccessStatus('getQuotes', { data: [], missing: ['UNKNOWN'] }),
    { fill: 'yellow', shape: 'dot', text: 'missing symbols' },
  );
  assert.deepEqual(
    getSuccessStatus('getSymbols', { data: [], missing: ['UNKNOWN'] }),
    { fill: 'yellow', shape: 'dot', text: 'missing symbols' },
  );
  assert.deepEqual(
    getSuccessStatus('getSnapshot', { historySynced: false, positions: [] }),
    { fill: 'yellow', shape: 'dot', text: 'history loading' },
  );
  assert.deepEqual(
    getSuccessStatus('getBalance', { balance: '1000.00' }),
    { fill: 'green', shape: 'dot', text: 'getBalance: ok' },
  );
});

test('missing API key and invalid JSON responses throw errors', async () => {
  await assert.rejects(
    () =>
      executeFiveSocketRequest({
        baseUrl: 'https://api.fivesocket.com',
        apiKey: '   ',
        request: { method: 'GET', path: '/v1/accounts' },
      }),
    /API key is missing/,
  );

  await assert.rejects(
    () =>
      executeFiveSocketRequest({
        baseUrl: 'https://api.fivesocket.com',
        apiKey: 'test-key-value',
        request: { method: 'GET', path: '/v1/accounts' },
        fetchImpl: async () => new Response('not-json', { status: 200 }),
      }),
    /Invalid JSON response/,
  );
});
