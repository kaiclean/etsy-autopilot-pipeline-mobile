import { z } from "zod";
import { calculateFees, FEES } from "./fees";
import { reference, sellerEvidence } from "./scanner/market";

const amount = z.number().nonnegative().max(1_000_000).multipleOf(0.01);
export const priceInput = z
  .strictObject({
    purchase: amount.nullable().default(null),
    material: amount.nullable().default(null),
    minutes: z.number().int().min(0).max(60000).default(0),
    hourly: amount.default(0),
    packaging: amount.default(0),
    sellerShipping: amount.default(0),
    buyerShipping: amount.default(0),
    other: amount.default(0),
    target: z.number().min(0).max(100).multipleOf(0.01).default(30),
    ads: z.boolean().default(false),
    ending: z.enum(["none", "90", "95"]).default("90"),
    selected: amount
      .refine((n) => n > 0)
      .nullable()
      .default(null),
    method: z.enum(["cost", "market", "combined"]).default("combined"),
    references: z.array(reference).max(30).default([]),
  })
  .refine((x) => x.purchase === null || x.material === null, "Choose either acquisition or material cost");
export type Pricing = z.infer<typeof priceInput>;
const cents = (value: number) => Math.round(value * 100);
const MAX = 100_000_000;
export function pricePhysical(input: z.input<typeof priceInput>, category = "", material = "") {
  const p = priceInput.parse(input);
  const market = sellerEvidence.askingPrices(p.references, category, material);
  const labor = Math.round((cents(p.hourly) * p.minutes) / 60);
  const cost =
    cents(p.purchase ?? p.material ?? 0) + labor + cents(p.packaging) + cents(p.sellerShipping) + cents(p.other);
  const known = (p.purchase !== null || p.material !== null) && (!p.minutes || p.hourly > 0);
  const shipping = cents(p.buyerShipping);
  const rate =
    (FEES.transactionRate + FEES.processingRate) * (1 + FEES.vatOnFeesRate) + (p.ads ? FEES.offsiteAdsRate : 0);
  const fixed = (FEES.listingFeeUsd * FEES.usdToChf + FEES.processingFixedChf) * (1 + FEES.vatOnFeesRate) * 100;
  const fees = (price: number) =>
    calculateFees({ priceChf: price / 100, shippingChf: p.buyerShipping, offsiteAds: p.ads });
  function minimum(target: number) {
    const slope = 1 - rate - target / 100;
    if (slope <= 0) return null;
    // The aggregate fee rounds once to cents. Start below the first possible
    // passing cent, then check exact basis points (rounded margins can lie).
    const start = Math.max(1, Math.floor((cost + fixed - 0.5) / slope) - shipping - 1);
    for (let n = start; n <= MAX && n < start + 100000; n++) {
      const revenue = n + shipping;
      if ((revenue - cost - cents(fees(n).totalEtsyFeesChf)) * 10000 >= revenue * cents(target)) return n;
    }
    return null;
  }
  const floor = known ? minimum(p.target) : null;
  const breakEven = known ? minimum(0) : null;
  const marketUsed = p.method !== "cost" && market.quartiles !== null;
  const impossible = known && floor === null;
  function suggest(raw: number) {
    let n = Math.max(1, raw, floor ?? 0);
    const step = p.ending === "none" ? 1 : 100;
    if (step === 100) n = Math.ceil((n - Number(p.ending)) / 100) * 100 + Number(p.ending);
    for (let i = 0; i < 100000 && n <= MAX; i++, n += step) {
      if (!known || (n + shipping - cost - cents(fees(n).totalEtsyFeesChf)) * 10000 >= (n + shipping) * cents(p.target))
        return n / 100;
    }
    return null;
  }
  const tiers = impossible
    ? null
    : marketUsed
      ? market.quartiles!.map((v) => suggest(v - shipping))
      : floor !== null
        ? [1, 1.1, 1.3].map((k) => suggest(Math.round(floor * k)))
        : null;
  const recommended = tiers?.[1] ?? null;
  const price = p.selected ?? recommended;
  const breakdown = price === null ? null : fees(cents(price));
  const revenue = price === null ? 0 : cents(price) + shipping;
  const total = breakdown && known ? cost + cents(breakdown.totalEtsyFeesChf) : null;
  const net = total === null ? null : revenue - total;
  return {
    market,
    breakEven: breakEven === null ? null : breakEven / 100,
    quick: tiers?.[0] ?? null,
    recommended,
    premium: tiers?.[2] ?? null,
    provenance: !known
      ? marketUsed
        ? "Preliminary estimate"
        : "Insufficient information"
      : marketUsed
        ? p.method === "combined"
          ? "Combined"
          : "Market-supported"
        : "Cost-based",
    message:
      impossible || (tiers && recommended === null)
        ? "Target margin is unreachable within the price limit."
        : !known
          ? "Enter purchase or material cost and a rate for any labor to estimate profit."
          : p.method !== "cost" && !marketUsed
            ? "Fewer than three comparable asking prices. Using costs only."
            : null,
    labor: labor / 100,
    price,
    breakdown,
    total: total === null ? null : total / 100,
    net: net === null ? null : net / 100,
    margin: net === null ? null : Math.round((net * 10000) / revenue) / 100,
    belowTarget: net !== null && net * 10000 < revenue * cents(p.target),
  };
}
