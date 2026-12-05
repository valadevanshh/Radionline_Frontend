import { resolveMediaUrl } from './api-client';

const NOT_PRINTABLE = /\.(pdf|dcm)(\?|#|$)/i;

/**
 * Image URLs to print on the "Add image in report" pages: the study's own images, resolved to
 * absolute /api/files URLs, de-duplicated. PDFs and raw DICOM files cannot be drawn by an <img>
 * and are skipped. `fallback` (the case-level uploadedImages) is used only when the study has none.
 */
export function reportImageUrls(
  study?: { images?: string[] | null } | null,
  fallback?: string[] | null,
): string[] {
  const own = (study?.images || []).filter((u) => typeof u === 'string' && u.trim());
  const raw = own.length ? own : (fallback || []).filter((u) => typeof u === 'string' && u.trim());
  const out: string[] = [];
  for (const u of raw) {
    if (NOT_PRINTABLE.test(u.trim())) continue;
    const abs = resolveMediaUrl(u) || u;
    if (!out.includes(abs)) out.push(abs);
  }
  return out;
}
