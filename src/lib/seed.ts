import type { DatabaseSync } from "node:sqlite";

/** Deterministic PRNG so demo data (and tests) are reproducible. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = ["Aarav", "Diya", "Kabir", "Ananya", "Rohan", "Isha", "Vivaan", "Meera", "Arjun", "Saanvi", "Karan", "Priya"];
const LAST = ["Patel", "Shah", "Mehta", "Sharma", "Gupta", "Iyer", "Nair", "Singh", "Desai", "Joshi"];
const CITIES = ["Vadodara", "Ahmedabad", "Surat", "Mumbai", "Pune", "Delhi", "Bengaluru", "Hyderabad", "Jaipur", "Chennai"];
const COURIERS = ["Delhivery", "Bluedart", "Xpressbees", "Ecom Express"];
const CAMPAIGNS = ["Prospecting - Broad", "Retargeting - 7d", "Festive Sale"];
const TENANTS = [
  { name: "Demo Store One", orders: 450, seed: 11 },
  { name: "Demo Store Two", orders: 220, seed: 29 },
];

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Fills an empty database with realistic fake data for the last 60 days. */
export function seedDemoData(db: DatabaseSync, now: Date = new Date()): void {
  const insTenant = db.prepare("INSERT INTO tenants (id, name) VALUES (?, ?)");
  const insOrder = db.prepare(
    `INSERT INTO orders (tenant_id, order_no, customer_name, city, total, payment_method, status, utm_source, utm_campaign, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insPayment = db.prepare(
    `INSERT INTO payments (tenant_id, order_id, razorpay_payment_id, amount, fee, status, settled_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insShipment = db.prepare(
    `INSERT INTO shipments (tenant_id, order_id, awb, courier, status, shipping_cost, cod_remitted, shipped_at, delivered_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insAd = db.prepare(
    `INSERT INTO ad_spend_daily (tenant_id, date, campaign, spend, impressions, clicks) VALUES (?, ?, ?, ?, ?, ?)`,
  );

  db.exec("BEGIN");
  try {
    TENANTS.forEach((t, idx) => {
      const tenantId = idx + 1;
      const rand = mulberry32(t.seed);
      const pick = <T,>(arr: T[]) => arr[Math.floor(rand() * arr.length)];
      insTenant.run(tenantId, t.name);

      for (let i = 0; i < t.orders; i++) {
        const ageDays = rand() * 60;
        const createdMs = now.getTime() - ageDays * DAY;
        const total = Math.round(399 + rand() * 2600);
        const method = rand() < 0.35 ? "cod" : "prepaid";
        const useAd = rand() < 0.6;
        const source = useAd ? "facebook" : pick(["google", "direct", "instagram"]);
        const campaign = useAd ? pick(CAMPAIGNS) : null;
        const customer = `${pick(FIRST)} ${pick(LAST)}`;
        const city = pick(CITIES);
        const orderNo = `#${1000 + i}`;

        const prepaidFailed = method === "prepaid" && rand() < 0.05;
        const cancelled = !prepaidFailed && rand() < 0.03;

        let status: string = "placed";
        let shipment: null | {
          status: string; shippedMs: number; deliveredMs: number | null; codRemitted: number;
        } = null;

        if (prepaidFailed || cancelled) {
          status = "cancelled";
        } else if (ageDays < 0.3) {
          status = method === "prepaid" ? "paid" : "placed";
        } else {
          const shippedMs = createdMs + (0.5 + rand()) * DAY;
          const transitDays = 3 + rand() * 4;
          const settledOutcomeMs = shippedMs + transitDays * DAY;
          if (settledOutcomeMs > now.getTime()) {
            status = "shipped";
            shipment = { status: rand() < 0.1 ? "ndr" : "in_transit", shippedMs, deliveredMs: null, codRemitted: 0 };
          } else if (rand() < (method === "cod" ? 0.25 : 0.07)) {
            status = "rto";
            shipment = { status: "rto_delivered", shippedMs, deliveredMs: settledOutcomeMs, codRemitted: 0 };
          } else {
            status = "delivered";
            const remitted = method === "cod" && settledOutcomeMs + 7 * DAY < now.getTime() ? 1 : 0;
            shipment = { status: "delivered", shippedMs, deliveredMs: settledOutcomeMs, codRemitted: remitted };
          }
        }

        const orderId = Number(
          insOrder.run(tenantId, orderNo, customer, city, total, method, status, source, campaign, iso(createdMs))
            .lastInsertRowid,
        );

        if (method === "prepaid") {
          const payStatus = prepaidFailed ? "failed" : cancelled ? "refunded" : "captured";
          // ~2% of captured payments differ from the order total: these show up as mismatches.
          const amount = payStatus === "captured" && rand() < 0.02 ? total - Math.round(10 + rand() * 90) : total;
          const settledAt =
            payStatus === "captured" && now.getTime() - createdMs > 3 * DAY ? iso(createdMs + 2 * DAY) : null;
          insPayment.run(
            tenantId, orderId, `pay_${t.seed}${String(i).padStart(6, "0")}`,
            amount, round2(payStatus === "failed" ? 0 : amount * 0.02), payStatus, settledAt, iso(createdMs + 60_000),
          );
        }

        if (shipment) {
          insShipment.run(
            tenantId, orderId, `AWB${t.seed}${String(i).padStart(8, "0")}`, pick(COURIERS),
            shipment.status, Math.round(55 + rand() * 60), shipment.codRemitted,
            iso(shipment.shippedMs), shipment.deliveredMs ? iso(shipment.deliveredMs) : null,
          );
        }
      }

      // Daily ad spend per campaign.
      for (let d = 0; d < 60; d++) {
        const date = iso(now.getTime() - d * DAY).slice(0, 10);
        for (const c of CAMPAIGNS) {
          const spend = Math.round(300 + rand() * 1500);
          const impressions = Math.round(spend * (20 + rand() * 30));
          const clicks = Math.round(impressions * (0.008 + rand() * 0.02));
          insAd.run(tenantId, date, c, spend, impressions, clicks);
        }
      }
    });
  db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
