import Link from "next/link";
import { Camera, History } from "lucide-react";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

export function ScanLink() {
  return (
    <Link href="/scanner" className={cn(buttonVariants(), "min-h-11 px-5")}>
      <Camera />
      Scan Product
    </Link>
  );
}
export function HistoryLink() {
  return (
    <Link href="/scanner/history" className="inline-flex items-center gap-2 text-sm font-medium min-h-11 text-primary">
      <History size={17} />
      History
    </Link>
  );
}
export const inputClass =
  "block w-full min-h-11 rounded-xl bg-background border px-3 py-2 mt-1 text-base text-foreground";
export const photoUrl = (id: string, i = 0, kind = "thumbnail") => `/api/scanner/${id}/image/${kind}/${i}`;
export async function api<T>(suffix: string, init?: RequestInit): Promise<T> {
  const response = await fetch("/api/scanner" + suffix, { cache: "no-store", ...init });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new Error(body?.error ?? "Connection interrupted. Check history, then retry.");
  return body;
}
export function json(payload: unknown) {
  return { method: "POST", body: JSON.stringify(payload), headers: { "Content-Type": "application/json" } };
}
export const describe = (e: unknown) =>
  e instanceof Error && !(e instanceof TypeError) ? e.message : "Connection interrupted. Check your network and retry.";
