import { and, eq, sql, lt, or } from "drizzle-orm";
import type { DB } from "@/db";
import { productScans as scans, shops, scannerRequests, type Scan, type Shop } from "@/db/schema";
import { getLLMProvider, type LLMProvider } from "@/adapters/llm";
import { cloudEstimate, modelName } from "@/adapters/llm/product";
import { getSetting } from "@/lib/settings";
import { isDemoMode } from "@/lib/config";
import { reserveAiBudget, recordAiSpend, finishAiBudgetReservation } from "@/lib/ai-budget";
import { priceInput } from "@/lib/product-pricing";
import { owned, photoBytes, readScan } from "./store";
import { attributes, ScanError, validateAnalysis, type ProductAnalysisInput, type Draft } from "./contracts";

// A hosted service cannot reach a Mac over localhost. Never inherit a paid
// provider from artwork generation when the scanner has no explicit opt-in.
export const macQueue = () =>
  process.env.SCANNER_EXECUTION === "mac" ||
  (!process.env.SCANNER_EXECUTION &&
    !!process.env.RAILWAY_ENVIRONMENT_ID &&
    process.env.SCANNER_ALLOW_CLOUD !== "true");
export const outbound = () =>
  macQueue() || (process.env.SCANNER_EXECUTION === "box" && process.env.AUTOPILOT_BOX_WORKER !== "1");
export async function engineFor(shop: Shop, consent: boolean) {
  if (macQueue()) return { provider: "mac", model: "pending", version: "pending" };
  if (outbound()) {
    const model = process.env.OLLAMA_LOCAL_VISION_MODEL;
    const version = process.env.SCANNER_MODEL_DIGEST;
    if (!model || !version) throw new ScanError("unsupported");
    return { provider: "ollama-local", model, version };
  }
  try {
    const client = getLLMProvider({ demo: isDemoMode(shop.etsyShopId) });
    if (
      !client.analyzeProduct ||
      (client.name === "mock-template" && process.env.LLM_PROVIDER && process.env.LLM_PROVIDER !== "mock")
    )
      throw new ScanError("unsupported");
    if (client.name !== "mock-template" && client.name !== "ollama-local") {
      if (!consent) throw new ScanError("cloud", 403);
      cloudEstimate();
    }
    const model = modelName(client.name);
    const version = (await client.productVersion?.()) ?? model;
    return { provider: client.name, model, version, client };
  } catch (e) {
    throw e instanceof ScanError ? e : new ScanError("unsupported", 503);
  }
}
type Engine = Awaited<ReturnType<typeof engineFor>>;
export async function allowed(db: DB, shop: string) {
  const [row] = await db.select().from(shops).where(eq(shops.id, shop));
  const settings = await getSetting(db, "automation");
  if (!row || row.killSwitch || settings.killSwitch) throw new ScanError("paused", 403);
  return settings;
}
let localActive = false;
async function invoke(db: DB, scan: Scan, client: LLMProvider, input: ProductAnalysisInput) {
  const local = client.name === "ollama-local";
  if (local && localActive) throw new ScanError("busy", 409);
  if (local) localActive = true;
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      input.signal.throwIfAborted();
      const automation = await allowed(db, scan.shopId);
      const charge = local || client.name === "mock-template" ? 0 : cloudEstimate();
      let reservationId: string | undefined;
      if (charge) {
        const reservation = await reserveAiBudget(db, {
          shopId: scan.shopId,
          estimatedCostChf: charge,
          dailyAiCapChf: automation.dailyAiCapChf,
          monthlyAiBudgetChf: automation.monthlyAiBudgetChf,
          now: new Date(),
        });
        if (!reservation.ok) throw new ScanError("budget", 429);
        reservationId = reservation.reservationId;
      }
      try {
        const result = await client.analyzeProduct!({ ...input, repair: attempt === 1 });
        if (reservationId) {
          await recordAiSpend(db, {
            shopId: scan.shopId,
            kind: "ai_text",
            amountChf: charge,
            note: "Physical scanner • configured request estimate",
            isDemo: false,
            reservationId,
          });
          await finishAiBudgetReservation(db, reservationId, "settled");
        }
        return validateAnalysis(result, input.photos.length);
      } catch (e) {
        if (reservationId) await finishAiBudgetReservation(db, reservationId, "uncertain");
        if (attempt === 0 && e instanceof ScanError && e.code === "invalid") continue;
        throw e;
      } finally {
        if (charge)
          await db
            .update(scans)
            .set({ aiCostChf: sql`${scans.aiCostChf}+${charge}` })
            .where(owned(scan.shopId, scan.id));
      }
    }
    throw new ScanError("invalid");
  } finally {
    if (local) localActive = false;
  }
}
async function runVision(
  db: DB,
  scan: Scan,
  engine: Engine,
  signal: AbortSignal,
  regenerate?: ProductAnalysisInput["regenerate"],
) {
  if (
    !engine.client ||
    scan.modelVersion !== engine.version ||
    scan.model !== engine.model ||
    scan.provider !== engine.provider
  )
    throw new ScanError("unsupported");
  const { images } = await readScan(db, scan.shopId, scan.id);
  const photos: Buffer[] = [];
  for (const { position } of images) photos.push(await photoBytes(db, scan.shopId, scan.id, position, "analysis"));
  const timeout = AbortSignal.timeout(engine.provider === "ollama-local" ? 150000 : 35000);
  try {
    return await invoke(db, scan, engine.client, {
      notes: scan.notes,
      language: scan.language,
      photos,
      regenerate,
      signal: AbortSignal.any([signal, timeout]),
    });
  } catch (e) {
    if (timeout.aborted || signal.aborted) throw new ScanError("timeout", 504);
    throw e instanceof ScanError ? e : new ScanError("unavailable", 503);
  }
}
export async function analyze(db: DB, scan: Scan, engine: Engine, signal: AbortSignal, retry = false) {
  if (!engine.client) {
    if (!retry) return scan;
    if (
      scan.provider !== engine.provider ||
      (engine.provider !== "mac" && (scan.modelVersion !== engine.version || scan.model !== engine.model))
    )
      throw new ScanError("unsupported");
    const [queued] = await db
      .update(scans)
      .set({ status: "captured", failure: null, updatedAt: new Date(), revision: scan.revision + 1 })
      .where(
        and(
          owned(scan.shopId, scan.id),
          eq(scans.revision, scan.revision),
          or(
            eq(scans.status, "failed"),
            and(eq(scans.status, "analyzing"), lt(scans.updatedAt, new Date(Date.now() - 240000))),
          ),
        ),
      )
      .returning();
    return queued ?? scan;
  }
  const start = Date.now();
  const key = owned(scan.shopId, scan.id);
  const [claimed] = await db
    .update(scans)
    .set({ status: "analyzing", updatedAt: new Date(), failure: null, revision: sql`${scans.revision}+1` })
    .where(
      and(
        key,
        eq(scans.revision, scan.revision),
        or(
          eq(scans.status, "captured"),
          retry ? eq(scans.status, "failed") : undefined,
          retry ? and(eq(scans.status, "analyzing"), lt(scans.updatedAt, new Date(Date.now() - 240000))) : undefined,
        ),
      ),
    )
    .returning();
  if (!claimed) return readScan(db, scan.shopId, scan.id);
  const fence = and(key, eq(scans.revision, claimed.revision));
  try {
    const analysis = await runVision(db, claimed, engine, signal);
    return await finishAnalysis(db, claimed, analysis, start);
  } catch (e) {
    const error = e instanceof ScanError ? e : new ScanError("internal", 500);
    await db.update(scans).set({ status: "failed", failure: error.code, updatedAt: new Date() }).where(fence);
    throw error;
  }
}
export async function finishAnalysis(db: DB, scan: Scan, analysis: ReturnType<typeof validateAnalysis>, start: number) {
  const inferenceMs = Math.max(0, Date.now() - start);
  const fence = and(owned(scan.shopId, scan.id), eq(scans.status, "analyzing"), eq(scans.revision, scan.revision));
  const copy = {
    title: analysis.listing.title,
    description: analysis.listing.description,
    tags: analysis.listing.tags,
  };
  const draft: Draft = scan.draft
    ? {
        ...scan.draft,
        confirmed: {
          ...scan.draft.confirmed,
          eligible: false,
          answers: analysis.sellerQuestions.map((q) => {
            const index =
              scan.analysis?.sellerQuestions.findIndex((old) => old.field === q.field && old.question === q.question) ??
              -1;
            return scan.draft?.confirmed.answers[index] ?? "";
          }),
        },
      }
    : { copy, quantity: 1, confirmed: attributes.parse({}), pricing: priceInput.parse({}) };
  const [saved] = await db
    .update(scans)
    .set({
      analysis,
      draft,
      status: "needs_information",
      updatedAt: new Date(),
      metrics: { ...scan.metrics, inferenceMs, listingInclusiveMs: inferenceMs, analysisTotalMs: Date.now() - start },
    })
    .where(fence)
    .returning();
  if (!saved) throw new ScanError("stale", 409);
  return saved;
}
export async function regenerate(
  db: DB,
  scan: Scan,
  engine: Engine,
  field: keyof Draft["copy"],
  requestId: string,
  signal: AbortSignal,
) {
  if (!scan.analysis || !engine.client) throw new ScanError("unsupported");
  const [request] = await db
    .insert(scannerRequests)
    .values({ shopId: scan.shopId, requestId, scanId: scan.id })
    .onConflictDoNothing()
    .returning();
  if (!request) {
    const [previous] = await db
      .select()
      .from(scannerRequests)
      .where(
        and(
          eq(scannerRequests.shopId, scan.shopId),
          eq(scannerRequests.scanId, scan.id),
          eq(scannerRequests.requestId, requestId),
        ),
      );
    if (previous?.result?.field === field) return previous.result;
    throw new ScanError("busy", 409);
  }
  const analysis = await runVision(db, scan, engine, signal, field);
  const result = { field, value: analysis.listing[field] };
  await db
    .update(scannerRequests)
    .set({ result })
    .where(and(eq(scannerRequests.shopId, scan.shopId), eq(scannerRequests.requestId, requestId)));
  return result;
}
