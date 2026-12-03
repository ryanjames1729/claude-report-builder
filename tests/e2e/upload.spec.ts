import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));
const filePicker = (page: Page) => page.getByLabel('Choose a CSV or Excel file');

async function goToDataStep(page: Page) {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'What would you like to report on?' })).toBeVisible();
  await page.getByRole('button', { name: /^Any spreadsheet/ }).click();
  await page.getByRole('button', { name: /^Quarterly/ }).click();
  await page.getByRole('button', { name: 'Continue with Any spreadsheet, quarterly' }).click();
  await expect(page.getByRole('heading', { name: 'Add your data' })).toBeVisible();
}

test('step 1 lists the report types, then the periods of the one picked', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('button', { name: /^IT Tickets/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pick a report to continue' })).toBeDisabled();
  await page.getByRole('button', { name: /^Any spreadsheet/ }).click();
  await expect(page.getByRole('button', { name: /^Any spreadsheet/ })).toHaveAttribute('aria-pressed', 'true');
  for (const period of ['Monthly', 'Quarterly', 'Annual']) {
    await expect(page.getByRole('button', { name: new RegExp(`^${period}`) })).toBeVisible();
  }
  await expect(page.getByRole('button', { name: /Step 3: Review/ })).toBeDisabled();
});

test('a CSV is read and previewed', async ({ page }) => {
  await goToDataStep(page);
  await filePicker(page).setInputFiles(fixture('made-up-tickets.csv'));

  await expect(page.getByTestId('file-summary')).toContainText('4 rows · 7 columns');
  await page.getByText('Show the first 4 rows as read').click();
  await expect(page.getByRole('columnheader', { name: 'Status (2)' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Laptop, slow' })).toBeVisible();
  // A message that spans several lines stays in one cell, on one line.
  await expect(page.getByRole('cell', { name: /The projector will not turn on\. Tried the remote/ })).toBeVisible();
});

test('a workbook offers its sheets and opens the one with the data', async ({ page }) => {
  await goToDataStep(page);
  await filePicker(page).setInputFiles(fixture('made-up-workbook.xlsx'));

  const sheets = page.getByLabel(/This workbook has 2 sheets/);
  await expect(sheets.locator('option:checked')).toHaveText('Tickets (4 rows)');
  await expect(page.getByTestId('file-summary')).toContainText('4 rows · 6 columns');
  await page.getByText('Show the first 4 rows as read').click();
  await expect(page.getByRole('cell', { name: '14 Mar 2027, 09:12' }).first()).toBeVisible();

  await sheets.selectOption({ label: 'Notes (1 row)' });
  await expect(page.getByTestId('file-summary')).toContainText('1 row · 1 column');
});

test('a file that is not CSV or Excel is refused with a reason', async ({ page }) => {
  await goToDataStep(page);
  await filePicker(page).setInputFiles({ name: 'report.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
  await expect(page.getByRole('alert')).toContainText('"report.pdf" is not a CSV or Excel (.xlsx) file.');
});

test('reading a file works with the network off', async ({ page, context }) => {
  await goToDataStep(page);
  await context.setOffline(true);
  await filePicker(page).setInputFiles(fixture('made-up-tickets.csv'));
  await expect(page.getByTestId('file-summary')).toContainText('4 rows');
});

test('the app makes no outside requests and the browser blocks any attempt', async ({ page, baseURL }) => {
  // Anything that reaches the network layer for another host lands here. A request the
  // browser refuses under the page's policy never gets this far.
  const outside: string[] = [];
  await page.route(
    (url) => !url.href.startsWith(baseURL!),
    (route) => {
      outside.push(route.request().url());
      return route.abort();
    },
  );

  await goToDataStep(page);
  await filePicker(page).setInputFiles(fixture('made-up-workbook.xlsx'));
  await expect(page.getByTestId('file-summary')).toBeVisible();
  expect(outside).toEqual([]);

  const attempts = await page.evaluate(async () => {
    const violations: string[] = [];
    document.addEventListener('securitypolicyviolation', (event) => violations.push(event.violatedDirective));
    const tryFetch = (url: string) =>
      fetch(url, { method: 'POST', body: 'rows' }).then(
        () => 'sent',
        () => 'blocked',
      );
    const elsewhere = await tryFetch('https://example.com/collect');
    const sameHost = await tryFetch('/collect');
    // sendBeacon only reports that it queued the request, so it is judged by the violation it raises.
    navigator.sendBeacon('https://example.com/collect', 'rows');
    const image = await new Promise<string>((resolve) => {
      const img = new Image();
      img.onload = () => resolve('loaded');
      img.onerror = () => resolve('blocked');
      img.src = 'https://example.com/pixel.gif?rows=1';
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    return { elsewhere, sameHost, image, violations };
  });

  expect(attempts.elsewhere).toBe('blocked');
  expect(attempts.sameHost).toBe('blocked');
  expect(attempts.image).toBe('blocked');
  // Two fetches and one beacon were refused as connections; the image as an image load.
  expect(attempts.violations.filter((v) => v === 'connect-src')).toHaveLength(3);
  expect(attempts.violations).toContain('img-src');
  expect(outside).toEqual([]);
});

// Real exports never live in the repo. Point REPORT_BUILDER_REAL_DATA at a folder that holds them.
const realDir = process.env.REPORT_BUILDER_REAL_DATA;
const realFiles = realDir && existsSync(realDir) ? readdirSync(realDir) : [];
const realCsv = realFiles.find((f) => f.endsWith('.csv'));
const realXlsx = realFiles.find((f) => f.endsWith('.xlsx') && /ticket/i.test(f));

test('real help desk export shows 2,947 rows', async ({ page }) => {
  test.skip(!realCsv, 'needs REPORT_BUILDER_REAL_DATA');
  await goToDataStep(page);
  await filePicker(page).setInputFiles(join(realDir!, realCsv!));
  await expect(page.getByTestId('file-summary')).toContainText('2,947 rows · 35 columns');
});

test('real workbook opens on the Tickets tab with 3,262 rows', async ({ page }) => {
  test.skip(!realXlsx, 'needs REPORT_BUILDER_REAL_DATA');
  await goToDataStep(page);
  await filePicker(page).setInputFiles(join(realDir!, realXlsx!));
  await expect(page.getByLabel(/This workbook has 13 sheets/).locator('option:checked')).toHaveText(
    'Tickets (3,262 rows)',
  );
  await expect(page.getByTestId('file-summary')).toContainText('3,262 rows · 34 columns');
});
