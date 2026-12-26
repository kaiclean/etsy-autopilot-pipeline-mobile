/**
 * Etsy API Terms §5 (24) forbid automated access to the Etsy Site (etsy.com pages, search,
 * autocomplete, image CDN). Server-side code may only talk to the official API and OAuth token
 * hosts. www.etsy.com/oauth/connect is only ever opened in the seller's own browser, never fetched.
 *
 * This is the last line of defence at every generic outbound fetch. The Etsy transport and the
 * hot-signals fetcher keep their own stricter allowlists; this guard makes sure a new code path
 * cannot reach an Etsy site host by accident.
 */
export const ALLOWED_ETSY_HOSTS: ReadonlySet<string> = new Set(["openapi.etsy.com", "api.etsy.com"]);

function normalHost(hostname: string) {
  return hostname.toLowerCase().replace(/\.$/, "");
}

export function isEtsyHost(hostname: string) {
  const h = normalHost(hostname);
  return h === "etsy.com" || h.endsWith(".etsy.com") ||
    h === "etsystatic.com" || h.endsWith(".etsystatic.com") ||
    h === "etsy.me";
}

/** Throws before any server-side fetch to an Etsy host that is not the official API. */
export function assertAllowedEtsyFetch(url: string | URL) {
  let parsed: URL;
  try {
    parsed = url instanceof URL ? url : new URL(url);
  } catch {
    return;
  }
  const host = normalHost(parsed.hostname);
  if (!isEtsyHost(host)) return;
  if (!ALLOWED_ETSY_HOSTS.has(host) || parsed.port || parsed.protocol !== "https:") {
    throw new Error(`Blocked request to ${parsed.host}: only https://openapi.etsy.com and https://api.etsy.com are allowed (Etsy API Terms §5).`);
  }
}
