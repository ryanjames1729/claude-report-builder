import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const sample = (name: string) => fileURLToPath(new URL(`../../samples/${name}`, import.meta.url));
const value = (page: Page, metric: string) => page.locator(`[data-metric="${metric}"] .figure-value`);

async function build(page: Page, template: RegExp, continueLabel: string, file: string) {
  await page.goto('./');
  await page.getByRole('button', { name: template }).click();
  await page.getByRole('button', { name: continueLabel }).click();
  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(file);
  await expect(page.getByTestId('match-summary')).toBeVisible();
}

async function saveAndOpen(page: Page) {
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.getByRole('button', { name: 'Build the report' }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();
}

test('acceptance check 4: a spreadsheet that has nothing to do with tickets becomes a report', async ({ page }) => {
  await build(page, /^Any spreadsheet/, 'Continue with Any spreadsheet, monthly', sample('generic-sample.csv'));

  // Its two required columns are found by name; the optional amount and ID are too.
  await expect(page.getByTestId('match-summary')).toHaveText('2 of 2 required columns matched');
  await expect(page.getByLabel('Column for Date', { exact: true }).locator('option:checked')).toHaveText('Date');
  await expect(page.getByLabel('Column for Category', { exact: true }).locator('option:checked')).toHaveText('Category');
  await expect(page.getByLabel('Column for Amount', { exact: true }).locator('option:checked')).toHaveText('Cost');
  await expect(page.getByRole('note')).toHaveCount(0);
  await saveAndOpen(page);

  // The file runs to 31 March, and a date with no time counts as the whole day, so March is finished.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('March 2027');
  await expect(page.getByTestId('partial-note')).toHaveCount(0);
  await expect(value(page, 'entries')).toHaveText('35');
  await expect(value(page, 'categories')).toHaveText('7');
  await expect(value(page, 'amountTotal')).toHaveText('10,343');
  await expect(page.locator('[data-metric="entries"]')).toContainText('+17 vs February');

  // A trend chart, a category breakdown, and a comparison with the period before.
  await expect(page.locator('figcaption').nth(0)).toHaveText('Fig. 1 · Entries by month.');
  await expect(page.locator('[data-block="trend"]').getByRole('row', { name: 'March 2027 35' })).toHaveCount(1);
  await expect(page.locator('figcaption').nth(1)).toHaveText('Fig. 2 · Entries by category, March against February.');
  const table = page.locator('[data-block="categoryTable"]');
  await expect(table.getByRole('columnheader', { name: 'Feb ’27' })).toBeVisible();
  await expect(table.getByRole('row').nth(1)).toContainText('Plumbing');
  await expect(page.getByTestId('facts-standsOut').getByRole('listitem').first()).toContainText('Plumbing is the largest category at 8 entries');
});

test('the same file reports by quarter and by year', async ({ page }) => {
  await build(page, /^Any spreadsheet/, 'Continue with Any spreadsheet, monthly', sample('generic-sample.csv'));
  await saveAndOpen(page);

  await page.getByRole('button', { name: 'Quarterly' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Q1 2027');
  await expect(value(page, 'entries')).toHaveText('78');
  await expect(value(page, 'amountTotal')).toHaveText('25,693');
  await expect(page.locator('[data-metric="entries"]')).toContainText('+15 vs Q4');
  await expect(page.locator('figcaption').first()).toHaveText('Fig. 1 · Entries by quarter.');

  await page.getByRole('button', { name: 'Annual' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('2026–27');
  await expect(value(page, 'entries')).toHaveText('257');
  await expect(page.getByTestId('partial-note')).toHaveText('2026–27 covers July to March only, and is not over yet.');
  await expect(page.getByLabel('Report period').locator('option')).toHaveText(['2026–27 (so far)', '2025–26']);
});

test('what needs a column the file lacks is left off, not shown empty', async ({ page }) => {
  await build(page, /^Any spreadsheet/, 'Continue with Any spreadsheet, monthly', sample('generic-sample.csv'));
  await page.getByLabel('Column for Amount', { exact: true }).selectOption({ label: 'Not used' });
  await saveAndOpen(page);

  await expect(value(page, 'entries')).toHaveText('35');
  await expect(page.locator('[data-metric="amountTotal"]')).toHaveCount(0);
  await expect(page.locator('[data-block="amountTable"]')).toHaveCount(0);
  await expect(page.getByTestId('facts-standsOut').getByRole('listitem')).toHaveCount(1);
});

test('acceptance check 7: IT Tickets switches between monthly, quarterly and annual without reloading the file', async ({ page }) => {
  await build(page, /^IT Tickets/, 'Continue with IT Tickets, monthly', sample('tickets-sample-next.csv'));
  await saveAndOpen(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('IT Tickets: February 2027');

  await page.getByRole('button', { name: 'Quarterly' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('IT Tickets: Q1 2027');
  await expect(page.getByTestId('partial-note')).toHaveText('Q1 2027 covers January and February only, and is not over yet.');
  await expect(value(page, 'openedPerMonth')).toHaveText('72');
  await expect(page.locator('[data-metric="openedPerMonth"]')).toContainText('144 in January and February');
  await expect(page.locator('[data-metric="openAtEnd"]')).toContainText('on 28 February 2027');
  await expect(value(page, 'closedByPartner')).toHaveText('68.8%');
  await expect(page.locator('[data-metric="closedByPartner"]')).toContainText('Closed by Service desk');

  // The scorecard has a row per quarter and says which months a part-quarter holds.
  const scorecard = page.locator('[data-block="scorecard"]');
  await expect(scorecard.getByRole('row')).toHaveCount(5);
  await expect(scorecard.getByRole('row').last()).toContainText('Jan–Feb only');
  // The team table has a row per quarter and team.
  await expect(page.locator('[data-block="teams"]').getByRole('row')).toHaveCount(9);
  // The heat table shades its cells and still prints every number.
  const heat = page.locator('[data-block="topicHeat"]');
  await expect(heat.getByRole('columnheader', { name: /Q1 ’27 \(Jan–Feb\)/ })).toBeVisible();
  expect(await heat.locator('.heat-cell[style*="color-mix"]').count()).toBeGreaterThan(10);
  await expect(heat.getByRole('row', { name: /^Printing & copiers 37 69 40 32/ })).toHaveCount(1);

  await page.getByRole('button', { name: 'Annual' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('IT Tickets: 2026–27');
  await expect(page.getByTestId('partial-note')).toHaveText('2026–27 covers July to February only, and is not over yet.');
  // 46 + 156 + 189 + 80 + 55 + 39 + 68 + 76, the months July to February.
  await expect(page.locator('[data-metric="openedPerMonth"]')).toContainText('709 in July to February');

  await page.getByRole('button', { name: 'Monthly' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('IT Tickets: February 2027');
});

test('a quarterly report keeps its own wording, apart from the monthly one', async ({ page }) => {
  await build(page, /^IT Tickets/, 'Continue with IT Tickets, monthly', sample('tickets-sample-next.csv'));
  await saveAndOpen(page);
  await page.getByRole('button', { name: 'Quarterly' }).click();
  const title = page.locator('[data-edit="title"] .editable-text');
  await title.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Winter review');
  await page.getByRole('heading', { name: 'Wording' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Winter review');

  await page.getByRole('button', { name: 'Monthly' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('IT Tickets: February 2027');
  await page.getByRole('button', { name: 'Quarterly' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Winter review');
});
