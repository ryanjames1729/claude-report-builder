import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { expectedFigures } from '../real/expected';

// Expected figures from the real workbook are kept out of the repository. See ../real/expected.ts.
const fig = expectedFigures('retentionBrowser');

const sample = fileURLToPath(new URL('../../samples/retention-sample.csv', import.meta.url));
const workbook = fileURLToPath(new URL('../fixtures/made-up-retention.xlsx', import.meta.url));
const value = (page: Page, metric: string) => page.locator(`[data-metric="${metric}"] .figure-value`);
/** Every last name in the made-up sample. None may reach the report: the template has no field for a name. */
const NAMES = /Alvarez|Brandt|Brooks|Castellan|Fischer|Haddad|Idowu|Lindqvist|Marlowe|Nakamura|Okafor|Petrov|Quinn|Raman|Sato|Whitlock/;
/** Wording from the sample's action column, which is counted and never shown. */
const ACTIONS = /Meeting scheduled|met with the head|Tour of the next|declined a meeting|checking in each week|aid review/i;

async function start(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: /^Retention/ }).click();
  await page.getByRole('button', { name: 'Continue with Retention, whole list' }).click();
}

async function build(page: Page) {
  // Student data is held for the session unless the user chooses to keep it.
  await expect(page.getByRole('button', { name: /^This session only/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.getByRole('button', { name: 'Build the report' }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();
}

async function typeEnrolment(page: Page, enrolled: string, graduating: string, target: string) {
  await page.getByRole('button', { name: 'Change targets and rules' }).click();
  await page.getByLabel('Students enrolled this year', { exact: true }).fill(enrolled);
  await page.getByLabel('Students in the graduating class', { exact: true }).fill(graduating);
  await page.getByLabel('Enrolment target for next year', { exact: true }).fill(target);
  await page.getByRole('button', { name: 'Done' }).click();
}

/**
 * The expected figures are counted from samples/retention-sample.csv apart from the app
 * (tests/retention-report.test.ts counts them from the file's text): 52 students whose chances of
 * leaving add up to 34.05, in a made-up school of 480 with 36 graduating and a target of 470.
 */
test('a watch list becomes a retention outlook, with a forecast once enrolment is typed in', async ({ page }, testInfo) => {
  await start(page);
  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(sample);
  await expect(page.getByTestId('match-summary')).toHaveText('2 of 2 required columns matched');
  await build(page);

  // One report for the whole list, with no period to choose.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Retention outlook');
  await expect(page.getByLabel('Report period')).toHaveCount(0);
  await expect(page.getByTestId('undated-note')).toHaveText('This report counts every row in the file. The latest is dated 19 November 2026.');

  // Without enrolment the list is counted, and nothing is forecast.
  await expect(page.locator('.page-standfirst')).toHaveText(
    '52 students are on the retention watch list. Weighted by how likely each is to leave, 34.05 are projected to leave and 17.95 to return.',
  );
  await expect(value(page, 'onList')).toHaveText('52');
  await expect(page.locator('[data-metric="onList"]')).toContainText('5 have already withdrawn');
  await expect(value(page, 'projectedLeave')).toHaveText('34.05');
  await expect(page.locator('[data-metric="projectedLeave"]')).toContainText('16 marked as leaving');
  await expect(page.locator('[data-metric="rate"]')).toHaveCount(0);
  await expect(page.locator('[data-block="scenarios"]')).toHaveCount(0);
  await expect(page.locator('[data-block="range"]')).toHaveCount(0);

  // 480 enrolled less 36 graduating is 444 who could return. 34.05 of 444 is 7.7%.
  await typeEnrolment(page, '480', '36', '470');
  await expect(page.locator('.page-standfirst')).toHaveText(
    '52 students are on the retention watch list and 34.05 of them are projected to leave, which is 7.7% of the 444 students who could return. That leaves 410 returning students, so 60 new students are needed to reach 470.',
  );
  await expect(value(page, 'rate')).toHaveText('7.7%');
  await expect(value(page, 'returning')).toHaveText('410');
  await expect(value(page, 'needed')).toHaveText('60');
  // At best the 16 marked as leaving go (428 return, 42 needed); at worst all 52 (392 return, 78 needed).
  await expect(page.getByTestId('facts-range')).toContainText('only the 16 students marked as leaving go, and 428 return');
  await expect(page.getByTestId('facts-range')).toContainText('all 52 students on the list leave, and 392 return');
  await expect(page.getByTestId('facts-range')).toContainText('takes between 42 and 78 new students, with 60 the projected number');

  // The planning table: 444 less the rate's share, plus the new students.
  const scenarios = page.locator('[data-block="scenarios"]');
  await expect(scenarios.locator('thead th')).toHaveText(['Attrition', 'Students leaving', '70 new students', '80 new students', '90 new students', '100 new students']);
  // 444 − 34.05 + 70 = 479.95
  await expect(scenarios.getByRole('row', { name: /^From the watch list \(7\.7%\)/ }).locator('td')).toHaveText([/^34$/, /^480/, /^490/, /^500/, /^510/]);
  // 13%: 444 − 57.72 = 386.28, so 456, 466, 476 and 486. Only the last two reach 470.
  const thirteen = scenarios.getByRole('row', { name: /^13%/ });
  await expect(thirteen.locator('td')).toHaveText([/^58$/, /^456$/, /^466$/, /^476/, /^486/]);
  await expect(thirteen.locator('td[data-meets]')).toHaveCount(2);
  await expect(scenarios).toContainText('reaches the target of 470');

  // Where the risk is, why, and what has been done about it.
  const divisions = page.locator('[data-block="byDivision"]');
  // Two students are recorded a division ahead of their grade, so the list is shown both ways.
  await expect(divisions.getByRole('row', { name: /^Middle School/ })).toContainText('15.6');
  await expect(divisions.getByRole('row', { name: /^Lower School/ })).toContainText('10.85');
  await expect(divisions.getByRole('row', { name: /^Upper School/ })).toContainText('7.6');
  const byGrade = page.locator('[data-block="byGradeDivision"]');
  await expect(byGrade).toContainText('The watch list by the division each grade usually belongs to.');
  await expect(byGrade.getByRole('row', { name: /^Middle School/ })).toContainText('15.35');
  await expect(byGrade.getByRole('row', { name: /^Lower School/ })).toContainText('11.35');
  await expect(byGrade.getByRole('row', { name: /^Upper School/ })).toContainText('7.35');
  await expect(page.getByTestId('facts-signalFacts')).toContainText('For 2 of the 52 students, the division recorded is not the usual one for their grade');
  const grades = page.locator('[data-block="byGrade"] tbody th');
  // Grades read in order, not Grade 10 before Grade 2.
  await expect(grades.first()).toHaveText('Grade 2');
  await expect(grades.last()).toHaveText('Grade 11');
  await expect(page.locator('[data-block="bySchool"]').getByRole('row', { name: /^Northgate Academy/ })).toContainText('14');
  await expect(page.locator('[data-block="addedByMonth"]').getByRole('row', { name: /^October 2026/ })).toContainText('18');
  await expect(page.getByTestId('facts-signalFacts')).toContainText('17 families have asked for transcripts or recommendations.');
  await expect(page.getByTestId('facts-signalFacts')).toContainText('5 students on the list have already withdrawn this year.');
  await expect(page.getByTestId('facts-signalFacts')).toContainText('Northgate Academy is the school named most often, for 14 students.');

  // No student is named and no action text is shown, on the page or in the exported file.
  const text = await page.getByTestId('report-page').innerText();
  expect(text).not.toMatch(NAMES);
  expect(text).not.toMatch(ACTIONS);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download web page' }).click();
  const download = await downloading;
  const path = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(path);
  const html = readFileSync(path, 'utf8');
  expect(html).not.toMatch(NAMES);
  expect(html).not.toMatch(ACTIONS);
  expect(html).toContain('Retention outlook');
});

test('the data step offers no column for a student name', async ({ page }) => {
  await start(page);
  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(sample);
  const matching = page.getByRole('table', { name: 'Column matching' });
  await expect(matching).toContainText('Chance of leaving');
  await expect(matching).not.toContainText(/name/i);
  // The file's name columns are matched to nothing.
  for (const select of await matching.locator('select').all()) {
    await expect(select.locator('option:checked')).not.toHaveText(/^(First|Last)$/);
  }
});

test('the planning table follows the rates and numbers the user sets', async ({ page }) => {
  await start(page);
  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(sample);
  await build(page);
  await typeEnrolment(page, '480', '36', '0');
  // No target: a rate and a forecast, but no count of new students and nothing marked.
  await expect(value(page, 'rate')).toHaveText('7.7%');
  await expect(page.locator('[data-metric="needed"]')).toHaveCount(0);
  const scenarios = page.locator('[data-block="scenarios"]');
  await expect(scenarios.locator('td[data-meets]')).toHaveCount(0);
  await expect(scenarios.locator('tbody tr')).toHaveCount(7);
});

test('a workbook opens on the sheet that holds the list, not on its largest sheet', async ({ page }) => {
  await start(page);
  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(workbook);
  // The summary sheet is larger; the watch list is the one with the columns this report reads.
  await expect(page.getByLabel(/This workbook has 3 sheets/).locator('option:checked')).toHaveText('Watch List (12 rows)');
  await expect(page.getByTestId('match-summary')).toHaveText('2 of 2 required columns matched');
  await build(page);
  await expect(value(page, 'onList')).toHaveText('12');
});

// Real exports never live in the repo. Point REPORT_BUILDER_REAL_DATA at a folder that holds them.
const realDir = process.env.REPORT_BUILDER_REAL_DATA;
const realFile = (realDir && existsSync(realDir) ? readdirSync(realDir) : []).find((f) => f.endsWith('.xlsx') && /retention/i.test(f));

test('real data: the retention workbook opens on its list and names no one', async ({ page }) => {
  test.skip(!realFile, 'needs REPORT_BUILDER_REAL_DATA');
  await start(page);
  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(join(realDir!, realFile!));
  await expect(page.getByTestId('match-summary')).toHaveText('2 of 2 required columns matched');
  await expect(page.getByTestId('file-summary')).toContainText(fig<string>(0));
  await build(page);
  await expect(value(page, 'onList')).toHaveText(fig<string>(1));
  await expect(value(page, 'projectedLeave')).toHaveText(fig<string>(2));
});
