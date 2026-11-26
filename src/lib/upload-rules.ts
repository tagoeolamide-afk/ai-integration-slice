/**
 * Upload restrictions. Shared by the browser (instant feedback) and, in engineering,
 * the server — which re-checks size/count and verifies file contents (magic bytes),
 * since a renamed file can fool a browser check.
 */

import { config } from "@config";

export const MAX_FILE_MB = config.uploads.maxFileMB;
export const MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024;
export const MAX_FILES = config.uploads.maxFiles;

type FileKind = "image" | "pdf";

const TYPES: { exts: string[]; mimes: string[]; label: string; kind: FileKind }[] = [
  { exts: ["jpg", "jpeg"], mimes: ["image/jpeg"], label: "JPG", kind: "image" },
  { exts: ["png"], mimes: ["image/png"], label: "PNG", kind: "image" },
  { exts: ["webp"], mimes: ["image/webp"], label: "WebP", kind: "image" },
  { exts: ["heic", "heif"], mimes: ["image/heic", "image/heif"], label: "HEIC", kind: "image" },
  { exts: ["pdf"], mimes: ["application/pdf"], label: "PDF", kind: "pdf" },
];

export const ACCEPT_ATTR = TYPES.flatMap((t) => [...t.exts.map((e) => `.${e}`), ...t.mimes]).join(",");
export const ACCEPTED_LABEL = "JPG, PNG, WebP, HEIC or PDF";

export function extensionOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toLowerCase() : "";
}

/** Match on extension first (HEIC often has an empty MIME in browsers), then MIME. */
export function detectType(name: string, mime: string) {
  const ext = extensionOf(name);
  return TYPES.find((t) => t.exts.includes(ext)) ?? TYPES.find((t) => t.mimes.includes(mime)) ?? null;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export type Verdict = { ok: true; label: string; kind: FileKind } | { ok: false; reason: string };

/**
 * Checks one incoming file against the rules, given how many files are already accepted
 * and their identities (for duplicate detection).
 */
export function checkFile(
  file: { name: string; size: number; type: string },
  acceptedCount: number,
  acceptedKeys: Set<string>,
): Verdict {
  const type = detectType(file.name, file.type);
  if (!type) {
    const ext = extensionOf(file.name);
    return {
      ok: false,
      reason: `${ext ? `.${ext} files aren’t` : "This file type isn’t"} supported. Use ${ACCEPTED_LABEL}.`,
    };
  }
  if (file.size === 0) return { ok: false, reason: "This file is empty." };
  if (file.size > MAX_FILE_BYTES)
    return { ok: false, reason: `${formatBytes(file.size)} is over the ${MAX_FILE_MB} MB limit.` };
  if (acceptedKeys.has(fileKey(file))) return { ok: false, reason: "Already added to this batch." };
  if (acceptedCount >= MAX_FILES)
    return { ok: false, reason: `Not added. A batch can hold up to ${MAX_FILES} receipts.` };
  return { ok: true, label: type.label, kind: type.kind };
}

export const fileKey = (f: { name: string; size: number }) => `${f.name}::${f.size}`;
