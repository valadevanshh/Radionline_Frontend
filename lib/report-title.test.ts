import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatStudyReportHeader,
  sanitizeStudyReportHeader,
  templateReportHeader,
} from './report-title';

test('formatStudyReportHeader uses modality and body part without Examination', () => {
  assert.equal(formatStudyReportHeader('X-Ray', 'KNEE JOINT AP/LAT'), 'X-RAY — KNEE JOINT AP/LAT');
  assert.equal(formatStudyReportHeader('CT', null), 'CT');
});

test('sanitizeStudyReportHeader strips Radiograph of and Examination', () => {
  assert.equal(sanitizeStudyReportHeader('RADIOGRAPH OF KNEE JOINT AP/LAT VIEW'), 'KNEE JOINT AP/LAT');
  assert.equal(sanitizeStudyReportHeader('X-RAY — KNEE JOINT AP/LAT EXAMINATION'), 'X-RAY — KNEE JOINT AP/LAT');
});

test('templateReportHeader prefers reportHeader over template nickname', () => {
  assert.equal(
    templateReportHeader({
      title: 'KNEE TKR',
      modality: 'X-Ray',
      bodyPart: 'KNEE JOINT AP/LAT',
      reportHeader: 'X-RAY — KNEE JOINT AP/LAT',
    }),
    'X-RAY — KNEE JOINT AP/LAT',
  );
  assert.equal(
    templateReportHeader({
      title: 'KNEE TKR',
      modality: 'X-Ray',
      bodyPart: 'KNEE JOINT AP/LAT',
    }),
    'X-RAY — KNEE JOINT AP/LAT',
  );
});
