/**
 * Impression text: hide a leading bullet marker ("- ", "– ", "— ", "• ") at the start of a line.
 * Display-only. Stored report data is never rewritten by this helper.
 *
 * A marker is removed only when it starts the line (optional whitespace before it) AND is followed
 * by at least one space/tab and then some text. So these are kept:
 *   "-" alone, "- " with nothing after it, "-5", "-ve", and any dash inside a line ("C5-C6").
 * The em-dash "—" used as the placeholder for an empty impression has nothing after it, so it is kept.
 */
const LEADING_BULLET = /^[ \t\u00a0]*[-\u2013\u2014\u2022][ \t\u00a0]+(?=\S)/;

export function stripImpressionBullets(text: string | null | undefined): string {
  const v = String(text ?? '');
  if (!v) return v;
  return v
    .split('\n')
    .map((line) => line.replace(LEADING_BULLET, ''))
    .join('\n');
}
