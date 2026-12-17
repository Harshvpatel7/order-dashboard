import type Database from "better-sqlite3";
import { listTenants, type Tenant } from "./queries";

type Raw = string | string[] | undefined;
const first = (v: Raw) => (Array.isArray(v) ? v[0] : v);

export const ALLOWED_DAYS = [7, 30, 60] as const;

/** Picks the tenant from `?tenant=`; falls back to the first one. Returns null if none exist. */
export function resolveTenant(db: Database.Database, raw: Raw): Tenant | null {
  const tenants = listTenants(db);
  const id = Number(first(raw));
  return tenants.find((t) => t.id === id) ?? tenants[0] ?? null;
}

/** Strict tenant lookup for the API: an unknown id is an error, not a silent fallback. */
export function findTenant(db: Database.Database, raw: Raw): Tenant | null {
  const id = Number(first(raw));
  if (!Number.isInteger(id)) return null;
  return listTenants(db).find((t) => t.id === id) ?? null;
}

export function resolveDays(raw: Raw): number {
  const n = Number(first(raw));
  return (ALLOWED_DAYS as readonly number[]).includes(n) ? n : 30;
}
