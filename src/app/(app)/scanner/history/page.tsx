import { getDb } from "@/db";
import { resolveRequestShop } from "@/lib/shops";
import { history } from "@/lib/scanner/store";
import { ScanLink, photoUrl } from "@/components/scanner/shared";
import { Panel, PageHeader } from "@/components/common";
import Link from "next/link";
import Image from "next/image";
import { ChevronRight } from "lucide-react";
export const metadata = { title: "Scan history" };
export default async function History({ searchParams }: PageProps<"/scanner/history">) {
  const db = await getDb();
  const shop = await resolveRequestShop(db);
  const page = Math.min(2000, Math.max(0, parseInt(String((await searchParams).page)) || 0));
  const rows = await history(db, shop.id, page * 50);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Scan history" subtitle="Private scans and physical inventory" action={<ScanLink />} />
      <Panel className="divide-y">
        {!rows.length && <p className="p-5">No scans on this page.</p>}
        {rows.map((s) => (
          <Link
            key={s.id}
            href={"/scanner/" + s.id}
            prefetch={false}
            className="p-3 flex items-center gap-3 hover:bg-muted"
          >
            <Image
              unoptimized
              src={photoUrl(s.id)}
              width={64}
              height={64}
              alt=""
              className="size-16 h-16! rounded-xl object-cover"
            />
            <div className="min-w-0 flex-1">
              <p className="font-semibold truncate">{s.title}</p>
              <p className="text-sm text-muted-foreground capitalize">
                {s.status.replaceAll("_", " ")} · {s.createdAt.toISOString().slice(0, 10)}
                {s.provider === "mock-template" ? " · Demo" : ""}
              </p>
            </div>
            <ChevronRight size={16} />
          </Link>
        ))}
      </Panel>
      <div className="flex justify-between py-4">
        {page > 0 && <Link href={"?page=" + (page - 1)}>Newer scans</Link>}
        {rows.length === 50 && <Link href={"?page=" + (page + 1)}>Older scans</Link>}
      </div>
    </div>
  );
}
