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
        node.status = (s) => node._statuses.push(s);
        node.send = () => {};
        node.error = () => {};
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

test('fivesocket node executes against local HTTP stub and honours Retry-After', async () => {
  let hits = 0;
  const server = http.createServer((req, res) => {
    hits += 1;
    if (req.headers.authorization !== 'Bearer secret-token') {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'unauthorized', message: 'Bad key' } }));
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
      { id: 'cfg2', type: 'fivesocket-config', baseUrl: `http://127.0.0.1:${port}` },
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
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
