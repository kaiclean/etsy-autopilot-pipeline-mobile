import { beforeAll, afterEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { getDb } from "@/db";
import { config } from "@/lib/config";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth";
import { scannerApi } from "@/lib/scanner/api";
import { readScan, removeScan } from "@/lib/scanner/store";
import { resolveActiveShop } from "@/lib/shops";
import { sampleAnalysis } from "@/adapters/llm/product";

const db = await getDb();
const shop = await resolveActiveShop(db);
const origin = "http://localhost:4317";
let cookie: string;
let jpeg: File;
const photo = (bytes: Buffer, type = "image/jpeg") => new File([new Uint8Array(bytes)], "item", { type });
const input = {
  photos: [Buffer.from("photo")],
  notes: "",
  language: "en" as const,
  signal: new AbortController().signal,
};
const sample = await sampleAnalysis(input);
beforeAll(async () => {
  cookie = SESSION_COOKIE + "=" + (await createSessionToken(config.authSecret!));
  jpeg = photo(
    await sharp({ create: { width: 180, height: 240, channels: 3, background: "#335566" } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer(),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
async function call(path: string, method = "GET", payload?: unknown, session = cookie, site = origin) {
  const headers = new Headers({ cookie: session, origin: site });
  const body = payload instanceof FormData ? payload : JSON.stringify(payload);
  if (body) headers.set("content-length", String(body instanceof FormData ? 3000 : body.length));
  if (typeof body === "string") headers.set("content-type", "application/json");
  return scannerApi(new NextRequest(origin + "/api/scanner/" + path, { method, headers, body }), {
    params: Promise.resolve({ path: path.split("/").filter(Boolean) }),
  });
}
function submit(files = [jpeg], info = {}) {
  const form = new FormData();
  files.forEach((f) => form.append("photo", f));
  form.append("info", JSON.stringify({ language: "en", notes: "", ...info }));
  return call("analyze", "POST", form).then((r) => r.json());
}
const railwayOrigin = "https://scanner.example.org";
async function workerDownload() {
  vi.stubEnv("RAILWAY_ENVIRONMENT_ID", "hosted");
  vi.stubEnv("RAILWAY_PUBLIC_DOMAIN", "scanner.example.org");
  const response = await call("mac-download", "POST", {}, cookie, railwayOrigin);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(response.status).toBe(200);
  const script = await response.text();
  expect(script).not.toContain(config.authSecret);
  const { token } = JSON.parse(script.split("\n")[0].slice("const connection = ".length, -1));
  return String(token);
}
const claim = { action: "claim", model: "local:2b", version: "b".repeat(64) };
async function worker(token: string, payload: unknown = claim) {
  const body = JSON.stringify(payload);
  const headers = {
    authorization: "Bearer " + token,
    "Content-Type": "application/json",
    "content-length": String(Buffer.byteLength(body)),
  };
  return scannerApi(new NextRequest(railwayOrigin + "/api/scanner/mac", { method: "POST", headers, body }), {
    params: Promise.resolve({ path: ["mac"] }),
  });
}
it("requires an owner download, trusted origin and scoped unexpired worker bearer", async () => {
  const token = await workerDownload();
  expect((await call("mac-download", "POST", {}, "", railwayOrigin)).status).toBe(401);
  expect((await call("mac-download", "POST", {}, cookie, "https://another.invalid")).status).toBe(403);
  expect((await call("mac", "POST", claim)).status).toBe(401);
  expect((await worker(token.replace(shop.id, crypto.randomUUID()))).status).toBe(401);
  expect((await worker(token, { ...claim, model: "example:cloud" })).status).toBe(400);
  const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 8 * 86400000);
  try {
    expect((await worker(token)).status).toBe(401);
  } finally {
    now.mockRestore();
  }
});
it("queues on Railway with no cloud request, fences concurrent claims and validates a repaired result", async () => {
  const token = await workerDownload();
  const network = vi.fn();
  vi.stubGlobal("fetch", network);
  const { scan } = await submit([jpeg], { separate: crypto.randomUUID() });
  expect(scan.provider).toBe("mac");
  expect(scan.status).toBe("captured");
  const claims = await Promise.all([worker(token), worker(token)]);
  const jobs = (await Promise.all(claims.map((r) => r.json()))).map((r) => r.job).filter(Boolean);
  expect(jobs.length).toBe(1);
  const [{ id, revision, photos }] = jobs;
  expect(id).toBe(scan.id);
  expect(photos).toHaveLength(1);
  expect(photos[0].startsWith("/9j/")).toBe(true);
  const finish = { action: "finish", id, revision, result: sample, repair: true };
  expect(await (await worker(token, { ...finish, result: {}, repair: false })).json()).toEqual({ repair: true });
  expect(await (await worker(token, finish)).json()).toEqual({ saved: true });
  expect((await worker(token, finish)).status).toBe(409);
  const result = await readScan(db, shop.id, id);
  expect(result.draft?.copy.description).toBe(sample.listing.description);
  expect(result.modelVersion).toBe(claim.version);
  expect(network).not.toHaveBeenCalled();
  await removeScan(db, shop.id, id);
});
it("rejects late worker results after timeout, retry and deletion", async () => {
  const token = await workerDownload();
  const { scan } = await submit([jpeg], { separate: crypto.randomUUID() });
  const { job } = await (await worker(token)).json();
  const { id, revision } = job;
  expect(id).toBe(scan.id);
  expect(await (await worker(token, { action: "fail", id, revision, reason: "timeout" })).json()).toEqual({
    failed: "timeout",
  });
  expect((await call(id + "/retry", "POST", { consent: false, requestId: crypto.randomUUID() })).status).toBe(200);
  const newer = (await (await worker(token)).json()).job;
  const finish = { action: "finish", id, revision, result: sample, repair: false };
  expect((await worker(token, finish)).status).toBe(409);
  await removeScan(db, shop.id, id);
  expect((await worker(token, { ...finish, revision: newer.revision })).status).toBe(404);
});
