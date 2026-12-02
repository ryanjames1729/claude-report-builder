import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const sample = (name: string) => fileURLToPath(new URL(`../../samples/${name}`, import.meta.url));
const figure = (page: Page, metric: string) => page.locator(`[data-metric="${metric}"]`);
const value = (page: Page, metric: string) => figure(page, metric).locator('.figure-value');

async function saveFile(page: Page, path: string, button = 'Save and continue') {
  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(path);
  await expect(page.getByTestId('match-summary')).toBeVisible();
  await page.getByRole('button', { name: button }).click();
  await expect(page.getByTestId('saved-summary')).toBeVisible();
}

async function buildSampleReport(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /^IT Tickets/ }).click();
  await page.getByRole('button', { name: 'Continue with IT Tickets, monthly' }).click();
  await saveFile(page, sample('tickets-sample-next.csv'));
  await page.getByRole('button', { name: 'Build the report' }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();
}

test('the report opens on the latest finished month, with its figures', async ({ page }) => {
  await buildSampleReport(page);

  // The sample data runs to 31 March, mid-afternoon, so March is not finished and February is shown.
  await expect(page.getByLabel('Report period').locator('option:checked')).toHaveText('February 2027');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('IT Tickets: February 2027');
  await expect(page.getByTestId('report-source')).toHaveText('Help desk tickets · 1,000 rows · data through 31 March 2027');
  await expect(page.getByTestId('partial-note')).toHaveCount(0);

  await expect(value(page, 'opened')).toHaveText('76');
  await expect(value(page, 'resolved')).toHaveText('76');
  await expect(value(page, 'openAtEnd')).toHaveText('13');
  await expect(value(page, 'firstReplyOnTarget')).toHaveText('38.0%');
  await expect(value(page, 'resolvedOnTarget')).toHaveText('63.2%');
  await expect(value(page, 'medianHoursToResolve')).toHaveText('9.9');

  await expect(figure(page, 'firstReplyOnTarget')).toContainText('First reply within 4 hours');
  await expect(figure(page, 'firstReplyOnTarget')).toContainText('19 of 50 that got a reply');
  await expect(figure(page, 'medianHoursToResolve')).toContainText('−5.5 h vs January');
  // The export does not reach back to February 2026, so no year-ago figure is claimed.
  await expect(figure(page, 'opened')).not.toContainText('2026');
});

test('changing the period rebuilds everything, and says when a month is not over', async ({ page }) => {
  await buildSampleReport(page);
  await page.getByLabel('Report period').selectOption({ label: 'March 2027 (so far)' });

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('IT Tickets: March 2027');
  await expect(page.getByTestId('partial-note')).toContainText('March 2027 is not over yet');
  await expect(value(page, 'opened')).toHaveText('77');
  await expect(value(page, 'resolved')).toHaveText('74');
  await expect(value(page, 'openAtEnd')).toHaveText('16');
  await expect(value(page, 'firstReplyOnTarget')).toHaveText('59.6%');
  await expect(value(page, 'resolvedOnTarget')).toHaveText('52.7%');
  await expect(value(page, 'medianHoursToResolve')).toHaveText('19.6');
  await expect(page.locator('.page-standfirst')).toHaveText(
    'March was busier than February: 77 tickets came in, 74 were closed, and the open backlog ended at 16, up from 13.',
  );
});

test('figures and tables are numbered, captioned and readable without the pictures', async ({ page }) => {
  await buildSampleReport(page);
  await page.getByLabel('Report period').selectOption({ label: 'March 2027 (so far)' });

  const captions = page.locator('figcaption');
  await expect(captions).toHaveCount(7);
  await expect(captions.nth(0)).toHaveText('Fig. 1 · Tickets opened and resolved, last 13 months.');
  await expect(captions.nth(3)).toHaveText('Fig. 4 · Tickets opened by topic, March against February.');
  await expect(captions.nth(4)).toHaveText('Table 1 · How each topic was handled.');
  await expect(captions.nth(6)).toHaveText('Table 2 · Open tickets by age and owner, as of 31 March 2027.');

  // Each chart carries its numbers as a table for screen readers.
  const volume = page.locator('[data-block="volume"]');
  await expect(volume.getByRole('img')).toHaveAttribute('aria-label', 'Tickets opened and resolved, last 13 months.');
  await expect(volume.getByRole('row', { name: 'March 2027 77 74' })).toHaveCount(1);
  // Months before the export begins are blank, not zero.
  await expect(volume.getByRole('row', { name: 'March 2026 – –' })).toHaveCount(1);

  const topics = page.locator('[data-block="topicTable"]');
  await expect(topics.getByRole('row', { name: /^Accounts & passwords 16 19/ })).toHaveCount(1);
  await expect(topics.getByRole('columnheader', { name: 'Closed within 24 h' })).toBeVisible();

  const aging = page.locator('[data-block="aging"]');
  await expect(aging.getByRole('row', { name: /^Total/ })).toContainText('16');

  await expect(page.getByTestId('facts-patterns').getByRole('listitem').first()).toContainText(
    'Accounts & passwords is the largest topic at 16 tickets, down from 19 in February.',
  );
});

test('hovering a chart shows that period\'s numbers', async ({ page }) => {
  await buildSampleReport(page);
  const volume = page.locator('[data-block="volume"]');
  await volume.locator('.chart-hit').last().hover();
  await expect(volume.locator('.chart-tip')).toContainText('February 2027');
  await expect(volume.locator('.chart-tip')).toContainText('Opened76');
});

test('a view with no layout yet says so, and the report can be reopened from saved data', async ({ page }) => {
  await buildSampleReport(page);
  await page.getByRole('button', { name: 'Quarterly' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('IT Tickets: Q4 2026');
  await expect(page.getByTestId('empty-view')).toContainText('quarterly layout for IT Tickets has not been built yet');

  await page.reload();
  await page.getByRole('button', { name: /^IT Tickets/ }).click();
  await page.getByRole('button', { name: 'Continue with IT Tickets, monthly' }).click();
  await page.getByRole('button', { name: 'Build the report from this' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('IT Tickets: February 2027');
});

test('the report page fits a phone without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await buildSampleReport(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

// Real exports never live in the repo. Point REPORT_BUILDER_REAL_DATA at a folder that holds them.
const realDir = process.env.REPORT_BUILDER_REAL_DATA;
const realFiles = realDir && existsSync(realDir) ? readdirSync(realDir) : [];
const realCsv = realFiles.find((f) => f.endsWith('.csv'));
const realXlsx = realFiles.find((f) => f.endsWith('.xlsx'));

test('real data: November 2026 shows the six figures of the original report', async ({ page }) => {
  test.skip(!realCsv || !realXlsx, 'needs REPORT_BUILDER_REAL_DATA');
  await page.goto('/');
  await page.getByRole('button', { name: /^IT Tickets/ }).click();
  await page.getByRole('button', { name: 'Continue with IT Tickets, monthly' }).click();
  await saveFile(page, join(realDir!, realCsv!));
  await page.getByRole('button', { name: 'Add another file' }).click();
  await saveFile(page, join(realDir!, realXlsx!), 'Add to saved data');
  await page.getByRole('button', { name: 'Build the report' }).click();

  // Data runs to the morning of 1 December, so the latest finished month is November.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('IT Tickets: November 2026');
  await expect(value(page, 'opened')).toHaveText('282');
  await expect(value(page, 'resolved')).toHaveText('292');
  await expect(value(page, 'openAtEnd')).toHaveText('44');
  await expect(value(page, 'firstReplyOnTarget')).toHaveText('74.5%');
  await expect(value(page, 'resolvedOnTarget')).toHaveText('52.4%');
  await expect(value(page, 'medianHoursToResolve')).toHaveText('22.7');

  await expect(figure(page, 'opened')).toContainText('+20 vs October');
  await expect(figure(page, 'opened')).toContainText('141 in November 2025');
  await expect(figure(page, 'resolved')).toContainText('−49 vs October');
  await expect(figure(page, 'openAtEnd')).toContainText('−10 vs October');
  await expect(figure(page, 'firstReplyOnTarget')).toContainText('+4.2 pts vs October');
  await expect(figure(page, 'firstReplyOnTarget')).toContainText('102 of 137 that got a reply');
  await expect(figure(page, 'resolvedOnTarget')).toContainText('+4.0 pts vs October');
  await expect(figure(page, 'resolvedOnTarget')).toContainText('153 of 292 closed');
  await expect(figure(page, 'medianHoursToResolve')).toContainText('−3.3 h vs October');
});
