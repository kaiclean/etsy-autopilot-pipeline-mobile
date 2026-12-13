import { notFound } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { resolveRequestShop } from "@/lib/shops";
import { readScan } from "@/lib/scanner/store";
import { ScanError } from "@/lib/scanner/contracts";
import { Editor } from "@/components/scanner/editor";
import { outbound } from "@/lib/scanner/inference";
export const metadata = { title: "Review scan" };
export default async function Detail({ params }: PageProps<"/scanner/[id]">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const db = await getDb();
  const shop = await resolveRequestShop(db);
  let scan;
  try {
    scan = await readScan(db, shop.id, id);
  } catch (e) {
    if (e instanceof ScanError && e.code === "missing") notFound();
    throw e;
  }
  return <Editor key={id + scan.revision + scan.status} scan={scan} box={outbound()} />;
}
