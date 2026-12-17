import { DatabaseSync } from "node:sqlite";
import { beforeAll, describe, expect, it } from "vitest";
import { initDb } from "@/lib/db";
import { seedDemoData } from "@/lib/seed";
import { getCampaigns, getDailySeries, getStatusBreakdown, getSummary, listOrders, listTenants } from "@/lib/queries";

const NOW = new Date("2026-12-17T06:00:00Z");
let db: DatabaseSync;

beforeAll(() => {
  db = new DatabaseSync(":memory:");
  initDb(db);
  seedDemoData(db, NOW);
});

describe("seed", () => {
  it("creates two tenants with orders each", () => {
    expect(listTenants(db)).toHaveLength(2);
    for (const t of listTenants(db)) {
      expect(listOrders(db, t.id, { limit: 1 }).total).toBeGreaterThan(100);
    }
  });

  it("is deterministic for a fixed date", () => {
    const other = new DatabaseSync(":memory:");
    initDb(other);
    seedDemoData(other, NOW);
    const a = getSummary(db, 1, { days: 60, now: NOW });
    const b = getSummary(other, 1, { days: 60, now: NOW });
    expect(b).toEqual(a);
  });
});

describe("getSummary", () => {
  it("revenue matches the sum of non-cancelled orders", () => {
    const s = getSummary(db, 1, { days: 60, now: NOW });
    const row = db
      .prepare("SELECT SUM(total) AS r FROM orders WHERE tenant_id = 1 AND status != 'cancelled'")
      .get() as { r: number };
    expect(s.revenue).toBe(row.r);
    expect(s.aov).toBeCloseTo(s.revenue / (s.orders - s.cancelled));
  });

  it("keeps rates and ratios in sensible bounds", () => {
    const s = getSummary(db, 1, { days: 30, now: NOW });
    expect(s.rtoRate).toBeGreaterThan(0);
    expect(s.rtoRate).toBeLessThan(1);
    expect(s.roas).toBeCloseTo(s.revenue / s.adSpend);
    expect(s.codPending).toBeGreaterThanOrEqual(0);
  });

  it("a shorter window never has more orders than a longer one", () => {
    const week = getSummary(db, 1, { days: 7, now: NOW });
    const two = getSummary(db, 1, { days: 60, now: NOW });
    expect(week.orders).toBeLessThan(two.orders);
  });

  it("returns zeros for an unknown tenant", () => {
    const s = getSummary(db, 999, { days: 30, now: NOW });
    expect(s.orders).toBe(0);
    expect(s.revenue).toBe(0);
    expect(s.roas).toBe(0);
  });
});

describe("tenant isolation", () => {
  it("never returns another tenant's orders", () => {
    const { items } = listOrders(db, 2, { limit: 200 });
    const ids = items.map((i) => i.id);
    const foreign = db
      .prepare(`SELECT COUNT(*) AS n FROM orders WHERE id IN (${ids.join(",")}) AND tenant_id != 2`)
      .get() as { n: number };
    expect(foreign.n).toBe(0);
  });

  it("totals differ between tenants", () => {
    const a = getSummary(db, 1, { days: 60, now: NOW });
    const b = getSummary(db, 2, { days: 60, now: NOW });
    expect(a.orders).not.toBe(b.orders);
  });
});

describe("getDailySeries", () => {
  it("returns one point per day with no gaps", () => {
    const series = getDailySeries(db, 1, { days: 30, now: NOW });
    expect(series.length).toBeGreaterThanOrEqual(30);
    const dates = series.map((p) => p.date);
    expect(new Set(dates).size).toBe(dates.length);
  });
});

describe("getStatusBreakdown and getCampaigns", () => {
  it("status counts add up to total orders in range", () => {
    const total = getStatusBreakdown(db, 1, { days: 60, now: NOW }).reduce((n, r) => n + r.count, 0);
    expect(total).toBe(getSummary(db, 1, { days: 60, now: NOW }).orders);
  });

  it("campaign ROAS is revenue over spend", () => {
    for (const c of getCampaigns(db, 1, { days: 60, now: NOW })) {
      expect(c.roas).toBeCloseTo(c.spend > 0 ? c.revenue / c.spend : 0);
    }
  });
});

describe("listOrders", () => {
  it("filters by status and payment method", () => {
    const r = listOrders(db, 1, { status: "delivered", method: "cod", limit: 200 });
    expect(r.items.length).toBeGreaterThan(0);
    expect(r.items.every((i) => i.status === "delivered" && i.method === "cod")).toBe(true);
  });

  it("ignores invalid filter values instead of failing", () => {
    const all = listOrders(db, 1, { limit: 1 }).total;
    expect(listOrders(db, 1, { status: "x'; DROP TABLE orders;--", limit: 1 }).total).toBe(all);
  });

  it("searches by order number and by AWB", () => {
    const first = listOrders(db, 1, { limit: 200 }).items.find((i) => i.awb)!;
    expect(listOrders(db, 1, { q: first.orderNo }).items.some((i) => i.id === first.id)).toBe(true);
    expect(listOrders(db, 1, { q: first.awb! }).items.map((i) => i.id)).toContain(first.id);
  });

  it("paginates without overlap and caps the page size", () => {
    const p1 = listOrders(db, 1, { limit: 10, offset: 0 }).items.map((i) => i.id);
    const p2 = listOrders(db, 1, { limit: 10, offset: 10 }).items.map((i) => i.id);
    expect(p1.some((id) => p2.includes(id))).toBe(false);
    expect(listOrders(db, 1, { limit: 100000 }).limit).toBe(200);
  });

  it("flags payment amount mismatches", () => {
    const flagged = listOrders(db, 1, { limit: 200 }).items.concat(listOrders(db, 2, { limit: 200 }).items).filter((i) => i.mismatch);
    expect(flagged.every((i) => i.paymentAmount !== i.total)).toBe(true);
  });
});

describe("serialisable results", () => {
  // Regression: node:sqlite rows have a null prototype, which Next.js refuses to pass to client components.
  const isPlain = (v: unknown): boolean => {
    if (v === null || typeof v !== "object") return true;
    const proto = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== Array.prototype) return false;
    return Object.values(v).every(isPlain);
  };

  it("returns only plain objects from every query", () => {
    const range = { days: 30, now: NOW };
    expect(isPlain(listTenants(db))).toBe(true);
    expect(isPlain(getSummary(db, 1, range))).toBe(true);
    expect(isPlain(getDailySeries(db, 1, range))).toBe(true);
    expect(isPlain(getStatusBreakdown(db, 1, range))).toBe(true);
    expect(isPlain(getCampaigns(db, 1, range))).toBe(true);
    expect(isPlain(listOrders(db, 1, { limit: 5 }))).toBe(true);
  });
});
