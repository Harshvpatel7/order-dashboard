/**
 * Database schema. Every business table carries `tenant_id` so one deployment
 * can serve many clients. All queries in queries.ts filter on it.
 * SQLite today; the SQL is plain enough to port to Postgres (see README).
 */
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS tenants (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id               INTEGER PRIMARY KEY,
  tenant_id        INTEGER NOT NULL REFERENCES tenants(id),
  order_no         TEXT NOT NULL,          -- Shopify order number
  customer_name    TEXT NOT NULL,
  city             TEXT NOT NULL,
  total            REAL NOT NULL,          -- INR
  payment_method   TEXT NOT NULL CHECK (payment_method IN ('prepaid','cod')),
  status           TEXT NOT NULL CHECK (status IN ('placed','paid','shipped','delivered','rto','cancelled')),
  utm_source       TEXT,
  utm_campaign     TEXT,
  created_at       TEXT NOT NULL           -- ISO 8601
);

CREATE TABLE IF NOT EXISTS payments (
  id                   INTEGER PRIMARY KEY,
  tenant_id            INTEGER NOT NULL REFERENCES tenants(id),
  order_id             INTEGER NOT NULL REFERENCES orders(id),
  razorpay_payment_id  TEXT NOT NULL,
  amount               REAL NOT NULL,      -- what Razorpay captured
  fee                  REAL NOT NULL,
  status               TEXT NOT NULL CHECK (status IN ('captured','failed','refunded')),
  settled_at           TEXT,
  created_at           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shipments (
  id             INTEGER PRIMARY KEY,
  tenant_id      INTEGER NOT NULL REFERENCES tenants(id),
  order_id       INTEGER NOT NULL REFERENCES orders(id),
  awb            TEXT NOT NULL,
  courier        TEXT NOT NULL,
  status         TEXT NOT NULL CHECK (status IN ('in_transit','delivered','ndr','rto_delivered')),
  shipping_cost  REAL NOT NULL,
  cod_remitted   INTEGER NOT NULL DEFAULT 0,
  shipped_at     TEXT NOT NULL,
  delivered_at   TEXT
);

CREATE TABLE IF NOT EXISTS ad_spend_daily (
  tenant_id    INTEGER NOT NULL REFERENCES tenants(id),
  date         TEXT NOT NULL,              -- YYYY-MM-DD
  campaign     TEXT NOT NULL,
  spend        REAL NOT NULL,
  impressions  INTEGER NOT NULL,
  clicks       INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, date, campaign)
);

CREATE INDEX IF NOT EXISTS idx_orders_tenant_created ON orders(tenant_id, created_at);
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(tenant_id, order_id);
CREATE INDEX IF NOT EXISTS idx_shipments_order ON shipments(tenant_id, order_id);
`;
