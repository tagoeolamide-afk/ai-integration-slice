import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppHeader } from "@/components/app-header";
import { requireUser } from "@/server/auth/session";
import { getReceiptDetail } from "@/server/views";
import { ReceiptView } from "./receipt-view";

export const metadata: Metadata = { title: "Receipt · Tally" };
export const dynamic = "force-dynamic";

export default async function ReceiptPage({ params }: { params: Promise<{ id: string; receiptId: string }> }) {
  const user = await requireUser();
  const { id, receiptId } = await params;
  const receipt = await getReceiptDetail(user.id, id, receiptId);
  if (!receipt) notFound();
  return (
    <>
      <AppHeader email={user.email} />
      <main className="mx-auto w-full max-w-[1040px] px-4 pb-28 pt-8 sm:px-8 sm:pt-10">
        <ReceiptView receipt={receipt} />
      </main>
    </>
  );
}
