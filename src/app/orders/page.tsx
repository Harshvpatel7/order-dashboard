import Link from "next/link";
import { Nav } from "@/components/Nav";
import { getDb } from "@/lib/db";
import { day, money } from "@/lib/format";
import { resolveTenant } from "@/lib/params";
import { listOrders, listTenants } from "@/lib/queries";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function OrdersPage({ searchParams }: Props) {
  const sp = await searchParams;
  const db = getDb();
  const tenant = resolveTenant(db, sp.tenant);
  if (!tenant) return <main>No tenants found. Run <code>npm run seed</code>.</main>;

  const status = one(sp.status), method = one(sp.method), q = one(sp.q);
  const page = Math.max(Number(one(sp.page)) || 1, 1);
  const { total, items } = listOrders(db, tenant.id, { status, method, q, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
  const pages = Math.max(Math.ceil(total / PAGE_SIZE), 1);
  const link = (p: number) => {
    const u = new URLSearchParams({ tenant: String(tenant.id), page: String(p) });
    if (status) u.set("status", status);
    if (method) u.set("method", method);
    if (q) u.set("q", q);
    return `/orders?${u}`;
  };

  return (
    <>
      <Nav tenants={listTenants(db)} tenantId={tenant.id} active="orders" />
      <main>
        <h1>Orders</h1>
        <p className="sub">{tenant.name} · {total} orders</p>
        <form className="filters" method="get">
          <input type="hidden" name="tenant" value={tenant.id} />
          <input name="q" defaultValue={q} placeholder="Order no, customer or AWB" />
          <select name="status" defaultValue={status}>
            <option value="">All statuses</option>
            {["placed", "paid", "shipped", "delivered", "rto", "cancelled"].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select name="method" defaultValue={method}>
            <option value="">All payment types</option>
            <option value="prepaid">Prepaid</option>
            <option value="cod">COD</option>
          </select>
          <button type="submit">Filter</button>
        </form>

        <div className="card table-wrap">
          <table>
            <thead>
              <tr><th>Order</th><th>Date</th><th>Customer</th><th>City</th><th>Total</th><th>Payment</th><th>Order status</th><th>Shipment</th><th>AWB</th></tr>
            </thead>
            <tbody>
              {items.map((o) => (
                <tr key={o.id}>
                  <td>{o.orderNo}</td>
                  <td>{day(o.createdAt)}</td>
                  <td>{o.customer}</td>
                  <td>{o.city}</td>
                  <td>{money(o.total)}</td>
                  <td>
                    {o.method === "cod" ? "COD" : o.paymentStatus ?? "pending"}
                    {o.mismatch && <span className="mismatch" title={`Captured ${money(o.paymentAmount ?? 0)}`}> ≠</span>}
                  </td>
                  <td><span className={`badge ${o.status}`}>{o.status}</span></td>
                  <td>{o.shipmentStatus ? <span className={`badge ${o.shipmentStatus}`}>{o.shipmentStatus.replace("_", " ")}</span> : "-"}</td>
                  <td>{o.awb ? `${o.awb} (${o.courier})` : "-"}</td>
                </tr>
              ))}
              {items.length === 0 && <tr><td colSpan={9}>No orders match these filters.</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="pager">
          {page > 1 && <Link href={link(page - 1)}>Previous</Link>}
          <span>Page {page} of {pages}</span>
          {page < pages && <Link href={link(page + 1)}>Next</Link>}
        </div>
      </main>
    </>
  );
}
