import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { findTenant } from "@/lib/params";
import { listOrders } from "@/lib/queries";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const db = getDb();
  const tenant = findTenant(db, sp.get("tenant") ?? undefined);
  if (!tenant) return NextResponse.json({ error: "Unknown tenant" }, { status: 404 });
  const page = Math.max(Number(sp.get("page")) || 1, 1);
  const limit = Number(sp.get("limit")) || 25;
  const result = listOrders(db, tenant.id, {
    status: sp.get("status") ?? undefined,
    method: sp.get("method") ?? undefined,
    q: sp.get("q") ?? undefined,
    limit,
    offset: (page - 1) * Math.min(Math.max(limit, 1), 200),
  });
  return NextResponse.json({ tenant, page, ...result });
}
