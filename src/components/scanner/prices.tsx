"use client";
import { useState } from "react";
import { Calculator, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/common";
import { priceInput, pricePhysical, type Pricing } from "@/lib/product-pricing";
import { reference, type Reference } from "@/lib/scanner/market";
import { inputClass } from "./shared";
import { FEES } from "@/lib/fees";

const money = (n: number | null) => (n === null ? "—" : "CHF " + n.toFixed(2));
function Comparisons({
  category,
  material,
  rows,
  change,
}: {
  category: string;
  material: string;
  rows: Reference[];
  change: (r: Reference[]) => void;
}) {
  const blank = {
    category,
    material,
    title: "",
    url: "",
    price: 0,
    currency: "CHF" as const,
    shipping: 0,
    observed: new Date().toISOString().slice(0, 10),
    similarity: "",
  };
  const [record, set] = useState<Reference>(blank);
  const [invalid, setInvalid] = useState(false);
  const fields = {
    title: "Listing title",
    url: "Source URL",
    price: "Asking price",
    shipping: "Shipping",
    category: "Category",
    material: "Confirmed material",
    observed: "Date observed",
    similarity: "Why is it similar?",
  };
  return (
    <div className="space-y-3 text-sm">
      <p>
        Use authorized asking prices only. No sold prices. USD converts at {FEES.usdToChf} CHF from the app’s fee
        settings.
      </p>
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-3 justify-between">
          <div>
            <a target="_blank" rel="noreferrer" className="underline" href={r.url}>
              {r.title}
            </a>
            <p>
              {r.price} + {r.shipping} {r.currency} · {r.observed}
            </p>
            <p>{r.similarity}</p>
          </div>
          <Button
            variant="ghost"
            aria-label="Remove comparison"
            className="size-11"
            onClick={() => change(rows.filter((_, j) => j !== i))}
          >
            <Trash2 />
          </Button>
        </div>
      ))}
      <div className="grid grid-cols-2 gap-2">
        {Object.entries(fields).map(([key, label]) => {
          const name = key as keyof Reference;
          const numeric = typeof record[name] === "number";
          return (
            <label
              className={["price", "shipping", "category", "material"].includes(key) ? "" : "col-span-2"}
              key={key}
            >
              {label}
              <input
                className={inputClass}
                type={numeric ? "number" : key === "observed" ? "date" : "text"}
                value={record[name] || ""}
                onChange={(e) => set({ ...record, [name]: numeric ? Number(e.target.value) : e.target.value })}
              />
            </label>
          );
        })}
      </div>
      <label>
        Currency
        <select
          className={inputClass}
          value={record.currency}
          onChange={(e) => set({ ...record, currency: e.target.value as Reference["currency"] })}
        >
          <option>CHF</option>
          <option>USD</option>
        </select>
      </label>
      {invalid && <p role="alert">Check the HTTPS source, title, price, date, category and similarity.</p>}
      <Button
        className="min-h-11"
        variant="outline"
        disabled={rows.length >= 30}
        onClick={() => {
          const parsed = reference.safeParse(record);
          setInvalid(!parsed.success);
          if (parsed.success) {
            change([...rows, parsed.data]);
            set(blank);
          }
        }}
      >
        <Plus />
        Add comparison
      </Button>
    </div>
  );
}
export function Prices({
  pricing: p,
  change,
  material,
  category,
}: {
  pricing: Pricing;
  change: (p: Pricing) => void;
  material: string;
  category: string;
}) {
  const [base, setBase] = useState<"purchase" | "material">(p.material === null ? "purchase" : "material");
  const [notice, setNotice] = useState("");
  const valid = priceInput.safeParse(p);
  const q = valid.success ? pricePhysical(valid.data, category, material) : null;
  const fields = {
    purchase: "Purchase cost",
    material: "Material cost",
    minutes: "Labor minutes",
    hourly: "Rate per hour",
    packaging: "Packaging",
    sellerShipping: "Shipping you pay",
    buyerShipping: "Shipping collected",
    other: "Other costs",
    target: "Target margin (%)",
    selected: "Selected price",
  };
  function number(key: keyof typeof fields) {
    return (
      <label className="block min-w-0 text-sm" key={key}>
        {fields[key]}
        <input
          className={inputClass}
          type="number"
          inputMode="decimal"
          min={0}
          step={key === "minutes" ? 1 : 0.01}
          placeholder="Unknown"
          value={p[key] ?? ""}
          onChange={(e) => {
            setNotice("");
            change({
              ...p,
              [key]:
                e.target.value === "" && ["purchase", "material", "selected"].includes(key)
                  ? null
                  : Number(e.target.value),
            });
          }}
        />
      </label>
    );
  }
  return (
    <Panel className="p-4 space-y-4">
      <h2 className="font-semibold flex gap-2 items-center">
        <Calculator size={19} className="text-primary" />
        Price & profit · CHF
      </h2>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm">
          Cost basis
          <select
            className={inputClass}
            value={base}
            onChange={(e) => {
              setBase(e.target.value as typeof base);
              change({ ...p, purchase: null, material: null });
            }}
          >
            <option value="purchase">Purchased</option>
            <option value="material">Made by me</option>
          </select>
        </label>
        {number(base)}
        {number("target")}
        <label className="text-sm">
          Price ending
          <select
            className={inputClass}
            value={p.ending}
            onChange={(e) => change({ ...p, ending: e.target.value as Pricing["ending"] })}
          >
            <option value="90">.90</option>
            <option value="95">.95</option>
            <option value="none">Exact</option>
          </select>
        </label>
      </div>
      <details>
        <summary className="min-h-11 text-sm font-medium cursor-pointer content-center">
          Labor, shipping & other costs
        </summary>
        <div className="grid grid-cols-2 gap-3">
          {number("minutes")}
          {number("hourly")}
          {number("packaging")}
          {number("other")}
          {number("sellerShipping")}
          {number("buyerShipping")}
        </div>
      </details>
      <label className="flex gap-3 items-center min-h-11 text-sm">
        <input
          className="size-5 accent-primary"
          type="checkbox"
          checked={p.ads}
          onChange={(e) => change({ ...p, ads: e.target.checked })}
        />
        Offsite Ads scenario · 15%
      </label>
      <label className="block text-sm">
        Pricing method
        <select
          className={inputClass}
          value={p.method}
          onChange={(e) => change({ ...p, method: e.target.value as Pricing["method"] })}
        >
          <option value="combined">Combined</option>
          <option value="cost">Cost-based</option>
          <option value="market">Comparable market</option>
        </select>
      </label>
      <details>
        <summary className="min-h-11 text-sm font-medium cursor-pointer content-center">
          Market comparisons · {q?.market.matches.length ?? 0} usable · {q?.market.quality ?? "unknown"}
        </summary>
        <Comparisons
          category={category}
          material={material}
          rows={p.references}
          change={(references) => change({ ...p, references })}
        />
        {q?.market.matches.map((m) => (
          <p className="text-sm mt-2" key={m.url}>
            {m.source} · {money(m.landed / 100)} including shipping
          </p>
        ))}
      </details>
      {q ? (
        <>
          <div className="rounded-xl bg-muted/60 p-3 space-y-2 text-sm">
            <p className="font-semibold">{q.provenance} · estimate</p>
            {q.message && <p className="text-muted-foreground">{q.message}</p>}
            <p>Break-even · {money(q.breakEven)}</p>
            {(
              [
                ["Quick sale", q.quick],
                ["Recommended", q.recommended],
                ["Premium", q.premium],
              ] as const
            ).map(([label, value]) => (
              <button
                key={label}
                disabled={value === null}
                className="flex w-full items-center justify-between border-t min-h-11 disabled:text-muted-foreground enabled:hover:text-primary"
                onClick={() => change({ ...p, selected: value })}
              >
                <span>{label}</span>
                <strong>{money(value)}</strong>
              </button>
            ))}
            <p className="text-xs text-muted-foreground">
              Choose an estimate or type your own price. Cost tiers use the target floor, +10% and +30%. Market tiers
              use comparable quartiles, subject to your floor.
            </p>
          </div>
        </>
      ) : (
        <p role="alert">Use positive selling prices, nonnegative costs and a target from 0 to 100.</p>
      )}
      {number("selected")}
      <Button
        className="min-h-11 w-full"
        variant="outline"
        disabled={!q}
        onClick={() => {
          if (q) {
            change({ ...p, selected: p.selected ?? q.recommended });
            setNotice("Recalculated from current inputs.");
          }
        }}
      >
        Recalculate price
      </Button>
      {notice && (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      )}
      {q?.breakdown && (
        <div className="text-sm space-y-2">
          {Object.entries({
            "Item price": q.price,
            "Buyer shipping": p.buyerShipping,
            "Listing fee": q.breakdown.listingFeeChf,
            Transaction: q.breakdown.transactionFeeChf,
            Processing: q.breakdown.processingFeeChf,
            "VAT on fees": q.breakdown.vatOnFeesChf,
            Advertising: q.breakdown.offsiteAdsFeeChf,
            "Etsy fees": q.breakdown.totalEtsyFeesChf,
            "Total costs": q.total,
          }).map(([k, v]) => (
            <p className="flex justify-between" key={k}>
              <span>{k}</span>
              <span>{money(v)}</span>
            </p>
          ))}
          <div className="border-t pt-3 flex justify-between font-semibold text-base">
            <span>Net profit</span>
            <span>
              {money(q.net)} · {q.margin ?? "—"}%
            </span>
          </div>
          {q.belowTarget && <p className="text-warning">Selected price is below your target margin.</p>}
        </div>
      )}
    </Panel>
  );
}
