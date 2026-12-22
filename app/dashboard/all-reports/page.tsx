'use client';

import { formatAgeShort } from '@/lib/age-format';
import React, { useState, useEffect, useMemo, useCallback, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  FileText,
  Search,
  Filter,
  RefreshCw,
  Plus,
  Activity,
  CheckCircle2,
  Clock,
  Trash2,
  Eye,
  Image as ImageIcon,
  FileEdit,
  BookmarkPlus,
  X,
  AlertTriangle,
  Building,
  UploadCloud,
  Tag,
  ChevronRight,
} from 'lucide-react';
import {
  RadiologyStore,
  XRayReport,
  Doctor,
  RadiologyCenter,
  UserAccount,
  formatDateDDMMYYYY,
} from '@/lib/radiology-store';
import { ApiClient, getAccessToken, WS_BASE_URL, apiErrorMessage, isPendingApproval } from '@/lib/api-client';
import { canDeleteRecords, canEditCase, canOpenPacsWorkspace, canUploadCase, canViewCaseImages, canViewCenterReports, canWriteTemplates, showCenterColumn } from '@/lib/access';
import CaseActivityPanel from '@/components/CaseActivityPanel';
import { RowChatButton, RowEditButton } from '@/components/CaseRowButtons';
import { toast } from '@/components/ui/Toast';
import { RT_ACTIONS, RT_CONTAINER, RT_TABLE_ONLY, RT_TABLET_HIDE, RT_TABLET_ONLY } from '@/components/ui/ResponsiveTable';
import { ReportMobileCard } from '@/components/ReportMobileCard';
import ReportOptionsPopover from '@/components/ReportOptionsPopover';
import WalletCard from '@/components/WalletCard';
import { cleanDr, withDr } from '@/lib/doctor-name';
import { formatPatientDisplayId } from '@/lib/uuid';
import ReportPreviewModal from '@/components/ReportPreviewModal';
import ReportTemplateModal from '@/components/ReportTemplateModal';
import NewXRayReportModal, { NewCasePayload } from '@/components/NewXRayReportModal';
import ReviewSignReportModal from '@/components/ReviewSignReportModal';
import { STUDY_MODALITY_OPTIONS } from '@/components/NewXRayReportModal';
import { useResizableColumns } from '@/lib/use-resizable-columns';
import ColumnResizeHandle from '@/components/ui/ColumnResizeHandle';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { UrgentBadge, PortableBadge } from '@/components/ui/CaseFlags';
import StudyThumbsRow from '@/components/StudyThumbsRow';
import CaseImagesModal from '@/components/CaseImagesModal';
import { isReportReady } from '@/lib/report-status';
import { printLabels } from '@/lib/print-label';

function formatPendingAge(createdAt: string, now: number): string | null {
  const created = Date.parse(createdAt);
  if (!Number.isFinite(created) || created > now) return null;

  const totalMinutes = Math.floor((now - created) / 60_000);
  if (totalMinutes < 1) return 'just now';
  if (totalMinutes < 60) return `${totalMinutes}m`;

  const totalHours = Math.floor(totalMinutes / 60);
  if (totalHours < 24) return `${totalHours}h ${totalMinutes % 60}m`;

  const days = Math.floor(totalHours / 24);
  return `${days}d ${totalHours % 24}h`;
}

function PendingAge({ createdAt }: { createdAt: string }) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  if (now === null) return null;
  const age = formatPendingAge(createdAt, now);
  if (!age) return null;

  return (
    <span
      className="text-[10px] leading-none font-medium text-amber-700 whitespace-nowrap"
      title={`Pending since ${new Date(createdAt).toLocaleString()}`}
    >
      for {age}
    </span>
  );
}

function AllPatientReportsContent() {
  const searchParams = useSearchParams();
  const reportIdParam = searchParams.get('reportId') || searchParams.get('id');
  const searchParam = searchParams.get('search') || searchParams.get('patientNo') || searchParams.get('patientNumber');
  // Filters coming from the dashboard cards/charts: ?status=OPEN|Completed&urgent=1&from=YYYY-MM-DD&to=YYYY-MM-DD&center=
  const isoParam = (k: string) => {
    const v = searchParams.get(k) || '';
    return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
  };
  const linkStatus = ['OPEN', 'Completed'].includes(searchParams.get('status') || '') ? (searchParams.get('status') as string) : '';
  const linkUrgent = searchParams.get('urgent') === '1';
  const linkFrom = isoParam('from');
  const linkTo = isoParam('to');
  const linkCenterId = (searchParams.get('center') || searchParams.get('centerId') || '').trim();
  const linkFilter = {
    status: linkStatus || undefined,
    isUrgent: linkUrgent ? true : undefined,
    fromDate: linkFrom || undefined,
    toDate: linkTo || undefined,
    centerId: linkCenterId && linkCenterId !== 'ALL' ? linkCenterId : undefined,
  };
  const hasLinkFilter = Boolean(linkStatus || linkUrgent || linkFrom || linkTo || linkFilter.centerId);
  const linkFilterLabel = [
    linkUrgent ? 'Urgent' : '',
    linkStatus === 'OPEN' ? 'Pending' : linkStatus === 'Completed' ? 'Signed' : '',
    linkFrom || linkTo
      ? [linkFrom, linkTo].filter(Boolean).map((d) => d.split('-').reverse().join('-')).filter((d, i, a) => a.indexOf(d) === i).join(' \u2192 ')
      : '',
  ].filter(Boolean).join(' \u00b7 ');
  const [reports, setReports] = useState<XRayReport[]>([]);
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(100);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [stats, setStats] = useState<{ total: number; completed: number; pending: number; urgent: number } | null>(null);
  const [selectAllAcrossPages, setSelectAllAcrossPages] = useState<boolean>(false);
  const [centers, setCenters] = useState<RadiologyCenter[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [session, setSession] = useState<UserAccount | null>(null);

  useEffect(() => {
    setSession(RadiologyStore.getSession());
  }, []);

  const [filterName, setFilterName] = useState('');
  const [filterGender, setFilterGender] = useState('ALL');
  const [filterCenterId, setFilterCenterId] = useState('ALL');
  const [filterPatientNo, setFilterPatientNo] = useState('');
  const [filterBodyPart, setFilterBodyPart] = useState('ALL');
  const [filterDoctorId, setFilterDoctorId] = useState('ALL');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  // Debounce search input (300 ms) so one request is sent per change
  useEffect(() => {
    const raw = (filterName || filterPatientNo || '').trim();
    const timer = setTimeout(() => {
      setDebouncedSearch(raw);
    }, 300);
    return () => clearTimeout(timer);
  }, [filterName, filterPatientNo]);

  const { widths, minimums, resizeColumn, startResizing, tableWidth } = useResizableColumns({
    idx: 64,
    center: 150,
    patientId: 96,
    patient: 170,
    genderAge: 72,
    bodyParts: 130,
    studyDate: 90,
    actions: 180,
  });

  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [selectedReport, setSelectedReport] = useState<XRayReport | null>(null);
  const [previewWithHeader, setPreviewWithHeader] = useState(true);
  const [previewBodyPart, setPreviewBodyPart] = useState<string | undefined>(undefined);
  const [previewLetterheadId, setPreviewLetterheadId] = useState<string | undefined>(undefined);
  const [isNewReportModalOpen, setIsNewReportModalOpen] = useState(false);
  const [isReviewSignModalOpen, setIsReviewSignModalOpen] = useState(false);
  // Row actions: Edit (patient details) and Chat (case activity thread)
  const [editTarget, setEditTarget] = useState<XRayReport | null>(null);
  const [chatTarget, setChatTarget] = useState<XRayReport | null>(null);
  const [imagesTarget, setImagesTarget] = useState<XRayReport | null>(null);
  // Row selection (Print Label) and expanded rows (studies + thumbnails)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const toggleIn = (setter: React.Dispatch<React.SetStateAction<Set<string>>>, id: string) =>
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const router = useRouter();

  const openWorkspace = (report: XRayReport) => {
    router.push(`/dashboard/workspace/${report.id}`);
  };

  const [createTemplateOpen, setCreateTemplateOpen] = useState(false);

  const handleOpenCreateTemplate = () => {
    if (!canWriteTemplates(session)) return;
    setCreateTemplateOpen(true);
  };

  const requestIdRef = useRef(0);
  const isFilterMount = useRef(true);

  const loadReportsData = useCallback(async (targetPage = page, targetPageSize = pageSize) => {
    const currentRequestId = ++requestIdRef.current;
    try {
      const searchTerm = debouncedSearch || undefined;
      const [repRes, statsData] = await Promise.all([
        ApiClient.getReports({
          page: targetPage,
          pageSize: targetPageSize,
          search: searchTerm,
          gender: filterGender !== 'ALL' ? filterGender : undefined,
          doctorId: filterDoctorId !== 'ALL' ? filterDoctorId : undefined,
          bodyPart: filterBodyPart !== 'ALL' ? filterBodyPart : undefined,
          ...linkFilter,
          centerId: filterCenterId !== 'ALL' ? filterCenterId : linkFilter.centerId,
        }),
        ApiClient.getReportsStats({
          search: searchTerm,
          gender: filterGender !== 'ALL' ? filterGender : undefined,
          doctorId: filterDoctorId !== 'ALL' ? filterDoctorId : undefined,
          bodyPart: filterBodyPart !== 'ALL' ? filterBodyPart : undefined,
          ...linkFilter,
          centerId: filterCenterId !== 'ALL' ? filterCenterId : linkFilter.centerId,
        }),
      ]);
      // Discard stale responses if a newer request was dispatched
      if (requestIdRef.current !== currentRequestId) return;

      if (repRes && repRes.items) {
        setReports(repRes.items);
        setTotalCount(repRes.total ?? repRes.items.length);
        setTotalPages(repRes.totalPages ?? (Math.ceil((repRes.total ?? repRes.items.length) / targetPageSize) || 1));
      } else if (Array.isArray(repRes)) {
        setReports(repRes);
        setTotalCount(repRes.length);
        setTotalPages(Math.ceil(repRes.length / targetPageSize) || 1);
      }
      setStats(statsData);
    } catch (err: any) {
      if (requestIdRef.current !== currentRequestId) return;
      const msg = err?.message || err?.detail || 'Failed to load reports from server.';
      toast.error(msg);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, pageSize, debouncedSearch, filterGender, filterCenterId, filterDoctorId, filterBodyPart, linkStatus, linkUrgent, linkFrom, linkTo, linkCenterId]);

  const loadStoreData = async () => {
    try {
      const [centerData, docData] = await Promise.all([
        ApiClient.getCenters(),
        ApiClient.getDoctors(),
      ]);
      if (centerData.length > 0) RadiologyStore.setCenters(centerData);
      setCenters(centerData.length > 0 ? centerData : RadiologyStore.getCenters());
      setDoctors(docData.length > 0 ? docData : RadiologyStore.getDoctors());
    } catch {
      setCenters(RadiologyStore.getCenters());
      setDoctors(RadiologyStore.getDoctors());
    }
    setSession(RadiologyStore.getSession());
  };

  // Keep a stable ref so socket / event listeners do not reconnect on every filter change.
  const loadReportsDataRef = useRef(loadReportsData);
  loadReportsDataRef.current = loadReportsData;

  // Fetch when page, pageSize, or filters change (loadReportsData identity tracks those)
  useEffect(() => {
    loadReportsData(page, pageSize);
  }, [page, pageSize, loadReportsData]);

  // When filters change, reset to page 1. Do NOT depend on loadReportsData here —
  // that callback is recreated when `page` changes, which would snap pagination
  // back to page 1 and make Next/Last appear broken.
  useEffect(() => {
    if (isFilterMount.current) {
      isFilterMount.current = false;
      return;
    }
    setPage(1);
  }, [debouncedSearch, filterGender, filterCenterId, filterDoctorId, filterBodyPart, linkStatus, linkUrgent, linkFrom, linkTo, linkCenterId]);

  // Mount once: centers/doctors + live socket. Session changes only refresh local session
  // (do NOT re-fetch centers/doctors — that paired with postpaidDue session writes caused an API storm).
  useEffect(() => {
    loadStoreData();

    const handleReportsChanged = () => loadReportsDataRef.current();
    const handleSessionChanged = () => setSession(RadiologyStore.getSession());

    window.addEventListener('radionline_reports_changed', handleReportsChanged);
    window.addEventListener('radionline_session_changed', handleSessionChanged);

    let ws: WebSocket | null = null;
    try {
      const token = getAccessToken();
      const baseUrl = WS_BASE_URL;
      const wsUrl = token ? `${baseUrl}?token=${encodeURIComponent(token)}` : baseUrl;
      ws = new WebSocket(wsUrl);
      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'CASE_DELETED' || data.type === 'CASE_UPDATED' || data.type === 'NEW_REPORT' || data.type === 'REPORT_CLAIMED' || data.type === 'REPORT_REJECTED') {
            loadReportsDataRef.current();
          }
        } catch (e) {
          console.error('WS message parse error:', e);
        }
      };
    } catch (err) {
      console.warn('WebSocket connection error:', err);
    }

    return () => {
      window.removeEventListener('radionline_reports_changed', handleReportsChanged);
      window.removeEventListener('radionline_session_changed', handleSessionChanged);
      if (ws) ws.close();
    };
  }, []);

  useEffect(() => {
    if (searchParam) {
      setFilterPatientNo(searchParam);
    }
    if (reportIdParam && reports.length > 0) {
      const matched = reports.find((r) => r.id === reportIdParam || r.patientNumber === reportIdParam);
      // Pending reports have nothing to preview yet
      if (matched && isReportReady(matched)) {
        setSelectedReport(matched);
        setIsPreviewOpen(true);
      }
    }
  }, [searchParam, reportIdParam, reports]);

  // Server-side filtered and sorted reports
  const filteredReports = reports;

  const handleResetFilters = () => {
    setFilterName('');
    setFilterGender('ALL');
    setFilterCenterId('ALL');
    setFilterPatientNo('');
    setFilterBodyPart('ALL');
    setFilterDoctorId('ALL');
    setPage(1);
    setSelectAllAcrossPages(false);
    setSelectedIds(new Set());
  };

  const handleSelectReportOption = (report: XRayReport, withHeader: boolean, bodyPart?: string, letterheadId?: string) => {
    if (!canViewCenterReports(session)) {
      const reason = session?.postpaidDue?.frozenReason?.trim();
      toast.error(reason ? `Centre frozen: ${reason}` : 'Centre is frozen — viewing reports is disabled.');
      return;
    }
    if (!isReportReady(report, bodyPart)) {
      toast.info('This report is still pending.');
      return;
    }
    setSelectedReport(report);
    setPreviewWithHeader(withHeader);
    setPreviewBodyPart(bodyPart);
    setPreviewLetterheadId(letterheadId);
    setIsPreviewOpen(true);
  };

  const handleOpenReviewSign = (report: XRayReport) => {
    setSelectedReport(report);
    setIsReviewSignModalOpen(true);
  };

  // Upload Image: Super Admin / centre save at once; a Manager's upload waits for Super Admin approval.
  // Errors are thrown back to the dialog so nothing is shown as saved when it was not.
  const handleCreateReport = async (newRep: NewCasePayload) => {
    const saved = await ApiClient.saveReport(newRep);
    if (isPendingApproval(saved)) {
      toast.info(saved.message || 'Sent to the Super Admin for approval.');
      return;
    }
    RadiologyStore.saveReport(saved);
    loadStoreData();
    toast.success(
      saved?.patientNumber ? `Case uploaded: ${newRep.fullName} · Patient ID ${saved.patientNumber}` : `Case uploaded: ${newRep.fullName}`,
    );
  };

  const handleCaseEdited = (result: { pending: boolean; message: string; report?: XRayReport }) => {
    if (result.pending) toast.info(result.message);
    else toast.success(result.message);
    if (result.report) RadiologyStore.saveReport(result.report);
    loadStoreData();
  };

  const handleClaimReport = async (report: XRayReport) => {
    const currentDocId = session?.doctorId || 'doc-1';
    const currentDocName = session?.name || 'DR. RADIOLOGIST';
    try {
      const updated = await ApiClient.claimReport(report.id, currentDocId, currentDocName);
      RadiologyStore.saveReport(updated);
      // Go straight into the PACS viewer; it opens on the first unreported study
      openWorkspace(updated?.id ? updated : report);
    } catch (err: any) {
      // Stay on the list and say what happened
      loadStoreData();
      if (String(err?.message || '').includes('API error 409')) {
        alert('This case was already accepted by another doctor.');
      } else {
        alert(apiErrorMessage(err, 'Could not accept this case. Please try again.'));
      }
    }
  };

  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  // Only Super Admin and Manager can delete; a Manager's delete becomes a request for Super Admin approval.
  const handleDeleteReport = (id: string) => {
    if (!canDeleteRecords(session)) return;
    setDeleteTargetId(id);
  };

  const confirmDeleteReport = async () => {
    if (!deleteTargetId) return;
    const id = deleteTargetId;
    setDeleteTargetId(null);
    try {
      const res = await ApiClient.deleteReport(id);
      if (isPendingApproval(res)) {
        toast.info(res.message || 'Delete request sent to the Super Admin for approval.');
        return;
      }
      RadiologyStore.deleteReport(id);
      toast.success('Patient record deleted.');
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Could not delete this record'));
    }
    loadStoreData();
  };

  const showCenter = showCenterColumn(session);
  const isDoctor = session?.role === 'DOCTOR';
  const canPacs = canOpenPacsWorkspace(session);
  const canViewImages = canViewCaseImages(session);



  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  // Summary (merged from the old Overview page; totals and completed come from /api/reports/stats)
  const totals = useMemo(() => {
    if (stats) {
      return { total: stats.total, completed: stats.completed, pending: stats.pending };
    }
    const completed = filteredReports.filter((r) => r.status === 'Completed').length;
    return { total: totalCount || filteredReports.length, completed, pending: (totalCount || filteredReports.length) - completed };
  }, [stats, filteredReports, totalCount]);

  const selectedReports = filteredReports.filter((r) => selectedIds.has(r.id));
  const allCurrentPageSelected = filteredReports.length > 0 && filteredReports.every((r) => selectedIds.has(r.id));
  const allSelected = selectAllAcrossPages || allCurrentPageSelected;

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
      setSelectAllAcrossPages(false);
    } else {
      setSelectedIds(new Set(filteredReports.map((r) => r.id)));
    }
  };

  const handlePrintLabels = async () => {
    if (selectAllAcrossPages) {
      toast.info('Fetching all filtered records for print...');
      try {
        const searchTerm = debouncedSearch || undefined;
        const allItems = await ApiClient.exportReports({
          search: searchTerm,
          gender: filterGender !== 'ALL' ? filterGender : undefined,
          doctorId: filterDoctorId !== 'ALL' ? filterDoctorId : undefined,
          bodyPart: filterBodyPart !== 'ALL' ? filterBodyPart : undefined,
          ...linkFilter,
          centerId: filterCenterId !== 'ALL' ? filterCenterId : linkFilter.centerId,
        });
        if (!allItems.length) {
          toast.error('No matching reports found to print.');
          return;
        }
        if (!printLabels(allItems)) toast.error('Could not open the print dialog.');
      } catch (err: any) {
        const msg = err?.message || err?.detail || 'Failed to export all records for printing.';
        toast.error(msg);
      }
      return;
    }

    if (!selectedReports.length) return;
    if (!printLabels(selectedReports)) toast.error('Could not open the print dialog.');
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-slate-50 text-slate-900">
      {/* Top Section Header Bar */}
      <div className="bg-white border-b border-slate-200 px-3 sm:px-4 py-2 sm:py-3 flex items-center justify-between gap-2 sm:gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="hidden sm:block p-1.5 bg-[#009ef7]/10 text-[#009ef7] border border-[#009ef7]/20 rounded-lg shrink-0">
            <FileText className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-x-2 gap-y-1 flex-wrap">
              <h1 className="w-full sm:w-auto max-sm:truncate text-[15px] leading-tight sm:leading-6 sm:text-base font-bold sm:font-extrabold text-slate-900 sm:font-mono tracking-tight sm:uppercase">
                Patient X-Ray Reports
              </h1>
              <span
                className="whitespace-nowrap px-2 py-0.5 bg-slate-100 text-slate-700 font-mono font-bold text-[10px] rounded border border-slate-200"
                data-testid="sum-total"
              >
                <span>
                  {totals.total}
                  <span className="sr-only sm:not-sr-only"> {totals.total === 1 ? 'REPORT' : 'REPORTS'}</span>
                </span>
              </span>
              <span
                className="inline-flex items-center gap-1 whitespace-nowrap px-2 py-0.5 bg-emerald-50 text-emerald-700 font-mono font-bold text-[10px] rounded border border-emerald-200"
                data-testid="sum-completed"
              >
                <CheckCircle2 className="w-3 h-3" />{' '}
                <span>
                  {totals.completed}
                  <span className="sr-only sm:not-sr-only"> COMPLETED</span>
                </span>
              </span>
              <span
                className="inline-flex items-center gap-1 whitespace-nowrap px-2 py-0.5 bg-amber-50 text-amber-700 font-mono font-bold text-[10px] rounded border border-amber-200"
                data-testid="sum-pending"
              >
                <Clock className="w-3 h-3" />{' '}
                <span>
                  {totals.pending}
                  <span className="sr-only sm:not-sr-only"> PENDING</span>
                </span>
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handlePrintLabels}
            disabled={!selectAllAcrossPages && !selectedReports.length}
            className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold font-mono rounded-lg border border-slate-300 disabled:opacity-50 disabled:cursor-not-allowed"
            title={selectAllAcrossPages ? `Print all ${totalCount} matching label(s)` : selectedReports.length ? `Print ${selectedReports.length} label(s)` : 'Tick rows to print labels'}
            data-testid="print-label-btn"
          >
            <Tag className="w-3.5 h-3.5 text-[#009ef7]" />
            <span className="hidden sm:inline">Print Label{selectAllAcrossPages ? ` (${totalCount})` : selectedReports.length ? ` (${selectedReports.length})` : ''}</span>
          </button>
          {canWriteTemplates(session) && (
            <button
              type="button"
              onClick={handleOpenCreateTemplate}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold font-mono rounded-lg transition-colors cursor-pointer border border-slate-200"
            >
              <BookmarkPlus className="w-3.5 h-3.5 text-purple-600" />
              <span className="hidden sm:inline">New Template</span>
            </button>
          )}

          {canUploadCase(session) && (
            <button
              type="button"
              onClick={() => setIsNewReportModalOpen(true)}
              className="flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 bg-[#009ef7] hover:bg-[#008be0] text-white text-xs font-bold uppercase tracking-wider rounded-lg transition-all shadow-2xs cursor-pointer font-mono shrink-0"
              data-testid="upload-image-btn"
            >
              <UploadCloud className="w-4 h-4" />
              <span className="sm:hidden">Upload</span>
              <span className="hidden sm:inline">Upload Image</span>
            </button>
          )}
        </div>
      </div>
      {session?.role === 'CENTER' && (session.centerId || session.centers?.[0]?.centerId) && (
        <div className="px-3 pt-2">
          <WalletCard variant="banner" centerId={session.centerId || session.centers?.[0]?.centerId} />
        </div>
      )}

      {hasLinkFilter && (
        <div className="bg-sky-50 border-b border-sky-100 px-3 sm:px-4 py-1.5 flex items-center gap-2 text-xs shrink-0" data-testid="link-filter-chip">
          <span className="text-slate-500">Filtered:</span>
          <span className="font-semibold text-slate-800">{[centers.find((c) => c.id === linkFilter.centerId)?.centerName || (linkFilter.centerId ? 'Centre' : ''), linkFilterLabel].filter(Boolean).join(' \u00b7 ')}</span>
          <button
            type="button"
            onClick={() => router.replace('/dashboard/all-reports')}
            className="ml-1 rounded-md border border-sky-200 bg-white px-2 py-0.5 font-semibold text-[#009ef7] hover:bg-sky-100"
          >
            Clear
          </button>
        </div>
      )}

      {/* Filter Toolbar Strip */}
      <div className="bg-white border-b border-slate-200 px-3 sm:px-4 py-2 sm:py-2.5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 shrink-0">
        
        {/* Mobile Filter Toggle Trigger */}
        <div className="flex items-center justify-between sm:hidden">
          <div className="relative flex-1 mr-2">
            <Search size={13} className="rn-icon-vcenter absolute left-2.5 top-2.5 text-slate-400 pointer-events-none" />
            <input
              type="text"
              placeholder="Search patient name or ID..."
              value={filterName || filterPatientNo}
              onChange={(e) => {
                setFilterName(e.target.value);
                setFilterPatientNo(e.target.value);
              }}
              className="rn-input-iconpad w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs focus:bg-white focus:border-[#009ef7] focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => setMobileFilterOpen(!mobileFilterOpen)}
            aria-label="Filters"
            aria-expanded={mobileFilterOpen}
            title="Filters"
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
              mobileFilterOpen
                ? 'border-[#009ef7] bg-[#009ef7]/10 text-[#009ef7]'
                : 'border-slate-300 bg-slate-100 text-slate-700'
            }`}
          >
            <Filter size={15} />
          </button>
        </div>

        {/* Filters Grid: Always visible on desktop (sm+), expandable on mobile */}
        <div className={`${mobileFilterOpen ? 'flex' : 'hidden sm:flex'} flex-wrap items-center gap-2 text-xs w-full sm:w-auto`}>
          <div className="relative hidden sm:flex items-center">
            <Search size={13} className="absolute left-2.5 text-slate-400 pointer-events-none" />
            <input
              type="text"
              placeholder="Name or Patient ID..."
              value={filterName}
              onChange={(e) => setFilterName(e.target.value)}
              className="rn-input-iconpad w-36 pl-8 pr-2.5 py-1 bg-slate-50 border border-slate-300 rounded-lg text-xs focus:bg-white focus:border-[#009ef7] focus:outline-none"
            />
          </div>

          <input
            type="text"
            placeholder="Patient ID..."
            value={filterPatientNo}
            onChange={(e) => setFilterPatientNo(e.target.value)}
            className="w-28 px-2.5 py-1 bg-slate-50 border border-slate-300 rounded-lg text-xs focus:bg-white focus:border-[#009ef7] focus:outline-none"
          />

          <select
            value={filterGender}
            onChange={(e) => setFilterGender(e.target.value)}
            className="bg-slate-50 border border-slate-300 text-slate-800 rounded-lg px-2 py-1 text-xs focus:bg-white focus:border-[#009ef7] focus:outline-none"
          >
            <option value="ALL">All Genders</option>
            <option value="Male">Male</option>
            <option value="Female">Female</option>
            <option value="Other">Other</option>
          </select>

          {showCenter && (
            <select
              value={filterCenterId}
              onChange={(e) => setFilterCenterId(e.target.value)}
              className="bg-slate-50 border border-slate-300 text-slate-800 rounded-lg px-2.5 py-1 text-xs focus:bg-white focus:border-[#009ef7] focus:outline-none max-w-[170px] truncate"
              data-testid="center-filter"
            >
              <option value="ALL">All Diagnostic Centers</option>
              {centers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.centerName}
                </option>
              ))}
            </select>
          )}

          <select
            value={filterBodyPart}
            onChange={(e) => setFilterBodyPart(e.target.value)}
            className="bg-slate-50 border border-slate-300 text-slate-800 rounded-lg px-2 py-1 text-xs focus:bg-white focus:border-[#009ef7] focus:outline-none max-w-[140px] truncate"
          >
            <option value="ALL">All Body Parts</option>
            <option value="CHEST">Chest PA/AP</option>
            <option value="KNEE">Knee Joint</option>
            <option value="LUMBAR">Lumbar Spine</option>
            <option value="SKULL">Skull AP/LAT</option>
            <option value="PELVIS">Pelvis with Both Hips</option>
          </select>

          {!isDoctor && (
          <select
            value={filterDoctorId}
            onChange={(e) => setFilterDoctorId(e.target.value)}
            className="bg-slate-50 border border-slate-300 text-slate-800 rounded-lg px-2 py-1 text-xs focus:bg-white focus:border-[#009ef7] focus:outline-none max-w-[140px] truncate"
          >
            <option value="ALL">All Radiologists</option>
            {doctors.map((d) => (
              <option key={d.id} value={d.id}>
                {d.fullName}
              </option>
            ))}
          </select>
          )}

          <button
            type="button"
            onClick={handleResetFilters}
            className="px-2.5 py-1 text-slate-600 hover:text-slate-900 font-mono text-xs font-bold inline-flex items-center gap-1 border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors"
          >
            <RefreshCw size={12} />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Select All Across Pages Banner */}
      {allCurrentPageSelected && totalCount > filteredReports.length && (
        <div className="bg-sky-50 border-b border-sky-200 px-4 py-2 text-xs text-sky-900 flex items-center justify-between shrink-0" data-testid="select-all-banner">
          <span>
            {selectAllAcrossPages
              ? `All ${totalCount} records across all pages are selected.`
              : `All ${filteredReports.length} records on this page are selected.`}
          </span>
          {!selectAllAcrossPages ? (
            <button
              type="button"
              onClick={() => setSelectAllAcrossPages(true)}
              className="font-bold underline text-sky-700 hover:text-sky-900 cursor-pointer ml-2"
              data-testid="select-all-pages-btn"
            >
              Select all {totalCount} matching records
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSelectAllAcrossPages(false);
                setSelectedIds(new Set());
              }}
              className="font-bold underline text-sky-700 hover:text-sky-900 cursor-pointer ml-2"
              data-testid="clear-selection-btn"
            >
              Clear selection
            </button>
          )}
        </div>
      )}

      {/* Main Container: Mobile Card Layout + Desktop Table Layout */}
      <div className="flex-1 overflow-y-auto bg-slate-50 flex flex-col min-h-0">
        
        {/* Phones: compact report cards (< md) */}
        <div className="md:hidden flex flex-col gap-1.5 p-2" data-testid="all-reports-cards">
          {filteredReports.length === 0 ? (
            <div className="rt-card-empty">No matching radiology reports found.</div>
          ) : (
            filteredReports.map((report) => (
              <ReportMobileCard
                key={report.id}
                report={report}
                showCenter={showCenter}
                isDoctor={isDoctor}
                canPacs={canPacs}
                canViewImages={canViewImages}
                canEdit={canEditCase(session, report)}
                canDelete={canDeleteRecords(session)}
                viewDisabled={!canViewCenterReports(session)}
                pendingAge={<PendingAge createdAt={report.createdAt} />}
                onSelectOption={handleSelectReportOption}
                onOpenViewer={openWorkspace}
                onViewImages={setImagesTarget}
                onChat={setChatTarget}
                onEdit={setEditTarget}
                onDelete={handleDeleteReport}
              />
            ))
          )}
        </div>

        {/* Tablet + desktop: full table with horizontal scrolling and visible resize handles */}
        <div className={`${RT_TABLE_ONLY} ${RT_CONTAINER} data-table-container flex-1 h-full overflow-y-auto bg-white`}>
          <table className="data-table" style={{ width: tableWidth - (showCenter ? 0 : widths.center), minWidth: '100%' }}>
            <thead>
              <tr>
                <th data-column-key="idx" title="Select" style={{ width: widths.idx, position: 'relative' }}>
                  <span className="inline-block w-5 -ml-1 mr-1 align-middle" aria-hidden="true" />
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleSelectAll}
                    aria-label="Select all rows"
                    className="w-3.5 h-3.5 accent-[#009ef7] align-middle"
                    data-testid="select-all"
                  />
                  <ColumnResizeHandle columnKey="idx" label="Idx" width={widths.idx} minimum={minimums.idx} onResizeStart={startResizing} onResize={resizeColumn} />
                </th>
                {showCenter && (
                  <th data-column-key="center" title="Diagnostic Center" className={RT_TABLET_HIDE} style={{ width: widths.center, position: 'relative' }}>
                    <span>Diagnostic Center</span>
                    <ColumnResizeHandle columnKey="center" label="Center" width={widths.center} minimum={minimums.center} onResizeStart={startResizing} onResize={resizeColumn} />
                  </th>
                )}
                <th data-column-key="patient" title="Patient Information" style={{ width: widths.patient, position: 'relative' }}>
                  <span>Patient Information</span>
                  <ColumnResizeHandle columnKey="patient" label="Patient" width={widths.patient} minimum={minimums.patient} onResizeStart={startResizing} onResize={resizeColumn} />
                </th>
                <th data-column-key="patientId" title="Patient ID" style={{ width: widths.patientId, position: 'relative' }}>
                  <span>Patient ID</span>
                  <ColumnResizeHandle columnKey="patientId" label="Patient Id" width={widths.patientId} minimum={minimums.patientId} onResizeStart={startResizing} onResize={resizeColumn} />
                </th>
                <th data-column-key="genderAge" title="Gender / Age" className={RT_TABLET_HIDE} style={{ width: widths.genderAge, position: 'relative' }}>
                  <span>Sex / Age</span>
                  <ColumnResizeHandle columnKey="genderAge" label="Gender Age" width={widths.genderAge} minimum={minimums.genderAge} onResizeStart={startResizing} onResize={resizeColumn} />
                </th>
                <th data-column-key="bodyParts" title="Body Parts" style={{ width: widths.bodyParts, position: 'relative' }}>
                  <span>Body Parts</span>
                  <ColumnResizeHandle columnKey="bodyParts" label="Body Parts" width={widths.bodyParts} minimum={minimums.bodyParts} onResizeStart={startResizing} onResize={resizeColumn} />
                </th>
                <th data-column-key="studyDate" title="Study Date" className={RT_TABLET_HIDE} style={{ width: widths.studyDate, position: 'relative' }}>
                  <span>Study Date</span>
                  <ColumnResizeHandle columnKey="studyDate" label="Study Date" width={widths.studyDate} minimum={minimums.studyDate} onResizeStart={startResizing} onResize={resizeColumn} />
                </th>
                <th data-column-key="actions" title="Actions" style={{ width: widths.actions, minWidth: 180, textAlign: 'right', position: 'sticky', right: 0 }} className="bg-slate-50 shadow-2xs z-10">
                  <span>Actions</span>
                  <ColumnResizeHandle columnKey="actions" label="Actions" width={widths.actions} minimum={minimums.actions} onResizeStart={startResizing} onResize={resizeColumn} />
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredReports.length === 0 ? (
                <tr>
                  <td colSpan={showCenter ? 8 : 7} className="text-center p-8 text-slate-500 italic font-sans">
                    No matching radiology reports found.
                  </td>
                </tr>
              ) : (
                filteredReports.map((report, idx) => (
                  <React.Fragment key={report.id}>
                  <tr className={`hover:bg-slate-50/80 transition-colors ${report.isUrgent ? 'bg-rose-50/20' : ''} ${selectedIds.has(report.id) ? 'bg-sky-50/60' : ''}`}>
                    <td title={String(idx + 1)} className="p-2">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => toggleIn(setExpandedIds, report.id)}
                          aria-expanded={expandedIds.has(report.id)}
                          aria-label={expandedIds.has(report.id) ? 'Hide studies' : 'Show studies'}
                          title={expandedIds.has(report.id) ? 'Hide studies' : 'Show studies and images'}
                          className="w-5 h-5 -ml-1 rounded flex items-center justify-center text-slate-500 hover:text-[#009ef7] hover:bg-slate-100"
                          data-testid="row-expand"
                        >
                          <ChevronRight className={`w-4 h-4 transition-transform ${expandedIds.has(report.id) ? 'rotate-90 text-[#009ef7]' : ''}`} />
                        </button>
                        <input
                          type="checkbox"
                          checked={selectedIds.has(report.id)}
                          onChange={() => toggleIn(setSelectedIds, report.id)}
                          aria-label={`Select ${report.fullName}`}
                          className="w-3.5 h-3.5 accent-[#009ef7]"
                          data-testid="row-select"
                        />
                        <span className={`font-mono text-slate-400 font-bold text-[10px] ${RT_TABLET_HIDE}`}>{idx + 1}</span>
                      </div>
                    </td>
                    {showCenter && (
                      <td title={report.radiologyCenterName} className={`p-2 font-bold text-slate-900 leading-snug whitespace-normal break-words ${RT_TABLET_HIDE}`}>
                        {report.radiologyCenterName}
                      </td>
                    )}
                    <td title={formatPatientDisplayId(report.patientNumber) ? `${report.fullName} (${report.patientNumber})` : report.fullName} className="p-2">
                      <div className="font-bold text-slate-900 text-xs flex items-center gap-1.5 flex-wrap whitespace-normal">
                        <span className={report.isUrgent ? "text-red-500 font-bold" : undefined}>{report.fullName}</span>
                        {report.isUrgent && <UrgentBadge />}
                        {report.isPortable && <PortableBadge />}
                        {report.pendingEdit && (
                          <span className="px-1.5 py-0.5 rounded border border-amber-300 bg-amber-50 text-amber-700 text-[9px] font-bold uppercase" title="Edit waiting for Super Admin approval" data-testid="edit-in-review">
                            Edit In Review
                          </span>
                        )}
                        {report.isPartial ? <span className="ml-1 text-[10px] text-amber-600 font-semibold">{report.signedStudyCount}/{report.studyCount || report.bodyParts?.length} reported</span> : null}
                      </div>
                      <div className={`${RT_TABLET_ONLY} mt-0.5 text-[11px] text-slate-600`}>
                        {showCenter ? <>{report.radiologyCenterName} {'\u00b7'} </> : null}{report.gender?.trim().toUpperCase().startsWith('F') ? 'F' : report.gender?.trim().toUpperCase().startsWith('O') ? 'O' : 'M'}/{formatAgeShort(report)} {'\u00b7'} <span className="font-mono whitespace-nowrap">{formatDateDDMMYYYY(report.studyDate)}</span>
                      </div>
                    </td>
                    <td title={session?.role === 'SUPER_ADMIN' ? report.patientNumber : report.centerPatientId || ''} className="p-2 font-mono text-[11px] font-bold text-slate-700" data-testid="cell-patient-id">
                      {session?.role === 'SUPER_ADMIN'
                        ? (formatPatientDisplayId(report.patientNumber) ? report.patientNumber : '-')
                        : (report.centerPatientId || '-')}
                      {session?.role === 'SUPER_ADMIN' && report.centerPatientId ? <div className="text-[10px] font-medium text-slate-500" title="Centre Patient ID">C: {report.centerPatientId}</div> : null}
                    </td>
                    <td title={`${report.gender} / ${formatAgeShort(report)}`} className={`p-2 text-slate-800 font-medium ${RT_TABLET_HIDE}`}>
                      {report.gender?.trim().toUpperCase().startsWith('F') ? 'F' : report.gender?.trim().toUpperCase().startsWith('O') ? 'O' : 'M'} / {formatAgeShort(report)}
                    </td>
                    <td title={report.bodyParts.join(', ')} className="p-2">
                      <div className="flex flex-wrap gap-1">
                        {report.bodyParts.map((bp, i) => (
                          <span key={i} className="font-mono text-[10px] bg-slate-100 text-slate-700 font-bold px-1.5 py-0.5 rounded border border-slate-200">
                            {bp}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td title={formatDateDDMMYYYY(report.studyDate)} className={`p-2 font-mono text-slate-500 text-[11px] ${RT_TABLET_HIDE}`}>
                      {formatDateDDMMYYYY(report.studyDate)}
                      {report.studies?.[0]?.studyTime ? <div className="text-[10px] text-slate-400">{report.studies[0].studyTime}</div> : null}
                    </td>
                    <td style={{ width: widths.actions, minWidth: 180 }} className="p-2 text-right sticky right-0 bg-white shadow-2xs z-10">
                      <div className={`flex flex-wrap items-center gap-1.5 justify-end ${RT_ACTIONS}`}>
                        <ReportOptionsPopover
                          report={report}
                          onSelectOption={handleSelectReportOption}
                          disabled={!canViewCenterReports(session)}
                          disabledTitle={
                            session?.postpaidDue?.frozenReason
                              ? `Centre frozen: ${session.postpaidDue.frozenReason}`
                              : 'Centre is frozen — viewing reports is disabled'
                          }
                        />

                        {canViewImages && (
                          <button
                            type="button"
                            onClick={() => setImagesTarget(report)}
                            disabled={!canViewCenterReports(session)}
                            className="inline-flex items-center justify-center p-2 rounded-lg border border-[#009ef7]/40 bg-white text-[#009ef7] hover:bg-[#009ef7] hover:text-white transition-all shrink-0 cursor-pointer shadow-2xs disabled:opacity-40 disabled:cursor-not-allowed"
                            title="View uploaded images"
                            aria-label="View images"
                            data-testid="row-images"
                          >
                            <ImageIcon className="w-4 h-4" />
                          </button>
                        )}

                        {canPacs && (
                          <button
                            type="button"
                            onClick={() => openWorkspace(report)}
                            className="inline-flex items-center justify-center p-2 rounded-lg border border-[#009ef7]/40 bg-white text-[#009ef7] hover:bg-[#009ef7] hover:text-white transition-all shrink-0 cursor-pointer shadow-2xs"
                            title="Open PACS DICOM Viewer"
                            aria-label="PACS Viewer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                        )}

                        <RowChatButton compact onClick={() => setChatTarget(report)} />
                        {canEditCase(session, report) && <RowEditButton compact onClick={() => setEditTarget(report)} />}

                        {canDeleteRecords(session) && (
                          <button
                            type="button"
                            onClick={() => handleDeleteReport(report.id)}
                            className="p-1.5 text-rose-600 hover:bg-rose-100 bg-rose-50 border border-rose-200/80 rounded-lg transition-colors flex items-center justify-center shrink-0"
                            title="Delete Report"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  {expandedIds.has(report.id) && (
                    <tr>
                      <td colSpan={showCenter ? 8 : 7} className="p-0">
                        <StudyThumbsRow report={report} />
                      </td>
                    </tr>
                  )}
                  </React.Fragment>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div
          className="bg-white border-t border-slate-200 px-4 py-2.5 flex flex-col sm:flex-row items-center justify-between gap-2 shrink-0 text-xs text-slate-600 font-sans"
          data-testid="pagination-controls"
        >
          <div className="flex items-center gap-2">
            <span>
              Showing {totalCount === 0 ? 0 : (page - 1) * pageSize + 1} to{' '}
              {Math.min(page * pageSize, totalCount)} of {totalCount} entries
            </span>
            <span className="text-slate-300">|</span>
            <label className="flex items-center gap-1.5">
              <span>Per page:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  const newSize = Number(e.target.value);
                  setPageSize(newSize);
                  setPage(1);
                }}
                className="bg-slate-50 border border-slate-300 rounded px-2 py-0.5 text-xs text-slate-800 focus:outline-none focus:border-[#009ef7]"
                data-testid="page-size-select"
              >
                <option value="10">10</option>
                <option value="20">20</option>
                <option value="50">50</option>
                <option value="100">100</option>
                <option value="200">200</option>
              </select>
            </label>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage(1)}
              className="px-2 py-1 rounded border border-slate-300 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-medium"
              title="First Page"
              data-testid="first-page"
            >
              « First
            </button>
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-medium"
              title="Previous Page"
              data-testid="prev-page"
            >
              ‹ Prev
            </button>
            <span className="px-2 font-mono font-bold text-slate-800">
              Page {page} of {Math.max(1, totalPages)}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-medium"
              title="Next Page"
              data-testid="next-page"
            >
              Next ›
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage(totalPages)}
              className="px-2 py-1 rounded border border-slate-300 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-medium"
              title="Last Page"
              data-testid="last-page"
            >
              Last »
            </button>
          </div>
        </div>

      </div>

      {/* Modals */}
      {selectedReport && (
        <ReportPreviewModal
          isOpen={isPreviewOpen}
          onClose={() => setIsPreviewOpen(false)}
          report={selectedReport}
          withHeader={previewWithHeader}
          selectedBodyPart={previewBodyPart}
          selectedLetterheadId={previewLetterheadId}
        />
      )}

      <NewXRayReportModal
        isOpen={isNewReportModalOpen}
        onClose={() => setIsNewReportModalOpen(false)}
        onSave={handleCreateReport}
      />

      {/* Row Edit: same dialog in edit mode (patient details + extra images) */}
      <NewXRayReportModal
        isOpen={!!editTarget}
        initialReport={editTarget}
        onClose={() => setEditTarget(null)}
        onSave={() => undefined}
        onUpdated={handleCaseEdited}
      />

      {imagesTarget && (
        <CaseImagesModal report={imagesTarget} onClose={() => setImagesTarget(null)} />
      )}

      {/* Row Chat: the case's activity thread */}
      {chatTarget && (
        <CaseActivityPanel withBackdrop report={chatTarget} open={!!chatTarget} onClose={() => setChatTarget(null)} onClaimUpdated={() => loadStoreData()} />
      )}

      {selectedReport && (
        <ReviewSignReportModal
          isOpen={isReviewSignModalOpen}
          onClose={() => setIsReviewSignModalOpen(false)}
          report={selectedReport}
          onSignComplete={() => loadStoreData()}
        />
      )}
{/* Save Template Modal */}
      {/* Doctor Report Format Template Modal */}
      {canWriteTemplates(session) && (
        <ReportTemplateModal
          isOpen={createTemplateOpen}
          onClose={() => setCreateTemplateOpen(false)}
          onSaved={() => loadStoreData()}
        />
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmDialog
        open={!!deleteTargetId}
        title="Delete Patient Record"
        message={
          session?.role === 'MANAGER'
            ? 'This sends a delete request to the Super Admin. The record is deleted only after approval.'
            : 'Are you sure you want to delete this patient record, its studies, reports and chat? This action cannot be undone.'
        }
        confirmLabel={session?.role === 'MANAGER' ? 'Send Request' : 'Delete Record'}
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={confirmDeleteReport}
        onCancel={() => setDeleteTargetId(null)}
      />
    </div>
  );
}

export default function AllPatientReportsPage() {
  return (
    <Suspense fallback={<div style={{ padding: 16, textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>Loading Patient Reports...</div>}>
      <AllPatientReportsContent />
    </Suspense>
  );
}
