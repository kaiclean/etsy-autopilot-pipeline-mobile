import { getDb } from "@/db";
import { resolveRequestShop } from "@/lib/shops";
import { MacSetup } from "@/components/scanner/mac-setup";
import { outbound, macQueue } from "@/lib/scanner/inference";
import { Capture } from "@/components/scanner/capture";
import { HistoryLink } from "@/components/scanner/shared";
export const metadata = { title: "Scan Product" };
export default async function Scanner() {
  const shop = await resolveRequestShop(await getDb());
  const provider = outbound() ? "box" : process.env.LLM_PROVIDER || "mock";
  return (
    <div className="mx-auto max-w-4xl">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-semibold tracking-tight">Scan Product</h1>
        <HistoryLink />
      </div>
      {macQueue() && <MacSetup />}
      <Capture language={shop.locale.startsWith("de") ? "de" : "en"} provider={provider} />
    </div>
  );
}
