import test from 'node:test';
import assert from 'node:assert/strict';
import { caseHistoryImageUrls, caseUploadedImageGroups } from './case-images';

test('groups uploaded images by study', () => {
  const groups = caseUploadedImageGroups({
    bodyParts: ['CHEST PA', 'KNEE'],
    uploadedImages: ['/api/files/case/uploads/flat.jpg'],
    studies: [
      { id: 's1', bodyPart: 'CHEST PA', reportStatus: 'SIGNED', images: ['/api/files/case/uploads/chest.jpg'] },
      { id: 's2', bodyPart: 'KNEE', reportStatus: 'SIGNED', images: ['/api/files/case/uploads/knee.jpg'] },
    ],
  });
  assert.deepEqual(groups.map((g) => g.label), ['CHEST PA', 'KNEE']);
  assert.equal(groups[0].urls.length, 1);
  assert.match(groups[0].urls[0], /chest\.jpg$/);
});

test('falls back to case uploads when studies have no images', () => {
  const groups = caseUploadedImageGroups({
    bodyParts: ['CHEST PA'],
    uploadedImages: ['/api/files/case/uploads/scan.jpg'],
    studies: [{ id: 's1', bodyPart: 'CHEST PA', reportStatus: 'PENDING', images: [] }],
  });
  assert.equal(groups.length, 1);
  assert.match(groups[0].urls[0], /scan\.jpg$/);
});

test('keeps history attachments separate from study images', () => {
  const history = caseHistoryImageUrls({
    clinicalHistoryImages: ['/api/files/case/clinical/history.jpg'],
    dicomSnapshots: ['/api/files/case/uploads/scan.jpg'],
  });
  assert.equal(history.length, 1);
  assert.match(history[0], /history\.jpg$/);
});
