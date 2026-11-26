import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth/session";
import { getBatchView } from "@/server/views";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/batches/:id — current status of every receipt in the batch (polled by the processing screen). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user)
    return NextResponse.json({ error: { code: "unauthenticated", message: "Sign in again." } }, { status: 401 });
  const view = await getBatchView(user.id, (await params).id);
  if (!view)
    return NextResponse.json({ error: { code: "not_found", message: "That batch doesn’t exist." } }, { status: 404 });
  return NextResponse.json(view, { headers: { "Cache-Control": "no-store" } });
}
