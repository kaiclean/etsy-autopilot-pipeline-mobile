import { and, asc, eq } from "drizzle-orm";
import type { DB } from "@/db";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { productScans } from "@/db/schema";
import { resolveActiveShop } from "@/lib/shops";
import { allowed, analyze, engineFor } from "@/lib/scanner/inference";
import { ScanError } from "@/lib/scanner/contracts";

async function main() {
  if (
    !process.env.DATABASE_URL ||
    process.env.LLM_PROVIDER !== "ollama-local" ||
    process.env.FREE_ONLY_MODE !== "true" ||
    !process.env.BOX_SHOP_ID
  )
    throw new ScanError("unsupported");
  process.env.AUTOPILOT_BOX_WORKER = "1";
  // The dashboard owns migrations and registry sync. Never seed or reconfigure shops on the Mac.
  const db = drizzle(neon(process.env.DATABASE_URL)) as unknown as DB;
  const shop = await resolveActiveShop(db, process.env.BOX_SHOP_ID);
  if (shop.id !== process.env.BOX_SHOP_ID) throw new ScanError("missing");
  const engine = await engineFor(shop, false);
  console.info("Installed local model digest", engine.version);
  if (process.argv.includes("--check")) return;
  if (engine.version !== process.env.SCANNER_MODEL_DIGEST) throw new ScanError("unsupported");
  do {
    const [scan] = await db
      .select()
      .from(productScans)
      .where(
        and(
          eq(productScans.shopId, shop.id),
          eq(productScans.provider, "ollama-local"),
          eq(productScans.model, engine.model),
          eq(productScans.status, "captured"),
        ),
      )
      .orderBy(asc(productScans.createdAt))
      .limit(1);
    if (scan) {
      await allowed(db, shop.id);
      try {
        const current = await engineFor(shop, false);
        if (current.version !== engine.version) throw new ScanError("unsupported");
        await analyze(db, scan, current, new AbortController().signal);
      } catch (e) {
        console.error("Analysis failed", e instanceof ScanError ? e.code : "internal");
        if (e instanceof ScanError && e.code === "unsupported") throw e;
        await new Promise((r) => setTimeout(r, 15000));
      }
    }
    if (process.argv.includes("--once")) return;
    await new Promise((r) => setTimeout(r, scan ? 1000 : 15000));
  } while (true);
}
main().catch((e) => {
  console.error("Scanner stopped", e instanceof ScanError ? e.code : "configuration");
  process.exitCode = 1;
});
