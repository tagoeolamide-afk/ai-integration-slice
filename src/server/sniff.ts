/**
 * Identifies a file by its first bytes ("magic numbers"), not its name.
 * Catches renamed files (e.g. a .docx saved as .jpg) that a browser check can't.
 */
export type SniffedType = "JPG" | "PNG" | "WebP" | "HEIC" | "PDF";

const HEIF_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1", "avif"]);

export const MIME_FOR: Record<SniffedType, string> = {
  JPG: "image/jpeg",
  PNG: "image/png",
  WebP: "image/webp",
  HEIC: "image/heic",
  PDF: "application/pdf",
};

export function sniff(buf: Buffer): SniffedType | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "JPG";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "PNG";
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "WebP";
  if (buf.toString("ascii", 4, 8) === "ftyp" && HEIF_BRANDS.has(buf.toString("ascii", 8, 12))) return "HEIC";
  // PDFs may have a few junk bytes before the header; the spec allows it within the first 1 KB.
  if (buf.subarray(0, 1024).includes(Buffer.from("%PDF-"))) return "PDF";
  return null;
}
