import {
  VALID_CANDLE_MODES,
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

const PLAIN_ACCOUNT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

function isLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '::1' || lower === '[::1]';
}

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
  if (parsed.username || parsed.password) {
    throw new Error('FiveSocket base URL must not include credentials');
  }
  if (parsed.search || parsed.hash) {
    throw new Error('FiveSocket base URL must not include query parameters or fragments');
  }
  if (parsed.protocol === 'http:') {
    if (!isLocalHostname(parsed.hostname)) {
      throw new Error('Plain HTTP base URL is only allowed for localhost; use HTTPS');
    }
  } else if (parsed.protocol !== 'https:') {
    throw new Error(`Unsupported FiveSocket base URL protocol: ${parsed.protocol}`);
  }

  let pathname = parsed.pathname.replace(/\/+$/, '');
  if (pathname === '/v1' || pathname.endsWith('/v1')) {
    pathname = pathname.slice(0, -3).replace(/\/+$/, '');
  }
  return `${parsed.origin}${pathname}`;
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

function readOptionalBoolean(value: unknown, fieldName: string): boolean | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    if (lower === '') return undefined;
    if (lower === 'true') return true;
    if (lower === 'false') return false;
  }
  throw new Error(`${fieldName} must be a boolean (true or false)`);
}

function hasValue(val: unknown): boolean {
  if (val === undefined || val === null) {
    return false;
  }
  if (typeof val === 'string') {
    return val.trim() !== '';
  }
  return true;
}

function pickValue(configVal: unknown, msg: NodeRedMessage, key: string): unknown {
  if (hasValue(configVal)) {
    return configVal;
  }
  if (hasValue(msg[key])) {
    return msg[key];
  }
  const nested = msg.fivesocket;
  if (nested && typeof nested === 'object' && hasValue(nested[key])) {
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

function isValidCandleMode(value: string): value is CandleMode {
  return (VALID_CANDLE_MODES as readonly string[]).includes(value);
}

function readOptionalCandleMode(value: unknown): CandleMode | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new Error(`candleMode must be one of: ${VALID_CANDLE_MODES.join(', ')}`);
  }
  const trimmed = value.trim();
  if (trimmed === '') {
    return undefined;
  }
  if (!isValidCandleMode(trimmed)) {
    throw new Error(`candleMode must be one of: ${VALID_CANDLE_MODES.join(', ')}`);
  }
  return trimmed;
}

function readOptionalTimeframe(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new Error(`timeframe must be one of: ${VALID_TIMEFRAMES.join(', ')}`);
  }
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

export function resolveNodeInput(
  config: FiveSocketNodeConfig,
  msg: NodeRedMessage,
): NodeInputParams {
  const operation = readOptionalString(pickValue(config.operation, msg, 'operation')) ?? '';
  const accountId = readOptionalString(pickValue(config.accountId, msg, 'accountId'));
  const symbol = readOptionalString(pickValue(config.symbol, msg, 'symbol'));
  const symbols = readSymbolsValue(pickValue(config.symbols, msg, 'symbols'));
  const timeframe = readOptionalTimeframe(pickValue(config.timeframe, msg, 'timeframe'));
  const candleMode = readOptionalCandleMode(pickValue(config.candleMode, msg, 'candleMode'));
  const count = readPositiveInt(pickValue(config.count, msg, 'count'), 'count');
  const from = readOptionalString(pickValue(config.from, msg, 'from'));
  const to = readOptionalString(pickValue(config.to, msg, 'to'));
  const limit = readPositiveInt(pickValue(config.limit, msg, 'limit'), 'limit');
  const cursor = readOptionalString(pickValue(config.cursor, msg, 'cursor'));
  const requireSynced = readOptionalBoolean(
    pickValue(config.requireSynced, msg, 'requireSynced'),
    'requireSynced',
  );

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
  if (accountId === '.' || accountId === '..' || !PLAIN_ACCOUNT_ID_RE.test(accountId)) {
    throw new Error('accountId must be a plain account ID (letters, digits, underscores, or hyphens)');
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

    case 'getSnapshot': {
      const accountId = requireAccountId(params.accountId);
      return {
        method: 'GET',
        path: `/v1/accounts/${encodePathSegment(accountId)}/snapshot`,
      };
    }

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
      const timeframe = params.timeframe ?? 'H1';
      if (!isValidTimeframe(timeframe)) {
        throw new Error(`timeframe must be one of: ${VALID_TIMEFRAMES.join(', ')}`);
      }
      if (params.candleMode !== undefined && !isValidCandleMode(params.candleMode)) {
        throw new Error(`candleMode must be one of: ${VALID_CANDLE_MODES.join(', ')}`);
      }
      const mode = params.candleMode;
      const hasRangeBound = Boolean(params.from || params.to);

      if (mode === 'count') {
        if (hasRangeBound) {
          throw new Error('Do not provide from or to when candleMode is count');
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
            timeframe,
            count,
          },
        };
      }

      if (mode === 'range') {
        if (params.count !== undefined) {
          throw new Error('Do not provide count when candleMode is range');
        }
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
            timeframe,
            from: params.from,
            to: params.to,
            limit: params.limit,
          }),
        };
      }

      if (params.count !== undefined && hasRangeBound) {
        throw new Error('Do not combine count with from or to');
      }
      if (hasRangeBound) {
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
            timeframe,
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
          timeframe,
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
