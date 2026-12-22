import test from 'node:test';
import assert from 'node:assert/strict';
import { historyAttachmentKind, historyAttachmentUrls } from './history-attachments';

test('uses clinical history attachments when present', () => {
  const urls = historyAttachmentUrls({
    clinicalHistoryImages: ['/api/files/2026/12/22/cases/a/clinical/history.jpg'],
    dicomSnapshots: ['/api/files/2026/12/22/cases/a/uploads/scan.jpg'],
  });
  assert.equal(urls.length, 1);
  assert.match(urls[0], /history\.jpg$/);
});

test('falls back to clinical files stored only in snapshots', () => {
  const urls = historyAttachmentUrls({
    clinicalHistoryImages: [],
    dicomSnapshots: [
      '/api/files/2026/12/22/cases/a/uploads/scan.jpg',
      '/api/files/2026/12/22/cases/a/clinical/slip.pdf',
    ],
  });
  assert.equal(urls.length, 1);
  assert.equal(historyAttachmentKind(urls[0]), 'pdf');
});
