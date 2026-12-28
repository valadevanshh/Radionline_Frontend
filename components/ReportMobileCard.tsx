'use client';

import React from 'react';
import { Eye, Image as ImageIcon, MessageSquareText, Pencil, Trash2 } from 'lucide-react';
import { XRayReport, formatDateDDMMYYYY } from '@/lib/radiology-store';
import { formatAgeShort } from '@/lib/age-format';
import { withDr } from '@/lib/doctor-name';
import { formatPatientDisplayId } from '@/lib/uuid';
import { cn } from '@/lib/cn';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { UrgentBadge, PortableBadge } from '@/components/ui/CaseFlags';
import ReportOptionsPopover from '@/components/ReportOptionsPopover';
import { RowActionsMenu, type RowActionsMenuItem } from '@/components/ui/RowActionsMenu';

interface ReportMobileCardProps {
  report: XRayReport;
  showCenter: boolean;
  isDoctor: boolean;
  canPacs: boolean;
  canViewImages?: boolean;
  canEdit: boolean;
  canDelete: boolean;
  viewDisabled?: boolean;
  pendingAge?: React.ReactNode;
  onSelectOption: (report: XRayReport, withHeader: boolean, bodyPart?: string, letterheadId?: string) => void;
  onOpenViewer: (report: XRayReport) => void;
  onViewImages?: (report: XRayReport) => void;
  onChat: (report: XRayReport) => void;
  onEdit: (report: XRayReport) => void;
  onDelete: (id: string) => void;
}

/** Phone card for the Reports list (< md): ~115px, status badge on the right, rare actions in a kebab menu. */
export function ReportMobileCard({
  report,
  showCenter,
  isDoctor,
  canPacs,
  canViewImages = false,
  canEdit,
  canDelete,
  viewDisabled = false,
  pendingAge,
  onSelectOption,
  onOpenViewer,
  onViewImages,
  onChat,
  onEdit,
  onDelete,
}: ReportMobileCardProps) {
  const g = report.gender?.trim().toUpperCase().startsWith('F')
    ? 'F'
    : report.gender?.trim().toUpperCase().startsWith('O')
      ? 'O'
      : 'M';
  const partial =
    report.isPartial ||
    ((report.signedStudyCount ?? 0) > 0 &&
      (report.signedStudyCount ?? 0) < (report.studyCount ?? report.bodyParts?.length ?? 0));
  const hasId = !!formatPatientDisplayId(report.patientNumber);
  const radiologist = isDoctor ? '' : report.assignedDoctorName ? withDr(report.assignedDoctorName) : 'Unassigned';
  const meta = [
    showCenter ? report.radiologyCenterName : '',
    radiologist,
    report.referringPhysicianName ? `Ref ${withDr(report.referringPhysicianName)}` : '',
  ]
    .filter(Boolean)
    .join(' \u00b7 ');
  const menu: RowActionsMenuItem[] = [
    { label: 'Chat', icon: <MessageSquareText className="h-4 w-4" />, onClick: () => onChat(report), testId: 'row-chat' },
    ...(canEdit
      ? [{ label: 'Edit details', icon: <Pencil className="h-4 w-4" />, onClick: () => onEdit(report), testId: 'row-edit' }]
      : []),
    ...(canDelete
      ? [{ label: 'Delete', icon: <Trash2 className="h-4 w-4" />, onClick: () => onDelete(report.id), danger: true, testId: 'row-delete' }]
      : []),
  ];

  return (
    <article
      data-testid="all-reports-card"
      className={cn(
        'min-w-0 rounded-xl border bg-white px-2.5 py-2 shadow-2xs',
        report.isUrgent ? 'border-rose-200 border-l-[3px] border-l-rose-500' : 'border-slate-200'
      )}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-baseline gap-1.5">
            <span className={cn('truncate text-[13.5px] font-semibold leading-tight', report.isUrgent ? 'text-rose-600' : 'text-slate-900')}>
              {report.fullName}
            </span>
            <span className="shrink-0 text-[11px] font-medium text-slate-500">
              {g}/{formatAgeShort(report)}
            </span>
          </div>
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] text-slate-500">
            {hasId && <span className="font-mono font-bold text-slate-700">{report.patientNumber}</span>}
            {hasId && <span aria-hidden="true">{'\u00b7'}</span>}
            <span className="font-mono">{formatDateDDMMYYYY(report.studyDate)}</span>
            {report.isPartial ? (
              <span className="font-semibold text-amber-600">
                {report.signedStudyCount}/{report.studyCount || report.bodyParts?.length} reported
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-0.5">
          <StatusBadge status={report.status} isPartial={partial} />
          {report.status === 'Pending' ? pendingAge : null}
        </div>
      </div>

      {meta ? (
        <div className="mt-0.5 truncate text-[11px] text-slate-500" title={meta}>
          {meta}
        </div>
      ) : null}

      <div className="mt-1.5 flex items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
          {report.isUrgent && <UrgentBadge />}
          {report.isPortable && <PortableBadge />}
          {report.pendingEdit && (
            <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-700">
              Edit In Review
            </span>
          )}
          {report.bodyParts.map((bp, i) => (
            <span key={i} className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">
              {bp}
            </span>
          ))}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <ReportOptionsPopover
            report={report}
            onSelectOption={onSelectOption}
            disabled={viewDisabled}
            disabledTitle="Centre is frozen — viewing reports is disabled"
          />
          {canViewImages && onViewImages && (
            <button
              type="button"
              onClick={() => onViewImages(report)}
              disabled={viewDisabled}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#009ef7]/40 bg-white text-[#009ef7] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              title="View uploaded images"
              aria-label="View images"
              data-testid="row-images"
            >
              <ImageIcon className="h-4 w-4" />
            </button>
          )}
          {canPacs && (
            <button
              type="button"
              onClick={() => onOpenViewer(report)}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#009ef7]/40 bg-white text-[#009ef7] cursor-pointer"
              title="Open PACS DICOM Viewer"
              aria-label="PACS Viewer"
            >
              <Eye className="h-4 w-4" />
            </button>
          )}
          <RowActionsMenu items={menu} />
        </div>
      </div>
    </article>
  );
}
