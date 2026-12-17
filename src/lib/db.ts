import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { SCHEMA } from "./schema";
import { seedDemoData } from "./seed";

/** Creates the schema on a connection. Used by the app and by tests. */
export function initDb(db: DatabaseSync): void {
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(SCHEMA);
}

let cached: DatabaseSync | null = null;

/** Opens the app database, creating and seeding it with demo data on first run. */
export function getDb(): DatabaseSync {
  if (cached) return cached;
  const file = path.resolve(process.env.DATABASE_PATH ?? "./data/dashboard.db");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL");
  initDb(db);
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM tenants").get() as { n: number };
  // Demo data is only for development. Set SEED_DEMO_DATA=false in production.
  if (n === 0 && process.env.SEED_DEMO_DATA !== "false") seedDemoData(db);
  cached = db;
  return db;
}
