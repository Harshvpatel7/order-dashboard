import Link from "next/link";
import type { Tenant } from "@/lib/queries";

export function Nav({ tenants, tenantId, active }: { tenants: Tenant[]; tenantId: number; active: "overview" | "orders" }) {
  return (
    <header className="nav">
      <strong>Order Dashboard</strong>
      <nav>
        <Link className={active === "overview" ? "on" : ""} href={`/?tenant=${tenantId}`}>Overview</Link>
        <Link className={active === "orders" ? "on" : ""} href={`/orders?tenant=${tenantId}`}>Orders</Link>
      </nav>
      <div className="tenants">
        {tenants.map((t) => (
          <Link key={t.id} className={t.id === tenantId ? "on" : ""} href={`${active === "orders" ? "/orders" : "/"}?tenant=${t.id}`}>
            {t.name}
          </Link>
        ))}
      </div>
    </header>
  );
}
