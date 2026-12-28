export const VALID_OPERATIONS = [
  'listAccounts',
  'getSnapshot',
  'getBalance',
  'listPositions',
  'listDeals',
  'listOrders',
  'getQuotes',
  'getCandles',
  'getSymbols',
  'getPropStatus',
] as const;

export type FiveSocketOperation = (typeof VALID_OPERATIONS)[number];

export const VALID_TIMEFRAMES = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'] as const;

export type FiveSocketTimeframe = (typeof VALID_TIMEFRAMES)[number];

export const VALID_CANDLE_MODES = ['count', 'range', 'auto'] as const;

export type CandleMode = (typeof VALID_CANDLE_MODES)[number];

export interface BuiltRequest {
  method: 'GET';
  path: string;
  qs?: Record<string, string | number | boolean>;
}

export interface NodeInputParams {
  operation: string;
  accountId?: string;
  symbol?: string;
  symbols?: string;
  timeframe?: string;
  candleMode?: CandleMode;
  count?: number;
  from?: string;
  to?: string;
  limit?: number;
  cursor?: string;
  requireSynced?: boolean;
}

export interface FiveSocketNodeConfig {
  id: string;
  type: string;
  name?: string;
  server?: string;
  operation?: string;
  accountId?: string;
  symbol?: string;
  symbols?: string;
  timeframe?: string;
  candleMode?: string;
  count?: string | number;
  from?: string;
  to?: string;
  limit?: string | number;
  cursor?: string;
  requireSynced?: string | boolean;
}

export interface FiveSocketConfigDef {
  id: string;
  type: string;
  name?: string;
  baseUrl?: string;
}

export interface NodeRedStatus {
  fill?: 'red' | 'green' | 'yellow' | 'blue' | 'grey';
  shape?: 'ring' | 'dot';
  text?: string;
}

export interface NodeRedMessage {
  _msgid?: string;
  payload?: unknown;
  topic?: string;
  operation?: unknown;
  accountId?: unknown;
  symbol?: unknown;
  symbols?: unknown;
  timeframe?: unknown;
  candleMode?: unknown;
  count?: unknown;
  from?: unknown;
  to?: unknown;
  limit?: unknown;
  cursor?: unknown;
  requireSynced?: unknown;
  fivesocket?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface NodeRedNode {
  id: string;
  type: string;
  name?: string;
  credentials?: Record<string, string | undefined>;
  status(status: NodeRedStatus): void;
  send(msg: NodeRedMessage | NodeRedMessage[]): void;
  error(err: unknown, msg?: NodeRedMessage): void;
  on(
    event: 'input',
    listener: (
      msg: NodeRedMessage,
      send: (msg: NodeRedMessage | NodeRedMessage[]) => void,
      done: (err?: Error) => void,
    ) => void,
  ): void;
  on(event: 'close', listener: (done: () => void) => void): void;
}

export interface FiveSocketConfigNode extends NodeRedNode {
  baseUrl: string;
  baseUrlError?: Error;
  credentials?: {
    apiKey?: string;
  };
}

export interface NodeRedAPI {
  nodes: {
    createNode(node: NodeRedNode, config: unknown): void;
    getNode(id: string): NodeRedNode | null | undefined;
    registerType<TNode extends NodeRedNode = NodeRedNode, TConfig = Record<string, unknown>>(
      type: string,
      constructor: (this: TNode, config: TConfig) => void,
      opts?: { credentials?: Record<string, { type: string }> },
    ): void;
  };
}
