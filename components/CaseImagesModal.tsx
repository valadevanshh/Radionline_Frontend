'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { FileText, Image as ImageIcon, X } from 'lucide-react';
import type { XRayReport } from '@/lib/radiology-store';
import { ApiClient } from '@/lib/api-client';
import { caseHistoryImageUrls, caseImageLightboxItems, caseUploadedImageGroups } from '@/lib/case-images';
import { historyAttachmentKind, historyAttachmentName } from '@/lib/history-attachments';
import ImageLightbox, { type LightboxItem } from '@/components/ImageLightbox';
import { useImageContextMenu } from '@/components/ui/ImageContextMenu';

function Thumb({
  item,
  onOpen,
  onContextMenu,
}: {
  item: LightboxItem;
  onOpen: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      onContextMenu={onContextMenu}
      className="w-20 h-20 rounded-lg border border-slate-200 bg-white overflow-hidden hover:border-[#009ef7] cursor-zoom-in"
      title={item.name}
      aria-label={`Open ${item.name}`}
      data-testid="case-image-thumb"
    >
      {item.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.imageUrl} alt={item.name} className="w-full h-full object-cover" />
      ) : (
        <span className="w-full h-full flex flex-col items-center justify-center gap-1 text-slate-500 px-1">
          <FileText className="w-5 h-5" />
          <span className="text-[10px] font-bold">{item.kind === 'pdf' ? 'PDF' : 'DCM'}</span>
        </span>
      )}
    </button>
  );
}

/** Centre view of the images uploaded with a case, including history attachments. */
export default function CaseImagesModal({
  report,
  onClose,
}: {
  report: XRayReport;
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<XRayReport>(report);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ items: LightboxItem[]; idx: number } | null>(null);
  const { onImageContextMenu, imageMenu } = useImageContextMenu();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    ApiClient.getReportById(report.id)
      .then((remote) => {
        if (!cancelled) setDetail(remote);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load images');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [report.id]);

  const uploaded = useMemo(() => caseUploadedImageGroups(detail), [detail]);
  const historyUrls = useMemo(() => caseHistoryImageUrls(detail), [detail]);
  const historyItems = useMemo(
    () => historyUrls.map((url, idx) => {
      const kind = historyAttachmentKind(url);
      const name = historyAttachmentName(url, idx);
      return {
        key: url,
        name,
        downloadName: name,
        kind,
        imageUrl: kind === 'image' ? url : null,
        pdfUrl: kind === 'pdf' ? url : null,
      } satisfies LightboxItem;
    }),
    [historyUrls],
  );
  const hasImages = uploaded.length > 0 || historyItems.length > 0;

  return (
    <div
      className="fixed inset-0 z-[400] flex items-end sm:items-center justify-center bg-slate-950/50 p-0 sm:p-4"
      role="dialog"
      aria-label="Uploaded images"
      data-testid="case-images-modal"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-2xl max-h-[92vh] overflow-hidden rounded-t-2xl sm:rounded-2xl bg-white shadow-xl flex flex-col">
        <div className="flex items-start gap-3 px-4 py-3 border-b border-slate-200">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-slate-900">
              <ImageIcon className="w-4 h-4 text-[#009ef7]" />
              <h2 className="text-sm font-semibold truncate">{detail.fullName || report.fullName}</h2>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500">Uploaded images and history attachments</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close images"
            className="w-8 h-8 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-4 py-3 space-y-4">
          {loading && <p className="text-[12px] text-slate-500">Loading images...</p>}
          {error && <p className="text-[12px] text-rose-600">{error}</p>}
          {!loading && !hasImages && (
            <p className="text-[12px] text-slate-500" data-testid="case-images-empty">No uploaded images or history attachments.</p>
          )}
          {uploaded.map((group) => {
            const items = caseImageLightboxItems(group.urls, group.label);
            return (
              <section key={group.key} data-testid="case-uploaded-images">
                <h3 className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-2">{group.label}</h3>
                <div className="flex flex-wrap gap-2">
                  {items.map((item, idx) => (
                    <Thumb
                      key={item.key}
                      item={item}
                      onOpen={() => setPreview({ items, idx })}
                      onContextMenu={onImageContextMenu(item.imageUrl, item.downloadName || item.name)}
                    />
                  ))}
                </div>
              </section>
            );
          })}
          {historyItems.length > 0 && (
            <section data-testid="case-history-images">
              <h3 className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-2">History attachments</h3>
              <div className="flex flex-wrap gap-2">
                {historyItems.map((item, idx) => (
                  <Thumb
                    key={item.key}
                    item={item}
                    onOpen={() => setPreview({ items: historyItems, idx })}
                    onContextMenu={onImageContextMenu(item.imageUrl, item.downloadName || item.name)}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
      {preview && (
        <ImageLightbox
          items={preview.items}
          index={preview.idx}
          onIndex={(idx) => setPreview((cur) => (cur ? { ...cur, idx } : cur))}
          onClose={() => setPreview(null)}
        />
      )}
      {imageMenu}
    </div>
  );
}
