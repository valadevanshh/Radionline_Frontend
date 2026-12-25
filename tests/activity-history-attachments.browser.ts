import { chromium } from 'playwright';
import assert from 'node:assert/strict';

async function main() {
  const baseURL = process.env.PACS_TEST_BASE_URL || 'http://127.0.0.1:3100';
  const appOrigin = new URL(baseURL).origin;
  const attachmentUrl = `${appOrigin}/mock-history/87ad7f60c8c5493ca0c766565b.jpg`;
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );

  const report = {
    id: 'case-history-1',
    patientNumber: 'PAT-1',
    centerPatientId: 'CENTER-1',
    fullName: 'DEVANSH',
    age: 29,
    gender: 'Male',
    radiologyCenterId: 'center-a',
    radiologyCenterName: 'SHREE CHAMUNDA X-RAY SERVICE',
    bodyParts: ['KUB AP SUPINE'],
    modality: 'X-Ray',
    status: 'In Review',
    claimStatus: 'CLAIMED',
    claimedByDoctorId: 'doctor-a',
    assignedDoctorId: 'doctor-a',
    studyDate: '2026-12-24',
    createdAt: '2026-12-24',
    clinicalNotes: '',
    findings: '',
    impression: '',
    clinicalHistoryImages: [attachmentUrl],
    dicomSnapshots: [attachmentUrl],
    uploadedImages: [],
    studies: [
      {
        id: 'study-1',
        bodyPart: 'KUB AP SUPINE',
        reportStatus: 'PENDING',
        status: 'CLAIMED',
        claimedBy: 'doctor-a',
        findings: '',
        impression: '',
      },
    ],
  };

  const browser = await chromium.launch({
    ...(process.platform === 'win32' ? { channel: 'msedge' } : {}),
    headless: true,
  });

  try {
    const page = await browser.newPage({ viewport: { width: 1550, height: 1100 } });
    page.setDefaultTimeout(20000);
    await page.routeWebSocket('**/*', (ws) => ws.close());
    await page.addInitScript(() => {
      localStorage.setItem('radionline_token_v1', 'test-token');
      localStorage.setItem(
        'radionline_session_v1',
        JSON.stringify({
          role: 'DOCTOR',
          doctorId: 'doctor-a',
          userId: 100,
          name: 'Dr Sample',
          email: 'doctor@example.invalid',
        }),
      );
    });

    await page.route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname.startsWith('/mock-history/')) {
        return route.fulfill({ status: 200, contentType: 'image/png', body: png });
      }
      if ((url.origin === appOrigin && !url.pathname.startsWith('/api/')) || url.protocol === 'data:') {
        return route.continue();
      }
      const headers = {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': '*',
      };
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });

      let data: unknown = [];
      if (url.pathname.endsWith('/auth/me')) {
        data = {
          role: 'DOCTOR',
          doctorId: 'doctor-a',
          userId: 100,
          name: 'Dr Sample',
          email: 'doctor@example.invalid',
        };
      } else if (url.pathname.endsWith('/comments')) {
        data = [];
      } else if (url.pathname.endsWith('/doctors')) {
        data = [{ id: 'doctor-a', fullName: 'Dr Sample', expertise: [] }];
      } else if (url.pathname.endsWith('/centers')) {
        data = [{ id: 'center-a', centerName: 'SHREE CHAMUNDA X-RAY SERVICE' }];
      } else if (url.pathname.endsWith('/templates')) {
        data = [];
      } else if (url.pathname.includes('/notifications')) {
        data = { items: [], unread: 0 };
      } else if (url.pathname.match(/\/reports\/[^/]+$/)) {
        data = report;
      } else if (url.pathname.includes('/annotations')) {
        data = [];
      }
      return route.fulfill({ headers, json: structuredClone(data) });
    });

    await page.goto(`${baseURL}/login`);
    await page.goto(`${baseURL}/dashboard/workspace/case-history-1`);
    await page.getByTestId('history-attachments').waitFor();
    const topName = await page.getByTestId('history-attachment').innerText();
    assert.match(topName, /87ad7f60c8c5493ca0c766565b\.jpg/);

    await page.getByRole('button', { name: 'Activity' }).click();
    await page.getByTestId('case-activity-panel').waitFor();
    await page.getByTestId('activity-history-attachments').waitFor();
    const activityName = await page.getByTestId('activity-history-attachment').innerText();
    assert.match(activityName, /87ad7f60c8c5493ca0c766565b\.jpg/);
    assert.equal(await page.getByText('No flags, rechecks, or comments yet.').count(), 0);

    const pagesBefore = browser.contexts()[0].pages().length;
    await page.getByTestId('activity-history-attachment').click();
    await page.getByTestId('upload-lightbox').waitFor();
    assert.equal(page.url().includes('/login'), false);
    assert.equal(browser.contexts()[0].pages().length, pagesBefore);
    await page.getByTestId('lightbox-close').click();
    await page.getByTestId('upload-lightbox').waitFor({ state: 'hidden' });
    assert.match(page.url(), /\/dashboard\/workspace\/case-history-1/);
    await page.getByTestId('case-activity-panel').waitFor();

    await page.getByTestId('activity-history-attachment').click();
    await page.getByTestId('upload-lightbox').waitFor();
    assert.equal(browser.contexts()[0].pages().length, pagesBefore);
    await page.goBack();
    await page.getByTestId('upload-lightbox').waitFor({ state: 'hidden' });
    assert.match(page.url(), /\/dashboard\/workspace\/case-history-1/);
    assert.equal(page.url().includes('/login'), false);
    await page.getByTestId('case-activity-panel').waitFor();

    console.log('PASS: history attachment opens in the same screen and Back returns to Case Activity');
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
