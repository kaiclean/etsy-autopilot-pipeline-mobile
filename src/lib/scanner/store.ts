import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { DB } from "@/db";
import { withDbTransaction } from "@/db/transaction";
import {
  productScans as scans,
  physicalInventory,
  physicalPricing,
  scanImages,
  scanBytes,
  type Scan,
} from "@/db/schema";
import { ScanError, eligibility, type Draft } from "./contracts";
import { hash, preparePhoto } from "./photos";
import { pricePhysical } from "@/lib/product-pricing";
import { promptVersion } from "@/adapters/llm/product";

export const owned = (shop: string, id: string) => and(eq(scans.shopId, shop), eq(scans.id, id));
export async function readScan(db: DB, shop: string, id: string) {
  const [scan] = await db.select().from(scans).where(owned(shop, id));
  if (!scan) throw new ScanError("missing", 404);
  const images = await db
    .select({ id: scanImages.id, position: scanImages.position })
    .from(scanImages)
    .where(eq(scanImages.scanId, id))
    .orderBy(asc(scanImages.position));
  return { ...scan, images };
}
export async function history(db: DB, shop: string, offset = 0) {
  return db
    .select({
      id: scans.id,
      status: scans.status,
      createdAt: scans.createdAt,
      provider: scans.provider,
      title: sql<string>`coalesce(${scans.draft}->'copy'->>'title', ${scans.analysis}->>'productName','Pending analysis')`,
    })
    .from(scans)
    .where(eq(scans.shopId, shop))
    .orderBy(desc(scans.createdAt))
    .limit(50)
    .offset(offset);
}
type Photo = Awaited<ReturnType<typeof preparePhoto>>;
type Variant = "analysis" | "thumbnail" | "original";
// Neon HTTP has a response size ceiling. Keep reads and writes bounded, including full-resolution originals.
async function putPhoto(db: DB, id: string, position: number, photo: Photo) {
  const [image] = await db
    .insert(scanImages)
    .values({ scanId: id, position, fingerprint: photo.fingerprint })
    .returning();
  for (const variant of ["analysis", "thumbnail", "original"] as const) {
    const bytes = photo[variant];
    const size = 1024 * 1024;
    for (let offset = 0; offset < bytes.length; offset += size) {
      const hex = bytes.subarray(offset, offset + size).toString("hex");
      await db
        .insert(scanBytes)
        .values({ imageId: image.id, variant, part: offset / size, pixels: sql`decode(${hex},'hex')` });
    }
  }
}
export async function photoBytes(db: DB, shop: string, id: string, position: number, variant: Variant) {
  const chunks: Buffer[] = [];
  for (let part = 0; ; part++) {
    const [row] = await db
      .select({ data: sql<string>`encode(${scanBytes.pixels},'hex')` })
      .from(scanBytes)
      .innerJoin(scanImages, eq(scanBytes.imageId, scanImages.id))
      .innerJoin(scans, eq(scanImages.scanId, scans.id))
      .where(
        and(
          owned(shop, id),
          eq(scanImages.position, position),
          eq(scanBytes.variant, variant),
          eq(scanBytes.part, part),
        ),
      );
    if (!row) break;
    const chunk = Buffer.from(row.data, "hex");
    chunks.push(chunk);
    if (chunk.length < 1024 * 1024) break;
  }
  if (!chunks.length) throw new ScanError("missing", 404);
  return Buffer.concat(chunks);
}
export type Capture = { notes: string; language: "en" | "de"; separate?: string; append?: string; revision?: number };
export async function capture(
  db: DB,
  shop: string,
  files: File[],
  options: Capture,
  engine: { provider: string; model: string; version: string },
) {
  const start = performance.now();
  if (files.length < 1 || files.length > 6) throw new ScanError("input");
  const photos: Photo[] = [];
  for (const file of files) photos.push(await preparePhoto(file));
  const metrics = { preparationMs: Math.round((performance.now() - start) * 100) / 100 };
  const fingerprints = photos.map((p) => p.fingerprint);
  const { notes, language, append, separate } = options;
  const { provider, model } = engine;
  return withDbTransaction(db, async (tx) => {
    // Serialize overlap and duplicate checks for the same shop, including differing photo sets.
    await tx.execute(sql`select id from shops where id=${shop}::uuid for update`);
    const existing = append ? await readScan(tx, shop, append) : null;
    const count = existing?.images.length ?? 0;

    const cacheKey = hash(
      JSON.stringify([
        promptVersion,
        engine,
        notes,
        language,
        fingerprints,
        separate,
        append,
        options.revision,
        process.env.SCANNER_JPEG_QUALITY,
      ]),
    );
    const [hit] = await tx
      .select()
      .from(scans)
      .where(and(eq(scans.shopId, shop), eq(scans.cacheKey, cacheKey)));
    // Model identity becomes known only on claim. Coalesce pending uploads
    // but require an explicit duplicate choice before reusing a finished Mac scan.
    if (hit && provider === "mac" && hit.analysis && !append) return { duplicate: hit.id };
    if (hit) return { scan: hit, cached: true };
    if (count + photos.length > 6) throw new ScanError("input");
    if (
      existing &&
      (existing.revision !== options.revision ||
        !existing.analysis ||
        !["needs_information", "draft", "ready_for_review"].includes(existing.status))
    )
      throw new ScanError("stale", 409);
    if (!separate && !existing) {
      const [match] = await tx
        .select({ id: scans.id })
        .from(scans)
        .innerJoin(scanImages, eq(scans.id, scanImages.scanId))
        .where(and(eq(scans.shopId, shop), inArray(scanImages.fingerprint, fingerprints)))
        .limit(1);
      if (match) return { duplicate: match.id };
    }
    const values = {
      modelVersion: engine.version,
      provider,
      model,
      notes,
      language,
      cacheKey,
      metrics,
      status: "captured" as const,
      updatedAt: new Date(),
      failure: null,
    };
    const [scan] = existing
      ? await tx
          .update(scans)
          .set({ ...values, revision: existing.revision + 1 })
          .where(and(owned(shop, existing.id), eq(scans.revision, existing.revision)))
          .returning()
      : await tx
          .insert(scans)
          .values({ ...values, shopId: shop })
          .returning();
    if (!scan) throw new ScanError("stale", 409);
    if (existing) {
      await tx.update(physicalInventory).set({ reviewed: false }).where(eq(physicalInventory.scanId, scan.id));
      await tx.delete(physicalPricing).where(eq(physicalPricing.scanId, scan.id));
    }
    for (const [i, photo] of photos.entries()) await putPhoto(tx, scan.id, count + i, photo);
    return { scan, cached: false };
  });
}
export async function saveDraft(db: DB, scan: Scan, draft: Draft, revision: number, inventory: boolean) {
  if (!scan.analysis || !["needs_information", "ready_for_review", "draft"].includes(scan.status))
    throw new ScanError("stale", 409);
  const start = performance.now();
  const estimate = pricePhysical(draft.pricing, scan.analysis.category, draft.confirmed.material);
  const pricingMs = Math.round((performance.now() - start) * 100) / 100;
  return withDbTransaction(db, async (tx) => {
    const updatedAt = new Date();
    const status =
      inventory || scan.status === "draft"
        ? "draft"
        : eligibility(draft).reviewed
          ? "ready_for_review"
          : "needs_information";
    const [updated] = await tx
      .update(scans)
      .set({ draft, updatedAt, status, revision: revision + 1, metrics: { ...scan.metrics, pricingMs } })
      .where(and(owned(scan.shopId, scan.id), eq(scans.revision, revision), eq(scans.status, scan.status)))
      .returning();
    if (!updated) {
      const current = await readScan(tx, scan.shopId, scan.id);
      const [same] = await tx
        .select({ id: scans.id })
        .from(scans)
        .where(
          and(
            owned(scan.shopId, scan.id),
            sql`${scans.draft}=${JSON.stringify(draft)}::jsonb`,
            eq(scans.status, status),
          ),
        );
      if (same) return current;
      throw new ScanError("stale", 409);
    }
    const pricing = { scanId: scan.id, inputs: draft.pricing, estimate, updatedAt };
    await tx
      .insert(physicalPricing)
      .values(pricing)
      .onConflictDoUpdate({ target: physicalPricing.scanId, set: pricing });
    if (status === "draft") {
      const item = {
        scanId: scan.id,
        quantity: draft.quantity,
        confirmedAttributes: draft.confirmed,
        reviewed: eligibility(draft).reviewed,
        updatedAt,
      };
      await tx
        .insert(physicalInventory)
        .values(item)
        .onConflictDoUpdate({ target: physicalInventory.scanId, set: item });
    }
    return updated;
  });
}
export async function removeScan(db: DB, shop: string, id: string) {
  await db.delete(scans).where(owned(shop, id));
}
