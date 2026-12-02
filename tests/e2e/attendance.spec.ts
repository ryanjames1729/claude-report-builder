import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const sample = fileURLToPath(new URL('../../samples/attendance-sample.csv', import.meta.url));
const value = (page: Page, metric: string) => page.locator(`[data-metric="${metric}"] .figure-value`);
/** Every student ID in the sample looks like S-1042. */
const STUDENT_ID = /S-\d{4}/;

async function open(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: /^Division Attendance/ }).click();
  await page.getByRole('button', { name: 'Continue with Division Attendance, monthly' }).click();
  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(sample);
  await expect(page.getByTestId('match-summary')).toHaveText('3 of 3 required columns matched');
  // Student data is held for the session unless the user chooses to keep it.
  await expect(page.getByRole('button', { name: /^This session only/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.getByRole('heading', { name: 'Ready for this session' })).toBeVisible();
}

/**
 * The expected figures are counted from samples/attendance-sample.csv apart from the app
 * (tests/attendance.test.ts counts them from the file's text).
 */
test('acceptance check 6: an attendance file becomes a report by division and grade, with no student named', async ({ page }, testInfo) => {
  await open(page);

  await page.getByRole('button', { name: 'Build the report' }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();

  // The file stops on 20 November, so the report opens on October, the last whole month.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('October 2026');
  await expect(page.locator('.page-standfirst')).toContainText('Attendance was 96.2% in October 2026, up from 95.8% in September 2026.');
  await expect(value(page, 'attendanceRate')).toHaveText('96.2%');
  await expect(value(page, 'absences')).toHaveText('96');
  await expect(value(page, 'tardies')).toHaveText('41');
  await expect(value(page, 'chronicStudents')).toHaveText('10');
  await expect(page.locator('[data-metric="chronicStudents"]')).toContainText('of 120 students');

  // A rate for each division.
  const divisions = page.locator('[data-block="divisionTable"]');
  await expect(divisions.getByRole('row', { name: /^Lower School/ })).toContainText('97.2%');
  await expect(divisions.getByRole('row', { name: /^Middle School/ })).toContainText('96.3%');
  await expect(divisions.getByRole('row', { name: /^Upper School/ })).toContainText('94.4%');

  // Absences and tardies by grade, in grade order.
  const grades = page.locator('[data-block="gradeTable"] tbody th');
  await expect(grades).toHaveText(['K', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']);
  await expect(page.locator('[data-block="gradeTable"]').getByRole('row', { name: /^12/ })).toContainText('13');

  // A weekly trend, and the days of the week in their own order.
  const trend = page.locator('[data-block="trend"]');
  await expect(trend.getByRole('row', { name: 'Week of 12 October 2026 97.1%' })).toHaveCount(1);
  await expect(trend.locator('.chart-tick').first()).toHaveText('90%');
  await expect(page.locator('[data-block="weekdayBars"] tbody th')).toHaveText(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']);

  // Students are counted. None is named on the page or in the exported file.
  await expect(page.locator('[data-block="studentTable"]')).toHaveCount(0);
  expect(await page.getByTestId('report-page').innerText()).not.toMatch(STUDENT_ID);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download web page' }).click();
  const download = await downloading;
  const path = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(path);
  expect(readFileSync(path, 'utf8')).not.toMatch(STUDENT_ID);
});

test('students are named only when the setting is turned on', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Build the report' }).click();
  await expect(page.locator('[data-block="studentTable"]')).toHaveCount(0);

  await page.getByRole('button', { name: 'Change targets and rules' }).click();
  await page.locator('[data-setting="showStudents"]').getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Done' }).click();

  const students = page.locator('[data-block="studentTable"]');
  await expect(students.getByRole('row')).toHaveCount(16);
  await expect(students.locator('tbody th').first()).toHaveText(STUDENT_ID);
});

test('the chronic-absence line is a setting, and the report by quarter follows it', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Build the report' }).click();
  await page.getByRole('button', { name: 'Quarterly' }).click();

  // October and November so far.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Q4 2026');
  const before = Number(await value(page, 'chronicStudents').innerText());

  await page.getByRole('button', { name: 'Change targets and rules' }).click();
  await page.getByLabel('Chronic absence starts at').fill('20');
  await page.getByRole('button', { name: 'Done' }).click();
  const after = Number(await value(page, 'chronicStudents').innerText());
  expect(after).toBeLessThan(before);
  await expect(page.getByTestId('facts-standsOut')).toContainText('missed 20% or more of their days');
});
