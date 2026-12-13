import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { productScans as scans } from "@/db/schema";
import { config } from "@/lib/config";
import { bearerMatches } from "@/lib/bearer";
import { instructions } from "@/adapters/llm/product";
import { analysisSchema, ScanError, validateAnalysis } from "./contracts";
import { allowed, finishAnalysis, macQueue } from "./inference";
import { owned, photoBytes, readScan } from "./store";

function sign(shop: string, expiry: number) {
  if (!config.authSecret) throw new ScanError("auth", 401);
  const value = shop + "." + expiry;
  return (
    value +
    "." +
    createHmac("sha256", config.authSecret)
      .update("scanner:mac:v1:" + value)
      .digest("hex")
  );
}

export async function downloadWorker(shop: string, origin: string) {
  if (!macQueue() || !origin.startsWith("https://")) throw new ScanError("unsupported");
  const script = await readFile(path.join(process.cwd(), "workers/box/mac.mjs"), "utf8");
  const token = sign(shop, Date.now() + 7 * 86400000);
  return new Response("const connection = " + JSON.stringify({ origin, token }) + ";\n" + script, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": 'attachment; filename="autopilot-mac.mjs"',
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}

const claim = z.strictObject({
  action: z.literal("claim"),
  model: z
    .string()
    .regex(/^[a-zA-Z0-9./_:-]{1,120}$/)
    .refine((m) => !/cloud/i.test(m)),
  version: z.string().regex(/^(sha256:)?[a-f0-9]{64}$/),
});
const lease = { id: z.uuid(), revision: z.number().int().positive() };
const message = z.discriminatedUnion("action", [
  claim,
  z.strictObject({ action: z.literal("finish"), ...lease, result: z.unknown(), repair: z.boolean() }),
  z.strictObject({ action: z.literal("fail"), ...lease, reason: z.enum(["unavailable", "timeout", "invalid"]) }),
]);

export function workerShop(header: string | null) {
  const [shop, expiry] = (header ?? "").slice(7).split(".");
  if (
    !macQueue() ||
    !z.uuid().safeParse(shop).success ||
    !Number.isSafeInteger(Number(expiry)) ||
    Number(expiry) <= Date.now() ||
    !bearerMatches(header, sign(shop, Number(expiry)))
  )
    throw new ScanError("auth", 401);
  return shop;
}

export async function work(shop: string, raw: unknown) {
  const body = message.parse(raw);
  const db = await getDb();
  if (body.action === "claim") {
    const [next] = await db
      .select({ id: scans.id, revision: scans.revision })
      .from(scans)
      .where(and(eq(scans.shopId, shop), eq(scans.provider, "mac"), eq(scans.status, "captured")))
      .orderBy(asc(scans.updatedAt))
      .limit(1);
    if (!next) return { job: null };
    await allowed(db, shop);
    const [taken] = await db
      .update(scans)
      .set({
        status: "analyzing",
        updatedAt: new Date(),
        revision: sql`${scans.revision}+1`,
        model: body.model,
        modelVersion: body.version,
      })
      .where(
        and(
          owned(shop, next.id),
          eq(scans.provider, "mac"),
          eq(scans.revision, next.revision),
          eq(scans.status, "captured"),
        ),
      )
      .returning();
    if (!taken) return { job: null };
    const { id, revision, language, notes } = taken;
    const { images } = await readScan(db, shop, id);
    const photos: string[] = [];
    for (const image of images)
      photos.push((await photoBytes(db, shop, id, image.position, "analysis")).toString("base64"));
    return { job: { id, revision, language, notes, photos, instructions, schema: z.toJSONSchema(analysisSchema) } };
  }
  const scan = await readScan(db, shop, body.id);
  if (scan.provider !== "mac" || scan.revision !== body.revision || scan.status !== "analyzing")
    throw new ScanError("stale", 409);
  const fence = and(owned(shop, scan.id), eq(scans.revision, scan.revision), eq(scans.status, "analyzing"));
  try {
    if (body.action === "fail") throw new ScanError(body.reason);
    const result = validateAnalysis(body.result, scan.images.length);
    await finishAnalysis(db, scan, result, scan.updatedAt.getTime());
    return { saved: true };
  } catch (error) {
    if (!(error instanceof ScanError) || error.code === "stale") throw error;
    if (error.code === "invalid" && body.action === "finish" && !body.repair) return { repair: true };
    await db.update(scans).set({ status: "failed", failure: error.code, updatedAt: new Date() }).where(fence);
    return { failed: error.code };
  }
}
