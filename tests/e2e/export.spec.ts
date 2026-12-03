import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test, type Page, type TestInfo } from '@playwright/test';

const sample = (name: string) => fileURLToPath(new URL(`../../samples/${name}`, import.meta.url));
const editable = (page: Page, id: string) => page.locator(`[data-edit="${id}"] .editable-text`);

async function buildReport(page: Page, file = sample('tickets-sample-next.csv')) {
  await page.goto('./');
  await page.getByRole('button', { name: /^IT Tickets/ }).click();
  await page.getByRole('button', { name: 'Continue with IT Tickets, monthly' }).click();
  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(file);
  await expect(page.getByTestId('match-summary')).toBeVisible();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.getByRole('button', { name: 'Build the report' }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();
}

async function retype(page: Page, id: string, words: string) {
  await editable(page, id).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(words);
  await page.getByRole('heading', { name: 'Wording' }).click();
}

async function downloadHtml(page: Page, testInfo: TestInfo) {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download web page' }).click();
  const download = await downloading;
  // Saved under its own name, so a browser opening it from disk treats it as a web page.
  const path = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(path);
  return { name: download.suggestedFilename(), path, html: readFileSync(path, 'utf8') };
}

test('the export step shows the finished page, with nothing of the editor on it', async ({ page }) => {
  await buildReport(page);
  await retype(page, 'title', 'February at the help desk');
  await page.getByRole('button', { name: 'Export', exact: true }).click();

  await expect(page.getByRole('button', { name: /Step 4: Export/ })).toHaveAttribute('aria-current', 'step');
  await expect(page.getByTestId('export-summary')).toHaveText('February 2027 · Default colours · 1 edit');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('February at the help desk');
  // Browsers offer the page title as the PDF's file name.
  await expect(page).toHaveTitle('February at the help desk');

  const sheet = page.getByTestId('report-page');
  await expect(sheet.locator('[contenteditable]')).toHaveCount(0);
  await expect(sheet).not.toContainText('Edited');
  await expect(sheet).not.toContainText('Written from the numbers');
  await expect(sheet.getByRole('button')).toHaveCount(0);
  // A section nobody wrote is left off the finished page.
  await expect(sheet).not.toContainText('Recommended next steps');

  await page.getByRole('button', { name: 'Back to review' }).click();
  await expect(editable(page, 'title')).toHaveText('February at the help desk');
  await expect(page).toHaveTitle('Report Builder');
  await expect(page.getByTestId('narrative-nextSteps')).toBeVisible();
});

test('printing shows only the page, and the PDF comes out as Letter pages', async ({ page }) => {
  await buildReport(page);
  await retype(page, 'narrative:nextSteps', 'Set a turnaround target for device repairs.');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByTestId('export-summary')).toBeVisible();

  await page.emulateMedia({ media: 'print' });
  for (const hidden of ['.top', '.rail', '.foot', '.export-note']) await expect(page.locator(hidden).first()).toBeHidden();
  const sheet = page.getByTestId('report-page');
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText('Set a turnaround target for device repairs.');
  expect(await sheet.evaluate((el) => getComputedStyle(el).boxShadow)).toBe('none');
  // Charts, key figures and table rows are each kept in one piece.
  expect(await page.locator('.page-figure:has(.chart)').first().evaluate((el) => getComputedStyle(el).breakInside)).toBe('avoid');
  expect(await page.locator('.data-table tbody tr').first().evaluate((el) => getComputedStyle(el).breakInside)).toBe('avoid');
  expect(await page.locator('.figures').evaluate((el) => getComputedStyle(el).breakInside)).toBe('avoid');
  await page.emulateMedia({ media: 'screen' });

  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  const raw = pdf.toString('latin1');
  expect(raw.startsWith('%PDF-')).toBe(true);
  const pages = raw.match(/\/Type\s*\/Page[^s]/g)?.length ?? 0;
  expect(pages).toBeGreaterThanOrEqual(3);
  expect(pages).toBeLessThanOrEqual(5);
  // US Letter: 612 by 792 points.
  expect(raw).toMatch(/\/MediaBox\s*\[\s*0 0 612 792\s*\]/);
});

test('printing from the Review step also leaves the editor off the paper', async ({ page }) => {
  await buildReport(page);
  await retype(page, 'title', 'February at the help desk');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.edit-mark').first()).toBeHidden();
  await expect(page.locator('.rail')).toBeHidden();
  // The unwritten section and its prompt do not print.
  await expect(page.getByTestId('narrative-nextSteps')).toBeHidden();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('the web page export is one self-contained file holding only what is on the page', async ({ page, browser }, testInfo) => {
  await buildReport(page);
  await retype(page, 'title', 'February at the help desk');
  await retype(page, 'narrative:nextSteps', 'Set a turnaround target for device repairs.');
  await page.getByRole('button', { name: 'Grayscale', exact: true }).click();
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const figures = await page.getByTestId('key-figures').innerText();

  const { name, path, html } = await downloadHtml(page, testInfo);
  expect(name).toBe('february-at-the-help-desk.html');

  // Nothing that runs, and nothing that reaches out.
  expect(html).not.toMatch(/<script/i);
  expect(html).not.toMatch(/https?:\/\//);
  expect(html).not.toMatch(/\s(src|href)=/);
  expect(html).toContain(`default-src 'none'`);
  expect(html.match(/url\(data:font\/woff2;base64,/g)).toHaveLength(6);

  // What the user chose and wrote.
  expect(html).toContain('<title>February at the help desk</title>');
  expect(html).toContain('data-scheme="grayscale"');
  expect(html).toContain('<pattern');
  expect(html).toContain('Set a turnaround target for device repairs.');

  // Nothing of the editor in the page itself, and no rows from the data anywhere.
  const body = html.slice(html.indexOf('<body>'));
  expect(body).not.toMatch(/contenteditable|Reset to auto|Written from the numbers|chart-hit|data-testid/);
  expect(html).not.toMatch(/#HD\d|@example\.edu|Could someone take a look/);

  // Opened from disk with no network, it shows the same figures and asks for nothing.
  const context = await browser.newContext({ offline: true });
  const opened = await context.newPage();
  const requests: string[] = [];
  opened.on('request', (request) => {
    if (!/^(file|data):/.test(request.url())) requests.push(request.url());
  });
  await opened.goto(pathToFileURL(path).href);
  await expect(opened.getByRole('heading', { level: 1 })).toHaveText('February at the help desk');
  expect(await opened.locator('.figures').innerText()).toBe(figures);
  expect(await opened.locator('h1').evaluate((h) => getComputedStyle(h).color)).toBe('rgb(17, 17, 17)');
  const fonts = await opened.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.status === 'loaded').length;
  });
  expect(fonts).toBeGreaterThanOrEqual(4);
  expect(requests).toEqual([]);
  await context.close();
});

// Real exports never live in the repo. Point REPORT_BUILDER_REAL_DATA at a folder that holds them.
const realDir = process.env.REPORT_BUILDER_REAL_DATA;
const realFiles = realDir && existsSync(realDir) ? readdirSync(realDir) : [];
const realXlsx = realFiles.find((f) => f.endsWith('.xlsx') && /ticket/i.test(f));

test('real data: the exported page carries the figures and none of the tickets', async ({ page }, testInfo) => {
  test.skip(!realXlsx, 'needs REPORT_BUILDER_REAL_DATA');
  await buildReport(page, join(realDir!, realXlsx!));
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const { name, html } = await downloadHtml(page, testInfo);
  expect(name).toBe('it-tickets-november-2026.html');
  expect(html).toContain('IT Tickets: November 2026');
  expect(html).toContain('74.5%');
  // No ticket numbers and no email addresses anywhere in the file.
  expect(html).not.toMatch(/#[A-Z]{2}\d{6,}/);
  expect(html).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
});
