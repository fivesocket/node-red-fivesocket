# @fivesocket/node-red-fivesocket

Node-RED read-only nodes for the [FiveSocket MetaTrader 5 REST API](https://fivesocket.com/mt5-rest-api) (`https://api.fivesocket.com`).

FiveSocket hosts the MetaTrader 5 terminal so you can read live MT5 account data from Node-RED over HTTPS without running Windows, Wine, or a VPS. MT4 is not supported.

**Read-only in this version:** this package includes read operations only. Order placement, modification, cancellation, and position closing are not included in this version.

## Prerequisites

- Node.js 20 or later
- Node-RED 3.0 or later
- A FiveSocket API key from [app.fivesocket.com](https://app.fivesocket.com) with `accounts:read` and `data:read` scopes (free usage covers 7 days or 100 calls with no card; paid plans start at $9.99/month for 1 MT5 account, $19.99 for 3, $29.99 for 5, or $79.99 for 20)

## Installation

### From the Node-RED Palette Manager

1. Open the Node-RED editor menu and go to **Manage palette**.
2. Switch to the **Install** tab and search for `@fivesocket/node-red-fivesocket`.
3. Click **Install**.

### From the command line

Run in your Node-RED user directory (usually `~/.node-red`):

```bash
npm install @fivesocket/node-red-fivesocket
```

Then restart Node-RED.

## Configuration

Add a **FiveSocket** node to your flow and create a **FiveSocket API** configuration node (`fivesocket-config`):

| Field | Value |
| --- | --- |
| API Key | Bearer key from [app.fivesocket.com](https://app.fivesocket.com). Stored in Node-RED's credentials store so it is never exported in flow JSON. |
| Base URL | Defaults to `https://api.fivesocket.com` (a trailing `/v1` is also accepted). Plain `http://` is only allowed for localhost. |

## Operations

All operations are read-only `GET` requests. The parsed JSON response is placed on `msg.payload` while preserving other properties on `msg`.

| Operation | Value (`msg.operation`) | Endpoint | Required inputs |
| --- | --- | --- | --- |
| List Accounts | `listAccounts` | `GET /v1/accounts` | None |
| Get Snapshot | `getSnapshot` | `GET /v1/accounts/{accountId}/snapshot` | `accountId` |
| Get Balance | `getBalance` | `GET /v1/accounts/{accountId}/balance` | `accountId` |
| List Open Positions | `listPositions` | `GET /v1/accounts/{accountId}/positions` | `accountId` |
| List Closed Deals | `listDeals` | `GET /v1/accounts/{accountId}/deals` | `accountId`, and `to` (initial read) or `cursor` |
| List Order History | `listOrders` | `GET /v1/accounts/{accountId}/orders` | `accountId`, and `to` (initial read) or `cursor` |
| Get Live Quotes | `getQuotes` | `GET /v1/accounts/{accountId}/quotes` | `accountId`, `symbols` |
| Get Candles | `getCandles` | `GET /v1/accounts/{accountId}/candles` | `accountId`, `symbol`, optional `timeframe` (default `H1`), plus `count` (default `100`) or `from` + `to` |
| Get Symbol Details | `getSymbols` | `GET /v1/accounts/{accountId}/symbols` | `accountId`, `symbols` |
| Get Prop Status | `getPropStatus` | `GET /v1/accounts/{accountId}/prop-status` | `accountId` |

**Get Snapshot** returns the balance, open positions and recent trades of one account in a single request (`msg.payload.balance`, `msg.payload.positions`, `msg.payload.recentTrades.data`). Use it instead of separate reads when a flow needs more than one of them: it counts as one call.

### Passing inputs via `msg` or the editor

Any parameter left blank in the node editor is read from the incoming `msg` (or `msg.fivesocket`), including:

- `msg.operation` (when **Operation** is set to **From msg.operation**)
- `msg.accountId` (plain account ID)
- `msg.symbols` (comma-separated string or array of strings, 1 to 50 symbols)
- `msg.symbol`, `msg.timeframe`, `msg.candleMode`, `msg.count`
- `msg.from`, `msg.to`, `msg.limit`, `msg.cursor`, `msg.requireSynced` (boolean; when `true`, returns HTTP `503 history_unsettled` with `Retry-After` if history is not yet converged)

## Retries, status, and error handling

- Retryable responses (HTTP `202` session warming, `429` rate limit, and `503` temporary unavailability) are retried automatically up to **2 times**, honouring the `Retry-After` header.
- Partial or paginated answers show a yellow node status: `history loading` when history has not yet converged, `more pages` when `nextCursor` is returned, or `missing symbols` when requested symbols appear in `missing`.
- Errors are never hidden. If a request fails after retries or returns an error status (such as `401` unauthorized or `409 prop_program_not_set`), the node sets a plain red status and passes the error to Node-RED's `done(err)` handler so a **Catch** node can handle it.

## Included example flows

Import either example from Node-RED via **Menu > Import > Examples > @fivesocket/node-red-fivesocket**:

1. **`daily-account-summary`** (`examples/daily-account-summary.json`) — scheduled at 21:00 in the computer's local time (Mon–Fri) to read your linked account's balance and open positions (`positions`), formatted into a summary payload.
2. **`equity-below-threshold-alert`** (`examples/equity-below-threshold-alert.json`) — polls account equity every 5 minutes and emits an alert message whenever equity drops below `msg.equityThreshold`.

After importing an example, open the **FiveSocket API** config node and enter your read-only API key before deploying.

## Links

- [FiveSocket REST API](https://fivesocket.com/mt5-rest-api)
- [Documentation](https://docs.fivesocket.com)
- [OpenAPI specification](https://api.fivesocket.com/v1/openapi.json)
- [Pricing](https://fivesocket.com/pricing)
- [Privacy Policy](https://fivesocket.com/privacy)
- [Terms of Service](https://fivesocket.com/terms)
- Support: [hello@fivesocket.com](mailto:hello@fivesocket.com)

MetaTrader is a trademark of MetaQuotes Ltd. FiveSocket is an independent service and is not affiliated with or endorsed by MetaQuotes.

## License

MIT. Copyright (c) 2026 FiveSocket / Lalian Limited.
