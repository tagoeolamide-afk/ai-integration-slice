import { Suspense } from "react";
import type { Metadata } from "next";
import { AppHeader } from "@/components/app-header";
import { requireUser } from "@/server/auth/session";
import { getRecentBatchViews } from "@/server/views";
import { UploadForm } from "./upload-form";

export const metadata: Metadata = { title: "Upload receipts · Tally" };
export const dynamic = "force-dynamic";

export default async function UploadPage() {
  const user = await requireUser();
  // Recent batches come from the server, so they survive a refresh, sign-out or another device
  const recent = await getRecentBatchViews(user.id);
  return (
    <>
      <AppHeader email={user.email} />
      <main className="mx-auto w-full max-w-[720px] px-4 pb-28 pt-10 sm:px-8 sm:pt-14">
        <h1 className="text-[28px] font-semibold leading-[1.15] text-ink">Upload receipts</h1>
        <p className="mt-2 text-[15px] text-ink-2">
          Add photos or PDFs of your receipts. We’ll read each one and turn the batch into an expense summary.
        </p>
        <div className="mt-8">
          <Suspense>
            <UploadForm recent={recent} />
          </Suspense>
        </div>
      </main>
    </>
  );
}
