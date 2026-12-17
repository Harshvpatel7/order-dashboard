/** Recreates the demo database: `npm run seed` */
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { initDb } from "../src/lib/db";
import { seedDemoData } from "../src/lib/seed";

const file = path.resolve(process.env.DATABASE_PATH ?? "./data/dashboard.db");
fs.mkdirSync(path.dirname(file), { recursive: true });
for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(file + suffix, { force: true });

const db = new DatabaseSync(file);
initDb(db);
seedDemoData(db);
const { n } = db.prepare("SELECT COUNT(*) AS n FROM orders").get() as { n: number };
console.log(`Seeded ${n} orders into ${file}`);
