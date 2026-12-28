import { resolveMediaUrl } from '@/lib/api-client';
import { historyAttachmentKind, historyAttachmentName, historyAttachmentUrls } from '@/lib/history-attachments';
import type { XRayReport } from '@/lib/radiology-store';
import type { LightboxItem } from '@/components/ImageLightbox';

export type CaseImageGroup = {
  key: string;
  label: string;
  urls: string[];
};

function cleanUrls(values?: string[] | null): string[] {
  const out: string[] = [];
  for (const value of values || []) {
    if (typeof value !== 'string' || !value.trim()) continue;
    const url = resolveMediaUrl(value) || value.trim();
    if (!out.includes(url)) out.push(url);
  }
  return out;
}

/** Uploaded study images, grouped by body part. Falls back to the case upload list. */
export function caseUploadedImageGroups(report?: Pick<XRayReport, 'studies' | 'uploadedImages' | 'bodyParts'> | null): CaseImageGroup[] {
  if (!report) return [];
  const groups: CaseImageGroup[] = [];
  for (const study of report.studies || []) {
    const urls = cleanUrls(study.images);
    if (!urls.length) continue;
    groups.push({
      key: study.id || study.bodyPart,
      label: study.bodyPart || 'Study',
      urls,
    });
  }
  if (groups.length) return groups;
  const fallback = cleanUrls(report.uploadedImages);
  if (!fallback.length) return [];
  return [{
    key: 'uploaded',
    label: report.bodyParts?.filter(Boolean).join(', ') || 'Uploaded images',
    urls: fallback,
  }];
}

export function caseHistoryImageUrls(report?: Pick<XRayReport, 'clinicalHistoryImages' | 'dicomSnapshots'> | null): string[] {
  return historyAttachmentUrls(report);
}

export function caseImageLightboxItems(urls: string[], label: string): LightboxItem[] {
  return urls.map((url, idx) => {
    const kind = historyAttachmentKind(url);
    const name = kind === 'image' && label ? `${label} ${idx + 1}` : historyAttachmentName(url, idx);
    return {
      key: `${label}-${idx}-${url}`,
      name,
      downloadName: historyAttachmentName(url, idx),
      kind,
      imageUrl: kind === 'image' ? url : null,
      pdfUrl: kind === 'pdf' ? url : null,
    };
  });
}
