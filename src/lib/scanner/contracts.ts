import { z } from "zod";
import { priceInput } from "@/lib/product-pricing";
const short = z.string().trim().min(1).max(240);
const list = z.array(short).max(16);
export const copySchema = z.strictObject({
  title: short.max(140),
  description: z.string().trim().min(1).max(6000),
  tags: z
    .array(short.max(20))
    .min(1)
    .max(13)
    .refine((a) => new Set(a.map((t) => t.toLowerCase())).size === a.length),
});
export const analysisSchema = z.strictObject({
  productName: short,
  category: short.max(80),
  subcategory: short.nullable(),
  recognitionConfidence: z.enum(["low", "medium", "high"]),
  differentProducts: z.boolean(),
  observations: z.strictObject({
    colors: list,
    style: list,
    visibleFeatures: list,
    visibleMarkings: list,
    apparentCondition: short.nullable(),
    materialAppearance: list,
  }),
  unverifiedAttributes: list,
  sellerQuestions: z
    .array(z.strictObject({ field: short, question: short, reason: short, affectsPrice: z.boolean() }))
    .max(3),
  listing: copySchema.safeExtend({ imageAltText: z.array(short).min(1).max(6) }),
  photography: z.strictObject({
    quality: z.enum(["poor", "acceptable", "good"]),
    issues: list,
    recommendedPhotos: list,
  }),
  pricingSignals: z.strictObject({
    category: short,
    comparableSearchTerms: list,
    valueFactors: list,
    uncertainties: list,
  }),
  warnings: list,
});
export type ProductAnalysisResult = z.infer<typeof analysisSchema>;
export type ProductAnalysisInput = {
  photos: Buffer[];
  notes: string;
  language: "en" | "de";
  signal: AbortSignal;
  repair?: boolean;
  regenerate?: keyof z.infer<typeof copySchema>;
};
export const errorText = {
  unsupported: "Select a configured vision model. Check its image support and provider settings.",
  unavailable: "Vision service unavailable. Check the model is installed, loaded and reachable.",
  cloud: "Cloud photos require explicit configuration and consent. Check free-only mode.",
  budget: "AI spending limit reached. Check daily and monthly reservations.",
  paused: "Automation is paused for this shop.",
  timeout: "Analysis timed out. Check history before retrying.",
  invalid: "The model returned incomplete or unsafe product information. Try clearer images.",
  different: "These photos appear to show different products. Please scan each separately.",
  busy: "A scan is in progress. Check history or retry shortly.",
  format: "Use a valid JPEG, PNG or WebP image. For HEIC, export a JPEG on your iPhone.",
  size: "Choose a smaller photo (up to 8 MiB each, 50 MP and 9 MiB per batch).",
  stale: "This draft has changed. Reopen it before saving again.",
  missing: "Scan unavailable for this shop.",
  input: "Check fields, price, tag lengths and photo count.",
  auth: "Please sign in again.",
  origin: "Open the scanner in this dashboard.",
  limit: "Too many requests. Try again in a minute.",
  internal: "Could not complete this scan. Try again or check history.",
};
export class ScanError extends Error {
  constructor(
    public code: keyof typeof errorText,
    public status = 422,
  ) {
    super(errorText[code]);
  }
}
export const attributes = z.strictObject({
  material: z.string().max(80).default(""),
  weight: z.string().max(120).default(""),
  hallmark: z.string().max(120).default(""),
  authenticity: z.string().max(240).default(""),
  condition: z.string().max(240).default(""),
  dimensions: z.string().max(120).default(""),
  origin: z.string().max(240).default(""),
  shipping: z.string().max(240).default(""),
  evidence: z.string().max(500).default(""),
  relationship: z.enum(["unknown", "made", "designed", "vintage", "supply", "other"]).default("unknown"),
  accurate: z.boolean().default(false),
  rights: z.boolean().default(false),
  eligible: z.boolean().default(false),
  answers: z.array(z.string().max(500)).max(3).default([]),
});
export const draftSchema = z.strictObject({
  copy: copySchema,
  confirmed: attributes,
  quantity: z.number().int().min(1).max(999),
  pricing: priceInput,
});
export type Draft = z.infer<typeof draftSchema>;
export function eligibility(d: Draft) {
  const a = d.confirmed;
  return {
    reviewed: !!(
      a.eligible &&
      a.accurate &&
      a.rights &&
      a.origin.trim() &&
      a.condition.trim() &&
      a.shipping.trim() &&
      a.evidence.trim() &&
      a.relationship !== "unknown" &&
      a.relationship !== "other" &&
      d.quantity > 0
    ),
    submissionAllowed: false as const,
  };
}
export function validateAnalysis(raw: unknown, count: number) {
  if (typeof raw === "object" && raw && "differentProducts" in raw && raw.differentProducts === true)
    throw new ScanError("different");
  const result = analysisSchema.safeParse(raw);
  if (!result.success) throw new ScanError("invalid");
  const value = result.data;
  // Reject sensitive claims in generated public-facing fields, even if a stamp was read.
  const copy = [
    value.productName,
    value.listing.title,
    value.listing.description,
    ...value.listing.tags,
    ...value.listing.imageAltText,
  ]
    .join(" ")
    .normalize("NFKC");
  if (
    value.listing.imageAltText.length !== count ||
    /\b(?:gold(?![- ]tone)|silver(?![- ]tone)|sterling|solid gold|diamonds?|rub(?:y|ies)|sapphires?|emeralds?|platinum|authentic|certified|vintage|handmade|925|750|\d+\s*(?:k|kt|karat|carats?|mm|cm|g)|handgefertigt|handgemacht|echtgold|silber|sterlingsilber|diamant\w*|echtsilber|zertifiziert)\b/iu.test(
      copy,
    )
  )
    throw new ScanError("invalid");
  return value;
}
