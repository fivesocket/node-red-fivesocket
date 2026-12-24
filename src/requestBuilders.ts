import {
  VALID_OPERATIONS,
  VALID_TIMEFRAMES,
  type BuiltRequest,
  type CandleMode,
  type FiveSocketNodeConfig,
  type FiveSocketOperation,
  type FiveSocketTimeframe,
  type NodeInputParams,
  type NodeRedMessage,
} from './types';

export const DEFAULT_BASE_URL = 'https://api.fivesocket.com';

export function normalizeBaseUrl(baseUrl?: string): string {
  const raw = typeof baseUrl === 'string' ? baseUrl.trim() : '';
  if (!raw) {
    return DEFAULT_BASE_URL;
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid FiveSocket base URL: ${raw}`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`Unsupported FiveSocket base URL protocol: ${parsed.protocol}`);
  }
  return raw.replace(/\/+$/, '');
}

function encodePathSegment(value: string): string {
  return encodeURIComponent(value);
}

function omitEmpty(
  qs: Record<string, string | number | boolean | undefined>,
): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(qs)) {
    if (value === undefined || value === '') {
      continue;
    }
    out[key] = value;
  }
  return out;
}

function readOptionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

function readSymbolsValue(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    const joined = value
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter((item) => item.length > 0)
      .join(',');
    return joined === '' ? undefined : joined;
  }
  return readOptionalString(value);
}

function readPositiveInt(value: unknown, fieldName: string): number | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  const num = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isInteger(num) || num < 1) {
    throw new Error(`${fieldName} must be a positive integer`);
  }
  return num;
}

function readOptionalBoolean(value: unknown): boolean | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    if (lower === 'true') return true;
    if (lower === 'false') return false;
  }
  return undefined;
}

function pickValue(configVal: unknown, msg: NodeRedMessage, key: string): unknown {
  if (configVal !== undefined && configVal !== null && String(configVal).trim() !== '') {
    return configVal;
  }
  if (msg[key] !== undefined && msg[key] !== null && String(msg[key]).trim() !== '') {
    return msg[key];
  }
  const nested = msg.fivesocket;
  if (nested && typeof nested === 'object' && nested[key] !== undefined) {
    return nested[key];
  }
  return undefined;
}

function isValidOperation(value: string): value is FiveSocketOperation {
  return (VALID_OPERATIONS as readonly string[]).includes(value);
}

function isValidTimeframe(value: string): value is FiveSocketTimeframe {
  return (VALID_TIMEFRAMES as readonly string[]).includes(value);
}

function normalizeCandleMode(value: unknown): CandleMode {
  const str = readOptionalString(value);
  if (str === 'count' || str === 'range' || str === 'auto') {
    return str;
  }
  return 'count';
}

export function resolveNodeInput(
  config: FiveSocketNodeConfig,
  msg: NodeRedMessage,
): NodeInputParams {
  const operation = readOptionalString(pickValue(config.operation, msg, 'operation')) ?? '';
  const accountId = readOptionalString(pickValue(config.accountId, msg, 'accountId'));
  const symbol = readOptionalString(pickValue(config.symbol, msg, 'symbol'));
  const symbols = readSymbolsValue(pickValue(config.symbols, msg, 'symbols'));
  const timeframe = readOptionalString(pickValue(config.timeframe, msg, 'timeframe'));
  const rawCandleMode = pickValue(config.candleMode, msg, 'candleMode');
  const candleMode = normalizeCandleMode(rawCandleMode);
  const count = readPositiveInt(pickValue(config.count, msg, 'count'), 'count');
  const from = readOptionalString(pickValue(config.from, msg, 'from'));
  const to = readOptionalString(pickValue(config.to, msg, 'to'));
  const limit = readPositiveInt(pickValue(config.limit, msg, 'limit'), 'limit');
  const cursor = readOptionalString(pickValue(config.cursor, msg, 'cursor'));
  const requireSynced = readOptionalBoolean(pickValue(config.requireSynced, msg, 'requireSynced'));

  return {
    operation,
    accountId,
    symbol,
    symbols,
    timeframe,
    candleMode,
    count,
    from,
    to,
    limit,
    cursor,
    requireSynced,
  };
}

function requireAccountId(accountId?: string): string {
  if (!accountId) {
    throw new Error('accountId is required (set it in the node or on msg.accountId)');
  }
  return accountId;
}

function buildHistoryRequest(
  accountId: string,
  resource: 'deals' | 'orders',
  params: NodeInputParams,
): BuiltRequest {
  if (params.cursor && (params.from || params.to)) {
    throw new Error('Do not combine cursor with from or to');
  }
  if (!params.cursor && !params.to) {
    throw new Error('to is required for initial history reads (or provide cursor for the next page)');
  }
  if (params.limit !== undefined && params.limit > 50000) {
    throw new Error('limit must be between 1 and 50000');
  }
  return {
    method: 'GET',
    path: `/v1/accounts/${encodePathSegment(accountId)}/${resource}`,
    qs: omitEmpty({
      from: params.from,
      to: params.to,
      limit: params.limit,
      cursor: params.cursor,
      requireSynced: params.requireSynced,
    }),
  };
}

export function buildRequestForOperation(params: NodeInputParams): BuiltRequest {
  if (!params.operation) {
    throw new Error('operation is required (select one in the node or set msg.operation)');
  }
  if (!isValidOperation(params.operation)) {
    throw new Error(
      `Unsupported operation "${params.operation}". Supported read-only operations: ${VALID_OPERATIONS.join(', ')}`,
    );
  }

  switch (params.operation) {
    case 'listAccounts':
      return {
        method: 'GET',
        path: '/v1/accounts',
      };

    case 'getBalance': {
      const accountId = requireAccountId(params.accountId);
      return {
        method: 'GET',
        path: `/v1/accounts/${encodePathSegment(accountId)}/balance`,
      };
    }

    case 'listPositions': {
      const accountId = requireAccountId(params.accountId);
      return {
        method: 'GET',
        path: `/v1/accounts/${encodePathSegment(accountId)}/positions`,
      };
    }

    case 'listDeals': {
      const accountId = requireAccountId(params.accountId);
      return buildHistoryRequest(accountId, 'deals', params);
    }

    case 'listOrders': {
      const accountId = requireAccountId(params.accountId);
      return buildHistoryRequest(accountId, 'orders', params);
    }

    case 'getQuotes': {
      const accountId = requireAccountId(params.accountId);
      if (!params.symbols) {
        throw new Error('symbols is required for getQuotes (e.g. "EURUSD,XAUUSD")');
      }
      return {
        method: 'GET',
        path: `/v1/accounts/${encodePathSegment(accountId)}/quotes`,
        qs: { symbols: params.symbols },
      };
    }

    case 'getCandles': {
      const accountId = requireAccountId(params.accountId);
      if (!params.symbol) {
        throw new Error('symbol is required for getCandles (e.g. "EURUSD")');
      }
      if (!params.timeframe || !isValidTimeframe(params.timeframe)) {
        throw new Error(`timeframe must be one of: ${VALID_TIMEFRAMES.join(', ')}`);
      }
      const mode = params.candleMode ?? 'count';
      const useRange =
        mode === 'range' || (mode === 'auto' && Boolean(params.from || params.to));
      if (mode === 'auto' && params.count !== undefined && (params.from || params.to)) {
        throw new Error('Do not combine count with from or to');
      }
      if (useRange) {
        if (!params.from || !params.to) {
          throw new Error('Both from and to are required when reading candles by range');
        }
        if (params.limit !== undefined && params.limit > 1000) {
          throw new Error('limit must be between 1 and 1000');
        }
        return {
          method: 'GET',
          path: `/v1/accounts/${encodePathSegment(accountId)}/candles`,
          qs: omitEmpty({
            symbol: params.symbol,
            timeframe: params.timeframe,
            from: params.from,
            to: params.to,
            limit: params.limit,
          }),
        };
      }
      const count = params.count ?? 100;
      if (count > 1000) {
        throw new Error('count must be between 1 and 1000');
      }
      return {
        method: 'GET',
        path: `/v1/accounts/${encodePathSegment(accountId)}/candles`,
        qs: {
          symbol: params.symbol,
          timeframe: params.timeframe,
          count,
        },
      };
    }

    case 'getSymbols': {
      const accountId = requireAccountId(params.accountId);
      if (!params.symbols) {
        throw new Error('symbols is required for getSymbols (e.g. "EURUSD,XAUUSD")');
      }
      return {
        method: 'GET',
        path: `/v1/accounts/${encodePathSegment(accountId)}/symbols`,
        qs: { symbols: params.symbols },
      };
    }

    case 'getPropStatus': {
      const accountId = requireAccountId(params.accountId);
      return {
        method: 'GET',
        path: `/v1/accounts/${encodePathSegment(accountId)}/prop-status`,
      };
    }
  }
}

export function buildRequestUrl(baseUrl: string, request: BuiltRequest): string {
  const url = new URL(`${normalizeBaseUrl(baseUrl)}${request.path}`);
  if (request.qs) {
    for (const [key, value] of Object.entries(request.qs)) {
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}
