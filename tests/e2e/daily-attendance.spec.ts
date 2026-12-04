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
test('acceptance check 6, daily records: they become a report with a true attendance rate and no student named', async ({ page }, testInfo) => {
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

test('a later daily export adds to what is saved, matching each student and day', async ({ page }) => {
  await upload(page);
  await build(page);
  await page.getByRole('button', { name: /Step 2: Data/ }).click();
  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(daily);
  await expect(page.getByTestId('match-summary')).toHaveText('3 of 3 required columns matched');
  await expect(page.getByRole('button', { name: /^Add to (?!saved)/ })).toHaveAttribute('aria-pressed', 'true');
  // Rows can be matched, so nothing warns of a replacement.
  await expect(page.getByText('Saving will replace them')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add to saved data' }).click();

  // The same file again: every row is one already held, and none is doubled.
  const stat = (label: string) => page.locator('.stat', { hasText: label }).locator('b');
  await expect(stat('New')).toHaveText('0');
  await expect(stat('Unchanged')).toHaveText('16,080');
  await expect(stat('Total now')).toHaveText('16,080');
  await page.getByRole('button', { name: 'Build the report' }).click();
  await expect(page.locator('[data-metric="attendanceRate"]')).toContainText('4,856 of 5,040 student days');
});

test('the weekly chart keeps its three series apart in every scheme, Grayscale included', async ({ page }) => {
  await upload(page);
  await build(page);
  const chart = page.locator('[data-block="trend"]');
  const fills = () => chart.locator('svg path[fill], svg rect[fill]').evaluateAll((marks) => [...new Set(marks.map((mark) => mark.getAttribute('fill')))]);
  expect((await fills()).filter((fill) => fill?.startsWith('var(--series-'))).toEqual(['var(--series-1)', 'var(--series-2)', 'var(--series-3)']);

  await page.getByRole('button', { name: 'Grayscale', exact: true }).click();
  await expect(page.getByTestId('report-page')).toHaveAttribute('data-scheme', 'grayscale');
  // The second series is hatched; the first and third are solid greys well apart in lightness.
  await expect(chart.locator('svg pattern')).toHaveCount(1);
  const greys = await page.getByTestId('report-page').evaluate((el) => ['--series-1', '--series-2', '--series-3', '--series-4'].map((name) => getComputedStyle(el).getPropertyValue(name).trim()));
  expect(greys).toEqual(['#2B2B2B', '#8C8C8C', '#C4C4C4', '#4F4F4F']);
});

test('an edited sentence says so when the report stops writing it', async ({ page }) => {
  await upload(page);
  await build(page);
  const facts = page.getByTestId('facts-standsOut');
  const sentence = facts.getByRole('listitem').filter({ hasText: 'students missed 10% or more of their days' });
  await sentence.locator('.editable-text').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Twelve students were away for a tenth of October or more.');
  await page.getByRole('heading', { name: 'Wording' }).click();
  const edited = facts.getByRole('listitem').filter({ hasText: 'Twelve students were away' });
  await expect(edited).toContainText('Edited');

  // Raise the threshold until no student meets it: the automatic sentence is no longer written.
  await page.getByRole('button', { name: 'Change targets and rules' }).click();
  const threshold = page.locator('[data-setting="chronicThreshold"]').getByRole('spinbutton');
  // A number box can be emptied and retyped.
  await threshold.fill('');
  await expect(threshold).toHaveValue('');
  await threshold.pressSequentially('100');
  await expect(threshold).toHaveValue('100');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(value(page, 'chronicStudents')).toHaveText('0');

  await expect(edited).toContainText('The report no longer writes this from the numbers');
  await edited.getByRole('button', { name: 'Remove it' }).click();
  await expect(facts.getByRole('listitem').filter({ hasText: 'Twelve students were away' })).toHaveCount(0);
});
