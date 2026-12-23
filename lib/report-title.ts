/**
 * Study title shown on the report page / PDF.
 * Prefer modality + body part — never "Radiograph of …" or a trailing "Examination".
 */

export function formatStudyReportHeader(
  modality?: string | null,
  bodyPart?: string | null,
): string {
  const mod = String(modality || 'X-Ray').trim().toUpperCase() || 'X-RAY';
  const part = String(bodyPart || '')
    .trim()
    .replace(/^\s*(RADIOGRAPH(\s+OF)?)\s+/i, '')
    .replace(/\s+EXAMINATION\s*$/i, '')
    .trim()
    .toUpperCase();
  if (!part) return mod;
  return `${mod} — ${part}`;
}

/** Clean a stored / typed title so it never starts with "Radiograph of" or ends with "Examination". */
export function sanitizeStudyReportHeader(title?: string | null): string {
  return String(title || '')
    .replace(/^\s*RADIOGRAPH(\s+OF)?\s+/i, '')
    .replace(/\s+(VIEWS?|EXAMINATION|RADIOGRAPH)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Patient report header: the centre-selected study label, including the view. */
export function caseStudyReportHeader(
  modality?: string | null,
  bodyPart?: string | null,
): string {
  return formatStudyReportHeader(modality, bodyPart);
}

/** Header to apply when a template is selected (never the template nickname / name). */
export function templateReportHeader(template: {
  reportHeader?: string | null;
  modality?: string | null;
  bodyPart?: string | null;
  title?: string | null;
}): string {
  const custom = sanitizeStudyReportHeader(template.reportHeader);
  if (custom) return custom.toUpperCase();
  return formatStudyReportHeader(template.modality, template.bodyPart);
}
