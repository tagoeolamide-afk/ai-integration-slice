import sharp from "sharp";
import { config } from "@config";

/**
 * Makes the copy of a receipt that's sent to Gemini as small as it can be without losing text:
 * at most ocrImage.maxEdgePx on the longest side, re-saved as JPEG, turned upright from the
 * photo's orientation tag. Every OCR call uploads the whole image, so on a slow connection
 * size is time (a 2.2 MB request took 57–94s to upload; the shrunk copy, ~7s).
 *
 * The original stays in storage, untouched. The smaller of the two is sent, so an already-small
 * JPEG isn't made bigger. PDFs, and anything sharp can't decode (e.g. some HEIC files), go as they are.
 */
export async function prepareForOcr(
  file: Buffer,
  mimeType: string,
): Promise<{ data: Buffer; mimeType: string; note: string | null }> {
  if (!mimeType.startsWith("image/")) return { data: file, mimeType, note: null };
  const { maxEdgePx, jpegQuality } = config.ocrImage;
  try {
    const shrunk = await sharp(file)
      .rotate() // apply the camera's orientation tag before the tag is dropped
      .resize({ width: maxEdgePx, height: maxEdgePx, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: jpegQuality })
      .toBuffer();
    if (shrunk.length >= file.length) return { data: file, mimeType, note: null };
    const kb = (n: number) => `${Math.round(n / 1024)} KB`;
    return { data: shrunk, mimeType: "image/jpeg", note: `image ${kb(file.length)} → ${kb(shrunk.length)}` };
  } catch (err) {
    return { data: file, mimeType, note: `image sent as uploaded (couldn’t resize: ${(err as Error).message})` };
  }
}
