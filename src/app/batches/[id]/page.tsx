import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppHeader } from "@/components/app-header";
import { requireUser } from "@/server/auth/session";
import { getBatchView } from "@/server/views";
import { BatchView } from "./batch-view";

export const metadata: Metadata = { title: "Batch · Tally" };
export const dynamic = "force-dynamic";

export default async function BatchPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const view = await getBatchView(user.id, (await params).id);
  if (!view) notFound();
  return (
    <>
      <AppHeader email={user.email} />
      <main className="mx-auto w-full max-w-[860px] px-4 pb-28 pt-10 sm:px-8 sm:pt-14">
        <BatchView initial={view} />
      </main>
    </>
  );
}
