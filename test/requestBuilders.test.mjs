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

test('normalizeBaseUrl defaults, strips /v1, enforces HTTPS except localhost, and rejects invalid URLs', () => {
  assert.equal(normalizeBaseUrl(), DEFAULT_BASE_URL);
  assert.equal(normalizeBaseUrl('  '), DEFAULT_BASE_URL);
  assert.equal(normalizeBaseUrl('https://api.fivesocket.com///'), 'https://api.fivesocket.com');
  assert.equal(normalizeBaseUrl('https://api.fivesocket.com/v1'), 'https://api.fivesocket.com');
  assert.equal(normalizeBaseUrl('https://api.fivesocket.com/v1/'), 'https://api.fivesocket.com');
  assert.equal(normalizeBaseUrl('http://127.0.0.1:8080/v1'), 'http://127.0.0.1:8080');
  assert.equal(normalizeBaseUrl('http://localhost:3000'), 'http://localhost:3000');
  assert.equal(normalizeBaseUrl('http://[::1]:3000'), 'http://[::1]:3000');
  assert.throws(() => normalizeBaseUrl('http://api.fivesocket.com'), /localhost/);
  assert.throws(() => normalizeBaseUrl('http://example.com/v1'), /localhost/);
  assert.throws(() => normalizeBaseUrl('ftp://api.fivesocket.com'), /Unsupported/);
  assert.throws(() => normalizeBaseUrl('not-a-url'), /Invalid/);
  assert.throws(() => normalizeBaseUrl('https://user:pass@api.fivesocket.com'), /credentials/);
  assert.throws(() => normalizeBaseUrl('https://api.fivesocket.com?a=1'), /query/);
});

test('listAccounts builds GET /v1/accounts and /v1 baseUrl does not duplicate /v1', () => {
  const req = buildRequestForOperation({ operation: 'listAccounts' });
  assert.deepEqual(req, { method: 'GET', path: '/v1/accounts' });
  assert.equal(
    buildRequestUrl('https://api.fivesocket.com/v1', req),
    'https://api.fivesocket.com/v1/accounts',
  );
});

test('accountId accepts plain IDs and refuses traversal or non-plain IDs', () => {
  assert.equal(
    buildRequestForOperation({ operation: 'getBalance', accountId: 'acc_123-abc' }).path,
    '/v1/accounts/acc_123-abc/balance',
  );
  assert.equal(
    buildRequestForOperation({ operation: 'getSnapshot', accountId: 'acc_2' }).path,
    '/v1/accounts/acc_2/snapshot',
  );
  assert.equal(
    buildRequestForOperation({ operation: 'listPositions', accountId: 'k9X_01' }).path,
    '/v1/accounts/k9X_01/positions',
  );
  assert.equal(
    buildRequestForOperation({ operation: 'getPropStatus', accountId: 'acc_3' }).path,
    '/v1/accounts/acc_3/prop-status',
  );

  for (const badId of ['.', '..', '../other', 'acc/1', 'acc 2', 'acc.1', 'acc?x=1', 'acc#frag', '-bad']) {
    assert.throws(
      () => buildRequestForOperation({ operation: 'getBalance', accountId: badId }),
      /plain account ID/,
      `Expected accountId "${badId}" to be rejected`,
    );
  }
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

test('candles honors msg timeframe and candleMode when editor leaves them blank, uses sensible defaults, and rejects invalid combinations', () => {
  const fromMsg = resolveNodeInput(
    {
      id: 'n1',
      type: 'fivesocket',
      operation: 'getCandles',
      accountId: 'acc_1',
      symbol: 'XAUUSD',
      timeframe: '',
      candleMode: '',
    },
    {
      timeframe: 'M15',
      candleMode: 'range',
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-02T00:00:00.000Z',
      limit: 50,
    },
  );
  assert.deepEqual(buildRequestForOperation(fromMsg), {
    method: 'GET',
    path: '/v1/accounts/acc_1/candles',
    qs: {
      symbol: 'XAUUSD',
      timeframe: 'M15',
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-02T00:00:00.000Z',
      limit: 50,
    },
  });

  const defaultsOnly = resolveNodeInput(
    {
      id: 'n2',
      type: 'fivesocket',
      operation: 'getCandles',
      accountId: 'acc_1',
      symbol: 'EURUSD',
      timeframe: '',
      candleMode: '',
    },
    {},
  );
  assert.deepEqual(buildRequestForOperation(defaultsOnly), {
    method: 'GET',
    path: '/v1/accounts/acc_1/candles',
    qs: {
      symbol: 'EURUSD',
      timeframe: 'H1',
      count: 100,
    },
  });

  assert.throws(
    () =>
      resolveNodeInput(
        {
          id: 'n3',
          type: 'fivesocket',
          operation: 'getCandles',
          accountId: 'acc_1',
          symbol: 'EURUSD',
          candleMode: '',
        },
        { candleMode: 'bogus' },
      ),
    /candleMode must be one of/,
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

  assert.throws(
    () =>
      buildRequestForOperation({
        operation: 'getCandles',
        accountId: 'acc_1',
        symbol: 'EURUSD',
        timeframe: 'H1',
        candleMode: 'count',
        count: 10,
        from: '2026-12-01T00:00:00.000Z',
        to: '2026-12-02T00:00:00.000Z',
      }),
    /Do not provide from or to when candleMode is count/,
  );

  assert.throws(
    () =>
      buildRequestForOperation({
        operation: 'getCandles',
        accountId: 'acc_1',
        symbol: 'EURUSD',
        timeframe: 'H1',
        candleMode: 'range',
        count: 10,
        from: '2026-12-01T00:00:00.000Z',
        to: '2026-12-02T00:00:00.000Z',
      }),
    /Do not provide count when candleMode is range/,
  );
});

test('listDeals and listOrders enforce to/cursor and reject non-boolean requireSynced', () => {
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

  for (const badBool of ['yes', '1', 123, {}]) {
    assert.throws(
      () =>
        resolveNodeInput(
          {
            id: 'n4',
            type: 'fivesocket',
            operation: 'listDeals',
            accountId: 'acc_1',
            to: '2026-12-24T00:00:00.000Z',
            requireSynced: '',
          },
          { requireSynced: badBool },
        ),
      /requireSynced must be a boolean/,
    );
  }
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

test('editor HTML defaults leave timeframe and candleMode blank so msg inputs work on new nodes', () => {
  const html = readFileSync(resolve('nodes', 'fivesocket.html'), 'utf8');
  assert.match(html, /timeframe:\s*\{\s*value:\s*''\s*\}/);
  assert.match(html, /candleMode:\s*\{\s*value:\s*''\s*\}/);
});

test('example flows read real API fields, cover function nodes with Catch, label local time, and omit credentials', () => {
  const daily = JSON.parse(readFileSync(resolve('examples', 'daily-account-summary.json'), 'utf8'));
  const alert = JSON.parse(readFileSync(resolve('examples', 'equity-below-threshold-alert.json'), 'utf8'));

  for (const [name, nodes] of [
    ['daily-account-summary.json', daily],
    ['equity-below-threshold-alert.json', alert],
  ]) {
    assert.ok(Array.isArray(nodes) && nodes.length > 0, `${name} must be non-empty`);
    for (const node of nodes) {
      assert.equal(node.credentials, undefined, `${name} must not include credentials`);
      assert.equal(node.apiKey, undefined, `${name} must not include apiKey`);
    }
    const catchNode = nodes.find((n) => n.type === 'catch');
    assert.ok(catchNode, `${name} must include a catch node`);
    const fnIds = nodes.filter((n) => n.type === 'function').map((n) => n.id);
    for (const fnId of fnIds) {
      assert.ok(catchNode.scope.includes(fnId), `${name} catch must cover function node ${fnId}`);
    }
  }

  const dailyInject = daily.find((n) => n.id === 'fs-daily-inject');
  assert.match(dailyInject.name, /local time/i);
  assert.doesNotMatch(dailyInject.name, /UTC/);

  const formatNode = daily.find((n) => n.id === 'fs-daily-format');
  const formatFn = new Function('msg', formatNode.func);
  const out = formatFn({
    accountId: 'acc_demo',
    balanceData: {
      accountId: 'acc_demo',
      login: '2998',
      server: 'MetaQuotes-Demo',
      currency: 'USD',
      balance: '10000.00',
      equity: '10120.50',
      profit: '120.50',
      marginFree: '9500.00',
      observedAt: '2026-12-24T14:00:00.000Z',
    },
    payload: {
      accountId: 'acc_demo',
      positions: [
        { ticket: '101', symbol: 'EURUSD', volume: '0.10', profit: '70.50' },
        { ticket: '102', symbol: 'XAUUSD', volume: '0.05', profit: '50.00' },
      ],
    },
  });
  assert.equal(out.payload.openPositions, 2);
  assert.equal(out.payload.positions.length, 2);
  assert.match(out.summaryText, /Open positions: 2/);
});
