"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, Camera, Copy, RefreshCw, Save, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { Scan } from "@/db/schema";
import { draftSchema, eligibility, errorText, type Draft } from "@/lib/scanner/contracts";
import { Panel } from "@/components/common";
import { Button } from "@/components/ui/button";
import { api, describe, HistoryLink, inputClass, json, photoUrl } from "./shared";
import { Capture } from "./capture";
import { Prices } from "./prices";

type Field = keyof Draft["copy"];
type RecordScan = Scan & { images: { position: number }[] };
const factLabels = {
  material: "Material",
  dimensions: "Size / dimensions",
  weight: "Weight",
  hallmark: "Hallmark or stamp",
  authenticity: "Metal, gemstone & authenticity evidence",
  condition: "Condition",
  origin: "Origin",
  shipping: "Shipping method & timing",
  evidence: "Making process, vintage date proof or supply use",
};
export function Editor({ scan, box }: { scan: RecordScan; box: boolean }) {
  const router = useRouter();
  const [draft, set] = useState(scan.draft);
  const [selected, select] = useState(0);
  const [revision, setRevision] = useState(scan.revision);
  const [saved, setSaved] = useState(scan.status === "draft");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [suggestion, suggest] = useState<{ field: Field; value: string | string[] } | null>(null);
  const [tags, setTags] = useState(scan.draft?.copy.tags.join(", ") ?? "");
  const [dirty, mark] = useState(false);
  const [adding, add] = useState(false);
  const [consent, allow] = useState(false);
  const title = useRef<HTMLInputElement>(null);
  const waiting = scan.status === "captured" || scan.status === "analyzing";
  const cloud = !["mock-template", "ollama-local", "mac"].includes(scan.provider);
  const url = "/" + scan.id;
  const a = scan.analysis;
  const pending = useRef(false);
  const regenId = useRef<{ field: Field; id: string } | null>(null);
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(timer);
  }, [waiting, router]);
  async function perform(name: string, run: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(name);
    setError("");
    try {
      await run();
    } catch (e) {
      const message = describe(e);
      setError(message);
      toast.error(message);
    } finally {
      setBusy("");
      pending.current = false;
    }
  }
  function update(change: Partial<Draft>) {
    set((current) => (current ? { ...current, ...change } : null));
    mark(true);
    setSaved(false);
  }
  function copy(field: Field, value: string | string[]) {
    if (!draft) return;
    if (field === "tags") setTags(Array.isArray(value) ? value.join(", ") : value);
    update({
      copy: {
        ...draft.copy,
        [field]:
          field === "tags" && typeof value === "string"
            ? value
                .split(",")
                .map((t) => t.trim())
                .filter(Boolean)
            : value,
      },
    });
  }
  function regenerate(field: Field) {
    void perform(field, async () => {
      if (regenId.current?.field !== field) regenId.current = { field, id: crypto.randomUUID() };
      try {
        suggest(await api(url + "/regenerate", json({ field, consent, requestId: regenId.current.id })));
        regenId.current = null;
      } catch (e) {
        if (!(e instanceof TypeError)) regenId.current = null;
        throw e;
      }
    });
  }
  async function save() {
    if (!draftSchema.safeParse(draft).success) {
      toast.error("Check title, description, 1–13 unique tags up to 20 characters, quantity and price.");
      return;
    }
    await perform("save", async () => {
      const updated = await api<Scan>(url + "/draft", json({ draft, revision }));
      setRevision(updated.revision);
      setSaved(true);
      mark(false);
      toast.success("Draft saved to private inventory");
    });
  }
  function remove() {
    if (!confirm("Delete this scan, its private photos and any inventory draft?")) return;
    void perform("delete", async () => {
      await api(url, { method: "DELETE" });
      router.replace("/scanner/history");
      router.refresh();
    });
  }
  function regenButton(field: Field) {
    return (
      !box && (
        <Button
          className="min-h-11"
          variant="ghost"
          disabled={!!busy || (cloud && !consent)}
          onClick={() => regenerate(field)}
        >
          <RefreshCw className={busy === field ? "animate-spin" : ""} />
          Regenerate {field}
        </Button>
      )
    );
  }
  const c = draft?.confirmed;
  const review = draft && eligibility(draft);
  const ready = a && c && draft && !waiting && scan.status !== "failed";
  return (
    <div className="mx-auto max-w-5xl space-y-4 pb-16 [overflow-wrap:anywhere]">
      <div className="flex items-center justify-between">
        <Link className="flex min-h-11 items-center gap-2 text-sm" href="/scanner">
          <ArrowLeft size={17} />
          Scanner
        </Link>
        <HistoryLink />
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_1.15fr] items-start">
        <div className="min-w-0 space-y-4">
          <Panel className="overflow-hidden">
            <div className="relative aspect-[4/3] bg-muted">
              <Image
                unoptimized
                fill
                priority
                src={photoUrl(scan.id, selected, "analysis")}
                alt={a?.listing.imageAltText[selected] ?? "Product photo"}
                className="object-contain"
              />
            </div>
            <div className="flex gap-2 p-3 items-center overflow-x-auto">
              {scan.images.map(({ position: i }) => (
                <button
                  className={
                    "shrink-0 rounded-lg overflow-hidden border-2 " +
                    (i === selected ? "border-primary" : "border-transparent")
                  }
                  key={i}
                  aria-label={"View photo " + (i + 1)}
                  onClick={() => select(i)}
                >
                  <Image
                    unoptimized
                    src={photoUrl(scan.id, i)}
                    alt=""
                    width={52}
                    height={52}
                    className="size-12 h-12! object-cover"
                  />
                </button>
              ))}
              {ready && scan.images.length < 6 && (
                <Button variant="outline" className="min-h-11" disabled={dirty || !!busy} onClick={() => add(!adding)}>
                  <Camera />
                  {adding ? "Close" : "Add photos"}
                </Button>
              )}
            </div>
            {dirty && (
              <p className="px-4 pb-3 text-xs text-muted-foreground">Save your edits before adding more photos.</p>
            )}
          </Panel>
          {adding && (
            <Capture
              provider={box ? "box" : scan.provider}
              language={scan.language}
              existing={{ id: scan.id, notes: scan.notes, count: scan.images.length, revision }}
            />
          )}
          {cloud && (
            <label className="flex items-center gap-3 min-h-11 text-sm">
              <input type="checkbox" checked={consent} onChange={(e) => allow(e.target.checked)} />
              Allow paid {scan.provider} analysis of photos and notes
            </label>
          )}
          {waiting && (
            <Panel className="p-4" role="status">
              {scan.status === "captured"
                ? scan.provider === "mac"
                  ? "Saved privately. Waiting for your Mac to connect. You can close this page and come back via Scan history"
                  : "Waiting for analysis"
                : "Identifying product, extracting visible characteristics and generating listing"}
              . This page checks every five seconds.
            </Panel>
          )}
          {scan.failure && <p role="alert">{errorText[scan.failure]}</p>}
          {scan.failure && draft && (
            <Panel className="space-y-2 p-4">
              <h2 className="font-semibold">Saved copy before adding photos</h2>
              <p>{draft.copy.title}</p>
              <p className="whitespace-pre-wrap">{draft.copy.description}</p>
              <p>{draft.copy.tags.join(", ")}</p>
              <Button
                className="min-h-11"
                variant="outline"
                onClick={() =>
                  perform("copy", () =>
                    navigator.clipboard.writeText([draft.copy.title, draft.copy.description, tags].join("\n\n")),
                  )
                }
              >
                Copy listing text
              </Button>
            </Panel>
          )}
          {(scan.failure || (waiting && scan.status !== "captured")) && (
            <Button
              className="min-h-11"
              disabled={!!busy || (cloud && !consent)}
              onClick={() =>
                perform("retry", async () => {
                  await api(url + "/retry", json({ consent, requestId: crypto.randomUUID() }));
                  router.refresh();
                })
              }
            >
              Retry analysis
            </Button>
          )}
          {error && (
            <p role="alert" className="text-warning">
              {error}
            </p>
          )}
          {ready && (
            <Panel className="p-4 space-y-3 text-sm">
              {scan.provider === "mock-template" && (
                <p className="font-medium text-warning">Demo example · no visual recognition</p>
              )}
              <h1 className="text-2xl font-semibold tracking-tight">{a.productName}</h1>
              <p className="text-muted-foreground">
                {a.category} · {a.recognitionConfidence} confidence
              </p>
              <h2 className="font-semibold">Visible details</h2>
              <p>{Object.values(a.observations).flat().filter(Boolean).join(" · ") || "No clear features"}</p>
              {!!a.observations.visibleMarkings.length && (
                <p>Markings are observations only. A stamp does not prove authenticity.</p>
              )}
              <h2 className="font-semibold">Unverified</h2>
              <p>{a.unverifiedAttributes.join(" · ") || "Check all details before use."}</p>
              <p>Verify material, weight, hallmarks and gemstone identity before valuing jewelry.</p>
              {a.warnings.map((w, i) => (
                <p key={i} className="text-warning">
                  {w}
                </p>
              ))}
              <h2 className="font-semibold">Photography · {a.photography.quality}</h2>
              <p>{[...a.photography.issues, ...a.photography.recommendedPhotos].join(" · ") || "No suggestions"}</p>
              {scan.notes && <p>Seller notes · {scan.notes}</p>}
              <details>
                <summary className="cursor-pointer min-h-11 content-center">Analysis details</summary>
                <p>
                  {scan.provider} · {scan.model}
                </p>
                <p>
                  Preparation {scan.metrics.preparationMs} ms · Vision & listing {scan.metrics.inferenceMs} ms ·
                  Estimated CHF {scan.aiCostChf.toFixed(4)}
                </p>
                <p>
                  {a.pricingSignals.valueFactors.join(", ")} · {a.pricingSignals.uncertainties.join(", ")}
                </p>
              </details>
            </Panel>
          )}
          <Button className="hidden lg:flex min-h-11" variant="destructive" disabled={!!busy} onClick={remove}>
            <Trash2 />
            Delete scan
          </Button>
        </div>
        {ready && (
          <fieldset disabled={busy === "save"} className="min-w-0 space-y-4">
            <Panel className="p-4 space-y-3 text-sm">
              <h2 className="font-semibold text-lg">Seller confirmation</h2>
              {a.sellerQuestions.map((q, i) => (
                <label key={i} className="block">
                  {q.question}
                  <span className="block text-muted-foreground text-xs">{q.reason}</span>
                  <input
                    className={inputClass}
                    value={c.answers[i] ?? ""}
                    onChange={(e) => {
                      const answers = a.sellerQuestions.map((_, j) =>
                        i === j ? e.target.value : (c.answers[j] ?? ""),
                      );
                      update({ confirmed: { ...c, answers } });
                    }}
                  />
                </label>
              ))}
              <p className="text-muted-foreground">Enter verified facts only. Leave unknown details blank.</p>
              {Object.entries(factLabels)
                .slice(0, 6)
                .map(([k, v]) => (
                  <label className="block" key={k}>
                    {v}
                    <input
                      className={inputClass}
                      value={c[k as keyof typeof factLabels]}
                      onChange={(e) => update({ confirmed: { ...c, [k]: e.target.value } })}
                    />
                  </label>
                ))}
            </Panel>
            <Panel className="p-4 space-y-2 text-sm">
              <h2 className="text-lg font-semibold">Listing copy</h2>
              <label className="block">
                Title
                <input
                  className={inputClass}
                  ref={title}
                  value={draft.copy.title}
                  maxLength={140}
                  onChange={(e) => copy("title", e.target.value)}
                />
              </label>
              {regenButton("title")}
              <label className="block">
                Description
                <textarea
                  aria-label="Description"
                  className={inputClass}
                  rows={7}
                  value={draft.copy.description}
                  maxLength={6000}
                  onChange={(e) => copy("description", e.target.value)}
                />
              </label>
              {regenButton("description")}
              <label className="block">
                Tags · comma separated
                <textarea
                  aria-label="Tags"
                  className={inputClass}
                  rows={3}
                  value={tags}
                  onChange={(e) => copy("tags", e.target.value)}
                />
              </label>
              {regenButton("tags")}
              {suggestion && (
                <div className="space-y-2 p-3 rounded-xl border" role="status">
                  <p>Suggested {suggestion.field}</p>
                  <p>{Array.isArray(suggestion.value) ? suggestion.value.join(", ") : suggestion.value}</p>
                  <Button
                    className="min-h-11"
                    onClick={() => {
                      copy(suggestion.field, suggestion.value);
                      suggest(null);
                    }}
                  >
                    Replace {suggestion.field}
                  </Button>
                  <Button className="min-h-11" variant="ghost" onClick={() => suggest(null)}>
                    Keep my edit
                  </Button>
                </div>
              )}
              <Button
                className="w-full min-h-11"
                variant="outline"
                onClick={() =>
                  perform("copy", async () => {
                    await navigator.clipboard.writeText([draft.copy.title, draft.copy.description, tags].join("\n\n"));
                    toast.success("Listing copied");
                  })
                }
              >
                <Copy />
                Copy listing text
              </Button>
            </Panel>
            <Prices
              pricing={draft.pricing}
              category={a.category}
              material={c.material}
              change={(pricing) => update({ pricing })}
            />
            <Panel className="p-4 space-y-3 text-sm">
              <h2 className="font-semibold flex gap-2 items-center text-lg">
                <ShieldCheck />
                Etsy eligibility review
              </h2>
              <p>Recognition does not establish eligibility. Keep private inventory even when uncertain.</p>
              <label className="block">
                My relationship to this item
                <select
                  className={inputClass}
                  value={c.relationship}
                  onChange={(e) =>
                    update({
                      confirmed: { ...c, relationship: e.target.value as typeof c.relationship, eligible: false },
                    })
                  }
                >
                  <option value="unknown">Unknown</option>
                  <option value="made">I made it by hand</option>
                  <option value="designed">I designed it</option>
                  <option value="vintage">I sourced it · vintage 20+ years</option>
                  <option value="supply">I sourced it · craft supply</option>
                  <option value="other">Other / resale</option>
                </select>
              </label>
              {Object.entries(factLabels)
                .slice(6)
                .map(([k, v]) => (
                  <label className="block" key={k}>
                    {v}
                    <input
                      className={inputClass}
                      value={c[k as keyof typeof factLabels]}
                      onChange={(e) => update({ confirmed: { ...c, [k]: e.target.value } })}
                    />
                  </label>
                ))}
              <label className="block">
                Available quantity
                <input
                  type="number"
                  min="1"
                  max="999"
                  className={inputClass}
                  value={draft.quantity || ""}
                  onChange={(e) => update({ quantity: Number(e.target.value) })}
                />
              </label>
              {(
                [
                  ["accurate", "Materials and condition are accurate"],
                  ["rights", "I checked brand and intellectual property rights"],
                  ["eligible", "I confirm eligibility and origin under Etsy’s rules"],
                ] as const
              ).map(([k, v]) => (
                <label className="flex items-center gap-3 min-h-11" key={k}>
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-primary"
                    checked={c[k]}
                    onChange={(e) => update({ confirmed: { ...c, [k]: e.target.checked } })}
                  />
                  {v}
                </label>
              ))}
              <a href="https://www.etsy.com/legal/creativity/" target="_blank" rel="noreferrer" className="underline">
                Read Etsy Creativity Standards
              </a>
              <p className="font-medium text-primary">
                {review?.reviewed ? "Seller reviewed" : "Eligibility unresolved"} · Publishing disabled
              </p>
            </Panel>
          </fieldset>
        )}
      </div>
      <Button className="lg:hidden min-h-11" variant="destructive" disabled={!!busy} onClick={remove}>
        <Trash2 />
        Delete scan
      </Button>
      {ready && (
        <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] md:bottom-3 z-20 flex gap-1.5 border rounded-2xl shadow-lg p-2 bg-card items-center">
          <Button disabled={!!busy} className="min-h-12 flex-1" onClick={save}>
            <Save />
            {busy === "save" ? "Saving…" : saved ? "Draft saved" : "Save Draft"}
          </Button>
          <Button
            className="min-h-12"
            variant="secondary"
            onClick={() => {
              title.current?.focus();
              title.current?.scrollIntoView({ block: "center" });
            }}
          >
            Edit
          </Button>
          <Link
            className="text-sm font-medium min-h-12 flex items-center px-2"
            onClick={(e) => {
              if (dirty && !confirm("Leave without saving your edits?")) e.preventDefault();
            }}
            href="/scanner"
          >
            Scan Next
          </Link>
        </div>
      )}
    </div>
  );
}
