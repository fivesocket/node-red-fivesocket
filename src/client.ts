import { buildRequestUrl } from './requestBuilders';
import type { BuiltRequest, NodeRedStatus } from './types';

export const MAX_RETRIES = 2;
export const MAX_RETRY_AFTER_MS = 60_000;
export const DEFAULT_TIMEOUT_MS = 30_000;
const RETRYABLE_STATUSES = new Set([202, 429, 503]);

export interface RetryInfo {
  attempt: number;
  maxRetries: number;
  status: number;
  delayMs: number;
}

export interface ApiErrorDetails {
  code?: string;
  message?: string;
  requestId?: string;
  retryAfterSeconds?: number;
}

export class FiveSocketApiError extends Error {
  readonly status?: number;
  readonly code?: string;
  readonly requestId?: string;
  readonly retryAfterSeconds?: number;
  readonly attempts: number;

  constructor(
    message: string,
    options: {
      status?: number;
      code?: string;
      requestId?: string;
      retryAfterSeconds?: number;
      attempts: number;
    },
  ) {
    super(message);
    this.name = 'FiveSocketApiError';
    this.status = options.status;
    this.code = options.code;
    this.requestId = options.requestId;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.attempts = options.attempts;
  }
}

export function parseRetryAfterMs(
  headerValue: string | null | undefined,
  nowMs: number = Date.now(),
  bodyRetryAfterSeconds?: number,
): number | undefined {
  if (typeof headerValue === 'string') {
    const trimmed = headerValue.trim();
    if (trimmed.length > 0) {
      if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
        const seconds = Number(trimmed);
        if (Number.isFinite(seconds) && seconds >= 0) {
          return Math.min(Math.round(seconds * 1000), MAX_RETRY_AFTER_MS);
        }
      }
      const parsedDate = Date.parse(trimmed);
      if (Number.isFinite(parsedDate)) {
        return Math.min(Math.max(0, parsedDate - nowMs), MAX_RETRY_AFTER_MS);
      }
    }
  }
  if (
    typeof bodyRetryAfterSeconds === 'number' &&
    Number.isFinite(bodyRetryAfterSeconds) &&
    bodyRetryAfterSeconds >= 0
  ) {
    return Math.min(Math.round(bodyRetryAfterSeconds * 1000), MAX_RETRY_AFTER_MS);
  }
  return undefined;
}

export function extractErrorDetails(body: unknown): ApiErrorDetails {
  if (!body || typeof body !== 'object') {
    return {};
  }
  const obj = body as Record<string, unknown>;
  const envelope =
    obj.error && typeof obj.error === 'object' ? (obj.error as Record<string, unknown>) : obj;
  const code = typeof envelope.code === 'string' ? envelope.code : undefined;
  const message = typeof envelope.message === 'string' ? envelope.message : undefined;
  const requestId = typeof envelope.requestId === 'string' ? envelope.requestId : undefined;
  const details =
    envelope.details && typeof envelope.details === 'object'
      ? (envelope.details as Record<string, unknown>)
      : undefined;
  const retryAfterSeconds =
    typeof details?.retryAfterSeconds === 'number' ? details.retryAfterSeconds : undefined;
  return { code, message, requestId, retryAfterSeconds };
}

function buildErrorMessage(status: number, details: ApiErrorDetails, rawText?: string): string {
  const parts: string[] = [];
  if (details.code) {
    parts.push(`FiveSocket error ${details.code} (HTTP ${status})`);
  } else {
    parts.push(`FiveSocket HTTP ${status}`);
  }
  if (details.message) {
    parts.push(details.message);
  } else if (rawText && rawText.trim().length > 0) {
    parts.push(rawText.trim().slice(0, 200));
  }
  if (details.requestId) {
    parts.push(`requestId=${details.requestId}`);
  }
  return parts.join(': ');
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Request aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Request aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface ExecuteRequestOptions {
  baseUrl: string;
  apiKey: string;
  request: BuiltRequest;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number, signal?: AbortSignal) => Promise<void>;
  nowImpl?: () => number;
  signal?: AbortSignal;
  timeoutMs?: number;
  onRetry?: (info: RetryInfo) => void;
}

export interface ExecuteRequestResult {
  data: unknown;
  status: number;
  attempts: number;
}

export async function executeFiveSocketRequest(
  options: ExecuteRequestOptions,
): Promise<ExecuteRequestResult> {
  const apiKey = options.apiKey.trim();
  if (!apiKey) {
    throw new Error('FiveSocket API key is missing');
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const sleepFn = options.sleepImpl ?? defaultSleep;
  const nowFn = options.nowImpl ?? Date.now;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const url = buildRequestUrl(options.baseUrl, options.request);

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    const attemptController = new AbortController();
    const timeoutId = setTimeout(() => attemptController.abort(), timeoutMs);
    const onParentAbort = () => attemptController.abort();
    if (options.signal) {
      if (options.signal.aborted) {
        clearTimeout(timeoutId);
        throw new Error('Request aborted');
      }
      options.signal.addEventListener('abort', onParentAbort, { once: true });
    }

    let response: Response;
    let text: string;
    try {
      response = await fetchFn(url, {
        method: options.request.method,
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'User-Agent': '@fivesocket/node-red-fivesocket/0.1.0',
        },
        signal: attemptController.signal,
      });
      text = await response.text();
    } catch (err) {
      if (attemptController.signal.aborted && !options.signal?.aborted) {
        throw new FiveSocketApiError(`FiveSocket request timed out after ${timeoutMs}ms`, {
          attempts: attempt + 1,
        });
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
      options.signal?.removeEventListener('abort', onParentAbort);
    }

    let parsedBody: unknown;
    let jsonValid = false;
    if (text.trim().length > 0) {
      try {
        parsedBody = JSON.parse(text);
        jsonValid = true;
      } catch {
        parsedBody = undefined;
      }
    }

    const status = response.status;
    if (status >= 200 && status < 300 && status !== 202) {
      if (!jsonValid) {
        throw new FiveSocketApiError('Invalid JSON response from FiveSocket', {
          status,
          attempts: attempt + 1,
        });
      }
      return {
        data: parsedBody,
        status,
        attempts: attempt + 1,
      };
    }

    const details = extractErrorDetails(parsedBody);
    const retryAfterHeader = response.headers.get('retry-after');
    const retryDelayMs = parseRetryAfterMs(retryAfterHeader, nowFn(), details.retryAfterSeconds);

    if (RETRYABLE_STATUSES.has(status) && attempt < MAX_RETRIES) {
      const waitMs = retryDelayMs ?? 1000 * (attempt + 1);
      options.onRetry?.({
        attempt: attempt + 1,
        maxRetries: MAX_RETRIES,
        status,
        delayMs: waitMs,
      });
      await sleepFn(waitMs, options.signal);
      continue;
    }

    throw new FiveSocketApiError(buildErrorMessage(status, details, jsonValid ? undefined : text), {
      status,
      code: details.code,
      requestId: details.requestId,
      retryAfterSeconds: retryDelayMs !== undefined ? Math.ceil(retryDelayMs / 1000) : undefined,
      attempts: attempt + 1,
    });
  }

  throw new FiveSocketApiError('FiveSocket request failed after retries', {
    attempts: MAX_RETRIES + 1,
  });
}

export function getSuccessStatus(operation: string, data: unknown): NodeRedStatus {
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    if (operation === 'listDeals' || operation === 'listOrders') {
      const isLoading = obj.historyState === 'unsettled' || obj.historySynced === false;
      const hasMore = typeof obj.nextCursor === 'string' && obj.nextCursor.length > 0;
      if (isLoading && hasMore) {
        return { fill: 'yellow', shape: 'dot', text: 'history loading, more pages' };
      }
      if (isLoading) {
        return { fill: 'yellow', shape: 'dot', text: 'history loading' };
      }
      if (hasMore) {
        return { fill: 'yellow', shape: 'dot', text: 'more pages' };
      }
    }
    if (operation === 'getSnapshot' && obj.historySynced === false) {
      return { fill: 'yellow', shape: 'dot', text: 'history loading' };
    }
    if (operation === 'getQuotes' || operation === 'getSymbols') {
      if (Array.isArray(obj.missing) && obj.missing.length > 0) {
        return { fill: 'yellow', shape: 'dot', text: 'missing symbols' };
      }
    }
  }
  return { fill: 'green', shape: 'dot', text: `${operation}: ok` };
}

export function formatStatusError(err: unknown): string {
  if (err instanceof FiveSocketApiError) {
    if (err.status && err.code) {
      return `${err.status} ${err.code}`.slice(0, 48);
    }
    if (err.status) {
      return `HTTP ${err.status}`;
    }
    return err.message.slice(0, 48);
  }
  if (err instanceof Error) {
    return err.message.slice(0, 48);
  }
  return 'request failed';
}
