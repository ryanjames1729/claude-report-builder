import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const daily = fileURLToPath(new URL('../../samples/attendance-daily-sample.csv', import.meta.url));
const value = (page: Page, metric: string) => page.locator(`[data-metric="${metric}"] .figure-value`);
/** Every last name in the made-up sample. None may reach a report unless names are turned on. */
const NAMES = /Alvarez|Brandt|Brooks|Castellan|Fischer|Haddad|Idowu|Lindqvist|Marlowe|Nakamura|Okafor|Petrov|Quinn|Raman|Sato|Whitlock/;
/** Student IDs in the sample are seven digits starting 65 to 69. */
const IDS = /\b6[5-9]\d{5}\b/;

async function upload(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: /^Attendance/ }).click();
  await page.getByRole('button', { name: 'Continue with Attendance, monthly' }).click();
  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(daily);
  await expect(page.getByTestId('recognised')).toContainText('The report will be built as Daily Attendance.');
  await expect(page.getByTestId('match-summary')).toHaveText('3 of 3 required columns matched');
}

async function build(page: Page) {
  // Student data is held for the session unless the user chooses to keep it.
  await expect(page.getByRole('button', { name: /^This session only/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.getByRole('heading', { name: 'Ready for this session' })).toBeVisible();
  await page.getByRole('button', { name: 'Build the report' }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();
}

/**
 * The expected figures are counted from samples/attendance-daily-sample.csv apart from the app
 * (tests/daily-attendance.test.ts counts them from the file's text).
 */
test('acceptance check 6: daily attendance records become a report with a true attendance rate and no student named', async ({ page }, testInfo) => {
  await upload(page);
  // The name column is left alone unless the user asks for it.
  await expect(page.getByLabel("Column for Student's name", { exact: true }).locator('option:checked')).toHaveText('Not used');
  await build(page);

  // The file stops on 20 November, so the report opens on October, the last whole month.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('October 2026');
  await expect(page.locator('.page-standfirst')).toHaveText(
    'Attendance was 96.3% in October 2026, down from 96.7% in September. Students missed 184 days between them and were late on 67.',
  );
  await expect(value(page, 'attendanceRate')).toHaveText('96.3%');
  await expect(page.locator('[data-metric="attendanceRate"]')).toContainText('4,856 of 5,040 student days');
  await expect(value(page, 'absentDays')).toHaveText('184');
  await expect(page.locator('[data-metric="absentDays"]')).toContainText('67 unexcused, 117 excused');
  await expect(value(page, 'lateDays')).toHaveText('67');
  await expect(value(page, 'noAbsence')).toHaveText('121');
  await expect(page.locator('[data-metric="noAbsence"]')).toContainText('Of 240 students');
  await expect(value(page, 'chronicStudents')).toHaveText('12');

  // Week by week, each day of the week, and the reasons recorded.
  await expect(page.locator('[data-block="rateTrend"]').getByRole('row', { name: 'Week of 19 October 2026 97.1%' })).toHaveCount(1);
  const weekdays = page.locator('[data-block="weekdayTable"]');
  await expect(weekdays.locator('tbody th')).toHaveText(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']);
  await expect(weekdays.getByRole('row', { name: /^Monday/ })).toContainText('95.8%');
  await expect(weekdays.getByRole('row', { name: /^Tuesday/ })).toContainText('97.3%');
  await expect(page.locator('[data-block="reasonTable"]').getByRole('row', { name: /^Illness/ })).toContainText('49');
  await expect(page.getByTestId('facts-standsOut')).toContainText('121 of 240 students had no absence.');

  // The file has no grade or division column, so that table is left out.
  await expect(page.locator('[data-block="groupTable"]')).toHaveCount(0);

  // No student is named or numbered, on the page or in the exported file, even with the setting on:
  // the name column was never taken from the file.
  await page.getByRole('button', { name: 'Change targets and rules' }).click();
  await page.locator('[data-setting="showStudents"]').getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('[data-block="studentTable"]')).toHaveCount(0);
  const text = await page.getByTestId('report-page').innerText();
  expect(text).not.toMatch(NAMES);
  expect(text).not.toMatch(IDS);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download web page' }).click();
  const download = await downloading;
  const path = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(path);
  const html = readFileSync(path, 'utf8');
  expect(html).not.toMatch(NAMES);
  expect(html).not.toMatch(IDS);
});

test('students are named only when the name column is matched and the setting is on', async ({ page }) => {
  await upload(page);
  await page.getByLabel("Column for Student's name", { exact: true }).selectOption({ label: 'Student Name' });
  await build(page);
  await expect(page.locator('[data-block="studentTable"]')).toHaveCount(0);
  expect(await page.getByTestId('report-page').innerText()).not.toMatch(NAMES);

  await page.getByRole('button', { name: 'Change targets and rules' }).click();
  await page.locator('[data-setting="showStudents"]').getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Done' }).click();
  const students = page.locator('[data-block="studentTable"]');
  await expect(students.getByRole('row')).toHaveCount(16);
  await expect(students.locator('tbody th').first()).toHaveText(NAMES);
});

test('the same records report by quarter and by year, and the absence codes are settings', async ({ page }) => {
  await upload(page);
  await build(page);
  await page.getByRole('button', { name: 'Quarterly' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Q4 2026');
  // October and 14 school days of November: 316 days absent in 8,400 student days.
  await expect(value(page, 'attendanceRate')).toHaveText('96.2%');
  await expect(value(page, 'absentDays')).toHaveText('316');

  // Stop counting excused absences as absences, and the rate rises.
  await page.getByRole('button', { name: 'Change targets and rules' }).click();
  const excused = page.locator('[data-setting="excusedCodes"]').getByRole('textbox');
  await excused.fill('None');
  await excused.blur();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(value(page, 'absentDays')).toHaveText('119');
  await expect(value(page, 'attendanceRate')).toHaveText('98.6%');

  await page.getByRole('button', { name: 'Annual' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('2026–27');
});
