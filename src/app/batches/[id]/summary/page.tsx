import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppHeader } from "@/components/app-header";
import { requireUser } from "@/server/auth/session";
import { getSummaryView } from "@/server/views";
import { SummaryView } from "./summary-view";

export const metadata: Metadata = { title: "Expense summary · Tally" };
export const dynamic = "force-dynamic";

export default async function SummaryPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const view = await getSummaryView(user.id, (await params).id);
  if (!view) notFound();
  return (
    <>
      <AppHeader email={user.email} />
      <main className="mx-auto w-full max-w-[860px] px-4 pb-28 pt-8 sm:px-8 sm:pt-10">
        <SummaryView initial={view} />
      </main>
    </>
  );
}
