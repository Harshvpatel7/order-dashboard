import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { findTenant, resolveDays } from "@/lib/params";
import { getCampaigns, getDailySeries, getStatusBreakdown, getSummary } from "@/lib/queries";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const db = getDb();
  const tenant = findTenant(db, sp.get("tenant") ?? undefined);
  if (!tenant) return NextResponse.json({ error: "Unknown tenant" }, { status: 404 });
  const range = { days: resolveDays(sp.get("days") ?? undefined) };
  return NextResponse.json({
    tenant,
    days: range.days,
    summary: getSummary(db, tenant.id, range),
    daily: getDailySeries(db, tenant.id, range),
    statuses: getStatusBreakdown(db, tenant.id, range),
    campaigns: getCampaigns(db, tenant.id, range),
  });
}
