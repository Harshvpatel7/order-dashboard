# Order Dashboard

One dashboard for an online store's orders across **Shopify** (orders), **Razorpay** (payments and settlements), **Shiprocket** (shipments, RTO, COD remittance) and **Meta Ads** (ad spend).

> **Status: MVP running on demo data.** The UI, database, queries and API are done and tested. Live connectors for the four platforms are the next milestone (see [Roadmap](#roadmap)). There is no login yet, so do not put real client data in this build and expose it publicly.

## Quick start

Requires Node 22.13 or newer. No native add-ons: the database is Node's built-in `node:sqlite`, so `npm install` needs no compiler. Node 22 prints an "experimental" warning for it, which is expected.

```bash
npm install
npm run dev        # http://localhost:3000
```

On first run the app creates `data/dashboard.db` and fills it with demo data for two fictional stores. No API keys or accounts are needed.

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with hot reload |
| `npm run build` / `npm start` | Production build and server |
| `npm test` | Unit and API tests (Vitest) |
| `npm run lint` | Type check (`tsc --noEmit`) |
| `npm run smoke` | After a build: start the server and check every page and API route responds |
| `npm run seed` | Delete and re-create the demo database |

Configuration is in `.env.example` (`DATABASE_PATH`, `SEED_DEMO_DATA`). Set `SEED_DEMO_DATA=false` in production so an empty database is not filled with fake stores.

## What you get

- **Overview** (`/`): revenue, ad spend, ROAS, RTO rate, COD pending, payment fees, shipping cost, payment mismatches, a revenue vs ad-spend chart, an orders-by-status chart and a per-campaign table. Ranges: 7, 30 and 60 days.
- **Orders** (`/orders`): one row per order with its payment and shipment status, filters (status, prepaid/COD, search by order number, customer or AWB) and pagination.
- **JSON API**: `GET /api/summary?tenant=1&days=30` and `GET /api/orders?tenant=1&status=rto&method=cod&q=Patel&page=1&limit=25`. An unknown tenant returns `404`.
- **Multi-tenant**: switch between the two demo stores in the top-right of the header.

## Architecture

```
Shopify ─┐
Razorpay ─┼─(next milestone: webhooks + scheduled sync)─► SQLite ─► queries.ts ─► Next.js pages + /api
Shiprocket┤
Meta Ads ─┘
```

One Next.js (App Router, TypeScript) app, with no separate backend to deploy. Pages are server components that call `src/lib/queries.ts` directly, and the same functions back the JSON API. Charts are the only client-side code (Recharts).

```
src/
  app/            pages (/, /orders) and API routes (/api/summary, /api/orders)
  components/     Nav and chart components
  lib/
    schema.ts     table definitions
    db.ts         opens the database, seeds it if empty
    seed.ts       deterministic demo data generator
    queries.ts    every dashboard read, all filtered by tenant
    params.ts     tenant and range parsing
tests/            query and API tests
scripts/seed.ts   re-create the demo database
```

**Why this shape:** one deployable, one database file, and no ORM or build steps to learn. All data access goes through `queries.ts`, so replacing the database or adding connectors does not touch the UI.

### Data model

`tenants`, `orders`, `payments`, `shipments`, `ad_spend_daily`. Every business table has a `tenant_id`, and every query filters on it (covered by tests), so one deployment can serve many clients.

### KPI definitions

| KPI | Definition |
|---|---|
| Revenue | Sum of order totals, excluding cancelled orders |
| AOV | Revenue divided by non-cancelled orders |
| RTO rate | `rto / (rto + delivered)`: of orders with a final outcome, the share returned |
| COD pending | Delivered COD orders whose cash the courier has not yet remitted (not limited to the selected range) |
| ROAS | Revenue divided by ad spend in the range |
| Payment mismatch | Captured Razorpay payment whose amount differs from the order total |
| Campaign revenue | Orders matched to ad spend through the order's UTM campaign name |

## Known limitations (MVP)

- Daily charts group by **UTC date**. For Indian stores the day boundary is 5:30 hours off IST. Switch to IST bucketing when real data arrives.
- The orders list assumes **one payment and one shipment per order**. The connectors must de-duplicate webhook retries (unique keys on the Razorpay payment id and the AWB) before this holds for real data.
- No authentication, and tenant selection is a URL parameter. Auth comes before any real client data.

## Roadmap

1. **Connectors** (one PR each): Shopify (webhooks + backfill), Razorpay (payments, refunds, settlements), Shiprocket (tracking, RTO, COD remittance), Meta Ads (daily insights).
2. **Auth and per-tenant credentials**: login with roles, encrypted API keys per client.
3. **Production database**: move from SQLite to Postgres with row-level security (see below).
4. **Self-serve onboarding** for new clients, and sync status per client.
5. **WhatsApp automation** (order, COD, shipping and recovery messages): see the [design](docs/whatsapp-module.md).

## Moving to Postgres

SQLite keeps the MVP free and zero-setup. The SQL in `schema.ts` and `queries.ts` is deliberately plain. To switch, replace the driver in `db.ts` (for example `pg`), convert `?` placeholders to `$1…` and make query functions async. The `tenant_id` column design carries over unchanged.

## Deployment notes

- The app needs a persistent disk for the SQLite file (a small VPS or a Railway/Render service with a volume). Serverless hosts with ephemeral disks will lose data.
- Webhook-driven connectors need an always-on instance. Free tiers that sleep will miss events.

## Testing

`npm test` runs 23 tests: seed determinism, KPI maths, tenant isolation, filters (including rejection of invalid or malicious filter values), pagination limits and the API status codes. CI (`.github/workflows/ci.yml`) runs type check, tests, build and the smoke test (which renders every page) on every PR.
