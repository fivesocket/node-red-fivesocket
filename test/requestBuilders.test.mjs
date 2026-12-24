import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  buildRequestForOperation,
  buildRequestUrl,
  DEFAULT_BASE_URL,
  normalizeBaseUrl,
  resolveNodeInput,
} from '../dist/requestBuilders.js';

test('normalizeBaseUrl defaults and strips trailing slashes', () => {
  assert.equal(normalizeBaseUrl(), DEFAULT_BASE_URL);
  assert.equal(normalizeBaseUrl('  '), DEFAULT_BASE_URL);
  assert.equal(normalizeBaseUrl('https://api.fivesocket.com///'), 'https://api.fivesocket.com');
  assert.throws(() => normalizeBaseUrl('ftp://api.fivesocket.com'), /Unsupported/);
  assert.throws(() => normalizeBaseUrl('not-a-url'), /Invalid/);
});

test('listAccounts builds GET /v1/accounts', () => {
  const req = buildRequestForOperation({ operation: 'listAccounts' });
  assert.deepEqual(req, { method: 'GET', path: '/v1/accounts' });
  assert.equal(buildRequestUrl(DEFAULT_BASE_URL, req), 'https://api.fivesocket.com/v1/accounts');
});

test('balance, positions, and propStatus encode accountId', () => {
  assert.equal(
    buildRequestForOperation({ operation: 'getBalance', accountId: 'acc/1' }).path,
    '/v1/accounts/acc%2F1/balance',
  );
  assert.equal(
    buildRequestForOperation({ operation: 'listPositions', accountId: 'acc 2' }).path,
    '/v1/accounts/acc%202/positions',
  );
  assert.equal(
    buildRequestForOperation({ operation: 'getPropStatus', accountId: 'acc_3' }).path,
    '/v1/accounts/acc_3/prop-status',
  );
});

test('quotes and symbols build comma-separated query params', () => {
  const quotes = buildRequestForOperation({
    operation: 'getQuotes',
    accountId: 'acc_1',
    symbols: 'EURUSD,XAUUSD',
  });
  assert.deepEqual(quotes, {
    method: 'GET',
    path: '/v1/accounts/acc_1/quotes',
    qs: { symbols: 'EURUSD,XAUUSD' },
  });

  const symbols = buildRequestForOperation({
    operation: 'getSymbols',
    accountId: 'acc_1',
    symbols: 'EURUSD',
  });
  assert.deepEqual(symbols, {
    method: 'GET',
    path: '/v1/accounts/acc_1/symbols',
    qs: { symbols: 'EURUSD' },
  });
});

test('candles supports count, range, and auto modes', () => {
  const countReq = buildRequestForOperation({
    operation: 'getCandles',
    accountId: 'acc_1',
    symbol: 'EURUSD',
    timeframe: 'H1',
    candleMode: 'count',
    count: 25,
  });
  assert.deepEqual(countReq, {
    method: 'GET',
    path: '/v1/accounts/acc_1/candles',
    qs: { symbol: 'EURUSD', timeframe: 'H1', count: 25 },
  });

  const rangeReq = buildRequestForOperation({
    operation: 'getCandles',
    accountId: 'acc_1',
    symbol: 'XAUUSD',
    timeframe: 'M15',
    candleMode: 'range',
    from: '2026-12-01T00:00:00.000Z',
    to: '2026-12-02T00:00:00.000Z',
    limit: 50,
  });
  assert.deepEqual(rangeReq.qs, {
    symbol: 'XAUUSD',
    timeframe: 'M15',
    from: '2026-12-01T00:00:00.000Z',
    to: '2026-12-02T00:00:00.000Z',
    limit: 50,
  });

  assert.throws(
    () =>
      buildRequestForOperation({
        operation: 'getCandles',
        accountId: 'acc_1',
        symbol: 'EURUSD',
        timeframe: 'H1',
        candleMode: 'auto',
        count: 10,
        from: '2026-12-01T00:00:00.000Z',
        to: '2026-12-02T00:00:00.000Z',
      }),
    /Do not combine count/,
  );

  assert.throws(
    () =>
      buildRequestForOperation({
        operation: 'getCandles',
        accountId: 'acc_1',
        symbol: 'EURUSD',
        timeframe: 'W1',
      }),
    /timeframe must be one of/,
  );
});

test('listDeals and listOrders enforce to or cursor rules', () => {
  const deals = buildRequestForOperation({
    operation: 'listDeals',
    accountId: 'acc_1',
    from: '2026-12-01T00:00:00.000Z',
    to: '2026-12-24T00:00:00.000Z',
    limit: 20,
    requireSynced: true,
  });
  assert.deepEqual(deals, {
    method: 'GET',
    path: '/v1/accounts/acc_1/deals',
    qs: {
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-24T00:00:00.000Z',
      limit: 20,
      requireSynced: true,
    },
  });

  const ordersCursor = buildRequestForOperation({
    operation: 'listOrders',
    accountId: 'acc_1',
    cursor: 'cur_abc',
    limit: 10,
  });
  assert.deepEqual(ordersCursor, {
    method: 'GET',
    path: '/v1/accounts/acc_1/orders',
    qs: { cursor: 'cur_abc', limit: 10 },
  });

  assert.throws(
    () => buildRequestForOperation({ operation: 'listDeals', accountId: 'acc_1' }),
    /to is required/,
  );

  assert.throws(
    () =>
      buildRequestForOperation({
        operation: 'listOrders',
        accountId: 'acc_1',
        cursor: 'cur_1',
        to: '2026-12-24T00:00:00.000Z',
      }),
    /Do not combine cursor/,
  );
});

test('unsupported and write operations are rejected', () => {
  assert.throws(
    () => buildRequestForOperation({ operation: 'placeOrder', accountId: 'acc_1' }),
    /Unsupported operation/,
  );
  assert.throws(
    () => buildRequestForOperation({ operation: 'cancelOrder', accountId: 'acc_1' }),
    /Unsupported operation/,
  );
  assert.throws(
    () => buildRequestForOperation({ operation: '' }),
    /operation is required/,
  );
});

test('resolveNodeInput falls back to msg and msg.fivesocket when editor fields are blank', () => {
  const params = resolveNodeInput(
    {
      id: 'n1',
      type: 'fivesocket',
      operation: '',
      accountId: '',
      symbols: '',
      timeframe: '',
      candleMode: 'count',
      count: '',
      requireSynced: '',
    },
    {
      operation: 'getQuotes',
      accountId: 'acc_from_msg',
      symbols: ['EURUSD', 'XAUUSD'],
      fivesocket: { limit: 15, requireSynced: true },
    },
  );
  assert.equal(params.operation, 'getQuotes');
  assert.equal(params.accountId, 'acc_from_msg');
  assert.equal(params.symbols, 'EURUSD,XAUUSD');
  assert.equal(params.limit, 15);
  assert.equal(params.requireSynced, true);

  const editorWins = resolveNodeInput(
    {
      id: 'n2',
      type: 'fivesocket',
      operation: 'getBalance',
      accountId: 'acc_editor',
    },
    {
      operation: 'listAccounts',
      accountId: 'acc_msg',
    },
  );
  assert.equal(editorWins.operation, 'getBalance');
  assert.equal(editorWins.accountId, 'acc_editor');
});

test('example flows are valid JSON and contain no embedded credentials', () => {
  const files = ['daily-account-summary.json', 'equity-below-threshold-alert.json'];
  for (const file of files) {
    const raw = readFileSync(resolve('examples', file), 'utf8');
    const nodes = JSON.parse(raw);
    assert.ok(Array.isArray(nodes) && nodes.length > 0, `${file} should be a non-empty array`);
    assert.ok(
      nodes.some((n) => n.type === 'fivesocket'),
      `${file} should include a fivesocket node`,
    );
    assert.ok(
      nodes.some((n) => n.type === 'fivesocket-config'),
      `${file} should include a fivesocket-config node`,
    );
    for (const node of nodes) {
      assert.equal(node.credentials, undefined, `${file} must not include credentials`);
      assert.equal(node.apiKey, undefined, `${file} must not include apiKey`);
    }
  }
});
