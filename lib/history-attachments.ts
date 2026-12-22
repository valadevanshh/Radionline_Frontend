import { resolveMediaUrl } from '@/lib/api-client';

type HistorySource = {
  clinicalHistoryImages?: string[] | null;
  dicomSnapshots?: string[] | null;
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

/** History attachments uploaded by the centre. Older cases may only have them in dicomSnapshots. */
export function historyAttachmentUrls(report?: HistorySource | null): string[] {
  if (!report) return [];
  const explicit = cleanUrls(report.clinicalHistoryImages);
  if (explicit.length) return explicit;
  return cleanUrls(report.dicomSnapshots).filter((url) => /\/clinical\//i.test(url));
}

export function historyAttachmentKind(url: string): 'image' | 'pdf' | 'dicom' {
  if (/\.pdf(\?|#|$)/i.test(url)) return 'pdf';
  if (/\.dcm(\?|#|$)/i.test(url)) return 'dicom';
  return 'image';
}

export function historyAttachmentName(url: string, index: number): string {
  const path = url.split('?')[0].split('#')[0];
  const base = path.split('/').pop() || '';
  if (base && /\.[a-z0-9]+$/i.test(base)) return base;
  return `History attachment ${index + 1}`;
}
