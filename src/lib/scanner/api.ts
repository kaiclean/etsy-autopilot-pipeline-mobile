import { z, ZodError } from "zod";
import { NextRequest } from "next/server";
import { getDb } from "@/db";
import { config } from "@/lib/config";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { ACTIVE_SHOP_COOKIE, resolveActiveShop } from "@/lib/shops";
import { pricePhysical, priceInput } from "@/lib/product-pricing";
import { ScanError, draftSchema } from "./contracts";
import { allowed, analyze, engineFor, regenerate } from "./inference";
import { capture, history, photoBytes, readScan, removeScan, saveDraft } from "./store";

import { work, workerShop, downloadWorker } from "./mac";

const buckets = new Map<string, { until: number; used: number }>();
function limit(key: string, max: number) {
  const now = Date.now();
  const current = buckets.get(key);
  if (!current || current.until < now) buckets.set(key, { until: now + 60000, used: 1 });
  else if (++current.used > max) throw new ScanError("limit", 429);
}
const revision = z.number().int().nonnegative();
const captureSchema = z.strictObject({
  language: z.enum(["en", "de"]),
  notes: z.string().trim().max(2000),
  separate: z.uuid().optional(),
  append: z.uuid().optional(),
  revision: revision.optional(),
  consent: z.boolean().default(false),
});
async function dispatch(req: NextRequest, path: string[], signal: AbortSignal) {
  if (path.length === 1 && path[0] === "mac" && req.method === "POST") {
    const shop = workerShop(req.headers.get("authorization"));
    limit(shop + "worker", 30);
    const size = Number(req.headers.get("content-length"));
    if (!Number.isSafeInteger(size) || size <= 0 || size > 128 * 1024) throw new ScanError("size", 413);
    if (!req.headers.get("content-type")?.startsWith("application/json")) throw new ScanError("input", 400);
    return work(shop, await req.json());
  }
  if (!(await verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value, config.authSecret)))
    throw new ScanError("auth", 401);
  const method = req.method;
  const get = method === "GET";
  const upload = method === "POST" && path[0] === "analyze";
  if (!get) {
    const railway = process.env.RAILWAY_PUBLIC_DOMAIN;
    const origin =
      railway && req.headers.get("origin") === "https://" + railway
        ? "https://" + railway
        : new URL(process.env.APP_URL || req.url).origin;
    if (req.headers.get("origin") !== origin || req.headers.get("sec-fetch-site") === "cross-site")
      throw new ScanError("origin", 403);
    if (method !== "DELETE") {
      const size = Number(req.headers.get("content-length") ?? -1);
      if (!Number.isSafeInteger(size) || size <= 0 || size > (upload ? 9 * 1024 * 1024 : 128 * 1024))
        throw new ScanError("size", 413);
      if (!req.headers.get("content-type")?.startsWith(upload ? "multipart/form-data" : "application/json"))
        throw new ScanError("input", 400);
    }
  }
  const db = await getDb();
  const cookie = req.cookies.get(ACTIVE_SHOP_COOKIE)?.value;
  const shop = await resolveActiveShop(db, cookie);
  if (cookie && cookie !== shop.id) throw new ScanError("missing", 404);
  limit(shop.id + (get ? "read" : "write"), get ? 360 : 60);
  const [id, action, variant, position] = path;
  if (method === "POST" && id === "mac-download" && path.length === 1)
    return downloadWorker(shop.id, req.headers.get("origin")!);
  if (!id && get)
    return history(
      db,
      shop.id,
      z.coerce
        .number()
        .int()
        .min(0)
        .max(100000)
        .parse(req.nextUrl.searchParams.get("offset") ?? 0),
    );
  if (path.length === 1 && upload) {
    limit(shop.id + "vision", 12);
    await allowed(db, shop.id);
    const form = await req.formData();
    const opts = captureSchema.parse(JSON.parse(String(form.get("info"))));
    const files = form.getAll("photo");
    if (!files.every((f) => f instanceof File)) throw new ScanError("format");
    const { client, ...engine } = await engineFor(shop, opts.consent);
    const result = await capture(db, shop.id, files, opts, engine);
    if (!result.scan || result.cached || !client) return result;
    try {
      return { ...result, scan: await analyze(db, result.scan, { client, ...engine }, signal) };
    } catch (e) {
      if (e instanceof ScanError) return { scan: await readScan(db, shop.id, result.scan.id) };
      throw e;
    }
  }
  z.uuid().parse(id);
  if (get && action === "image" && path.length === 4) {
    const bytes = await photoBytes(
      db,
      shop.id,
      id,
      z.coerce.number().int().min(0).max(5).parse(position),
      z.enum(["original", "thumbnail", "analysis"]).parse(variant),
    );
    return new Response(new Uint8Array(bytes), {
      headers: { "Content-Type": "image/jpeg", "Cross-Origin-Resource-Policy": "same-origin" },
    });
  }
  if (path.length > 2) throw new ScanError("missing", 404);
  if (!action && method === "DELETE") {
    await removeScan(db, shop.id, id);
    return { deleted: true };
  }
  const scan = await readScan(db, shop.id, id);
  if (get && !action) return scan;
  if ((method === "PATCH" && !action) || (method === "POST" && action === "draft")) {
    const data = z.strictObject({ draft: draftSchema, revision }).parse(await req.json());
    return saveDraft(db, scan, data.draft, data.revision, action === "draft");
  }
  if (method === "POST" && (action === "pricing" || action === "comparables")) {
    const data = z.strictObject({ pricing: priceInput, material: z.string().max(80) }).parse(await req.json());
    const quote = pricePhysical(data.pricing, scan.analysis?.category, data.material);
    return action === "pricing" ? quote : quote.market;
  }
  if (method === "POST" && (action === "regenerate" || action === "retry")) {
    limit(shop.id + "vision", 12);
    await allowed(db, shop.id);
    const data = z
      .strictObject({
        consent: z.boolean(),
        field: z.enum(["title", "description", "tags"]).optional(),
        requestId: z.uuid(),
      })
      .parse(await req.json());
    const engine = await engineFor(shop, data.consent);
    if (action === "retry") {
      return analyze(db, scan, engine, signal, true);
    }
    if (data.field) return regenerate(db, scan, engine, data.field, data.requestId, signal);
  }
  throw new ScanError("input", 400);
}
export async function scannerApi(req: NextRequest, { params }: { params: Promise<{ path?: string[] }> }) {
  const correlation = crypto.randomUUID();
  const start = Date.now();
  const { path = [] } = await params;
  let response: Response;
  let code: string | undefined;
  const deadline = AbortSignal.timeout(190000);
  try {
    const result = await dispatch(req, path, AbortSignal.any([deadline, req.signal]));
    response = result instanceof Response ? result : Response.json(result);
    if (result && "scan" in result && result.scan?.failure) code = result.scan.failure;
  } catch (e) {
    const error =
      e instanceof ScanError
        ? e
        : e instanceof ZodError || e instanceof SyntaxError
          ? new ScanError("input", 400)
          : new ScanError("internal", 500);
    code = error.code;
    response = Response.json({ error: error.message, code, correlation }, { status: error.status });
  }
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Request-ID", correlation);
  if ((req.method !== "GET" && path[0] !== "mac") || code)
    console.info(
      JSON.stringify({
        event: "scanner",
        correlation,
        method: req.method,
        analysis: path[0] === "analyze",
        status: response.status,
        code,
        elapsedMs: Date.now() - start,
      }),
    );
  return response;
}
