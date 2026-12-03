import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const sample = (name: string) => fileURLToPath(new URL(`../../samples/${name}`, import.meta.url));
const daily = sample('attendance-daily-sample.csv');
const absences = sample('attendance-absences-sample.csv');
const summary = sample('attendance-summary-sample.csv');
const budget = sample('budget-sample.csv');

const KINDS = [
  {
    file: daily,
    name: 'Daily Attendance',
    looksLike: 'This looks like daily attendance records, with one row per student per day.',
    required: 3,
    period: 'Quarterly',
  },
  {
    file: absences,
    name: 'Division Attendance',
    looksLike: 'This looks like a list of absences and tardies, with one row per absence.',
    required: 4,
    period: 'Quarterly',
  },
  {
    file: summary,
    name: 'Attendance Summary',
    looksLike: 'This looks like a summary with one row of totals per student.',
    required: 3,
    period: 'Whole file',
  },
];

async function start(page: Page, period = 'Quarterly') {
  await page.goto('./');
  await page.getByRole('button', { name: /^Attendance/ }).click();
  await page.getByRole('button', { name: new RegExp(`^${period}`) }).click();
  await page.getByRole('button', { name: `Continue with Attendance, ${period.toLowerCase()}` }).click();
  await expect(page.getByRole('heading', { name: 'Add your data' })).toBeVisible();
}

const add = (page: Page, file: string) => page.getByLabel('Choose a CSV or Excel file').setInputFiles(file);

async function saveAndBuild(page: Page) {
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.getByRole('button', { name: 'Build the report' }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();
}

test('step 1 offers attendance as one choice, not one per kind of file', async ({ page }) => {
  await page.goto('./');
  const card = page.getByRole('button', { name: /^Attendance/ });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('Reads 3 kinds of file');
  for (const { name } of KINDS) await expect(page.getByRole('button', { name: new RegExp(`^${name}`) })).toHaveCount(0);

  await card.click();
  for (const period of ['Monthly', 'Quarterly', 'Annual']) {
    await expect(page.getByRole('button', { name: new RegExp(`^${period}`) })).toBeVisible();
  }
});

for (const kind of KINDS) {
  test(`${kind.name} is recognised from its columns`, async ({ page }) => {
    await start(page);
    // Before a file is added, nothing says which kind it will be.
    await expect(page.getByTestId('report-type')).toHaveText('Attendance · Quarterly');
    await expect(page.getByTestId('recognised')).toHaveCount(0);

    await add(page, kind.file);
    await expect(page.getByTestId('recognised')).toContainText(kind.looksLike);
    await expect(page.getByTestId('recognised')).toContainText(`The report will be built as ${kind.name}.`);
    await expect(page.getByLabel('Read this file as').locator('option:checked')).toContainText(kind.name);
    await expect(page.getByTestId('report-type')).toHaveText(`${kind.name} · ${kind.period}`);
    await expect(page.getByTestId('match-summary')).toHaveText(
      `${kind.required} of ${kind.required} required columns matched`,
    );
    await saveAndBuild(page);
  });
}

test('replacing the file with another kind changes the report to match', async ({ page }) => {
  await start(page);
  await add(page, summary);
  await expect(page.getByTestId('report-type')).toHaveText('Attendance Summary · Whole file');
  await expect(page.getByTestId('recognised')).toContainText('It is reported as "Whole file"');

  // The period asked for on step 1 comes back once a file that has dates is added.
  await add(page, daily);
  await expect(page.getByTestId('report-type')).toHaveText('Daily Attendance · Quarterly');
  await add(page, absences);
  await expect(page.getByTestId('report-type')).toHaveText('Division Attendance · Quarterly');
  await expect(page.getByTestId('match-summary')).toHaveText('4 of 4 required columns matched');

  await saveAndBuild(page);
  await expect(page.locator('[data-metric="absentDays"] .figure-value')).not.toHaveText('–');
});

test('a file that is not attendance is not guessed at, and the user can say what it is', async ({ page }) => {
  await start(page, 'Monthly');
  await add(page, budget);
  const notice = page.getByTestId('recognised');
  await expect(notice).toContainText('This file does not look like any of the 3 kinds this report reads.');
  await expect(notice).toContainText('It is being read as Daily Attendance.');
  await expect(page.getByRole('button', { name: 'Save and continue' })).toBeDisabled();

  await page.getByLabel('Read this file as').selectOption({ label: 'Attendance Summary: a summary with one row of totals per student' });
  await expect(notice).toContainText('It is being read as Attendance Summary.');
  await expect(page.getByTestId('report-type')).toHaveText('Attendance Summary · Whole file');
  await expect(page.getByTestId('match-summary')).toHaveText('3 required columns still need a match');
});

test('the user can overrule what was recognised', async ({ page }) => {
  await start(page, 'Monthly');
  await add(page, daily);
  await expect(page.getByTestId('report-type')).toHaveText('Daily Attendance · Monthly');

  await page.getByLabel('Read this file as').selectOption({ label: 'Division Attendance: a list of absences and tardies, with one row per absence' });
  await expect(page.getByTestId('report-type')).toHaveText('Division Attendance · Monthly');
  // The daily records have no grade or absence type columns, so the app asks for them.
  await expect(page.getByTestId('match-summary')).toHaveText('2 required columns still need a match');
  await expect(page.getByRole('button', { name: 'Save and continue' })).toBeDisabled();

  await page.getByLabel('Read this file as').selectOption({ label: 'Daily Attendance: daily attendance records, with one row per student per day' });
  await expect(page.getByTestId('match-summary')).toHaveText('3 of 3 required columns matched');
});

test('saved attendance data of any kind can be opened again from the one choice', async ({ page }) => {
  await start(page, 'Monthly');
  await add(page, summary);
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.getByRole('button', { name: 'Add another file' }).click();

  // With no file, the next one could be any kind, so the label goes back to the shared name.
  await expect(page.getByTestId('report-type')).toHaveText('Attendance · Monthly');
  const saved = page.getByRole('region', { name: 'Already saved' });
  await expect(saved.getByRole('heading', { name: 'Attendance summary' })).toBeVisible();

  // The report follows the data: the saved summary opens as a summary, not as daily records.
  await saved.getByRole('button', { name: 'Build the report from this' }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Attendance summary');
  await expect(page.locator('[data-metric="dailyRate"] .figure-value')).toHaveText('96.1%');
});
