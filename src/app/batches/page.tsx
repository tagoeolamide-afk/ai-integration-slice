import Link from "next/link";
import type { Metadata } from "next";
import { AppHeader } from "@/components/app-header";
import { requireUser } from "@/server/auth/session";
import { listBatches } from "@/server/views";
import { BatchList } from "./batch-list";

export const metadata: Metadata = { title: "Batches · Tally" };

export default async function BatchesPage() {
  const user = await requireUser();
  const batches = await listBatches(user.id);
  return (
    <>
      <AppHeader email={user.email} />
      <main className="mx-auto w-full max-w-[860px] px-4 pb-28 pt-10 sm:px-8 sm:pt-14">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-[28px] font-semibold leading-[1.15] text-ink">Batches</h1>
            <p className="mt-2 text-[15px] text-ink-2">Every upload you’ve made, newest first.</p>
          </div>
          <Link
            href="/upload"
            className="inline-flex h-12 items-center justify-center rounded-xl bg-primary-60 px-5 text-[15px] font-medium text-white transition-colors hover:bg-primary-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-60"
          >
            Upload receipts
          </Link>
        </div>
        <div className="mt-8">
          <BatchList batches={batches} />
        </div>
      </main>
    </>
  );
}
