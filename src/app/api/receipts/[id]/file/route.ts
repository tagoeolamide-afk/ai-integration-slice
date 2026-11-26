import { getCurrentUser } from "@/server/auth/session";
import { getFile } from "@/server/storage";
import { getReceiptFile } from "@/server/views";

export const runtime = "nodejs";

/** GET /api/receipts/:id/file — the original uploaded file, only for its owner. Shown inline, never cached publicly. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const row = await getReceiptFile(user.id, (await params).id);
  if (!row) return new Response("Not found", { status: 404 });

  let data: Buffer;
  try {
    data = await getFile(row.storage_key);
  } catch {
    return new Response("File missing", { status: 404 });
  }
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": row.mime_type,
      "Content-Length": String(data.length),
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(row.file_name)}`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
