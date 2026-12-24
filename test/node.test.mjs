import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const registerConfig = require('../dist/fivesocket-config.js');
const registerNode = require('../dist/fivesocket.js');

function createHarness() {
  const registered = new Map();
  const instances = new Map();
  const RED = {
    nodes: {
      registerType(type, ctor, opts) {
        registered.set(type, { ctor, opts });
      },
      createNode(node, config) {
        node.id = config.id;
        node.type = config.type;
        node.name = config.name;
        node._handlers = {};
        node._statuses = [];
        node._errors = [];
        node.status = (s) => node._statuses.push(s);
        node.send = () => {};
        node.error = (err) => node._errors.push(err);
        node.on = (event, fn) => {
          node._handlers[event] = fn;
        };
      },
      getNode(id) {
        return instances.get(id);
      },
    },
  };

  registerConfig(RED);
  registerNode(RED);

  function instantiate(type, config, credentials) {
    const entry = registered.get(type);
    assert.ok(entry, `Node type ${type} must be registered`);
    const inst = {};
    if (credentials) {
      inst.credentials = credentials;
    }
    entry.ctor.call(inst, config);
    instances.set(config.id, inst);
    return inst;
  }

  return { registered, instantiate };
}

test('fivesocket-config registers apiKey as password credential', () => {
  const { registered } = createHarness();
  const entry = registered.get('fivesocket-config');
  assert.ok(entry);
  assert.deepEqual(entry.opts, { credentials: { apiKey: { type: 'password' } } });
});

test('invalid baseUrl throws via config error instead of falling back to production', async () => {
  const { instantiate } = createHarness();
  const cfg = instantiate(
    'fivesocket-config',
    { id: 'cfg-bad', type: 'fivesocket-config', baseUrl: 'http://example.com' },
    { apiKey: 'secret-token' },
  );
  assert.equal(cfg.baseUrl, '');
  assert.ok(cfg.baseUrlError instanceof Error);
  assert.match(cfg.baseUrlError.message, /localhost/);

  const node = instantiate('fivesocket', {
    id: 'n-bad-url',
    type: 'fivesocket',
    server: 'cfg-bad',
    operation: 'listAccounts',
  });

  let receivedErr;
  await new Promise((resolve) => {
    node._handlers.input(
      { payload: null },
      () => {},
      (err) => {
        receivedErr = err;
        resolve();
      },
    );
  });

  assert.ok(receivedErr instanceof Error);
  assert.match(receivedErr.message, /localhost/);
  assert.equal(node._statuses.at(-1).fill, 'red');
});

test('fivesocket node calls done(err) and sets red status when API key is missing', async () => {
  const { instantiate } = createHarness();
  instantiate(
    'fivesocket-config',
    { id: 'cfg1', type: 'fivesocket-config', baseUrl: 'https://api.fivesocket.com' },
    { apiKey: '' },
  );
  const node = instantiate('fivesocket', {
    id: 'n1',
    type: 'fivesocket',
    server: 'cfg1',
    operation: 'listAccounts',
  });

  let receivedErr;
  let sentCount = 0;
  await new Promise((resolve) => {
    node._handlers.input(
      { payload: null },
      () => {
        sentCount += 1;
      },
      (err) => {
        receivedErr = err;
        resolve();
      },
    );
  });

  assert.equal(sentCount, 0);
  assert.ok(receivedErr instanceof Error);
  assert.match(receivedErr.message, /API key/);
  assert.equal(node._statuses.at(-1).fill, 'red');
});

test('closing node during an in-flight request emits no status, output, or error after close', async () => {
  let serverReqArrived;
  const arrivedPromise = new Promise((resolve) => {
    serverReqArrived = resolve;
  });
  const openResponses = [];
  const server = http.createServer((_req, res) => {
    openResponses.push(res);
    serverReqArrived();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const { instantiate } = createHarness();
    instantiate(
      'fivesocket-config',
      { id: 'cfg-close', type: 'fivesocket-config', baseUrl: `http://127.0.0.1:${port}` },
      { apiKey: 'secret-token' },
    );
    const node = instantiate('fivesocket', {
      id: 'n-close',
      type: 'fivesocket',
      server: 'cfg-close',
      operation: 'listAccounts',
    });

    let sendCalls = 0;
    let doneCalls = 0;
    node._handlers.input(
      { payload: null },
      () => {
        sendCalls += 1;
      },
      () => {
        doneCalls += 1;
      },
    );

    await arrivedPromise;

    let closeDone = false;
    node._handlers.close(() => {
      closeDone = true;
    });
    assert.equal(closeDone, true);
    const statusesAtClose = node._statuses.length;
    assert.deepEqual(node._statuses.at(-1), {});

    await new Promise((resolve) => setTimeout(resolve, 100));

    assert.equal(node._statuses.length, statusesAtClose);
    assert.equal(sendCalls, 0);
    assert.equal(doneCalls, 0);
    assert.equal(node._errors.length, 0);
  } finally {
    for (const res of openResponses) {
      res.destroy();
    }
    await new Promise((resolve) => server.close(resolve));
  }
});

test('fivesocket node executes against local HTTP stub, honours Retry-After, and sets yellow status when partial', async () => {
  let hits = 0;
  const server = http.createServer((req, res) => {
    hits += 1;
    if (req.headers.authorization !== 'Bearer secret-token') {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'unauthorized', message: 'Bad key' } }));
      return;
    }
    if (req.url?.includes('/quotes')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ symbol: 'EURUSD', bid: '1.10' }], missing: ['NOPE'] }));
      return;
    }
    if (hits === 1) {
      res.writeHead(202, {
        'content-type': 'application/json',
        'retry-after': '0',
      });
      res.end(JSON.stringify({ error: { code: 'session_warming', message: 'Warming' } }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ accountId: 'acc_demo', balance: '10000.00', equity: '9950.50' }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const { instantiate } = createHarness();
    instantiate(
      'fivesocket-config',
      { id: 'cfg2', type: 'fivesocket-config', baseUrl: `http://127.0.0.1:${port}/v1` },
      { apiKey: 'secret-token' },
    );
    const node = instantiate('fivesocket', {
      id: 'n2',
      type: 'fivesocket',
      server: 'cfg2',
      operation: 'getBalance',
      accountId: '',
    });

    let outMsg;
    let doneErr;
    await new Promise((resolve) => {
      node._handlers.input(
        { accountId: 'acc_demo', customTag: 'keep-me' },
        (m) => {
          outMsg = m;
        },
        (err) => {
          doneErr = err;
          resolve();
        },
      );
    });

    assert.equal(doneErr, undefined);
    assert.equal(hits, 2);
    assert.equal(outMsg.customTag, 'keep-me');
    assert.deepEqual(outMsg.payload, {
      accountId: 'acc_demo',
      balance: '10000.00',
      equity: '9950.50',
    });
    assert.equal(node._statuses.at(-1).fill, 'green');

    const quotesNode = instantiate('fivesocket', {
      id: 'n3',
      type: 'fivesocket',
      server: 'cfg2',
      operation: 'getQuotes',
      accountId: 'acc_demo',
      symbols: 'EURUSD,NOPE',
    });

    await new Promise((resolve) => {
      quotesNode._handlers.input(
        {},
        () => {},
        () => resolve(),
      );
    });

    assert.deepEqual(quotesNode._statuses.at(-1), {
      fill: 'yellow',
      shape: 'dot',
      text: 'missing symbols',
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
