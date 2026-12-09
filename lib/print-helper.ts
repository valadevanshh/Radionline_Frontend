import { signatureScale } from '@/lib/doctor-profile';
import { cleanDr } from '@/lib/doctor-name';
import { stripImpressionBullets } from '@/lib/impression-text';
/**
 * A4 Print Helper — builds a complete static report document (not a fragile live-DOM clone).
 * Opens a real-sized iframe, writes the report source, splits it into A4 pages (letterhead,
 * QR code and "n of N pages" on every page, doctor block on the last) and prints.
 * The on-screen pages use the same source and the same paginator (lib/report-pages.ts).
 */
import { rnPaginate, REPORT_PAGES_CSS } from './report-pages';
import { centerReportLayout, CenterReportLayout } from './report-layout';

export type PrintStudyBlock = {
  title: string;
  technique: string;
  findings: string;
  impression: string;
};

export type PrintReportPayload = {
  centerName: string;
  centerAddress?: string;
  centerPhone?: string;
  centerLogoUrl?: string;
  centerHeaderUrl?: string;
  withHeader?: boolean;
  letterheadMode?: 'header' | 'footer' | 'full-page' | 'preprinted' | 'none';
  reportLayout?: CenterReportLayout | null;
  patientName: string;
  patientId: string;
  ageSex: string;
  /** Printed as "Gender" (defaults to the sex in ageSex) */
  gender?: string;
  /** Age as printed, e.g. "65 Y" (defaults to the age in ageSex) */
  age?: string;
  studyDate: string;
  /** Reporting date (YYYY-MM-DD or any date string); '\u2014' when not reported yet */
  reportDate?: string;
  referringDoctor: string;
  modality: string;
  studyParts: string;
  clinicalHistory: string;
  keyImageUrls?: string[];
  /**
   * Absolute URLs of the study image(s). Printed on extra pages after the report text, one image
   * per page, only when the centre's reportLayout.showImagesInReport is true.
   */
  studyImages?: string[];
  studies: PrintStudyBlock[];
  doctorName: string;
  doctorDegree?: string;
  doctorRegNo?: string;
  doctorSignatureUrl?: string;
  doctorSignatureScale?: number;
  reportedAt: string;
  /** Short report reference printed under the signature ("Report ID: 3F0AE1"), see shortReportId */
  reportId?: string;
  /** Portable study: " (PORTABLE)" is added to the study heading */
  isPortable?: boolean;
  /** Body text size/family chosen in the editor (defaults: 13pt Times New Roman) */
  bodyFontPt?: number;
  bodyFontFamily?: string;
  /** Extra CSS for the findings text (bold / italic / underline / alignment toggles) */
  findingsCss?: string;
  /** QR code (SVG markup rendered by the viewer) linking to the public read-only report */
  qrSvg?: string;
  /** Where the QR code points; makes the code a link on screen and in the PDF */
  qrLink?: string;
};

/**
 * One stylesheet for the report sheet, shared by the PDF/print document and the
 * on-screen A4 page in the PACS viewer, so both lay out the same way.
 * Every rule is scoped under .rn-sheet.
 */
export const REPORT_SHEET_CSS = `
.rn-sheet { font-family: "Times New Roman", Times, serif; font-size: 13pt; line-height: 1.6; color: #000; background: #fff; }
.rn-sheet * { box-sizing: border-box; }
.rn-sheet .letterhead { border-bottom: 2px solid #000; padding-bottom: 10px; margin-bottom: 14px; }
.rn-sheet .lh-row { display: flex; gap: 12px; align-items: flex-start; }
.rn-sheet .logo { width: 56px; height: 56px; object-fit: contain; flex-shrink: 0; }
.rn-sheet .logo-fallback { width: 48px; height: 48px; background: #000; color: #fff; display: flex; align-items: center; justify-content: center; font-family: system-ui, sans-serif; font-size: 9pt; font-weight: 700; flex-shrink: 0; }
.rn-sheet .center-name { font-family: system-ui, sans-serif; font-weight: 700; font-size: 14pt; line-height: 1.25; text-transform: uppercase; letter-spacing: 0.02em; }
.rn-sheet .center-meta { font-family: system-ui, sans-serif; font-size: 9pt; color: #222; margin-top: 2px; }
.rn-sheet .accredit { font-family: system-ui, sans-serif; font-size: 8.5pt; color: #555; margin-top: 4px; }
.rn-sheet .pt-info { margin: 0 0 2px 0; font-family: system-ui, sans-serif; }
.rn-sheet .pt-grid { border: 1px solid #333; }
.rn-sheet .pt-row { display: flex; width: 100%; }
.rn-sheet .pt-row + .pt-row { border-top: 1px solid #333; }
.rn-sheet .pt-cell { flex: 1 1 0; min-width: 0; padding: 2px 6px; text-align: left; white-space: normal; word-break: normal; overflow-wrap: anywhere; border-right: 1px solid #333; display: flex; align-items: baseline; gap: 4px; }
.rn-sheet .pt-cell:last-child { border-right: none; }
.rn-sheet .pt-cell .lbl { display: inline; color: #444; font-size: 7.5pt; font-weight: 600; margin: 0; white-space: nowrap; }
.rn-sheet .pt-cell .val { display: inline; font-weight: 700; color: #000; font-size: 9.5pt; text-transform: none; line-height: 1.25; }
/* Last page: Signature bottom-left of the content, level with the QR code (right); then the footer:
   one divider, page no. + End of report, NOTE full width */
.rn-sheet .rn-foot-last .sig-row .sig-inner { margin-right: auto; }
.rn-sheet .rn-bottom { margin-top: 6px; padding-top: 4px; border-top: 1px solid #999; font-family: system-ui, sans-serif; }
.rn-sheet .rn-foot-last .rn-bottom .foot { display: flex; justify-content: space-between; align-items: baseline; margin: 0; font-size: 8pt; color: #555; }
.rn-sheet .rn-foot-last .rn-bottom .foot .rn-pageno { font-size: 8pt; font-weight: 400; color: #555; text-align: left; }
.rn-sheet .rn-qr { flex: none; width: 16mm; display: flex; flex-direction: column; align-items: center; color: #555; text-decoration: none; }
.rn-sheet .rn-qr svg { display: block; width: 16mm; height: 16mm; }
.rn-sheet .rn-qr-cap { margin-top: 2px; font-size: 6.5pt; line-height: 1.2; white-space: nowrap; }
.rn-sheet .rn-note { margin-top: 4px; font-family: system-ui, sans-serif; font-size: 8pt; line-height: 1.4; color: #222; }
.rn-sheet h2.study-title { font-family: inherit; font-size: 15pt; line-height: 1.4; font-weight: 700; text-align: center; text-transform: uppercase; text-decoration: underline; margin: 8px 0 18px; }
.rn-sheet h3.sec { font-family: inherit; font-size: 13pt; line-height: 1.4; font-weight: 700; font-style: normal; text-decoration: underline; text-underline-offset: 2px; text-transform: uppercase; letter-spacing: normal; margin: 20px 0 8px; border: none; }
.rn-sheet p.body, .rn-sheet .rn-body-copy { margin: 0 0 0.75em; line-height: 1.6; white-space: pre-wrap; word-wrap: break-word; font-size: inherit; }
.rn-sheet .rn-body-copy { margin: 0; display: block; width: 100%; }
.rn-sheet p.study-intro { margin: 0 0 10px; }
.rn-sheet p.findings, .rn-sheet p.impression { border: none !important; outline: none !important; background: transparent !important; padding: 0 !important; }
.rn-sheet .study { margin-bottom: 8px; }
.rn-sheet .clinical { margin-bottom: 12px; }
.rn-sheet .sig-block { margin-top: 28px; font-family: system-ui, sans-serif; }
.rn-sheet .sig-row { display: flex; justify-content: space-between; align-items: flex-end; gap: 14px; }
.rn-sheet .sig-inner { text-align: left; min-width: 0; line-height: 1.35; }
.rn-sheet .sig-qr { width: 23mm; flex-shrink: 0; text-align: center; font-family: system-ui, sans-serif; font-size: 7pt; line-height: 1.25; color: #444; }
.rn-sheet .sig-qr svg { display: block; width: 23mm; height: 23mm; }
.rn-sheet .sig-qr-cap { margin-top: 3px; }
.rn-sheet.rn-page img.sig-img { display: inline-block; height: auto; width: auto; max-height: 26mm; max-width: 68mm; object-fit: contain; object-position: left center; margin: 0 0 2mm 0; background: transparent; vertical-align: bottom; }
.rn-sheet .sig-name { font-weight: 700; font-size: 11pt; }
.rn-sheet .sig-meta { font-size: 9.5pt; color: #222; }
.rn-sheet .disclaimer { margin-top: 22px; padding-top: 10px; border-top: 1px solid #666; font-size: 8.5pt; color: #444; font-style: italic; }
.rn-sheet .foot { margin-top: 8px; display: flex; justify-content: space-between; font-family: system-ui, sans-serif; font-size: 8pt; color: #555; }
`;

/** "Reg - 1234" unless the stored value already says what it is (e.g. "MCI Reg. No. 1234"). */
export function formatRegNo(value?: string | null): string {
  const v = String(value || '').trim();
  if (!v) return '';
  return /reg/i.test(v) ? v : `Reg - ${v}`;
}

/** Medicolegal note printed at the very bottom of the report (client wording, verbatim). */
export const REPORT_NOTE =
  'NOTE: This is an online interpretation of medical imaging based on clinical data, wherever available. Not for Medicolegal purpose. In case of any discrepancy please reinvestigate the patient';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Oct 19, 2026" from 2026-10-19, 19/10/2026, 19-10-2026 or any Date-parsable value (else as given). */
export function formatReportDate(value?: string | null): string {
  const v = String(value || '').trim();
  if (!v || v === '-' || v === '\u2014') return v;
  let y = 0, m = 0, d = 0;
  let mt = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (mt) [y, m, d] = [Number(mt[1]), Number(mt[2]), Number(mt[3])];
  else if ((mt = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/))) [d, m, y] = [Number(mt[1]), Number(mt[2]), Number(mt[3])];
  else {
    const t = Date.parse(v);
    if (Number.isNaN(t)) return v;
    const dt = new Date(t);
    [y, m, d] = [dt.getFullYear(), dt.getMonth() + 1, dt.getDate()];
  }
  if (m < 1 || m > 12 || d < 1 || d > 31) return v;
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

/** "65 Y", "1 Y 3 M" (15 months), "0 Y 0 M 5 D" (5 days) from the stored age + unit. */
export function formatReportAge(
  age?: number | string | null,
  unit?: string | null,
  parts?: { ageYears?: number | null; ageMonths?: number | null; ageDays?: number | null } | null,
): string {
  const n = Math.max(0, Math.floor(Number(age)));
  if (age === null || age === undefined || age === '' || Number.isNaN(n)) return '';
  const u = String(unit || 'Years').toLowerCase();
  if (parts && (parts.ageYears != null || parts.ageMonths != null || parts.ageDays != null)) {
    const y = Math.max(0, Math.floor(Number(parts.ageYears) || 0));
    const m = Math.max(0, Math.floor(Number(parts.ageMonths) || 0));
    const d = Math.max(0, Math.floor(Number(parts.ageDays) || 0));
    // Only trust the parts when they still agree with the stored age + unit (largest non-zero unit).
    const lead = y > 0 ? [y, 'y'] : m > 0 ? [m, 'm'] : d > 0 ? [d, 'd'] : [0, 'y'];
    if (lead[0] === n && u.charAt(0) === lead[1]) {
      if (m === 0 && d === 0) return `${y} Y`;
      return d > 0 ? `${y} Y ${m} M ${d} D` : `${y} Y ${m} M`;
    }
  }
  if (u.startsWith('m')) return `${Math.floor(n / 12)} Y ${n % 12} M`;
  if (u.startsWith('d')) return `0 Y 0 M ${n} D`;
  return `${n} Y`;
}

/** "Male" / "Female" / "Other" from a stored gender or a one-letter sex. */
export function reportGenderLabel(value?: string | null): string {
  const v = String(value || '').trim();
  const c = v.charAt(0).toUpperCase();
  if (c === 'M') return 'Male';
  if (c === 'F') return 'Female';
  if (c === 'O') return 'Other';
  return v;
}

/** Brand suffix for print/PDF download filenames (browser adds `.pdf`). */
export const REPORT_PDF_BRAND = 'RadiOnlineofficial';

/** UPPER_SNAKE token for PDF filenames. */
function pdfFileToken(s: string): string {
  return String(s || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_')
    .toUpperCase();
}

function pdfHonorific(gender?: string | null, nameToken?: string): string {
  const head = String(nameToken || '').split('_')[0];
  if (['MR', 'MRS', 'MS', 'MISS', 'MASTER', 'BABY', 'SMT', 'SHRI', 'DR'].includes(head)) return '';
  const g = String(gender || '').trim().toLowerCase();
  if (g.startsWith('f')) return 'MRS';
  if (g === 'm' || g.startsWith('male')) return 'MR';
  return '';
}

function pdfModalityToken(modality?: string | null): string {
  const raw = String(modality || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  if (
    !raw ||
    raw.includes('xray') ||
    raw === 'xr' ||
    raw === 'dx' ||
    raw === 'cr' ||
    raw === 'dr' ||
    raw.includes('radiograph') ||
    raw.includes('digitalradiography')
  ) {
    return 'XRAY';
  }
  if (raw.startsWith('ct') || raw.includes('computedtomography')) return 'CT';
  if (raw.includes('mri') || raw.includes('magneticresonance')) return 'MRI';
  if (raw.includes('usg') || raw.includes('ultrasound') || raw.includes('sono')) return 'USG';
  return pdfFileToken(modality || '') || 'XRAY';
}

function pdfBodyPartToken(bodyPart?: string | null): string {
  let t = pdfFileToken(bodyPart || 'STUDY') || 'STUDY';
  if (!/(^|_)VIEW$/.test(t)) t = `${t}_VIEW`;
  return t;
}

/**
 * Suggested print/PDF/image download basename (no extension — caller or browser adds it).
 * Example: MRS_ZAHARA_SAJAN_XRAY_CHEST_AP_VIEW_RadiOnlineofficial
 * Multi-image: …_CHEST_AP_VIEW_02_RadiOnlineofficial
 */
export function buildReportDownloadTitle(opts: {
  patientName?: string | null;
  gender?: string | null;
  modality?: string | null;
  bodyPart?: string | null;
  /** 1-based image index when more than one study image is downloaded */
  imageIndex?: number | null;
}): string {
  const nameTok = pdfFileToken(opts.patientName || 'PATIENT') || 'PATIENT';
  const honor = pdfHonorific(opts.gender, nameTok);
  const namePart = honor ? `${honor}_${nameTok}` : nameTok;
  const idxNum = Math.floor(Number(opts.imageIndex));
  // Index 1 stays unnumbered; 2+ become _02, _03, … before the brand suffix.
  const indexed = Number.isFinite(idxNum) && idxNum > 1 ? `_${String(idxNum).padStart(2, '0')}` : '';
  return `${namePart}_${pdfModalityToken(opts.modality)}_${pdfBodyPartToken(opts.bodyPart)}${indexed}_${REPORT_PDF_BRAND}`;
}

/**
 * Six-character report reference ("3F0AE1") derived from the study (or case) id: FNV-1a 32-bit,
 * last 6 hex digits, upper case. The public report API computes the same value (public_reports.py).
 */
export function shortReportId(id?: string | null): string {
  const v = String(id || '').trim();
  if (!v) return '';
  const bytes = new TextEncoder().encode(v);
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).toUpperCase().padStart(8, '0').slice(-6);
}

/** Gender / age for the patient header: explicit fields, else read from "65 Y / M". */
function patientGenderAge(payload: PrintReportPayload): { gender: string; age: string } {
  const [rawAge = '', rawSex = ''] = String(payload.ageSex || '').split('/').map((s) => s.trim());
  const gender = reportGenderLabel(payload.gender || rawSex);
  let age = (payload.age || '').trim();
  if (!age) {
    const mt = rawAge.match(/^(\d+)\s*([a-z]*)/i);
    age = mt ? formatReportAge(mt[1], mt[2] || 'Years') : rawAge;
  }
  return { gender: gender || '\u2014', age: age || '\u2014' };
}

/** A4 geometry shared by print (@page margins) and the on-screen page. */
export const A4_PAGE = { widthMm: 210, heightMm: 297, marginTopMm: 14, marginSideMm: 14, marginBottomMm: 16 } as const;

function esc(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export type LetterheadMode = NonNullable<PrintReportPayload['letterheadMode']>;

export type LetterheadLayout = {
  mode: LetterheadMode;
  /** How the centre letterhead is drawn on every page */
  kind: 'bg' | 'crop' | 'footer' | 'text' | 'none';
  /** Distance from the page edges to the area used by the report text + footer (mm) */
  topMm: number;
  bottomMm: number;
  sideMm: number;
  /** Full-page letterhead artwork leaves less room: use the tighter type scale */
  compact: boolean;
};

/**
 * One rule for every page of every report: which letterhead the centre uses and how much of
 * the page it takes. "No header" (withHeader === false) means pre-printed letterhead paper.
 */
export function resolveLetterhead(payload: Pick<PrintReportPayload, 'letterheadMode' | 'withHeader' | 'centerHeaderUrl' | 'reportLayout'>): LetterheadLayout {
  const url = Boolean(payload.centerHeaderUrl);
  const mode: LetterheadMode =
    payload.withHeader === false ? 'preprinted' : payload.letterheadMode || (url ? 'full-page' : 'header');
  const side = A4_PAGE.marginSideMm;
  const custom = payload.reportLayout ? centerReportLayout(payload.reportLayout, mode === 'none' ? 'full-page' : mode, url) : null;
  if (mode === 'preprinted') return { mode, kind: 'none', topMm: custom?.headerHeightMm ?? 38, bottomMm: custom?.footerHeightMm ?? 22, sideMm: side, compact: true };
  if (mode === 'none') return { mode, kind: 'none', topMm: A4_PAGE.marginTopMm, bottomMm: A4_PAGE.marginBottomMm, sideMm: side, compact: true };
  if (url && mode === 'full-page') return { mode, kind: 'bg', topMm: custom?.headerHeightMm ?? 48, bottomMm: custom?.footerHeightMm ?? 30, sideMm: side, compact: true };
  if (url && mode === 'header') return { mode, kind: 'crop', topMm: custom?.headerHeightMm ?? 42, bottomMm: custom?.footerHeightMm ?? 8, sideMm: side, compact: true };
  if (url && mode === 'footer') return { mode, kind: 'footer', topMm: custom?.headerHeightMm ?? A4_PAGE.marginTopMm, bottomMm: custom?.footerHeightMm ?? 32, sideMm: side, compact: false };
  // A letterhead mode but no artwork uploaded: the text letterhead
  return { mode, kind: 'text', topMm: custom?.headerHeightMm ?? A4_PAGE.marginTopMm, bottomMm: custom?.footerHeightMm ?? A4_PAGE.marginBottomMm, sideMm: side, compact: false };
}

/** Everything the report pages need (screen and print). */
export const REPORT_ALL_CSS = REPORT_SHEET_CSS + REPORT_PAGES_CSS;

export type ReportSourceOptions = {
  /**
   * The on-screen editor shows the text in textareas, where a trailing line break opens an
   * empty last line: measure that line too.
   */
  editorText?: boolean;
};

function qrMarkup(payload: PrintReportPayload): string {
  return payload.qrSvg && payload.qrSvg.trim().startsWith('<svg') ? payload.qrSvg : '';
}

/**
 * Hidden source of the paginated report (see rnPaginate in report-pages.ts): the page shell
 * with the centre letterhead, the two footers and the report body as flat blocks.
 */
export function buildReportSourceHtml(payload: PrintReportPayload, opts: ReportSourceOptions = {}): string {
  const lh = resolveLetterhead(payload);
  const url = payload.centerHeaderUrl || '';
  const layout = payload.reportLayout ? centerReportLayout(payload.reportLayout, lh.mode === 'none' ? 'full-page' : lh.mode, Boolean(url)) : null;
  // Legacy centres without reportLayout keep the intro line (previous default).
  const showStudyIntro = layout ? layout.showStudyIntro : true;
  // "Add image in report": opt-in per centre (off for legacy centres without reportLayout).
  const imageUrls = layout && layout.showImagesInReport ? (payload.studyImages || []).filter((u) => typeof u === 'string' && u.trim()) : [];
  const qr = qrMarkup(payload);
  const qrHref = payload.qrLink ? ` href="${esc(payload.qrLink)}" target="_blank" rel="noreferrer"` : '';
  const qrTag = payload.qrLink ? 'a' : 'div';
  const text = (s: string | undefined | null, fallback: string) => {
    let v = String(s ?? '').replace(/\r\n?/g, '\n');
    if (!v.trim() && !opts.editorText) v = '';
    // Editor mode: keep empty findings/impression truly empty (no em-dash placeholder),
    // so selecting a template remeasures against real text instead of a 1-char stub.
    if (!v) return opts.editorText ? '' : esc(fallback);
    if (opts.editorText && v.endsWith('\n')) v += '\u200b';
    return esc(v);
  };

  const textHeader = `<header class="letterhead">
      <div class="lh-row">
        ${payload.centerLogoUrl ? `<img class="logo" src="${esc(payload.centerLogoUrl)}" alt="" />` : `<div class="logo-fallback">PACS</div>`}
        <div class="lh-text" style="min-width:0;flex:1">
          <div class="center-name">${esc(payload.centerName)}</div>
          ${
            payload.centerAddress || payload.centerPhone
              ? `<div class="center-meta">${esc(
                  [payload.centerAddress, payload.centerPhone ? `Tel: ${payload.centerPhone}` : ''].filter(Boolean).join(' \u00b7 ')
                )}</div>`
              : ''
          }
          <div class="accredit">ISO 9001:2015 Certified \u00b7 NABL Accredited \u00b7 24\u00d77 Teleradiology</div>
        </div>
      </div>
    </header>`;

  const chrome =
    lh.kind === 'bg'
      ? `<img class="rn-page-bg" src="${esc(url)}" alt="" />`
      : lh.kind === 'crop'
      ? `<div class="rn-page-crop" style="height:${lh.topMm}mm"><img src="${esc(url)}" alt="Letterhead" /></div>`
      : lh.kind === 'footer'
      ? `<div class="rn-page-lhfoot" style="height:${Math.max(0, lh.bottomMm - 5)}mm"><img src="${esc(url)}" alt="" /></div>`
      : '';

  const pageStyle = [
    payload.bodyFontPt ? `font-size: ${payload.bodyFontPt}pt` : '',
    payload.bodyFontFamily ? `font-family: ${payload.bodyFontFamily}` : '',
  ]
    .filter(Boolean)
    .join('; ');
  const innerStyle = `top: ${lh.topMm}mm; bottom: ${lh.bottomMm}mm; left: ${lh.sideMm}mm; right: ${lh.sideMm}mm;`;

  const page = `<div class="rn-sheet rn-page${lh.compact ? ' rn-compact' : ''}" data-rn="page" data-letterhead="${lh.mode}" style="${esc(pageStyle)}">
    ${chrome}
    <div class="rn-page-inner" style="${innerStyle}">
      ${lh.kind === 'text' ? textHeader : ''}
      <div class="rn-page-content" data-rn-content></div>
      <div class="rn-page-foot" data-rn-foot></div>
    </div>
  </div>`;

  const footNormal = `<div class="rn-foot rn-foot-normal" data-rn="foot-normal"${layout ? ` data-custom-layout="1" data-qr-position="${layout.qrPosition}"` : ''}>
    <div class="rn-foot-row">
      <span>${esc(payload.centerName)}</span>
      <span class="rn-pageno" data-rn-pageno></span>
      ${qr ? `<${qrTag} class="rn-foot-qr" data-rn-qr${qrHref}><span>Scan to view<br/>this report</span>${qr}</${qrTag}>` : '<span></span>'}
    </div>
  </div>`;

  const sigImg = payload.doctorSignatureUrl ? `<img class="sig-img" style="width:${68 * signatureScale(payload.doctorSignatureScale) / 100}mm;max-height:${26 * signatureScale(payload.doctorSignatureScale) / 100}mm;max-width:${68 * signatureScale(payload.doctorSignatureScale) / 100}mm" src="${esc(payload.doctorSignatureUrl)}" alt="Signature" />` : '';
  const footLast = `<div class="rn-foot rn-foot-last sig-block" data-rn="foot-last" data-testid="sheet-signature"${layout ? ` data-custom-layout="1" data-qr-position="${layout.qrPosition}" data-doctor-position="${layout.doctorDetailsPosition}"` : ''}>
    <div class="sig-row">
      <div class="sig-inner">
        ${sigImg}
        <div class="sig-name">${esc(cleanDr(payload.doctorName) || 'Reporting Radiologist')}</div>
        ${payload.doctorDegree ? `<div class="sig-meta">${esc(payload.doctorDegree)}</div>` : ''}
        ${payload.doctorRegNo ? `<div class="sig-meta">${esc(formatRegNo(payload.doctorRegNo))}</div>` : ''}
        ${payload.reportId ? `<div class="sig-meta" data-testid="sheet-report-id">Report ID: ${esc(payload.reportId)}</div>` : ''}
      </div>
      ${qr ? `<${qrTag} class="rn-qr" data-rn-qr data-testid="sheet-qr"${qrHref}>${qr}<span class="rn-qr-cap">Scan to verify</span></${qrTag}>` : ''}
    </div>
    <div class="rn-bottom">
      <div class="foot">
        <span class="rn-pageno" data-rn-pageno></span>
        <span>End of report</span>
      </div>
      <div class="rn-note" data-testid="sheet-note">${esc(REPORT_NOTE)}</div>
    </div>
  </div>`;

  // Client style intro under the heading: "MRS X's Chest PA Radiograph shows:-"
  const studyIntro = (title: string) => {
    let part = String(title || '')
      .replace(/\(PORTABLE\)/gi, '')
      .replace(/^\s*(X-?RAY|RADIOGRAPH(\s+OF)?)\s+/i, '')
      .replace(/\s+(VIEWS?|EXAMINATION|RADIOGRAPH)\s*$/i, '')
      .trim();
    if (!part) part = String(payload.studyParts || '').trim();
    const small = new Set(['and', 'with', 'of', 'the', 'both', 'in', 'on']);
    const words = part.split(/\s+/).filter(Boolean).map((w) => {
      const lw = w.toLowerCase();
      if (small.has(lw)) return lw;
      if (w.split('/').every((x) => x.length <= 3)) return w.toUpperCase(); // PA, AP, LAT, AP/LAT
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    });
    const studyText = words.join(' ');
    const name = String(payload.patientName || '').trim().toUpperCase();
    const line = `${name ? `${name}'s ` : ''}${studyText ? `${studyText} ` : ''}Radiograph shows:-`;
    return `<p class="body study-intro" data-kwn>${esc(line)}</p>`;
  };

  const studies = (payload.studies || [])
    .map(
      (st, i) => `
    <h2 class="study-title" data-kwn data-b="title-${i}">${esc(
      payload.isPortable && !/portable/i.test(st.title || '') ? `${st.title} (PORTABLE)` : st.title
    )}</h2>
    ${showStudyIntro ? studyIntro(st.title) : ''}
    <h3 class="sec" data-kwn>Findings:</h3>
    <p class="body findings" data-split data-b="findings-${i}" style="${esc(payload.findingsCss || '')}">${text(st.findings, '\u2014')}</p>
    <h3 class="sec" data-kwn>Impression:</h3>
    <p class="body impression" data-split data-b="impression-${i}"><strong>${text(opts.editorText ? st.impression : stripImpressionBullets(st.impression), '\u2014')}</strong></p>`
    )
    .join('');

  // Patient header: top: Name + Age/Gender; bottom: centre Patient ID + Ref doctor + Report date
  const pga = patientGenderAge(payload);
  const ptCell = (label: string, value: string) =>
    `<div class="pt-cell"><span class="lbl">${esc(label)}</span><span class="val">${esc(value || '\u2014')}</span></div>`;
  const ageGender = [pga.age, pga.gender].map((x) => String(x || '').trim()).filter((x) => x && x !== '\u2014').join(' / ');
  const flow = `<div data-rn="flow">
    <div class="pt-info">
      <div class="pt-grid">
        <div class="pt-row">${ptCell('Patient Name', payload.patientName)}${ptCell('Age / Gender', ageGender)}</div>
        <div class="pt-row">${ptCell('ID', payload.patientId)}${ptCell('Ref. By.', payload.referringDoctor)}${ptCell('Date', formatReportDate(payload.reportDate || ''))}</div>
      </div>
    </div>
    ${studies}
  </div>`;

  // One page per image after the report text (see rnPaginate): same letterhead / margins / footer.
  const imageCaption = [payload.patientName, payload.patientId && payload.patientId !== '\u2014' ? `ID ${payload.patientId}` : '', payload.studyParts]
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .join(' \u00b7 ');
  const imagePages = imageUrls.length
    ? `<div data-rn="images">${imageUrls
        .map(
          (u, i) => `<figure class="rn-imgpage" data-testid="report-image-page">
      <img src="${esc(u)}" alt="Study image ${i + 1}" />
      <figcaption>${esc(imageCaption)}${imageCaption ? ' \u2014 ' : ''}Image ${i + 1} of ${imageUrls.length}</figcaption>
    </figure>`
        )
        .join('')}</div>`
    : '';

  return `<div class="rn-src" data-rn="src" style="display:none">${page}${footNormal}${footLast}${flow}${imagePages}</div>`;
}

export function buildReportPrintHtml(payload: PrintReportPayload, docTitle: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${esc(docTitle)}</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    html, body { margin: 0; padding: 0; background: #fff; color: #000; }
    .rn-out { width: 210mm; }
    .rn-out > .rn-page { break-after: page; page-break-after: always; }
    .rn-out > .rn-page:last-child { break-after: auto; page-break-after: auto; }
    ${REPORT_ALL_CSS}
  </style>
</head>
<body>
  <div class="rn-out" data-rn-out></div>
  ${buildReportSourceHtml(payload)}
</body>
</html>`;
}

/**
 * Paginate a document written from buildReportPrintHtml (the print iframe, or a page loaded in
 * a test browser). Returns the page count.
 */
export function paginateReportDocument(doc: Document): number {
  const src = doc.querySelector('[data-rn="src"]') as HTMLElement | null;
  const out = doc.querySelector('[data-rn-out]') as HTMLElement | null;
  if (!src || !out) return 0;
  const n = rnPaginate(src, out);
  src.parentNode?.removeChild(src);
  return n;
}

function whenReady(doc: Document, cb: () => void) {
  const fonts = (doc as Document & { fonts?: { ready?: Promise<unknown> } }).fonts;
  if (fonts && fonts.ready) fonts.ready.then(cb, cb);
  else cb();
}

function waitForImages(doc: Document, cb: () => void) {
  const imgs = Array.from(doc.images || []);
  let left = imgs.length;
  if (!left) return cb();
  const done = () => {
    left -= 1;
    if (left === 0) cb();
  };
  imgs.forEach((img) => {
    if (img.complete) done();
    else {
      img.addEventListener('load', done);
      img.addEventListener('error', done);
    }
  });
}

/** @deprecated keep name for call sites — now builds structured HTML */
export function printReportElement(
  _element: HTMLElement | null,
  docTitle: string = 'Radiology Report',
  payload?: PrintReportPayload
) {
  if (!payload || !payload.studies?.length) {
    console.error('printReportElement: structured payload required');
    window.print();
    return;
  }

  const html = buildReportPrintHtml(payload, docTitle);
  try {
    (window as unknown as { __RADIONLINE_LAST_PRINT_HTML__?: string }).__RADIONLINE_LAST_PRINT_HTML__ = html;
  } catch (_) {}

  // Real-sized iframe (0×0 iframes truncate/layout-collapse in Chromium)
  const existing = document.getElementById('radionline-print-iframe');
  if (existing?.parentNode) existing.parentNode.removeChild(existing);

  const iframe = document.createElement('iframe');
  iframe.id = 'radionline-print-iframe';
  iframe.setAttribute('title', 'Print report');
  iframe.style.position = 'fixed';
  iframe.style.left = '0';
  iframe.style.top = '0';
  iframe.style.width = '210mm';
  iframe.style.height = '297mm';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.style.zIndex = '-1';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    // Fallback: new window
    const w = window.open('', '_blank');
    if (w) {
      w.document.open();
      w.document.write(html);
      w.document.close();
      whenReady(w.document, () => {
        paginateReportDocument(w.document);
        waitForImages(w.document, () => {
          w.focus();
          w.print();
        });
      });
    }
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  let printed = false;
  const trigger = () => {
    if (printed) return;
    printed = true;
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch (err) {
      console.error('Print failed:', err);
    } finally {
      setTimeout(() => {
        try {
          if (iframe.parentNode) document.body.removeChild(iframe);
        } catch (_) {}
      }, 2000);
    }
  };

  // Paginate once fonts are ready, then print when the letterhead / signature images are in
  whenReady(doc, () => {
    try {
      const pages = paginateReportDocument(doc);
      try {
        (window as unknown as { __RADIONLINE_LAST_PRINT_PAGES__?: number }).__RADIONLINE_LAST_PRINT_PAGES__ = pages;
      } catch (_) {}
    } catch (err) {
      console.error('Report pagination failed:', err);
    }
    waitForImages(doc, () => setTimeout(trigger, 150));
    // Study images can be several MB: give them longer before printing without them.
    setTimeout(trigger, payload.reportLayout?.showImagesInReport && payload.studyImages?.length ? 30000 : 4000); // safety
  });
}

/** Expose HTML builder for Playwright PDF verification without opening print dialog */
export function getReportPrintHtml(payload: PrintReportPayload, docTitle = 'Radiology Report') {
  return buildReportPrintHtml(payload, docTitle);
}
