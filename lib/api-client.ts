import type { ProfileDocument } from './profile-documents';
import { cleanDr } from '@/lib/doctor-name';
import { XRayReport, Doctor, RadiologyCenter, DocTemplate, UserAccount } from './radiology-store';
import type { CenterLetterhead, CenterReportLayout } from './report-layout';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000/api';
/** Origin without /api suffix â€” used for /api/files/... media URLs */
export const API_ORIGIN = API_BASE_URL.replace(/\/api\/?$/, '');

// Live-updates socket. Uses NEXT_PUBLIC_WS_URL when set; otherwise derives it from the API origin
// (http -> ws, https -> wss) so a deployment that only sets NEXT_PUBLIC_API_URL still gets live updates.
export const WS_BASE_URL = process.env.NEXT_PUBLIC_WS_URL || `${API_ORIGIN.replace(/^http/, 'ws')}/ws`;
const TOKEN_KEY = 'radionline_token_v1';

/** Turn DB path or /api/files/... into a browser-loadable URL (img, PDF, etc.). */
export function resolveMediaUrl(ref?: string | null): string {
  if (!ref) return '';
  const raw = ref.trim();
  if (raw.startsWith('data:')) {
    return raw;
  }
  const apiFilesIdx = raw.indexOf('/api/files/');
  if (apiFilesIdx !== -1) {
    return `${API_ORIGIN}${raw.slice(apiFilesIdx)}`;
  }
  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    return raw;
  }
  if (/^\d{4}\/\d{2}\/\d{2}\//.test(raw)) {
    return `${API_ORIGIN}/api/files/${raw}`;
  }
  return raw;
}

export interface RateCard {
  center: { firstStudy: number; additionalStudy: number };
  doctor: { firstStudy: number; additionalStudy: number };
}

export interface CenterPricing extends RateCard {
  centerId: string;
  centerName: string;
  currency: string;
  isDefault: boolean;
  updatedAt?: string | null;
  updatedBy?: string | null;
}

export interface CenterPricingUpdate {
  centerFirstStudy: number;
  centerAdditionalStudy: number;
  doctorFirstStudy: number;
  doctorAdditionalStudy: number;
}

/** Public read-only report behind a QR token. No login: plain fetch, no auth header. */
export async function fetchPublicReport(token: string): Promise<PublicReport> {
  const res = await fetch(`${API_BASE_URL}/public/reports/${encodeURIComponent(token)}`, { cache: 'no-store' });
  if (!res.ok) {
    let detail = '';
    try {
      detail = (await res.json())?.detail || '';
    } catch {}
    throw new Error(detail || `Report could not be loaded (${res.status})`);
  }
  return res.json();
}

export interface PublicReport {
  center: {
    name: string;
    address?: string | null;
    phone?: string | null;
    logoUrl?: string | null;
    headerTemplateUrl?: string | null;
    letterheadMode?: 'header' | 'footer' | 'full-page' | 'preprinted';
    reportLayout?: CenterReportLayout | null;
    letterheads?: CenterLetterhead[] | null;
  };
  patient: {
    name: string;
    patientId: string;
    age: number;
    ageUnit?: string;
    gender: string;
    studyDate: string;
    referringDoctor?: string | null;
  };
  study: {
    modality: string;
    bodyPart: string;
    title: string;
    technique: string;
    findings: string;
    impression: string;
    clinicalHistory: string;
    signedAt?: string | null;
    /** Reporting date YYYY-MM-DD */
    reportDate?: string | null;
    /** Short printed reference ("3F0AE1"), same as shortReportId() of the study id */
    reportId?: string | null;
    isPortable?: boolean;
  };
  signer: {
    name?: string | null;
    degree?: string | null;
    registrationNumber?: string | null;
    signatureUrl?: string | null;
    signatureScale?: number;
    signedAt?: string | null;
  };
  /** Latest PATIENT_DETAILS_EDIT time on the signed study, if any */
  amendedAt?: string | null;
}

/** Link printed in the report QR code: server base URL when configured, else this site's origin. */
export function publicReportLink(study?: { publicToken?: string | null; publicUrl?: string | null } | null): string {
  if (!study?.publicToken) return '';
  if (study.publicUrl) return study.publicUrl;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/r/${encodeURIComponent(study.publicToken)}`;
}

export function getAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setAccessToken(token: string | null) {
  if (typeof window === 'undefined') return;
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

function forceLogoutOnUnauthorized() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem('radionline_session_v1');
  window.dispatchEvent(new Event('radionline_session_changed'));
  if (!window.location.pathname.startsWith('/login')) {
    window.location.href = '/login';
  }
}

async function fetchJson<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options?.headers as Record<string, string> | undefined),
  };

  const token = getAccessToken();
  if (token && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers,
  });

  if (res.status === 401 && endpoint !== '/auth/login') {
    forceLogoutOnUnauthorized();
    const errorText = await res.text();
    throw new Error(`API error 401: ${errorText}`);
  }

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`API error ${res.status}: ${errorText}`);
  }

  if (res.status === 204) {
    return {} as T;
  }

  return res.json();
}

/**
 * Turn an Error thrown by fetchJson ("API error 409: {"detail":"..."}") into a short,
 * human message: the server's detail when it sent one, else the fallback plus the status.
 */
export function apiErrorMessage(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const m = raw.match(/^API error (\d{3}): ([\s\S]*)$/);
  if (!m) return /failed to fetch|networkerror|load failed/i.test(raw) ? `${fallback} (cannot reach the server)` : fallback;
  const [, code, body] = m;
  try {
    const j = JSON.parse(body);
    const d = j?.detail;
    if (typeof d === 'string' && d.trim()) return d.trim();
    if (Array.isArray(d) && d[0]?.msg) return `${fallback} (${d[0].msg})`;
  } catch {
    /* body was not JSON */
  }
  return `${fallback} (server error ${code})`;
}

export interface DoctorProfileUpdate {
  certificates?: ProfileDocument[];
  degree?: string;
  registrationNumber?: string;
  signatureUrl?: string;
  signatureScale?: number;
  /** data: URL = new upload, '' = remove, omit = keep */
  photoUrl?: string;
  /** number = set, null = clear, omit = keep */
  yearsOfExperience?: number | null;
  expertise?: string[];
  /** data: URL (PDF/DOC/DOCX) = new upload, '' = remove, omit = keep */
  cvUrl?: string;
  cvFileName?: string;
}

export interface PendingApproval {
  id: string;
  managerId: string;
  managerName: string;
  actionType: string;
  entityType: string;
  entityId?: string;
  payload: Record<string, any>;
  /** Priority 7: current DB values for before/after approval diffs */
  before?: Record<string, any> | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | string;
  rejectionReason?: string;
  createdAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
}

/** GET /reports/dashboard: aggregates for one IST date range (by study date), scoped to the login. */
export interface DashboardData {
  range: { from: string; to: string; days: number; bucket: 'day' | 'week' | 'month'; today: string };
  totals: {
    total: number; completed: number; pending: number; in_review: number; unclaimed: number;
    urgent_open: number; urgent: number; portable: number; today: number;
  };
  series: { key: string; label: string; from: string; to: string; n: number }[];
  centres: { id: string; name: string; pending: number; signed: number; total: number }[];
  centreCount: number;
  bodyParts: { name: string; n: number }[];
  doctorCount: number;
  /** Super Admin only: invoice totals for the billing months the range touches */
  revenue: { fromPeriod: string; toPeriod: string; centerBilling: number; doctorPayouts: number; referralPayouts?: number; net: number; currency: string } | null;
}

export interface RevenueSummary {
  currency: string;
  currentPeriod: string;
  currentMonth: {
    period: string;
    centerBilling: number;
    doctorPayouts: number;
    net: number;
    centerPaid: number;
    centerPending: number;
    doctorPaid: number;
    doctorPending: number;
    centerInvoiceCount: number;
    doctorInvoiceCount: number;
    currency: string;
  };
  trend: Array<{
    period: string;
    centerBilling: number;
    doctorPayouts: number;
    net: number;
    centerPaid: number;
    centerPending: number;
    doctorPaid: number;
    doctorPending: number;
  }>;
  assumption?: string;
}

export interface LoginResult {
  access_token: string;
  token_type: string;
  user: UserAccount;
}

export interface MyWorkItem extends XRayReport {
  studyCount?: number;
  workDate?: string;
}

export interface MyWorkResponse {
  items: MyWorkItem[];
  total: number;
  page: number;
  page_size: number;
  dateField?: string;
  centers?: Array<{ id: string; name: string }>;
}



export interface CenterReferrer {
  name: string;
  hasCut: boolean;
  cutType?: 'percent' | 'fixed' | 'rates' | 'percent_rates' | null;
  cutValue?: number | null;
  cutAdditional?: number | null;
  referralPersonId?: string | null;
}

export interface ReferralPerson {
  id: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
  createdAt?: string;
  updatedAt?: string | null;
}

export interface CenterReferralAssignment {
  id?: string;
  centerId?: string;
  referralPersonId: string;
  name?: string | null;
  phone?: string | null;
  amountType?: 'fixed' | 'percent' | 'rates' | 'percent_rates';
  amountValue?: number;
  amountAdditional?: number;
}

export const REFERRAL_AMOUNT_TYPES = [
  { id: 'fixed', label: '₹ / report' },
  { id: 'percent', label: '% of charge' },
  { id: 'rates', label: '₹ / First + extra view' },
  { id: 'percent_rates', label: '% / First + extra view' },
] as const;

export function referralUsesSplitAmount(type?: string | null) {
  return type === 'rates' || type === 'percent_rates';
}

export function referralAmountHint(row?: { amountType?: string; amountValue?: number; amountAdditional?: number } | null) {
  if (!row) return '';
  const value = row.amountValue || 0;
  const extra = row.amountAdditional || 0;
  if (row.amountType === 'percent') return `${value}% of centre charge`;
  if (row.amountType === 'rates') return `₹${value} first view, ₹${extra} each extra view`;
  if (row.amountType === 'percent_rates') return `${value}% of first view charge, ${extra}% of each extra view charge`;
  return `₹${value} per report`;
}
export interface ReportVersion {
  version?: number;
  event?: string;
  reason?: string;
  snapshotAt?: string;
  snapshotByName?: string;
  reportStatus?: string;
  findings?: string | null;
  impression?: string | null;
  signedAt?: string | null;
  signedByName?: string | null;
  claimedByName?: string | null;
}
export interface ReportHistoryResponse {
  caseId: string;
  studies: { studyId: string; bodyPart: string; current: ReportVersion; history: ReportVersion[] }[];
}

export type ReportCommentKind = 'FLAG' | 'REASSIGN' | 'RECHECK' | 'COMMENT';

export interface ReportComment {
  id: number;
  caseId: string;
  studyId?: string | null;
  authorUserId?: number | null;
  authorRole: string;
  authorName: string;
  kind: ReportCommentKind | string;
  body: string;
  attachments?: { path: string; url?: string | null; name: string; size?: number | null }[];
  fromDoctorId?: string | null;
  toDoctorId?: string | null;
  createdAt: string;
}

// Per-user bell notification kinds from the backend
export type UserNotificationKind =
  | 'CASE_REASSIGNED'
  | 'CASE_MESSAGE'
  | 'APPROVAL_REQUEST'
  | 'APPROVAL_RESULT'
  | 'REPORT_UPDATED';

export interface UserNotification {
  id: number;
  userId: number;
  kind: UserNotificationKind | string;
  title: string;
  body?: string | null;
  caseId?: string | null;
  link?: string | null;
  actorUserId?: number | null;
  actorName?: string | null;
  createdAt: string;
  readAt?: string | null;
}

/** A Manager's edit / delete is staged for Super Admin approval: the API answers 202 with this body. */
export interface PendingApprovalResult {
  pendingApproval: true;
  message: string;
  approval: PendingApproval;
}

export function isPendingApproval(x: unknown): x is PendingApprovalResult {
  return !!x && typeof x === 'object' && (x as any).pendingApproval === true;
}

/** Patient details editable after upload (row Edit). Centre / modality / body parts are fixed. */
export interface CaseDetailsUpdate {
  fullName?: string;
  centerPatientId?: string;
  age?: number;
  ageUnit?: 'Years' | 'Months' | 'Days';
  gender?: 'Male' | 'Female' | 'Other';
  phone?: string;
  referringPhysicianName?: string;
  referralAmount?: number;
  referralAmountClear?: boolean;
  clinicalNotes?: string;
  isUrgent?: boolean;
  isPortable?: boolean;
  /** Study date (DD-MM-YYYY or YYYY-MM-DD) */
  studyDate?: string;
  /** per-study dates {studyId: DD-MM-YYYY} */
  studyDates?: Record<string, string>;
  /** stored file paths from uploadFile (or data: URLs) */
  addImages?: string[];
}

export interface CaseDetailsUpdateResult {
  updated: boolean;
  message?: string;
  changes?: Record<string, unknown>;
  addedImages?: number;
  report?: XRayReport;
}

/** Persistent PACS mark (arrow) on one case image; coordinates are 0..1000 of the image. */
export interface ImageAnnotation {
  id: number;
  caseId: string;
  imageKey: string;
  kind: 'arrow' | string;
  data: { x1: number; y1: number; x2: number; y2: number };
  authorUserId?: number | null;
  authorName?: string | null;
  authorRole?: string | null;
  createdAt: string;
}

export type PageLevel = 'none' | 'read' | 'write';
export type CenterPage = 'reports' | 'invoices' | 'templates' | 'center_info';

export interface CenterAccessLink {
  centerId: string;
  centerName?: string;
  isAdmin: boolean;
  permissions: Partial<Record<CenterPage, PageLevel>>;
}

export interface CenterUserRow {
  id: number;
  email: string;
  name: string;
  primaryCenterId?: string | null;
  centers: CenterAccessLink[];
  otherCenterCount: number;
  canEditLogin: boolean;
  frozenAt?: string | null;
}

export interface AuditLogEntry {
  id: string;
  at: string;
  actorUserId?: number | null;
  actorName?: string | null;
  actorRole?: string | null;
  entityType: string;
  entityId: string;
  action: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  approvalId?: string | null;
  note?: string | null;
}

export interface CenterUsersResponse {
  users: CenterUserRow[];
  manageableCenters: Array<{ centerId: string; centerName: string }>;
  pages: CenterPage[];
  currentUserId: number;
}

export const ApiClient = {
  // Health
  async getHealth() {
    return fetchJson<{ status: string; service: string; database: string }>('/health');
  },

  // Auth & Users
  async login(credentials: { email: string; password: string }) {
    const result = await fetchJson<LoginResult>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    });
    setAccessToken(result.access_token);
    return result;
  },

  logout() {
    setAccessToken(null);
  },

  /** Current user + centre access (refreshes the stored session). */
  async getMe() {
    return fetchJson<UserAccount>('/auth/me');
  },

  async getUsers() {
    return fetchJson<UserAccount[]>('/auth/users');
  },

  async saveUser(user: UserAccount) {
    return fetchJson<UserAccount>('/auth/users', {
      method: 'POST',
      body: JSON.stringify(user),
    });
  },

  // Reports
  async getReports(params?: {
    page?: number;
    pageSize?: number;
    search?: string;
    status?: string;
    centerId?: string;
    centre?: string;
    doctorId?: string;
    doctor?: string;
    bodyPart?: string;
    gender?: string;
    isUrgent?: boolean;
    urgent?: boolean;
    fromDate?: string;
    toDate?: string;
  }): Promise<any> {
    const q = new URLSearchParams();
    if (params) {
      if (params.page != null) q.append('page', String(params.page));
      if (params.pageSize != null) q.append('page_size', String(params.pageSize));
      if (params.search) q.append('search', params.search);
      if (params.status) q.append('status', params.status);
      const cid = params.centerId || params.centre;
      if (cid && cid !== 'ALL') q.append('center_id', cid);
      const did = params.doctorId || params.doctor;
      if (did && did !== 'ALL') q.append('doctor_id', did);
      if (params.bodyPart && params.bodyPart !== 'ALL') q.append('body_part', params.bodyPart);
      if (params.gender && params.gender !== 'ALL') q.append('gender', params.gender);
      const urg = params.isUrgent !== undefined ? params.isUrgent : params.urgent;
      if (urg !== undefined) q.append('is_urgent', String(urg));
      if (params.fromDate) q.append('from_date', params.fromDate);
      if (params.toDate) q.append('to_date', params.toDate);
    }
    const qs = q.toString() ? `?${q.toString()}` : '';
    const res = await fetchJson<any>(`/reports${qs}`);
    if (res && typeof res === 'object' && Array.isArray(res.items)) {
      return {
        items: res.items,
        total: res.total ?? res.items.length,
        page: res.page ?? (params?.page || 1),
        pageSize: res.page_size ?? (params?.pageSize || res.items.length),
        totalPages: res.total_pages ?? 1,
      };
    }
    return res;
  },

  async getReportsStats(params?: {
    search?: string;
    status?: string;
    centerId?: string;
    centre?: string;
    doctorId?: string;
    doctor?: string;
    bodyPart?: string;
    body_part?: string;
    gender?: string;
    isUrgent?: boolean;
    urgent?: boolean;
    fromDate?: string;
    from_date?: string;
    toDate?: string;
    to_date?: string;
  }) {
    const q = new URLSearchParams();
    if (params?.search) q.set('search', params.search);
    if (params?.status) q.set('status', params.status);
    const cid = params?.centerId || params?.centre;
    if (cid && cid !== 'ALL') q.set('center_id', cid);
    const did = params?.doctorId || params?.doctor;
    if (did && did !== 'ALL') q.set('doctor_id', did);
    const bp = params?.bodyPart || params?.body_part;
    if (bp && bp !== 'ALL') q.set('body_part', bp);
    if (params?.gender && params.gender !== 'ALL') q.set('gender', params.gender);
    const urg = params?.isUrgent ?? params?.urgent;
    if (urg !== undefined) q.set('is_urgent', String(urg));
    const fd = params?.fromDate || params?.from_date;
    if (fd) q.set('from_date', fd);
    const td = params?.toDate || params?.to_date;
    if (td) q.set('to_date', td);
    const qs = q.toString();
    return fetchJson<{
      total: number;
      completed: number;
      pending: number;
      urgent: number;
      in_review?: number;
      unclaimed?: number;
      today?: number;
      doctorCount: number;
    }>(`/reports/stats${qs ? `?${qs}` : ''}`);
  },

  async getDashboard(from: string, to: string) {
    const q = new URLSearchParams({ from_date: from, to_date: to });
    return fetchJson<DashboardData>(`/reports/dashboard?${q.toString()}`);
  },

  async exportReports(params?: {
    search?: string;
    status?: string;
    centerId?: string;
    centre?: string;
    doctorId?: string;
    doctor?: string;
    bodyPart?: string;
    gender?: string;
    isUrgent?: boolean;
    urgent?: boolean;
    fromDate?: string;
    toDate?: string;
  }) {
    const q = new URLSearchParams();
    if (params) {
      if (params.search) q.append('search', params.search);
      if (params.status) q.append('status', params.status);
      const cid = params.centerId || params.centre;
      if (cid && cid !== 'ALL') q.append('center_id', cid);
      const did = params.doctorId || params.doctor;
      if (did && did !== 'ALL') q.append('doctor_id', did);
      if (params.bodyPart && params.bodyPart !== 'ALL') q.append('body_part', params.bodyPart);
      if (params.gender && params.gender !== 'ALL') q.append('gender', params.gender);
      const urg = params.isUrgent !== undefined ? params.isUrgent : params.urgent;
      if (urg !== undefined) q.append('is_urgent', String(urg));
      if (params.fromDate) q.append('from_date', params.fromDate);
      if (params.toDate) q.append('to_date', params.toDate);
    }
    const qs = q.toString() ? `?${q.toString()}` : '';
    const res = await fetchJson<any>(`/reports/export${qs}`);
    if (res && Array.isArray(res.items)) {
      return res.items as XRayReport[];
    }
    if (Array.isArray(res)) {
      return res as XRayReport[];
    }
    return [];
  },

  async getMyWork(params?: {
    status?: string;
    from?: string;
    to?: string;
    center?: string;
    page?: number;
    pageSize?: number;
  }) {
    const q = new URLSearchParams();
    if (params?.status) q.append('status', params.status);
    if (params?.from) q.append('from', params.from);
    if (params?.to) q.append('to', params.to);
    if (params?.center) q.append('center', params.center);
    if (params?.page != null) q.append('page', String(params.page));
    if (params?.pageSize != null) q.append('page_size', String(params.pageSize));
    const qs = q.toString() ? `?${q.toString()}` : '';
    return fetchJson<MyWorkResponse>(`/reports/my-work${qs}`);
  },


  async getReportById(id: string) {
    return fetchJson<XRayReport>(`/reports/${id}`);
  },


  async getMyPartialCases() {
    return fetchJson<{ items: Array<{
      id: string;
      patientName: string;
      patientNumber: string;
      signedStudyCount: number;
      studyCount: number;
      pendingStudyCount: number;
      pendingBodyParts: string[];
    }>; total: number }>('/reports/my-partial-cases');
  },

  async saveStudyDraft(caseId: string, studyId: string, payload: {
    title?: string;
    findings?: string;
    impression?: string;
    technique?: string;
    templateId?: string;
    clinicalNotes?: string;
    docContent?: string;
    dicomSnapshots?: string[];
    reportDate?: string;
  }) {
    return fetchJson<any>(`/reports/${caseId}/studies/${studyId}/draft`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async signStudyReport(caseId: string, studyId: string, payload: {
    findings?: string;
    impression?: string;
    technique?: string;
    templateId?: string;
    clinicalNotes?: string;
    docContent?: string;
    dicomSnapshots?: string[];
    title?: string;
    /** YYYY-MM-DD; only when the doctor changed it (else the server stamps the signing date) */
    reportDate?: string;
  }) {
    return fetchJson<{
      ok: boolean;
      toast: string;
      studyId: string;
      bodyPart: string;
      reportStatus: string;
      nextStudyId?: string | null;
      nextBodyPart?: string | null;
      caseComplete: boolean;
      updated?: boolean;
      signedStudyCount: number;
      studyCount: number;
      pendingStudyCount: number;
      billing?: any;
      notified?: boolean;
      report?: XRayReport;
    }>(`/reports/${caseId}/studies/${studyId}/sign`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },


  async saveReport(
    report: Partial<XRayReport> & {
      studyUploads?: { bodyPart: string; images: string[]; views?: string[]; studyDate?: string; studyTime?: string }[];
    },
  ) {
    return fetchJson<XRayReport & Partial<PendingApprovalResult>>('/reports', {
      method: 'POST',
      body: JSON.stringify(report),
    });
  },

  async claimReport(reportId: string, doctorId: string, doctorName: string) {
    return fetchJson<XRayReport>(`/reports/${reportId}/claim`, {
      method: 'POST',
      body: JSON.stringify({ doctorId, doctorName }),
    });
  },

  async rejectReport(reportId: string, doctorId: string, reason?: string) {
    return fetchJson<{ status: string; message: string }>(`/reports/${reportId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ doctorId, reason: reason || 'Doctor declined study' }),
    });
  },

  /** Super Admin: deleted ({}). Manager: PendingApprovalResult (202). */
  async deleteReport(id: string) {
    return fetchJson<PendingApprovalResult | Record<string, never>>(`/reports/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  /** Row Edit: patient details. Manager: PendingApprovalResult (202). */
  async updateCaseDetails(id: string, body: CaseDetailsUpdate) {
    return fetchJson<CaseDetailsUpdateResult | PendingApprovalResult>(`/reports/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  // PACS image marks (arrows)
  async getAnnotations(caseId: string) {
    return fetchJson<ImageAnnotation[]>(`/reports/${encodeURIComponent(caseId)}/annotations`);
  },

  async addAnnotation(caseId: string, body: { imageKey: string; kind: 'arrow'; data: ImageAnnotation['data'] }) {
    return fetchJson<ImageAnnotation>(`/reports/${encodeURIComponent(caseId)}/annotations`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  async deleteAnnotation(caseId: string, annotationId: number) {
    return fetchJson<{ ok: boolean }>(`/reports/${encodeURIComponent(caseId)}/annotations/${annotationId}`, {
      method: 'DELETE',
    });
  },

  // Centre users (Center Admin / Super Admin)
  async getCenterUsers() {
    return fetchJson<CenterUsersResponse>('/center-users');
  },

  async createCenterUser(body: { name?: string; email: string; password?: string; centers: CenterAccessLink[] }) {
    return fetchJson<({ linkedExisting: boolean; user: CenterUserRow } & Partial<PendingApprovalResult>) | PendingApprovalResult>(
      '/center-users',
      { method: 'POST', body: JSON.stringify(body) },
    );
  },

  /** Super Admin only. userRef: user id, email, "doctor:<id>" or "center:<id>". Never returns the password. */
  async adminResetPassword(userRef: string, newPassword: string) {
    return fetchJson<{ ok: boolean; userId: number; email: string; name: string; role: string; sessionsEnded: boolean }>(
      `/admin/users/${encodeURIComponent(userRef)}/reset-password`,
      { method: 'POST', body: JSON.stringify({ newPassword }) },
    );
  },

  async updateCenterUser(userId: number, body: { name?: string; password?: string; centers: CenterAccessLink[] }) {
    return fetchJson<({ user: CenterUserRow } & Partial<PendingApprovalResult>) | PendingApprovalResult>(
      `/center-users/${userId}`,
      { method: 'PUT', body: JSON.stringify(body) },
    );
  },

  async unlinkCenterUser(userId: number, centerId: string) {
    return fetchJson<({ ok: boolean } & Partial<PendingApprovalResult>) | PendingApprovalResult>(
      `/center-users/${userId}/centers/${encodeURIComponent(centerId)}`,
      { method: 'DELETE' },
    );
  },

  async setCenterUserFrozen(userId: number, frozen: boolean) {
    return fetchJson<({ user: CenterUserRow } & Partial<PendingApprovalResult>) | PendingApprovalResult>(
      `/center-users/${userId}/freeze`,
      { method: 'PUT', body: JSON.stringify({ frozen }) },
    );
  },

  async deleteCenterUser(userId: number) {
    return fetchJson<({ ok: boolean } & Partial<PendingApprovalResult>) | PendingApprovalResult>(
      `/center-users/${userId}`,
      { method: 'DELETE' },
    );
  },

  async getAuditLog(params?: { entityType?: string; entityId?: string; action?: string; limit?: number }) {
    const q = new URLSearchParams();
    if (params?.entityType) q.set('entityType', params.entityType);
    if (params?.entityId) q.set('entityId', params.entityId);
    if (params?.action) q.set('action', params.action);
    if (params?.limit) q.set('limit', String(params.limit));
    const qs = q.toString();
    return fetchJson<AuditLogEntry[]>(`/audit-log${qs ? `?${qs}` : ''}`);
  },

  /** Centre details / letterhead (Super Admin, or Center Info = write for that centre). */
  async updateCenterProfile(centerId: string, body: Partial<RadiologyCenter>) {
    return fetchJson<RadiologyCenter>(`/centers/${encodeURIComponent(centerId)}/profile`, {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },

  // Doctors
  async getDoctors() {
    // t86: never show "DR. DR. X" (old rows), whatever the backend returns
    return (await fetchJson<Doctor[]>('/doctors')).map((d) => ({ ...d, fullName: cleanDr(d.fullName) }));
  },

  /** Doctors directory with profile details (Super Admin, Manager, centre logins). */
  async getDoctorDirectory() {
    return (await fetchJson<Doctor[]>('/doctors/directory')).map((d) => ({ ...d, fullName: cleanDr(d.fullName) }));
  },

  async saveDoctor(doctor: Partial<Doctor>) {
    return fetchJson<Doctor & Partial<PendingApprovalResult>>('/doctors', {
      method: 'POST',
      body: JSON.stringify(doctor),
    });
  },

  // Public QR link of a signed study (Super Admin): withdraw it
  async revokePublicLink(caseId: string, studyId: string) {
    return fetchJson<{ ok: boolean; revoked: boolean; studyId: string }>(
      `/reports/${encodeURIComponent(caseId)}/studies/${encodeURIComponent(studyId)}/public-link/revoke`,
      { method: 'POST' }
    );
  },

  // Report signature details (degree / reg no / signature image).
  // signatureUrl: a data: URL uploads a new image, '' removes it, omit to keep it.
  async getMyDoctorProfile() {
    return fetchJson<Doctor>('/doctors/me');
  },

  async updateMyDoctorProfile(body: DoctorProfileUpdate) {
    return fetchJson<Doctor>('/doctors/me/profile', {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },

  async updateDoctorProfile(doctorId: string, body: DoctorProfileUpdate) {
    return fetchJson<Doctor>(`/doctors/${encodeURIComponent(doctorId)}/profile`, {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },

  /** Super Admin: deleted ({}). Manager: PendingApprovalResult (202). */
  async deleteDoctor(id: string) {
    return fetchJson<PendingApprovalResult | Record<string, never>>(`/doctors/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  /** Freeze/unfreeze doctor. Manager: PendingApprovalResult (202). */
  async setDoctorFrozen(id: string, frozen: boolean) {
    return fetchJson<(Doctor & { frozenAt?: string | null }) & Partial<PendingApprovalResult>>(
      `/doctors/${encodeURIComponent(id)}/freeze`,
      { method: 'PUT', body: JSON.stringify({ frozen }) },
    );
  },

  // Centers
  async getCenters() {
    return fetchJson<RadiologyCenter[]>('/centers');
  },

  async saveCenter(center: Partial<RadiologyCenter> & { referralAssignments?: CenterReferralAssignment[] }) {
    return fetchJson<RadiologyCenter & Partial<PendingApprovalResult>>('/centers', {
      method: 'POST',
      body: JSON.stringify(center),
    });
  },

  /** Super Admin: deleted ({}). Manager: PendingApprovalResult (202). */
  async deleteCenter(id: string) {
    return fetchJson<PendingApprovalResult | Record<string, never>>(`/centers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  /** Freeze (reason required) / Activate centre. Manager: PendingApprovalResult (202). */
  async setCenterFrozen(
    id: string,
    frozen: boolean,
    opts?: { reason?: string; note?: string },
  ) {
    return fetchJson<(RadiologyCenter & { frozenAt?: string | null }) & Partial<PendingApprovalResult>>(
      `/centers/${encodeURIComponent(id)}/freeze`,
      {
        method: 'PUT',
        body: JSON.stringify({
          frozen,
          reason: opts?.reason || null,
          note: opts?.note || null,
        }),
      },
    );
  },

  // Super Admin: Manager accounts + page access
  async getManagers() {
    return fetchJson<ManagerAccount[]>('/managers');
  },
  async createManager(body: { name: string; email: string; password: string; permissions: ManagerPermissions }) {
    return fetchJson<ManagerAccount>('/managers', { method: 'POST', body: JSON.stringify(body) });
  },
  async updateManager(id: number, body: { name?: string; password?: string; permissions?: ManagerPermissions }) {
    return fetchJson<ManagerAccount>(`/managers/${id}`, { method: 'PUT', body: JSON.stringify(body) });
  },
  async deleteManager(id: number) {
    return fetchJson<Record<string, never>>(`/managers/${id}`, { method: 'DELETE' });
  },

  /** Upload binary to KV2/disk; returns relative path + public URL. */
  async uploadFile(
    file: File,
    opts: { category: 'cases' | 'doctors' | 'centers'; entityId: string; subfolder?: string },
  ): Promise<{ path: string; url: string }> {
    const form = new FormData();
    form.append('file', file);
    form.append('category', opts.category);
    form.append('entity_id', opts.entityId);
    form.append('subfolder', opts.subfolder || 'uploads');

    const headers: Record<string, string> = {};
    const token = getAccessToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch(`${API_BASE_URL}/files/upload`, {
      method: 'POST',
      headers,
      body: form,
    });
    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Upload failed ${res.status}: ${err}`);
    }
    return res.json();
  },

  /** uploadFile with progress (0..1) for the Upload Image dialog. */
  uploadFileWithProgress(
    file: Blob,
    filename: string,
    opts: { category: 'cases' | 'doctors' | 'centers'; entityId: string; subfolder?: string },
    onProgress?: (fraction: number) => void,
  ): Promise<{ path: string; url: string }> {
    return new Promise((resolve, reject) => {
      const form = new FormData();
      form.append('file', file, filename);
      form.append('category', opts.category);
      form.append('entity_id', opts.entityId);
      form.append('subfolder', opts.subfolder || 'uploads');
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_BASE_URL}/files/upload`);
      const token = getAccessToken();
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
      };
      xhr.onload = () => {
        if (xhr.status === 401) {
          forceLogoutOnUnauthorized();
          reject(new Error(`API error 401: ${xhr.responseText}`));
          return;
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            onProgress?.(1);
            resolve(JSON.parse(xhr.responseText));
          } catch {
            reject(new Error('Upload failed: bad server response'));
          }
        } else {
          reject(new Error(`API error ${xhr.status}: ${xhr.responseText}`));
        }
      };
      xhr.onerror = () => reject(new Error('Upload failed: network error'));
      xhr.send(form);
    });
  },

  // Templates
  async getTemplates() {
    return fetchJson<DocTemplate[]>('/templates');
  },

  async saveTemplate(template: Partial<DocTemplate>) {
    return fetchJson<DocTemplate & Partial<PendingApprovalResult>>('/templates', {
      method: 'POST',
      body: JSON.stringify(template),
    });
  },

  /** Super Admin: deleted ({}). Manager: PendingApprovalResult (202). */
  async deleteTemplate(id: string) {
    return fetchJson<PendingApprovalResult | Record<string, never>>(`/templates/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },


  /**
   * Newest exact modality + bodyPart row (created_at desc). Not for PACS auto-fill:
   * the viewer lists alias matches and lets the doctor choose. See lib/template-match.ts.
   */
  async matchTemplate(modality: string, bodyPart: string): Promise<DocTemplate | null> {
    const params = new URLSearchParams({
      modality: modality.trim(),
      bodyPart: bodyPart.trim(),
    });
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const token = getAccessToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch(`${API_BASE_URL}/templates/match?${params.toString()}`, {
      method: 'GET',
      headers,
    });

    if (res.status === 401) {
      forceLogoutOnUnauthorized();
      throw new Error('API error 401: Unauthorized');
    }
    if (res.status === 204 || res.status === 404) {
      return null;
    }
    if (!res.ok) {
      const errorText = await res.text();
      throw new Error(`API error ${res.status}: ${errorText}`);
    }
    return res.json();
  },

  // Approvals
  async getApprovals(status?: string, managerId?: string) {
    const params = new URLSearchParams();
    if (status) params.append('status', status);
    if (managerId) params.append('managerId', managerId);
    const queryString = params.toString() ? `?${params.toString()}` : '';
    return fetchJson<PendingApproval[]>(`/approvals${queryString}`);
  },

  async submitApproval(data: {
    managerId: string;
    managerName: string;
    actionType: string;
    entityType: string;
    entityId?: string;
    payload: Record<string, any>;
  }) {
    return fetchJson<PendingApproval>('/approvals/submit', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async approveChange(approvalId: string, reviewerName?: string) {
    return fetchJson<PendingApproval>(`/approvals/${approvalId}/approve`, {
      method: 'POST',
      body: JSON.stringify({ reviewerName: reviewerName || 'Super Admin' }),
    });
  },

  async rejectChange(approvalId: string, rejectionReason: string, reviewerName?: string) {
    return fetchJson<PendingApproval>(`/approvals/${approvalId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reviewerName: reviewerName || 'Super Admin', rejectionReason }),
    });
  },

  // Invoices & Billing
  async getPricing(centerId?: string) {
    return fetchJson<{
      currency: string;
      center: { firstStudy: number; additionalStudy: number };
      doctor: { firstStudy: number; additionalStudy: number };
      isDefault?: boolean;
      variesByCenter?: boolean;
      doctorRateSource?: 'default' | 'doctor' | 'unset';
      default?: {
        center: { firstStudy: number; additionalStudy: number };
        doctor: { firstStudy: number; additionalStudy: number };
      };
      allowedModalities: string[];
    }>(`/billing/pricing${centerId ? `?centerId=${encodeURIComponent(centerId)}` : ''}`);
  },

  /** Super Admin: every centre's rate card (defaults where none is set). */
  async getCenterPricing() {
    return fetchJson<{ default: RateCard; centers: CenterPricing[] }>('/billing/center-pricing');
  },

  /** Super Admin: set one centre's rates. Applies to cases signed from now on. */
  async updateCenterPricing(centerId: string, body: CenterPricingUpdate) {
    return fetchJson<CenterPricing>(`/billing/center-pricing/${encodeURIComponent(centerId)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },

  /** Super Admin: each doctor's payout. No saved tariff means the default. */
  async getDoctorPricing() {
    return fetchJson<{
      default: { firstView: number; additionalView: number };
      doctors: Array<{
        doctorId: string;
        doctorName: string;
        firstView: number | null;
        additionalView: number | null;
        isCustom: boolean;
        source: string;
        fallbackFirstView: number;
        fallbackAdditionalView: number;
      }>;
    }>('/billing/doctor-pricing');
  },

  /** Super Admin: set one doctor's payout for new sign-offs. Matches the default to clear it. */
  async updateDoctorPricing(doctorId: string, body: { firstView?: number; additionalView?: number; clear?: boolean }) {
    return fetchJson<{ doctorId: string; doctorName: string; firstView: number; additionalView: number; isCustom: boolean; source: string }>(
      `/billing/doctor-pricing/${encodeURIComponent(doctorId)}`,
      { method: 'PUT', body: JSON.stringify(body) },
    );
  },

  async getBillingPeriods() {
    return fetchJson<Array<{
      period: string;
      locked: boolean;
      lockedAt?: string | null;
      lockedBy?: string | null;
      effectiveStatusHint?: string;
    }>>('/billing/periods');
  },

  async lockBillingPeriod(period: string, unlock = false) {
    return fetchJson<{ period: string; locked: boolean; invoicesFinalized?: number }>(
      '/billing/lock-period',
      {
        method: 'POST',
        body: JSON.stringify({ period, unlock }),
      }
    );
  },

  /** Super Admin: mark all invoices for a YYYY-MM period as paid. */
  async markPeriodPaid(period: string, partyType?: 'center' | 'doctor' | 'referrer') {
    return fetchJson<{ period: string; partyType?: string | null; matched: number; updated: number }>(
      '/billing/mark-period-paid',
      {
        method: 'POST',
        body: JSON.stringify({ period, partyType: partyType || null }),
      }
    );
  },

  async getInvoices(params?: {
    partyType?: string;
    partyId?: string;
    period?: string;
    status?: string;
  }) {
    const q = new URLSearchParams();
    if (params?.partyType) q.append('partyType', params.partyType);
    if (params?.partyId) q.append('partyId', params.partyId);
    if (params?.period) q.append('period', params.period);
    if (params?.status) q.append('status', params.status);
    const qs = q.toString() ? `?${q.toString()}` : '';
    return fetchJson<any[]>(`/invoices${qs}`);
  },

  async getInvoice(id: string) {
    return fetchJson<any>(`/invoices/${id}`);
  },

  /** t83 (Super Admin): include / exclude reassigned-away (recheck) payouts on a doctor invoice. */
  async setInvoiceRecheck(id: string, include: boolean) {
    return fetchJson<any>(`/invoices/${id}/recheck`, { method: 'PATCH', body: JSON.stringify({ include }) });
  },

  // t83: centre prepaid wallet
  async getCenterWallet(centerId: string) {
    return fetchJson<CenterWallet>(`/wallet/centers/${encodeURIComponent(centerId)}`);
  },
  async getCenterWallets() {
    return fetchJson<CenterWallet[]>('/wallet/centers');
  },
  async setCenterBillingMode(centerId: string, billingMode: 'prepaid' | 'postpaid') {
    return fetchJson<CenterWallet>(`/wallet/centers/${encodeURIComponent(centerId)}/mode`, {
      method: 'PUT',
      body: JSON.stringify({ billingMode }),
    });
  },
  async adjustCenterWallet(centerId: string, amount: number, note: string) {
    return fetchJson<CenterWallet & { adjusted: number; txnId: string }>(
      `/wallet/centers/${encodeURIComponent(centerId)}/adjust`,
      {
        method: 'POST',
        body: JSON.stringify({ amount, note }),
      },
    );
  },
  async requestWalletTopup(
    centerId: string,
    amount: number,
    reference?: string,
    opts?: { purpose?: 'TOPUP' | 'INVOICE_PAYMENT'; invoiceIds?: string[] },
  ) {
    return fetchJson<WalletTopup>(`/wallet/centers/${encodeURIComponent(centerId)}/topups`, {
      method: 'POST',
      body: JSON.stringify({
        amount,
        reference: reference || null,
        purpose: opts?.purpose || 'TOPUP',
        invoiceIds: opts?.invoiceIds || null,
      }),
    });
  },
  async getCenterInvoiceDue(centerId: string) {
    return fetchJson<PostpaidDue>(`/wallet/centers/${encodeURIComponent(centerId)}/invoice-due`);
  },
  async getWalletTopups(status?: 'PENDING' | 'APPROVED' | 'REJECTED') {
    return fetchJson<WalletTopup[]>(`/wallet/topups${status ? `?status=${status}` : ''}`);
  },
  async approveWalletTopup(id: string) {
    return fetchJson<WalletTopup>(`/wallet/topups/${encodeURIComponent(id)}/approve`, { method: 'POST', body: '{}' });
  },
  async rejectWalletTopup(id: string, note?: string) {
    return fetchJson<WalletTopup>(`/wallet/topups/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ note: note || null }),
    });
  },

  /** Super Admin: UPI accounts centres pay into (Add money QR). */
  async getCollectionAccounts() {
    return fetchJson<{
      accounts: PaymentCollectionAccount[];
      active: { id: number | null; upiId: string; upiName: string; label: string | null };
    }>('/wallet/collection-accounts');
  },
  async createCollectionAccount(body: PaymentCollectionAccountInput) {
    return fetchJson<PaymentCollectionAccount>('/wallet/collection-accounts', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  async updateCollectionAccount(id: number, body: PaymentCollectionAccountInput) {
    return fetchJson<PaymentCollectionAccount>(`/wallet/collection-accounts/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },
  async selectCollectionAccount(id: number) {
    return fetchJson<PaymentCollectionAccount>(`/wallet/collection-accounts/${id}/select`, {
      method: 'POST',
      body: '{}',
    });
  },

  async updateInvoiceStatus(id: string, status: 'paid' | 'pending') {
    return fetchJson<any>(`/invoices/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  },

  // Priority 7: Super Admin revenue

  async getRevenueSummary(months = 6) {
    return fetchJson<RevenueSummary>(`/billing/revenue?months=${months}`);
  },

  // Centre referring doctors (optional referral cut), stored on the centre
  // Payee bank / payout accounts (Super Admin only)
  async getPayees() {
    return fetchJson<PayeeAccount[]>('/payees');
  },

  async createPayee(body: PayeeAccountInput) {
    return fetchJson<PayeeAccount>('/payees', { method: 'POST', body: JSON.stringify(body) });
  },

  async updatePayee(id: number, body: PayeeAccountInput) {
    return fetchJson<PayeeAccount>(`/payees/${id}`, { method: 'PUT', body: JSON.stringify(body) });
  },

  async getCenterReferrers(centerId: string) {
    return fetchJson<CenterReferrer[]>('/centers/' + encodeURIComponent(centerId) + '/referrers');
  },
  async getReferralPersons() {
    return fetchJson<ReferralPerson[]>('/referral-persons');
  },
  async createReferralPerson(body: { name: string; phone?: string; email?: string; notes?: string }) {
    return fetchJson<ReferralPerson>('/referral-persons', { method: 'POST', body: JSON.stringify(body) });
  },
  async updateReferralPerson(id: string, body: { name: string; phone?: string; email?: string; notes?: string }) {
    return fetchJson<ReferralPerson>('/referral-persons/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify(body) });
  },
  async deleteReferralPerson(id: string) {
    return fetchJson<Record<string, never>>('/referral-persons/' + encodeURIComponent(id), { method: 'DELETE' });
  },
  async getCenterReferralAssignments(centerId: string) {
    return fetchJson<CenterReferralAssignment[]>('/centers/' + encodeURIComponent(centerId) + '/referral-assignments');
  },
  async saveCenterReferralAssignments(centerId: string, body: CenterReferralAssignment[]) {
    return fetchJson<CenterReferralAssignment[]>('/centers/' + encodeURIComponent(centerId) + '/referral-assignments', {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },
  async addCenterReferrer(centerId: string, body: CenterReferrer) {
    return fetchJson<CenterReferrer>('/centers/' + encodeURIComponent(centerId) + '/referrers', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  // Super Admin: previous report versions + current, per study
  async getReportHistory(reportId: string) {
    return fetchJson<ReportHistoryResponse>('/reports/' + reportId + '/report-history');
  },

  // Priority 6: case activity thread / flag-reassign / recheck
  async getReportComments(reportId: string) {
    return fetchJson<ReportComment[]>('/reports/' + reportId + '/comments');
  },

  // Bell notifications for the logged-in user
  async getMyNotifications(params?: {
    unreadOnly?: boolean;
    kind?: string;
    page?: number;
    limit?: number;
  }) {
    const q = new URLSearchParams();
    if (params?.unreadOnly) q.set('unread_only', 'true');
    if (params?.kind) q.set('kind', params.kind);
    if (params?.page != null) q.set('page', String(params.page));
    if (params?.limit != null) q.set('limit', String(params.limit));
    const qs = q.toString();
    return fetchJson<{ items: UserNotification[]; unread: number; page?: number; limit?: number }>(
      `/notifications${qs ? `?${qs}` : ''}`,
    );
  },

  async markNotificationRead(id: number) {
    return fetchJson<UserNotification>('/notifications/' + id + '/read', { method: 'POST' });
  },

  async markAllNotificationsRead() {
    return fetchJson<{ ok: boolean; updated: number }>('/notifications/read-all', { method: 'POST' });
  },

  async addReportComment(
    reportId: string,
    body: string,
    kind: 'COMMENT' | 'RECHECK_REQ' | 'OTHER' = 'COMMENT',
    attachments: { path: string; name: string; size?: number }[] = [],
  ) {
    return fetchJson<ReportComment>('/reports/' + reportId + '/comments', {
      method: 'POST',
      body: JSON.stringify({ body, kind, attachments }),
    });
  },

  async flagReassignReport(reportId: string, reason: string, toDoctorId: string) {
    return fetchJson<{
      status: string;
      caseId: string;
      claimedBy: string;
      claimedByName: string;
      fromDoctorId?: string | null;
      flag: ReportComment;
      reassign: ReportComment;
    }>('/reports/' + reportId + '/flag-reassign', {
      method: 'POST',
      body: JSON.stringify({ reason, toDoctorId }),
    });
  },

  async requestRecheck(reportId: string, reason: string) {
    return fetchJson<{
      status: string;
      caseId: string;
      recheck: ReportComment;
    }>('/reports/' + reportId + '/recheck', {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },


};

export type PayeeType = 'REFERRER' | 'DOCTOR' | 'OTHER';
export interface PayeeAccountInput {
  payeeName: string;
  payeeType: PayeeType;
  centerId?: string | null;
  doctorId?: string | null;
  accountHolder?: string | null;
  bankName?: string | null;
  accountNumber?: string | null;
  ifsc?: string | null;
  upiId?: string | null;
  notes?: string | null;
  isActive: boolean;
}
export interface PayeeAccount extends PayeeAccountInput {
  id: number;
  centerName?: string | null;
  doctorName?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface WalletTopup {
  id: string;
  centerId: string;
  centerName?: string | null;
  amount: number;
  reference?: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | string;
  requestedBy?: string | null;
  requestedAt: string;
  decidedBy?: string | null;
  decidedAt?: string | null;
  note?: string | null;
  balance?: number;
  purpose?: 'TOPUP' | 'INVOICE_PAYMENT' | string;
  type?: 'TOPUP' | 'INVOICE_PAYMENT' | string;
  invoiceIds?: string[];
}
export interface PostpaidDue {
  centerId: string;
  centerName?: string;
  billingMode?: string;
  amount: number;
  invoiceIds: string[];
  periods?: string[];
  periodLabels?: string[];
  inPaymentWindow: boolean;
  shouldAutoFreeze?: boolean;
  frozen: boolean;
  frozenReason?: string | null;
  frozenType?: string | null;
  frozenAt?: string | null;
  frozenBy?: string | null;
  pendingPaymentRequest?: boolean;
  message?: string | null;
  upiId?: string;
  upiName?: string;
  collectionLabel?: string | null;
}
export interface WalletTransaction {
  id: string;
  amount: number;
  kind: string;
  ref: string;
  note?: string;
  balanceAfter: number;
  createdAt: string;
  caseId?: string | null;
  patientName?: string | null;
  patientNumber?: string | null;
}
export interface CenterWallet {
  centerId: string;
  centerName: string;
  billingMode: 'prepaid' | 'postpaid';
  balance: number;
  reportCharge: number;
  insufficient: boolean;
  lowBalance: boolean;
  reportsLeft: number;
  upiId: string;
  upiName: string;
  collectionAccountId?: number | null;
  collectionLabel?: string | null;
  defaultTopup: number;
  billingModeChangedAt?: string | null;
  residualBalance?: number;
  notice?: string;
  topups?: WalletTopup[];
  transactions?: WalletTransaction[];
}

export interface PaymentCollectionAccount {
  id: number;
  label: string;
  upiId: string;
  upiName: string;
  isActive: boolean;
  isSelected: boolean;
  createdAt: string;
  updatedAt?: string | null;
}

export interface PaymentCollectionAccountInput {
  label: string;
  upiId: string;
  upiName?: string;
  isActive?: boolean;
  select?: boolean;
}

export type ManagerPage = 'reports' | 'doctors' | 'centers';
export type ManagerPermissions = Record<ManagerPage, { read: boolean; write: boolean; delete: boolean }>;
export interface ManagerAccount {
  id: number;
  name: string;
  email: string;
  role: 'MANAGER';
  permissions: ManagerPermissions;
  pendingRequests: number;
  createdAt?: number | null;
}
