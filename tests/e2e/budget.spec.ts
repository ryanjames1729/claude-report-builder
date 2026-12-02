import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const sample = (name: string) => fileURLToPath(new URL(`../../samples/${name}`, import.meta.url));
const value = (page: Page, metric: string) => page.locator(`[data-metric="${metric}"] .figure-value`);

async function open(page: Page, period: 'Monthly' | 'Quarterly' | 'Annual', file: string) {
  await page.goto('./');
  await page.getByRole('button', { name: /^Department Budget/ }).click();
  await page.getByRole('button', { name: new RegExp(`^${period}`) }).click();
  await page.getByRole('button', { name: `Continue with Department Budget, ${period.toLowerCase()}` }).click();
  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(file);
  await expect(page.getByTestId('match-summary')).toHaveText('3 of 3 required columns matched');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.getByRole('button', { name: 'Build the report' }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();
}

/**
 * The expected figures are sums over samples/budget-sample.csv done apart from the app
 * (tests/budget.test.ts adds them up from the file's text): 2026–27 has twelve months of
 * budget and five of spending.
 */
test('acceptance check 5: a budget file becomes a report of spent, remaining and lines over budget', async ({ page }) => {
  await open(page, 'Annual', sample('budget-sample.csv'));

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('2026–27');
  await expect(value(page, 'budget')).toHaveText('$890,400');
  await expect(value(page, 'spent')).toHaveText('$389,285');
  await expect(value(page, 'remaining')).toHaveText('$501,115');
  // Percent spent sits beside how much of the year is gone.
  await expect(value(page, 'percentSpent')).toHaveText('43.7%');
  await expect(page.locator('[data-metric="percentSpent"]')).toContainText('With 42% of the year gone');
  await expect(page.locator('[data-metric="spent"]')).toContainText('Through 30 November 2026');
  await expect(value(page, 'linesOver')).toHaveText('2');
  await expect(page.getByTestId('partial-note')).toHaveText('2026–27 covers July to November only, and is not over yet.');

  // Spending to date is not set against all of last year as if the two were alike.
  await expect(page.locator('[data-metric="spent"]')).not.toContainText('vs');
  await expect(page.locator('[data-metric="budget"]')).toContainText('+$53,424 vs 2025–26');

  // Each department's line is judged on its own, and the two that have overspent say so in words.
  const lines = page.locator('[data-block="categoryTable"]');
  await expect(lines.getByRole('row')).toHaveCount(25);
  await expect(lines.getByRole('row', { name: /^Technology · Device repairs/ })).toContainText('−$2,430 · over');
  await expect(lines.getByRole('row', { name: /^Facilities · Emergency repairs/ })).toContainText('−$2,404 · over');
  await expect(lines.locator('.flag')).toHaveCount(2);
  await expect(page.locator('[data-block="departmentTable"]').getByRole('row', { name: /^Facilities/ })).toContainText('$399,600');

  // The chart shows the budget for months to come, and spending only where there is some.
  const chart = page.locator('[data-block="overTime"]');
  await expect(chart.getByRole('row', { name: 'November 2026 $74,200 $78,302' })).toHaveCount(1);
  await expect(chart.getByRole('row', { name: 'June 2027 $74,200 –' })).toHaveCount(1);
  await expect(page.getByTestId('facts-standsOut').getByRole('listitem').nth(1)).toContainText('2 of 24 budget lines have spent more than their budget.');
});

test('the same budget file reports by quarter and by month', async ({ page }) => {
  await open(page, 'Quarterly', sample('budget-sample.csv'));

  // The quarter's whole budget, against October and November spending.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Q4 2026');
  await expect(value(page, 'budget')).toHaveText('$222,600');
  await expect(value(page, 'spent')).toHaveText('$157,032');
  await expect(page.getByTestId('partial-note')).toContainText('October and November only');

  await page.getByRole('button', { name: 'Monthly' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('November 2026');
  await expect(value(page, 'budget')).toHaveText('$74,200');
  await expect(value(page, 'spent')).toHaveText('$78,302');
  // One row per month, dated the first, stands for the whole month.
  await expect(page.getByTestId('partial-note')).toHaveCount(0);
  await expect(page.locator('[data-metric="spent"]')).toContainText('vs October');
});

test('a budget file with no dates gives the annual report, and says why it cannot give a monthly one', async ({ page }) => {
  await open(page, 'Monthly', sample('budget-snapshot-sample.csv'));

  await expect(page.getByTestId('view-needs')).toHaveText(
    'A monthly Department Budget report needs a Month column, and this file has none matched. Choose Annual above, or go back to Data and match the column.',
  );
  await expect(page.getByTestId('key-figures')).toHaveCount(0);

  await page.getByRole('button', { name: 'Annual' }).click();
  await expect(page.getByTestId('view-needs')).toHaveCount(0);
  await expect(page.getByTestId('undated-note')).toContainText('This file has no dates');
  await expect(value(page, 'budget')).toHaveText('$890,400');
  await expect(value(page, 'spent')).toHaveText('$389,285');
  await expect(value(page, 'linesOver')).toHaveText('2');
  // Nothing to chart by month.
  await expect(page.locator('[data-block="overTime"]')).toHaveCount(0);
  await expect(page.locator('[data-block="categoryTable"]').getByRole('row')).toHaveCount(25);
});
