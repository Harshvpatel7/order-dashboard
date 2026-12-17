import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";

let summary: typeof import("@/app/api/summary/route").GET;
let orders: typeof import("@/app/api/orders/route").GET;

beforeAll(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "od-test-"));
  process.env.DATABASE_PATH = path.join(dir, "test.db");
  summary = (await import("@/app/api/summary/route")).GET;
  orders = (await import("@/app/api/orders/route")).GET;
});

const call = (fn: (r: Request) => Response, url: string) => fn(new Request(`http://localhost${url}`));

describe("GET /api/summary", () => {
  it("returns KPIs, series, statuses and campaigns for a tenant", async () => {
    const res = call(summary, "/api/summary?tenant=1&days=30");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.tenant.id).toBe(1);
    expect(body.summary.orders).toBeGreaterThan(0);
    expect(body.daily.length).toBeGreaterThan(0);
    expect(body.campaigns.length).toBeGreaterThan(0);
  });

  it("falls back to 30 days for an unsupported range", async () => {
    const body = await call(summary, "/api/summary?tenant=1&days=9999").json();
    expect(body.days).toBe(30);
  });

  it("returns 404 for an unknown or missing tenant", () => {
    expect(call(summary, "/api/summary?tenant=999").status).toBe(404);
    expect(call(summary, "/api/summary").status).toBe(404);
  });
});

describe("GET /api/orders", () => {
  it("returns a page of orders and respects filters", async () => {
    const body = await call(orders, "/api/orders?tenant=2&status=delivered&limit=5").json();
    expect(body.items.length).toBeLessThanOrEqual(5);
    expect(body.items.every((i: { status: string }) => i.status === "delivered")).toBe(true);
  });

  it("returns 404 for an unknown tenant", () => {
    expect(call(orders, "/api/orders?tenant=42").status).toBe(404);
  });
});

describe("demo seeding switch", () => {
  it("leaves a new database empty when SEED_DEMO_DATA=false", async () => {
    const { vi } = await import("vitest");
    vi.resetModules();
    const prev = { path: process.env.DATABASE_PATH, seed: process.env.SEED_DEMO_DATA };
    process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "od-empty-")), "e.db");
    process.env.SEED_DEMO_DATA = "false";
    try {
      const { getDb } = await import("@/lib/db");
      const { listTenants } = await import("@/lib/queries");
      expect(listTenants(getDb())).toHaveLength(0);
    } finally {
      process.env.DATABASE_PATH = prev.path;
      if (prev.seed === undefined) delete process.env.SEED_DEMO_DATA; else process.env.SEED_DEMO_DATA = prev.seed;
    }
  });
});
