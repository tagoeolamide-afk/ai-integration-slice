import { mkdir, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { env } from "./env";

/**
 * Local-disk file storage for uploaded receipts.
 * Keep this interface small: moving to Cloudflare R2 / S3 later means reimplementing these three functions.
 */
function root(): string {
  return resolve(process.cwd(), env().STORAGE_DIR);
}

function pathFor(key: string): string {
  const full = resolve(root(), key);
  if (!full.startsWith(root() + sep)) throw new Error(`Invalid storage key: ${key}`);
  return full;
}

export async function putFile(key: string, data: Buffer): Promise<void> {
  const full = pathFor(key);
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, data, { flag: "wx" });
}

export async function getFile(key: string): Promise<Buffer> {
  return readFile(pathFor(key));
}

/** Deletes a file, then its batch folder if that left it empty (object storage has no folders to leave behind). */
export async function deleteFile(key: string): Promise<void> {
  const full = pathFor(key);
  await rm(full, { force: true });
  const folder = dirname(full);
  if (folder === root()) return;
  // rmdir only removes an empty folder; while other files remain it fails, which is fine.
  await rmdir(folder).catch(() => {});
}
