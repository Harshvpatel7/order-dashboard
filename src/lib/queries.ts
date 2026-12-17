import type { DatabaseSync, SQLInputValue } from "node:sqlite";

/**
 * All dashboard reads live here. Every function takes a tenantId and filters on it,
 * so one client can never see another client's data.
 *
 * Definitions (also in README):
 * - Revenue      = sum of order totals excluding cancelled orders.
 * - RTO rate     = rto / (rto + delivered): of orders with a final outcome, the share returned.
 * - COD pending  = delivered COD orders whose cash has not yet been remitted by the courier.
 * - ROAS         = revenue / ad spend.
 * - Mismatch     = captured Razorpay payment whose amount differs from the order total.
 */

const DAY = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export type Range = { days: number; now?: Date };

function bounds({ days, now = new Date() }: Range) {
  const fromMs = now.getTime() - days * DAY;
  return { fromIso: new Date(fromMs).toISOString(), fromDay: isoDay(fromMs), fromMs, nowMs: now.getTime() };
}

/**
 * node:sqlite returns rows with a null prototype. React Server Components refuse to
 * pass those to client components, so copy them into plain objects at the boundary.
 */
const plain = <T extends object>(rows: unknown[]): T[] => rows.map((r) => ({ ...(r as object) }) as T);

export type Tenant = { id: number; name: string };

export function listTenants(db: DatabaseSync): Tenant[] {
  return plain<Tenant>(db.prepare("SELECT id, name FROM tenants ORDER BY id").all());
}

export type Summary = {
  orders: number;
  cancelled: number;
  revenue: number;
  aov: number;
  rtoRate: number;
  codPending: number;
  codPendingCount: number;
  adSpend: number;
  roas: number;
  paymentFees: number;
  shippingCost: number;
  mismatches: number;
};

export function getSummary(db: DatabaseSync, tenantId: number, range: Range): Summary {
  const { fromIso, fromDay } = bounds(range);

  const o = db
    .prepare(
      `SELECT COUNT(*) AS orders,
              COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelled,
              COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total ELSE 0 END), 0) AS revenue,
              COALESCE(SUM(CASE WHEN status = 'rto' THEN 1 ELSE 0 END), 0) AS rto,
              COALESCE(SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END), 0) AS delivered
         FROM orders WHERE tenant_id = ? AND created_at >= ?`,
    )
    .get(tenantId, fromIso) as { orders: number; cancelled: number; revenue: number; rto: number; delivered: number };

  const cod = db
    .prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(o.total), 0) AS amount
         FROM orders o JOIN shipments s ON s.order_id = o.id AND s.tenant_id = o.tenant_id
        WHERE o.tenant_id = ? AND o.payment_method = 'cod' AND o.status = 'delivered' AND s.cod_remitted = 0`,
    )
    .get(tenantId) as { n: number; amount: number };

  const ad = db
    .prepare("SELECT COALESCE(SUM(spend), 0) AS spend FROM ad_spend_daily WHERE tenant_id = ? AND date >= ?")
    .get(tenantId, fromDay) as { spend: number };

  const fees = db
    .prepare(
      "SELECT COALESCE(SUM(fee), 0) AS fees FROM payments WHERE tenant_id = ? AND status = 'captured' AND created_at >= ?",
    )
    .get(tenantId, fromIso) as { fees: number };

  const ship = db
    .prepare(
      `SELECT COALESCE(SUM(shipping_cost), 0) AS cost FROM shipments WHERE tenant_id = ? AND shipped_at >= ?`,
    )
    .get(tenantId, fromIso) as { cost: number };

  const mm = db
    .prepare(
      `SELECT COUNT(*) AS n FROM payments p JOIN orders o ON o.id = p.order_id AND o.tenant_id = p.tenant_id
        WHERE p.tenant_id = ? AND p.status = 'captured' AND p.amount != o.total AND o.created_at >= ?`,
    )
    .get(tenantId, fromIso) as { n: number };

  const active = o.orders - o.cancelled;
  const outcomes = o.rto + o.delivered;
  return {
    orders: o.orders,
    cancelled: o.cancelled,
    revenue: o.revenue,
    aov: active > 0 ? o.revenue / active : 0,
    rtoRate: outcomes > 0 ? o.rto / outcomes : 0,
    codPending: cod.amount,
    codPendingCount: cod.n,
    adSpend: ad.spend,
    roas: ad.spend > 0 ? o.revenue / ad.spend : 0,
    paymentFees: fees.fees,
    shippingCost: ship.cost,
    mismatches: mm.n,
  };
}

export type DailyPoint = { date: string; orders: number; revenue: number; adSpend: number };

export function getDailySeries(db: DatabaseSync, tenantId: number, range: Range): DailyPoint[] {
  const { fromMs, fromDay, nowMs } = bounds(range);
  const orders = db
    .prepare(
      `SELECT substr(created_at, 1, 10) AS date, COUNT(*) AS orders, SUM(total) AS revenue
         FROM orders WHERE tenant_id = ? AND status != 'cancelled' AND substr(created_at, 1, 10) >= ?
        GROUP BY date`,
    )
    .all(tenantId, fromDay) as { date: string; orders: number; revenue: number }[];
  const ads = db
    .prepare(
      "SELECT date, SUM(spend) AS spend FROM ad_spend_daily WHERE tenant_id = ? AND date >= ? GROUP BY date",
    )
    .all(tenantId, fromDay) as { date: string; spend: number }[];

  const o = new Map(orders.map((r) => [r.date, r]));
  const a = new Map(ads.map((r) => [r.date, r.spend]));
  const out: DailyPoint[] = [];
  for (let ms = fromMs; ms <= nowMs; ms += DAY) {
    const date = isoDay(ms);
    out.push({ date, orders: o.get(date)?.orders ?? 0, revenue: o.get(date)?.revenue ?? 0, adSpend: a.get(date) ?? 0 });
  }
  return out;
}

export function getStatusBreakdown(db: DatabaseSync, tenantId: number, range: Range) {
  const { fromIso } = bounds(range);
  return plain<{ status: string; count: number }>(
    db
      .prepare(
        "SELECT status, COUNT(*) AS count FROM orders WHERE tenant_id = ? AND created_at >= ? GROUP BY status ORDER BY count DESC",
      )
      .all(tenantId, fromIso),
  );
}

export type CampaignRow = { campaign: string; spend: number; revenue: number; orders: number; roas: number };

/** Joins ad spend to orders through the UTM campaign name. */
export function getCampaigns(db: DatabaseSync, tenantId: number, range: Range): CampaignRow[] {
  const { fromIso, fromDay } = bounds(range);
  const spend = db
    .prepare(
      "SELECT campaign, SUM(spend) AS spend FROM ad_spend_daily WHERE tenant_id = ? AND date >= ? GROUP BY campaign",
    )
    .all(tenantId, fromDay) as { campaign: string; spend: number }[];
  const rev = db
    .prepare(
      `SELECT utm_campaign AS campaign, COUNT(*) AS orders, SUM(total) AS revenue FROM orders
        WHERE tenant_id = ? AND status != 'cancelled' AND utm_campaign IS NOT NULL AND created_at >= ?
        GROUP BY utm_campaign`,
    )
    .all(tenantId, fromIso) as { campaign: string; orders: number; revenue: number }[];
  const r = new Map(rev.map((x) => [x.campaign, x]));
  return spend
    .map((s) => {
      const row = r.get(s.campaign);
      const revenue = row?.revenue ?? 0;
      return { campaign: s.campaign, spend: s.spend, revenue, orders: row?.orders ?? 0, roas: s.spend > 0 ? revenue / s.spend : 0 };
    })
    .sort((a, b) => b.revenue - a.revenue);
}

export type OrderFilters = {
  status?: string;
  method?: string;
  q?: string;
  limit?: number;
  offset?: number;
};

export type OrderRow = {
  id: number;
  orderNo: string;
  customer: string;
  city: string;
  total: number;
  method: string;
  status: string;
  createdAt: string;
  paymentStatus: string | null;
  paymentAmount: number | null;
  shipmentStatus: string | null;
  awb: string | null;
  courier: string | null;
  mismatch: boolean;
};

const STATUSES = ["placed", "paid", "shipped", "delivered", "rto", "cancelled"];
const METHODS = ["prepaid", "cod"];

export function listOrders(db: DatabaseSync, tenantId: number, f: OrderFilters = {}) {
  const where = ["o.tenant_id = @tenantId"];
  const params: Record<string, SQLInputValue> = { tenantId };
  if (f.status && STATUSES.includes(f.status)) { where.push("o.status = @status"); params.status = f.status; }
  if (f.method && METHODS.includes(f.method)) { where.push("o.payment_method = @method"); params.method = f.method; }
  if (f.q && f.q.trim()) {
    where.push("(o.order_no LIKE @q OR o.customer_name LIKE @q OR s.awb LIKE @q)");
    params.q = `%${f.q.trim()}%`;
  }
  const limit = Math.min(Math.max(f.limit ?? 25, 1), 200);
  const offset = Math.max(f.offset ?? 0, 0);

  const base = `FROM orders o
      LEFT JOIN payments p ON p.order_id = o.id AND p.tenant_id = o.tenant_id
      LEFT JOIN shipments s ON s.order_id = o.id AND s.tenant_id = o.tenant_id
      WHERE ${where.join(" AND ")}`;

  const total = (db.prepare(`SELECT COUNT(*) AS n ${base}`).get(params) as { n: number }).n;
  const rows = db
    .prepare(
      `SELECT o.id, o.order_no, o.customer_name, o.city, o.total, o.payment_method, o.status, o.created_at,
              p.status AS payment_status, p.amount AS payment_amount,
              s.status AS shipment_status, s.awb, s.courier
         ${base} ORDER BY o.created_at DESC, o.id DESC LIMIT @limit OFFSET @offset`,
    )
    .all({ ...params, limit, offset }) as Record<string, any>[];

  const items: OrderRow[] = rows.map((r) => ({
    id: r.id,
    orderNo: r.order_no,
    customer: r.customer_name,
    city: r.city,
    total: r.total,
    method: r.payment_method,
    status: r.status,
    createdAt: r.created_at,
    paymentStatus: r.payment_status,
    paymentAmount: r.payment_amount,
    shipmentStatus: r.shipment_status,
    awb: r.awb,
    courier: r.courier,
    mismatch: r.payment_status === "captured" && r.payment_amount !== r.total,
  }));
  return { total, limit, offset, items };
}
