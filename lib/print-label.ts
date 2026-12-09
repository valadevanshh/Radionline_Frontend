import type { XRayReport } from '@/lib/radiology-store';
import { formatDateDDMMYYYY } from '@/lib/radiology-store';
import { formatAgeShort } from '@/lib/age-format';

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const genderShort = (g?: string) => {
  const v = (g || '').trim().toUpperCase();
  return v.startsWith('F') ? 'F' : v.startsWith('O') ? 'O' : v ? 'M' : '-';
};

const PER_PAGE = 12; // A4 portrait, 2 columns x 6 rows (12-up die-cut sticker sheet)

// ---- 12-up die-cut sticker sheet geometry (mm on the A4 page as sent to the printer) ----
// Measured from the user's photo of a printed sheet, calibrated on the old printed label boxes.
// Printer/paper offset is included, so these are print coordinates, not paper-edge coordinates.
const SHEET_WIDTH_MM = 210;
const SHEET_HEIGHT_MM = 297;
const STICKER_COLUMNS = 2;
const STICKER_ROWS = 6;
const STICKER_COL_EDGES_MM = [6.0, 106.5, 207.0]; // left cut | centre cut | right cut
const STICKER_ROW_EDGES_MM = [3.0, 50.5, 98.0, 145.5, 193.0, 240.5, 288.0]; // top cut ... bottom cut (pitch 47.5)
const LABEL_WIDTH_MM = 92; // printed label box width, centred in its sticker
const LABEL_ROW_HEIGHT_MM = 8; // each of the 4 table rows -> label about 32mm tall

/** One envelope label: Patient Name / Age | Gender | Date / Study / ID | Ref. By */
export function labelHtml(r: XRayReport): string {
  const ref = (r.referringPhysicianName || '').trim();
  return `<table class="label">
  <tr><td colspan="6">Patient Name: ${esc(r.fullName)}</td></tr>
  <tr><td colspan="2">Age: ${esc(formatAgeShort(r))}</td><td colspan="2">Gender: ${esc(genderShort(r.gender))}</td><td colspan="2">Date: ${esc(formatDateDDMMYYYY(r.studyDate))}</td></tr>
  <tr><td colspan="6">Study: ${esc((r.bodyParts || []).join(' | ') || r.modality || '')}</td></tr>
  <tr><td colspan="3">ID: ${esc(r.patientNumber || '-')}</td><td colspan="3">Ref. By: ${esc(ref || '-')}</td></tr>
</table>`;
}

/** A4 portrait sheets with twelve labels per page, each centred in its die-cut sticker (2 columns x 6 rows). */
export function buildLabelPrintHtml(reports: XRayReport[]): string {
  const pages: string[] = [];
  for (let i = 0; i < reports.length; i += PER_PAGE) {
    const cells = reports.slice(i, i + PER_PAGE).map((r, j) => {
      const col = j % STICKER_COLUMNS;
      const row = Math.floor(j / STICKER_COLUMNS);
      const left = STICKER_COL_EDGES_MM[col];
      const top = STICKER_ROW_EDGES_MM[row];
      const width = STICKER_COL_EDGES_MM[col + 1] - left;
      const height = STICKER_ROW_EDGES_MM[row + 1] - top;
      return `<div class="cell" style="left:${left}mm;top:${top}mm;width:${width}mm;height:${height}mm">${labelHtml(r)}</div>`;
    }).join('');
    pages.push(`<section class="sheet">${cells}</section>`);
  }
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Print Envelope</title>
<style>
  @page { size: A4 portrait; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; font-family: Arial, Helvetica, sans-serif; color: #000; }
  .sheet { position: relative; width: ${SHEET_WIDTH_MM}mm; height: ${SHEET_HEIGHT_MM}mm; page-break-after: always; break-after: page; overflow: hidden; }
  .sheet:last-child { page-break-after: auto; break-after: auto; }
  .cell { position: absolute; display: flex; align-items: center; justify-content: center; }
  .label { width: ${LABEL_WIDTH_MM}mm; border-collapse: collapse; table-layout: fixed; font-size: 9pt; }
  .label td { border: 1px solid #555; padding: 1.6mm 2mm; height: ${LABEL_ROW_HEIGHT_MM}mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style></head><body data-testid="label-sheet">${pages.join('')}</body></html>`;

  return html;
}

/** Print through a hidden iframe without opening a preview window. */
export function printLabels(reports: XRayReport[]): boolean {
  if (!reports.length || typeof document === 'undefined') return false;
  const html = buildLabelPrintHtml(reports);
  document.getElementById('rn-label-print')?.remove();
  const frame = document.createElement('iframe');
  frame.id = 'rn-label-print';
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
  document.body.appendChild(frame);
  const win = frame.contentWindow;
  const doc = frame.contentDocument || win?.document;
  if (!win || !doc) {
    frame.remove();
    return false;
  }
  doc.open();
  doc.write(html);
  doc.close();
  let done = false;
  const cleanup = () => {
    if (done) return;
    done = true;
    setTimeout(() => frame.remove(), 500);
  };
  win.addEventListener('afterprint', cleanup);
  setTimeout(() => {
    win.focus();
    win.print(); // blocks until the dialog closes in most browsers
    setTimeout(cleanup, 60000); // fallback if afterprint never fires
  }, 150);
  return true;
}
