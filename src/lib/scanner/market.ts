import { z } from "zod";
import { FEES } from "@/lib/fees";

export const reference = z.strictObject({
  title: z.string().trim().min(2).max(180),
  url: z
    .url({ protocol: /^https$/ })
    .max(500)
    .refine((s) => {
      if (!URL.canParse(s)) return false;
      const u = new URL(s);
      return !u.username && !u.password;
    }),
  price: z.number().positive().max(1000000),
  currency: z.enum(["CHF", "USD"]),
  shipping: z.number().nonnegative().max(50000),
  category: z.string().trim().min(1).max(80),
  material: z.string().max(80),
  observed: z.iso.date(),
  similarity: z.string().trim().min(2).max(240),
});
export type Reference = z.infer<typeof reference>;
export interface MarketAdapter {
  askingPrices(input: Reference[], category: string, material: string): ReturnType<typeof compare>;
}
export const sellerEvidence: MarketAdapter = { askingPrices: compare };
const norm = (s: string) => s.trim().toLowerCase();
function compare(rows: Reference[], category: string, material: string) {
  const seen = new Set<string>();
  const eligible = rows
    .flatMap((r) => {
      const u = new URL(r.url);
      const key =
        u.hostname.replace(/^www\./, "") + (u.pathname.match(/\/listing\/\d+/)?.[0] ?? u.pathname.replace(/\/$/, ""));
      const age = Date.now() - Date.parse(r.observed);
      if (
        seen.has(key) ||
        age < 0 ||
        age > 180 * 86400000 ||
        norm(r.category) !== norm(category) ||
        (r.material && norm(material) !== norm(r.material)) ||
        /\b(bulk|lot|bundle|digital|pdf|download|wholesale|konvolut|grosshandel|druckvorlage)\b/i.test(r.title)
      )
        return [];
      seen.add(key);
      return [
        {
          ...r,
          source: u.hostname,
          landed: Math.round((r.price + r.shipping) * (r.currency === "CHF" ? 1 : FEES.usdToChf) * 100),
        },
      ];
    })
    .sort((a, b) => a.landed - b.landed);
  const mid = eligible[Math.floor(eligible.length / 2)]?.landed ?? 0;
  const matches = eligible.filter((r) => r.landed >= mid / 3 && r.landed <= mid * 3);
  const quantile = (q: number) => {
    const p = (matches.length - 1) * q;
    const low = matches[Math.floor(p)].landed;
    return Math.round(low + (matches[Math.ceil(p)].landed - low) * (p % 1));
  };
  return {
    matches,
    quality: matches.length < 3 ? "insufficient" : matches.length < 6 ? "limited" : "moderate",
    quartiles: matches.length >= 3 ? [quantile(0.25), quantile(0.5), quantile(0.75)] : null,
  };
}
