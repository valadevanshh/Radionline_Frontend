export type ReportLetterheadMode = 'header' | 'footer' | 'full-page' | 'preprinted';
export type ReportHorizontalPosition = 'left' | 'center' | 'right';
export type ReportQrPosition = 'left' | 'right';

export interface CenterLetterhead {
  id: string;
  name: string;
  url: string;
  letterheadMode?: ReportLetterheadMode;
}

export function centerLetterheads(center: {
  letterheads?: CenterLetterhead[] | null;
  headerTemplateUrl?: string | null;
  letterheadMode?: ReportLetterheadMode;
}): CenterLetterhead[] {
  const saved = (center.letterheads || []).filter((item) => item?.id && item?.name?.trim() && item?.url?.trim());
  if (saved.length) return saved;
  return center.headerTemplateUrl?.trim()
    ? [{ id: 'legacy', name: 'Default Letterhead', url: center.headerTemplateUrl, letterheadMode: center.letterheadMode || 'full-page' }]
    : [];
}

/** Per-centre print layout. Heights are safe top/bottom spaces in millimetres. */
export interface CenterReportLayout {
  headerHeightMm: number;
  footerHeightMm: number;
  qrPosition: ReportQrPosition;
  doctorDetailsPosition: ReportHorizontalPosition;
  /** When true, prints "PATIENT's Chest PA Radiograph shows:-" under the study title. */
  showStudyIntro: boolean;
  /** When true, the study image(s) are printed on extra page(s) after the report text. Default false. */
  showImagesInReport: boolean;
}

/** Defaults match resolveLetterhead's existing dimensions and placements. */
export const REPORT_LAYOUT_DEFAULTS: Record<ReportLetterheadMode, CenterReportLayout> = {
  header: { headerHeightMm: 42, footerHeightMm: 8, qrPosition: 'right', doctorDetailsPosition: 'left', showStudyIntro: true, showImagesInReport: false },
  footer: { headerHeightMm: 14, footerHeightMm: 32, qrPosition: 'right', doctorDetailsPosition: 'left', showStudyIntro: true, showImagesInReport: false },
  'full-page': { headerHeightMm: 48, footerHeightMm: 30, qrPosition: 'right', doctorDetailsPosition: 'left', showStudyIntro: true, showImagesInReport: false },
  preprinted: { headerHeightMm: 38, footerHeightMm: 22, qrPosition: 'right', doctorDetailsPosition: 'left', showStudyIntro: true, showImagesInReport: false },
};

const TEXT_LETTERHEAD_DEFAULTS: CenterReportLayout = {
  headerHeightMm: 14,
  footerHeightMm: 16,
  qrPosition: 'right',
  doctorDetailsPosition: 'left',
  showStudyIntro: true,
  showImagesInReport: false,
};

export function centerReportLayout(
  layout?: Partial<CenterReportLayout> | null,
  mode: ReportLetterheadMode = 'full-page',
  hasArtwork = true,
): CenterReportLayout {
  const defaults = hasArtwork || mode === 'preprinted'
    ? REPORT_LAYOUT_DEFAULTS[mode] || REPORT_LAYOUT_DEFAULTS['full-page']
    : TEXT_LETTERHEAD_DEFAULTS;
  const position = (value: unknown, fallback: ReportHorizontalPosition): ReportHorizontalPosition =>
    value === 'left' || value === 'center' || value === 'right' ? value : fallback;
  return {
    headerHeightMm: Number.isFinite(Number(layout?.headerHeightMm)) ? Number(layout?.headerHeightMm) : defaults.headerHeightMm,
    footerHeightMm: Number.isFinite(Number(layout?.footerHeightMm)) ? Number(layout?.footerHeightMm) : defaults.footerHeightMm,
    qrPosition: layout?.qrPosition === 'left' ? 'left' : layout?.qrPosition === 'right' ? 'right' : defaults.qrPosition,
    doctorDetailsPosition: position(layout?.doctorDetailsPosition, defaults.doctorDetailsPosition),
    // Missing / legacy layouts keep the intro line (previous default).
    showStudyIntro: layout?.showStudyIntro !== false,
    // Opt-in: only an explicit true adds image pages (missing / legacy layouts stay unchanged).
    showImagesInReport: layout?.showImagesInReport === true,
  };
}
