import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const absences = fileURLToPath(new URL('../../samples/attendance-absences-sample.csv', import.meta.url));
const summary = fileURLToPath(new URL('../../samples/attendance-summary-sample.csv', import.meta.url));
const value = (page: Page, metric: string) => page.locator(`[data-metric="${metric}"] .figure-value`);
/** Every last name in the made-up samples. None may reach a report unless names are turned on. */
const NAMES = /Alvarez|Brandt|Brooks|Castellan|Fischer|Haddad|Idowu|Lindqvist|Marlowe|Nakamura|Okafor|Petrov|Quinn|Raman|Sato|Whitlock/;

/** Every attendance file goes in through the one Attendance choice. The app works out which report it is. */
async function load(page: Page, report: string, file: string, required: number) {
  await page.goto('./');
  await page.getByRole('button', { name: /^Attendance/ }).click();
  await page.getByRole('button', { name: 'Continue with Attendance, monthly' }).click();
  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(file);
  await expect(page.getByTestId('recognised')).toContainText(`The report will be built as ${report}.`);
  await expect(page.getByTestId('match-summary')).toHaveText(`${required} of ${required} required columns matched`);
  // Student data is held for the session unless the user chooses to keep it.
  await expect(page.getByRole('button', { name: /^This session only/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.getByRole('heading', { name: 'Ready for this session' })).toBeVisible();
  await page.getByRole('button', { name: 'Build the report' }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();
}

async function enterEnrollment(page: Page) {
  await page.getByRole('button', { name: 'Change targets and rules' }).click();
  for (const [division, students] of [['Lower School', '121'], ['Middle School', '51'], ['Upper School', '68']]) {
    await page.getByLabel(`Students enrolled in each division: ${division}`).fill(students);
  }
  await expect(page.getByTestId('amounts-waiting')).toHaveCount(0);
  await page.getByRole('button', { name: 'Done' }).click();
}

/**
 * The expected figures are counted from the sample files apart from the app
 * (tests/attendance.test.ts counts them from the files' text).
 */
test('acceptance check 6, a list of absences: it becomes a report by division and grade, with no student named', async ({ page }, testInfo) => {
  await load(page, 'Division Attendance', absences, 4);

  // The file stops on 20 November, so the report opens on October, the last whole month.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('October 2026');
  await expect(page.locator('.page-standfirst')).toHaveText(
    '119 students were absent for 184 days between them in October 2026, and there were 67 days with a tardy.',
  );
  await expect(value(page, 'absentDays')).toHaveText('184');
  await expect(page.locator('[data-metric="absentDays"]')).toContainText('67 of them unexcused');
  await expect(value(page, 'tardyDays')).toHaveText('67');
  await expect(value(page, 'studentsAbsent')).toHaveText('119');
  await expect(value(page, 'chronicStudents')).toHaveText('12');
  await expect(page.locator('[data-metric="chronicStudents"]')).toContainText('of 21 school days');

  // Each division, and each grade in grade order.
  const divisions = page.locator('[data-block="divisionTable"]');
  await expect(divisions.getByRole('row', { name: /^Lower School/ })).toContainText('90');
  await expect(divisions.getByRole('row', { name: /^Middle School/ })).toContainText('33');
  await expect(divisions.getByRole('row', { name: /^Upper School/ })).toContainText('61');
  await expect(page.locator('[data-block="gradeTable"] tbody th')).toHaveText([
    'Junior Kindergarten', 'Kindergarten',
    ...Array.from({ length: 12 }, (_, i) => `Grade ${i + 1}`),
  ]);
  await expect(page.locator('[data-block="gradeTable"]').getByRole('row', { name: /^Grade 9/ })).toContainText('20');

  // A weekly trend, the days of the week in their own order, and the reasons recorded.
  await expect(page.locator('[data-block="trend"]').getByRole('row', { name: /^Week of 12 October 2026 34/ })).toHaveCount(1);
  await expect(page.locator('[data-block="weekdayBars"] tbody th')).toHaveText(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']);
  await expect(page.locator('[data-block="reasonTable"]').getByRole('row', { name: /^Illness/ })).toHaveCount(1);

  // Students are counted. None is named on the page or in the exported file.
  await expect(page.locator('[data-block="studentTable"]')).toHaveCount(0);
  expect(await page.getByTestId('report-page').innerText()).not.toMatch(NAMES);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download web page' }).click();
  const download = await downloading;
  const path = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(path);
  expect(readFileSync(path, 'utf8')).not.toMatch(NAMES);
});

test('a list of absences gives an attendance rate once enrolment is typed in', async ({ page }) => {
  await load(page, 'Division Attendance', absences, 4);

  // The file says who was away, not who was here, so there is no rate to start with.
  await expect(page.locator('[data-metric="attendanceRate"]')).toHaveCount(0);
  await expect(page.locator('[data-block="rateTrend"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Change targets and rules' }).click();
  await expect(page.getByTestId('amounts-waiting')).toContainText('Lower School');
  await page.getByRole('button', { name: 'Done' }).click();

  await enterEnrollment(page);

  // 184 days absent out of 240 students over 21 school days.
  await expect(value(page, 'attendanceRate')).toHaveText('96.3%');
  await expect(page.locator('[data-metric="attendanceRate"]')).toContainText('240 students enrolled, 21 school days');
  await expect(page.locator('.page-standfirst')).toContainText('Attendance was 96.3% in October 2026.');
  const divisions = page.locator('[data-block="divisionTable"]');
  await expect(divisions.getByRole('row', { name: /^Lower School/ })).toContainText('96.5%');
  await expect(divisions.getByRole('row', { name: /^Middle School/ })).toContainText('96.9%');
  await expect(divisions.getByRole('row', { name: /^Upper School/ })).toContainText('95.7%');
  await expect(page.locator('[data-block="rateTrend"]').getByRole('row', { name: 'Week of 12 October 2026 96.5%' })).toHaveCount(1);
  await expect(page.getByTestId('facts-standsOut')).toContainText('Upper School had the lowest attendance rate, 95.7%.');

  // The numbers are kept with the report, and follow it to the quarter.
  await page.getByRole('button', { name: 'Quarterly' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Q4 2026');
  await expect(value(page, 'attendanceRate')).toHaveText(/^9\d\.\d%$/);
});

test('students are named only when the setting is turned on', async ({ page }) => {
  await load(page, 'Division Attendance', absences, 4);
  await expect(page.locator('[data-block="studentTable"]')).toHaveCount(0);

  await page.getByRole('button', { name: 'Change targets and rules' }).click();
  await page.locator('[data-setting="showStudents"]').getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Done' }).click();

  const students = page.locator('[data-block="studentTable"]');
  await expect(students.getByRole('row')).toHaveCount(16);
  await expect(students.locator('tbody th').first()).toHaveText(/^\w+, \w+$/);
  await expect(students.locator('tbody th').first()).toHaveText(NAMES);
});

test('the chronic-absence line is a setting', async ({ page }) => {
  await load(page, 'Division Attendance', absences, 4);
  await expect(value(page, 'chronicStudents')).toHaveText('12');

  await page.getByRole('button', { name: 'Change targets and rules' }).click();
  await page.getByLabel('Chronic absence starts at').fill('20');
  await page.getByRole('button', { name: 'Done' }).click();
  expect(Number(await value(page, 'chronicStudents').innerText())).toBeLessThan(12);
  await expect(page.getByTestId('facts-standsOut')).toContainText('missed 20% or more of the 21 school days');
});

test('a file of totals per student becomes an attendance summary', async ({ page }, testInfo) => {
  await load(page, 'Attendance Summary', summary, 3);

  // The file has no dates, so there is one report for the whole file and no period to choose.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Attendance summary');
  await expect(page.getByTestId('undated-note')).toBeVisible();
  await expect(page.getByLabel('Report period')).toHaveCount(0);

  // 3,228 of 3,360 student days attended.
  await expect(value(page, 'dailyRate')).toHaveText('96.1%');
  await expect(page.locator('[data-metric="dailyRate"]')).toContainText('3,228 of 3,360 student days');
  await expect(value(page, 'absentTotal')).toHaveText('132');
  await expect(page.locator('[data-metric="absentTotal"]')).toContainText('52 unexcused, 80 excused');
  await expect(value(page, 'tardyTotal')).toHaveText('38');
  await expect(value(page, 'noAbsence')).toHaveText('156');
  await expect(value(page, 'chronicStudents')).toHaveText('27');
  await expect(value(page, 'classesMissed')).toHaveText('364');
  await expect(page.locator('[data-block="bandTable"] tbody th')).toHaveText(['100%', '90 to 99%', '80 to 89%', 'Below 80%']);
  await expect(page.locator('[data-block="bandTable"]').getByRole('row', { name: /^100%/ })).toContainText('156');

  // The name column is never taken from the file, so no report can show one.
  expect(await page.getByTestId('report-page').innerText()).not.toMatch(NAMES);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download web page' }).click();
  const download = await downloading;
  const path = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(path);
  expect(readFileSync(path, 'utf8')).not.toMatch(NAMES);
});
