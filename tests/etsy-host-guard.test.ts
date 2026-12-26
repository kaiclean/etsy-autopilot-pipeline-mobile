import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assertAllowedEtsyFetch, isEtsyHost } from "@/lib/etsy-host-guard";

describe("assertAllowedEtsyFetch", () => {
  it("allows the official API and OAuth token hosts", () => {
    expect(() => assertAllowedEtsyFetch("https://openapi.etsy.com/v3/application/shops/1")).not.toThrow();
    expect(() => assertAllowedEtsyFetch("https://api.etsy.com/v3/public/oauth/token")).not.toThrow();
    expect(() => assertAllowedEtsyFetch(new URL("https://OPENAPI.ETSY.COM./v3/application/listings/active"))).not.toThrow();
  });

  it.each([
    "https://www.etsy.com/search?q=poster",
    "https://etsy.com/c/art-and-collectibles",
    "https://www.etsy.com/market/wall_art",
    "https://www.etsy.com/suggestions_ajax.php?search_query=poster",
    "https://www.etsy.com/listing/123/poster",
    "https://www.etsy.com/oauth/connect?client_id=x",
    "https://i.etsystatic.com/123/r/il/abc/1.jpg",
    "https://etsy.me/abc",
    "http://openapi.etsy.com/v3/application/shops/1",
    "https://openapi.etsy.com:8443/v3/application/shops/1",
  ])("blocks %s", (url) => {
    expect(() => assertAllowedEtsyFetch(url)).toThrow(/Blocked/);
  });

  it("ignores non-Etsy hosts and lookalikes", () => {
    expect(() => assertAllowedEtsyFetch("https://api.printify.com/v1/shops.json")).not.toThrow();
    expect(() => assertAllowedEtsyFetch("https://www.etsy.com.evil.invalid/search")).not.toThrow();
    expect(() => assertAllowedEtsyFetch("https://notetsy.com/search")).not.toThrow();
    expect(isEtsyHost("www.etsy.com.evil.invalid")).toBe(false);
  });
});

describe("no Etsy site access in src", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(name)) files.push(p);
    }
  };
  walk(join(process.cwd(), "src"));
  const read = (f: string) => readFileSync(f, "utf8");

  it("has no hard-coded etsy.com search, category, market or autocomplete URLs", () => {
    const hits = files.filter((f) => /etsy\.com\/(search|c\/|market\/|suggestions|api\/v3\/ajax)/.test(read(f)));
    expect(hits).toEqual([]);
  });

  it("guards every raw fetch in the Etsy adapter and hot-signals fetcher", () => {
    const scoped = files.filter((f) => /src[\\/](adapters[\\/]etsy|pipeline[\\/]hot-signals)[\\/]/.test(f));
    const unguarded = scoped.filter((f) => {
      const src = read(f);
      const rawFetch = /(^|[^.\w])fetch\(/m.test(src) || /\?\? fetch\)\(/.test(src);
      const routedThroughTransport = /officialEtsyUrl\(/.test(src);
      return rawFetch && !routedThroughTransport && !src.includes("assertAllowedEtsyFetch");
    });
    expect(unguarded).toEqual([]);
  });
});
