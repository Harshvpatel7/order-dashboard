import Link from "next/link";
import { Nav } from "@/components/Nav";
import { RevenueChart, StatusChart } from "@/components/Charts";
import { getDb } from "@/lib/db";
import { money, num, pct } from "@/lib/format";
import { ALLOWED_DAYS, resolveDays, resolveTenant } from "@/lib/params";
import { getCampaigns, getDailySeries, getStatusBreakdown, getSummary, listTenants } from "@/lib/queries";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

function Kpi({ label, value, hint, warn }: { label: string; value: string; hint?: string; warn?: boolean }) {
  return (
    <div className={`card${warn ? " warn" : ""}`}>
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

export default async function OverviewPage({ searchParams }: Props) {
  const sp = await searchParams;
  const db = getDb();
  const tenant = resolveTenant(db, sp.tenant);
  if (!tenant) return <main>No tenants found. Run <code>npm run seed</code>.</main>;
  const range = { days: resolveDays(sp.days) };
  const s = getSummary(db, tenant.id, range);
  const daily = getDailySeries(db, tenant.id, range);
  const statuses = getStatusBreakdown(db, tenant.id, range);
  const campaigns = getCampaigns(db, tenant.id, range);

  return (
    <>
      <Nav tenants={listTenants(db)} tenantId={tenant.id} active="overview" />
      <main>
        <div className="demo">Showing demo data. Live Shopify, Razorpay, Shiprocket and Meta connectors are the next milestone.</div>
        <h1>{tenant.name}</h1>
        <p className="sub">Last {range.days} days</p>
        <div className="ranges">
          {ALLOWED_DAYS.map((d) => (
            <Link key={d} className={d === range.days ? "on" : ""} href={`/?tenant=${tenant.id}&days=${d}`}>{d} days</Link>
          ))}
        </div>

        <section className="grid">
          <Kpi label="Revenue" value={money(s.revenue)} hint={`${num(s.orders - s.cancelled)} orders, AOV ${money(s.aov)}`} />
          <Kpi label="Ad spend" value={money(s.adSpend)} hint={`ROAS ${s.roas.toFixed(2)}x`} />
          <Kpi label="RTO rate" value={pct(s.rtoRate)} hint="Returned vs delivered" warn={s.rtoRate > 0.2} />
          <Kpi label="COD pending" value={money(s.codPending)} hint={`${num(s.codPendingCount)} delivered orders not remitted`} warn={s.codPending > 0} />
          <Kpi label="Payment fees" value={money(s.paymentFees)} hint="Razorpay" />
          <Kpi label="Shipping cost" value={money(s.shippingCost)} hint="Shiprocket" />
          <Kpi label="Payment mismatches" value={num(s.mismatches)} hint="Captured amount differs from order" warn={s.mismatches > 0} />
          <Kpi label="Cancelled" value={num(s.cancelled)} hint="Including failed payments" />
        </section>

        <section className="panels">
          <div className="card panel"><h2>Revenue vs ad spend</h2><RevenueChart data={daily} /></div>
          <div className="card panel"><h2>Orders by status</h2><StatusChart data={statuses} /></div>
        </section>

        <section className="card panel">
          <h2>Campaign performance</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Campaign</th><th>Spend</th><th>Revenue</th><th>Orders</th><th>ROAS</th></tr></thead>
              <tbody>
                {campaigns.map((c) => (
                  <tr key={c.campaign}>
                    <td>{c.campaign}</td><td>{money(c.spend)}</td><td>{money(c.revenue)}</td><td>{num(c.orders)}</td><td>{c.roas.toFixed(2)}x</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </>
  );
}
