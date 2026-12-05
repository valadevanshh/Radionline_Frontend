'use client';

import { formatAgeShort } from '@/lib/age-format';
import React, { useState, useEffect, useRef } from 'react';
import { isReportReady } from '@/lib/report-status';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  FileText,
  Users,
  Building,
  ArrowRight,
  CheckCircle2,
  Clock,
  BookmarkPlus,
  Eye,
  Activity,
  AlertTriangle,
  FileEdit,
  Plus,
  FolderOpen,
  Wallet,
  UploadCloud,
} from 'lucide-react';
import { RadiologyStore, XRayReport, formatDateDDMMYYYY, UserAccount } from '@/lib/radiology-store';
import { ApiClient, DashboardData, getAccessToken, WS_BASE_URL, isPendingApproval } from '@/lib/api-client';
import DashboardOverview, { DashboardRangeSelect } from '@/components/DashboardOverview';
import { DEFAULT_RANGE, DashboardRange, istToday, presetRange, rangeFromQuery, rangeToQuery } from '@/lib/dashboard-range';
import { canEditCase, canUploadCase, canViewCenterReports, showCenterColumn } from '@/lib/access';
import CaseActivityPanel from '@/components/CaseActivityPanel';
import { RowChatButton, RowEditButton } from '@/components/CaseRowButtons';
import { toast } from '@/components/ui/Toast';
import NewXRayReportModal, { NewCasePayload } from '@/components/NewXRayReportModal';
import { formatPatientDisplayId } from '@/lib/uuid';
import { useResizableColumns } from '@/lib/use-resizable-columns';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { PriorityBadge } from '@/components/ui/PriorityBadge';
import { UrgentBadge, PortableBadge } from '@/components/ui/CaseFlags';
import { RowCard, RowCardList, RT_ACTIONS, RT_CONTAINER, RT_TABLET_HIDE, RT_TABLET_ONLY } from '@/components/ui/ResponsiveTable';
import ReportOptionsPopover from '@/components/ReportOptionsPopover';
import ReportPreviewModal from '@/components/ReportPreviewModal';

export default function DashboardOverviewPage() {
  // Dashboard-wide date range (kept in the URL: ?range=7d or ?from=YYYY-MM-DD&to=YYYY-MM-DD, IST days)
  const [range, setRange] = useState<DashboardRange | null>(null);
  const rangeRef = useRef<DashboardRange>(presetRange(DEFAULT_RANGE));
  const [dash, setDash] = useState<DashboardData | null>(null);
  const [dashLoading, setDashLoading] = useState(false);
  const [dashError, setDashError] = useState<string | null>(null);
  const [isNewReportModalOpen, setIsNewReportModalOpen] = useState<boolean>(false);
  const [session, setSession] = useState<UserAccount | null>(null);
  const [editTarget, setEditTarget] = useState<XRayReport | null>(null);
  const [chatTarget, setChatTarget] = useState<XRayReport | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [selectedReport, setSelectedReport] = useState<XRayReport | null>(null);
  const [previewWithHeader, setPreviewWithHeader] = useState(true);
  const [previewBodyPart, setPreviewBodyPart] = useState<string | undefined>(undefined);
  const [previewLetterheadId, setPreviewLetterheadId] = useState<string | undefined>(undefined);
  const router = useRouter();

  const openWorkspace = (report: XRayReport) => {
    router.push(`/dashboard/workspace/${report.id}`);
  };

  const { widths, startResizing } = useResizableColumns({
    patient: 150,
    center: 150,
    bodyParts: 120,
    status: 80,
    studyDate: 90,
    actions: 300,
  });

  // Every card and chart comes from one server aggregate for the selected range, so the counts agree.
  const loadDashboardData = async (r: DashboardRange = rangeRef.current) => {
    setSession(RadiologyStore.getSession());
    setDashLoading(true);
    try {
      const data = await ApiClient.getDashboard(r.from, r.to);
      if (r !== rangeRef.current) return;
      setDash(data);
      setDashError(null);
    } catch (err: any) {
      if (r !== rangeRef.current) return;
      // Older API without /reports/dashboard: show the all-time totals, leave the charts empty.
      try {
        const s = await ApiClient.getReportsStats();
        setDash({
          range: { from: r.from, to: r.to, days: 0, bucket: 'day', today: istToday() },
          totals: {
            total: s?.total ?? 0, completed: s?.completed ?? 0, pending: s?.pending ?? 0, in_review: s?.in_review ?? 0,
            unclaimed: s?.unclaimed ?? 0, urgent_open: s?.urgent ?? 0, urgent: 0, portable: 0, today: s?.today ?? 0,
          },
          series: [], centres: [], centreCount: 0, bodyParts: [], doctorCount: s?.doctorCount ?? 0, revenue: null,
        });
        setDashError('Date-range data is unavailable on this server; showing all-time counts.');
      } catch {
        setDash(null);
        setDashError(err?.message || 'Failed to load dashboard data');
      }
    } finally {
      if (r === rangeRef.current) setDashLoading(false);
    }
  };

  const changeRange = (r: DashboardRange) => {
    setRange(r);
    const q = rangeToQuery(r);
    router.replace(q ? `/dashboard?${q}` : '/dashboard', { scroll: false });
  };

  // Read the range from the URL (and follow back/forward).
  useEffect(() => {
    const read = () => setRange(rangeFromQuery(new URLSearchParams(window.location.search)));
    read();
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, []);

  useEffect(() => {
    if (!range) return;
    rangeRef.current = range;
    loadDashboardData(range);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range?.from, range?.to, range?.key]);

  useEffect(() => {
    const handleReportsChanged = () => loadDashboardData();
    window.addEventListener('radionline_reports_changed', handleReportsChanged);
    // Live refresh when a case is added, edited or deleted elsewhere
    let ws: WebSocket | null = null;
    try {
      const token = getAccessToken();
      ws = new WebSocket(token ? `${WS_BASE_URL}?token=${encodeURIComponent(token)}` : WS_BASE_URL);
      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (['NEW_REPORT', 'CASE_DELETED', 'CASE_UPDATED', 'REPORT_CLAIMED', 'REPORT_SIGNED'].includes(data?.type)) {
            loadDashboardData();
          }
        } catch {
          /* ignore */
        }
      };
    } catch {
      /* ignore */
    }
    return () => {
      window.removeEventListener('radionline_reports_changed', handleReportsChanged);
      if (ws) ws.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Upload Image: errors go back to the dialog (it stays open); a Manager's upload waits for approval.
  const handleSaveNewReport = async (reportData: NewCasePayload) => {
    const saved = await ApiClient.saveReport(reportData);
    if (isPendingApproval(saved)) {
      toast.info(saved.message || 'Sent to the Super Admin for approval.');
    } else {
      RadiologyStore.saveReport(saved);
      toast.success(
        saved?.patientNumber ? `Case uploaded: ${reportData.fullName} · Patient ID ${saved.patientNumber}` : `Case uploaded: ${reportData.fullName}`,
      );
    }
    setIsNewReportModalOpen(false);
    loadDashboardData();
  };

  const handleCaseEdited = (result: { pending: boolean; message: string; report?: XRayReport }) => {
    if (result.pending) toast.info(result.message);
    else toast.success(result.message);
    loadDashboardData();
  };

  const showCenter = showCenterColumn(session);
  const canUpload = canUploadCase(session);
  const isDoctor = session?.role === 'DOCTOR';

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

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-slate-50 text-slate-900">
      {/* Sleek Minimal Top Action & Telemetry Strip */}
      <div className="bg-white border-b border-slate-200 px-3 sm:px-4 py-2.5 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5 shrink-0">
        <div className="flex flex-col md:flex-row md:items-center gap-2 w-full md:w-auto min-w-0">
        <div className="flex items-center justify-between md:justify-start gap-3 w-full md:w-auto">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-1.5 bg-[#009ef7]/10 text-[#009ef7] border border-[#009ef7]/20 rounded-lg shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <h1 className="text-xs sm:text-sm font-extrabold text-slate-900 font-mono uppercase tracking-tight truncate">
              {isDoctor || session?.role === 'CENTER' ? 'Analytics' : 'Dashboard'}
            </h1>
          </div>

          {/* Mobile Top Upload Image Button */}
          {canUpload && (
          <div className="flex md:hidden items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsNewReportModalOpen(true)}
              className="flex items-center gap-1 px-3 py-1.5 bg-transparent text-[#009ef7] border-[1.5px] border-[#009ef7] hover:bg-[#009ef7] hover:text-white text-[11px] font-bold uppercase tracking-wider rounded-lg transition-all font-mono"
              data-testid="upload-image-btn-mobile"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span>Upload Image</span>
            </button>
          </div>
          )}
        </div>

        {range && (
          <div className="w-full md:w-auto">
            <DashboardRangeSelect range={range} onChange={changeRange} />
          </div>
        )}
        </div>

        {/* Desktop Action Buttons */}
        <div className="hidden md:flex items-center gap-2 shrink-0">
          <Link
            href="/dashboard/all-reports"
            className="px-3 py-1.5 bg-transparent text-slate-700 border-[1.5px] border-slate-300 hover:bg-slate-100 hover:text-slate-900 text-xs font-bold font-mono rounded-lg transition-colors inline-flex items-center gap-1"
          >
            <span>All Reports</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>

          {canUpload && (
            <button
              type="button"
              onClick={() => setIsNewReportModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-transparent text-[#009ef7] border-[1.5px] border-[#009ef7] hover:bg-[#009ef7] hover:text-white text-xs font-bold uppercase tracking-wider rounded-lg transition-all cursor-pointer font-mono shrink-0"
              data-testid="upload-image-btn"
            >
              <UploadCloud className="w-4 h-4" />
              <span>Upload Image</span>
            </button>
          )}
        </div>

      </div>

      {range && (
        <DashboardOverview data={dash} range={range} session={session} loading={dashLoading} error={dashError} />
      )}

      {/* New X-Ray Patient Report Modal */}
      {isNewReportModalOpen && (
        <NewXRayReportModal
          isOpen={isNewReportModalOpen}
          onClose={() => setIsNewReportModalOpen(false)}
          onSave={handleSaveNewReport}
        />
      )}

      <NewXRayReportModal
        isOpen={!!editTarget}
        initialReport={editTarget}
        onClose={() => setEditTarget(null)}
        onSave={() => undefined}
        onUpdated={handleCaseEdited}
      />

      {chatTarget && (
        <CaseActivityPanel withBackdrop report={chatTarget} open={!!chatTarget} onClose={() => setChatTarget(null)} onClaimUpdated={() => loadDashboardData()} />
      )}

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
    </div>
  );
}
