import { PHASE_PRODUCTION_BUILD } from "next/constants";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production" || process.env.NEXT_PHASE === PHASE_PRODUCTION_BUILD) return;
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return;
  const { warnMissingJournalEntries } = await import("./db/migration-check");
  if (process.env.RAILWAY_ENVIRONMENT_ID) {
    try {
      // Run the normal additive migrations before Railway switches traffic.
      // Do not initialize the shop registry, seed or run automation here.
      const { migrateNeon } = await import("./db");
      const { sql } = await import("drizzle-orm");
      const db = await migrateNeon(url);
      await db.execute(sql`select s.model_version, i.fingerprint, b.pixels, v.confirmed_attributes, p.estimate, r.request_id
        from product_scans s, product_scan_images i, private_scan_bytes b,
        physical_inventory v, physical_pricing p, scanner_requests r limit 0`);
      console.info("Scanner schema ready (6 tables)");
    } catch {
      throw new Error("Database migration or scanner schema check failed");
    }
  }
  await warnMissingJournalEntries(url);
}
