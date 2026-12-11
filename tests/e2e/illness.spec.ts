import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Illness Tracking, acceptance checks 18 to 22. The workbook is samples/illness-tracking-sample.xlsx,
 * made up by scripts/make-illness-sample.ts, whose header says what its rows are built to show.
 * The expected figures are counted from the workbook apart from the app in tests/illness.test.ts.
 */
const workbook = fileURLToPath(new URL('../../samples/illness-tracking-sample.xlsx', import.meta.url));
const value = (page: Page, metric: string) => page.locator(`[data-metric="${metric}"] .figure-value`);
const block = (page: Page, id: string) => page.locator(`[data-block="${id}"]`);
/** Every name in the sample is "Example Person N" and every note starts "Made-up note". Neither may reach the app. */
const PERSONAL = /Example Person|Made-up note/;
/** Words that are only in the workbook: if one is in browser storage, something from the file was kept. */
const FROM_THE_FILE = /Example Person|Made-up note|Bridge class|Tummy ache|Flu A|families/;

/** The body rows of a table, each as its cells with one space between. */
async function rows(table: Locator): Promise<string[]> {
  return (await table.locator('tbody tr').allInnerTexts()).map((row) => row.replace(/\s+/g, ' ').trim());
}

async function addWorkbook(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: /^Illness Tracking/ }).click();
  await page.getByRole('button', { name: 'Continue with Illness Tracking, monthly' }).click();
  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(workbook);
  await expect(page.getByTestId('file-summary')).toContainText('61 rows · 4 columns');
}

/** Builds the report and turns to November 2026, the busiest month in the sample. */
async function november(page: Page) {
  await addWorkbook(page);
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.getByRole('button', { name: 'Build the report' }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();
  await page.getByLabel('Report period').selectOption({ label: 'November 2026' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Illness Tracking: November 2026');
}

async function openRules(page: Page) {
  await page.getByRole('button', { name: 'Change targets and rules' }).click();
}

/** Adds a keyword to the end of one rule's list, the way a person would type it. */
async function addKeyword(page: Page, setting: string, rule: string, keyword: string) {
  const input = page.locator(`[data-setting="${setting}"]`).getByLabel(`Keywords for ${rule}`, { exact: true });
  await input.fill(`${await input.inputValue()}, ${keyword}`);
  await input.press('Enter');
}

/** Everything the browser holds for this site: every store of every database, and both key-value stores. */
async function everythingStored(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const held: Record<string, unknown> = { local: { ...localStorage }, session: { ...sessionStorage } };
    for (const { name } of await indexedDB.databases()) {
      if (!name) continue;
      const request = indexedDB.open(name);
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      for (const store of Array.from(db.objectStoreNames)) {
        held[`${name}/${store}`] = await new Promise<unknown[]>((resolve, reject) => {
          const read = db.transaction(store).objectStore(store).getAll();
          read.onsuccess = () => resolve(read.result);
          read.onerror = () => reject(read.error);
        });
      }
      db.close();
    }
    return JSON.stringify(held);
  });
}

test('acceptance check 18: the nurses’ workbook loads as it is kept', async ({ page }) => {
  await addWorkbook(page);

  // Every month's tab is read as one set of rows, and the tab set up for next month is named as left out.
  await expect(page.getByTestId('tabs-read')).toHaveText(
    'Read 5 tabs as one set of rows: August, September, October, November and December. Left out: January has no rows yet.',
  );
  // The joined rows are all there is to choose: a tab as it is would bring its name and notes columns.
  await expect(page.getByLabel(/Which one holds the data/)).toHaveCount(0);

  // "Diagnosis" on the first tab and "Diagnosis/Symptoms" on the rest are one column, with nothing to fix.
  await expect(page.getByTestId('match-summary')).toHaveText('2 of 2 required columns matched');
  await expect(page.getByLabel('Column for Date notified', { exact: true }).locator('option:checked')).toHaveText('Date notified');
  await expect(page.getByLabel('Column for Diagnosis or symptoms', { exact: true }).locator('option:checked')).toHaveText('Diagnosis or symptoms');
  await expect(page.getByLabel('Column for Grade', { exact: true }).locator('option:checked')).toHaveText('Grade');
  await expect(page.getByLabel('Column for Notification email', { exact: true }).locator('option:checked')).toHaveText('Notification email');

  // There are four things to match and no more: nothing a name or a note could be matched to.
  await expect(page.getByLabel(/^Column for /)).toHaveCount(4);
  await expect(page.getByLabel('Column for Grade', { exact: true }).locator('option')).toHaveText([
    'Not used',
    'Date notified',
    'Diagnosis or symptoms',
    'Grade',
    'Notification email',
  ]);
  expect(await page.locator('body').innerText()).not.toMatch(PERSONAL);

  // The rows shown as read hold the four columns and nothing else.
  await page.getByText('Show the first 8 rows as read').click();
  const preview = page.getByRole('region', { name: 'First rows of your file' });
  await expect(preview.locator('thead th')).toHaveText(['Date notified', 'Diagnosis or symptoms', 'Grade', 'Notification email']);
  await expect(preview.locator('tbody tr')).toHaveCount(8);
  expect(await page.locator('body').innerText()).not.toMatch(PERSONAL);
});

/** A made-up log of two entries as a CSV, with a name and a note on each row. */
const csv = (headings: string) => ({
  name: 'made-up-log.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(
    `Made-up Illness Log\n${headings}\n2026-11-02,K,Example Person 91,Fever,No,Made-up note: one\n2026-11-03,2nd,Example Person 92,Head lice,Y,Made-up note: two\n`,
  ),
});

test('a file of one sheet is read the same way: no name or notes column is offered or shown', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: /^Illness Tracking/ }).click();
  await page.getByRole('button', { name: 'Continue with Illness Tracking, monthly' }).click();
  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(csv('Date Notified,Grade,Student,Diagnosis,Notification Email?,Notes'));

  // Six columns in the file, four in what the report reads. One sheet, so nothing is said about tabs.
  await expect(page.getByTestId('file-summary')).toContainText('2 rows · 4 columns');
  await expect(page.getByTestId('tabs-read')).toHaveCount(0);
  await expect(page.getByTestId('match-summary')).toHaveText('2 of 2 required columns matched');
  await expect(page.getByLabel('Column for Diagnosis or symptoms', { exact: true }).locator('option')).toHaveText([
    'Choose a column',
    'Date notified',
    'Diagnosis or symptoms',
    'Grade',
    'Notification email',
  ]);
  await page.getByText('Show the first 2 rows as read').click();
  await expect(page.getByRole('region', { name: 'First rows of your file' }).locator('thead th')).toHaveCount(4);
  expect(await page.locator('body').innerText()).not.toMatch(PERSONAL);
});

test('a file whose headings the report does not know is matched by hand, and shows only what was matched', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: /^Illness Tracking/ }).click();
  await page.getByRole('button', { name: 'Continue with Illness Tracking, monthly' }).click();
  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(csv('When,Class,Student,Dx,Told families,Notes'));

  // Nothing is matched, so no row is shown: any of these columns could be the name.
  await expect(page.getByTestId('match-summary')).toHaveText('2 required columns still need a match');
  await expect(page.getByText(/Show the first \d+ rows as read/)).toHaveCount(0);
  expect(await page.locator('body').innerText()).not.toMatch(PERSONAL);

  // Matched by hand, the rows shown hold the matched columns only.
  await page.getByLabel('Column for Date notified', { exact: true }).selectOption({ label: 'When' });
  await page.getByLabel('Column for Diagnosis or symptoms', { exact: true }).selectOption({ label: 'Dx' });
  await expect(page.getByTestId('match-summary')).toHaveText('2 of 2 required columns matched');
  await page.getByText('Show the first 2 rows as read').click();
  await expect(page.getByRole('region', { name: 'First rows of your file' }).locator('thead th')).toHaveText(['When', 'Dx']);
  expect(await page.locator('body').innerText()).not.toMatch(PERSONAL);
});

test('acceptance check 19: the figures for the busiest month match a hand count', async ({ page }) => {
  await november(page);

  await expect(page.locator('.page-standfirst')).toHaveText('The nurses logged 24 illness entries in November, up from 14 in October. Clusters to watch: 1.');
  await expect(value(page, 'entries')).toHaveText('24');
  await expect(page.locator('[data-metric="entries"]')).toContainText('+10 vs October');
  await expect(value(page, 'studentEntries')).toHaveText('22');
  await expect(page.locator('[data-metric="studentEntries"]')).toContainText('+10 vs October');
  await expect(value(page, 'staffEntries')).toHaveText('2');
  await expect(page.locator('[data-metric="staffEntries"]')).toContainText('No change from October');
  await expect(value(page, 'notifiedEntries')).toHaveText('4');
  await expect(page.locator('[data-metric="notifiedEntries"]')).toContainText('17% of entries');
  await expect(value(page, 'clusters')).toHaveText('1');

  // Week by week. A week is shown whole, so the last one runs into December.
  await expect(block(page, 'trend').getByRole('row', { name: 'Week of 9 November 2026 8' })).toHaveCount(1);
  await expect(block(page, 'trend').getByRole('row', { name: 'Week of 16 November 2026 5' })).toHaveCount(1);

  // Each illness group: November, October, and how many a notification covered.
  expect(await rows(block(page, 'illnessTable'))).toEqual([
    'Flu 8 2 3',
    'Cough and cold 3 1 0',
    'Fever 3 2 0',
    'Other or not stated 3 2 0',
    'Strep 3 1 0',
    'COVID 1 1 0',
    'Lice 1 0 1',
    'Not infectious 1 0 0',
    'Stomach illness 1 4 0',
  ]);
  // Each grade, the same three columns. "2nd " and "2nd" are one grade, and "MS Staff" and "Staff" are staff.
  expect(await rows(block(page, 'gradeTable'))).toEqual([
    'Grade 2 4 1 3',
    'Grade 5 3 1 0',
    'Grade 1 2 1 1',
    'Grade 3 2 1 0',
    'Grade 6 2 0 0',
    'Kindergarten 2 3 0',
    'Staff 2 2 0',
    'Grade 10 1 0 0',
    'Grade 4 1 1 0',
    'Grade 7 1 1 0',
    'Grade 8 1 1 0',
    'Grade 9 1 0 0',
    'Other 1 0 0',
    'Pre-K 1 0 0',
  ]);
  // Each division: entries, for students, for staff, notified.
  expect(await rows(block(page, 'divisionTable'))).toEqual([
    'Lower School 15 15 0 4',
    'Middle School 5 4 1 0',
    'Upper School 2 2 0 0',
    'No division given 1 0 1 0',
    'Other 1 1 0 0',
  ]);
  await expect(block(page, 'illnessByGrade').getByRole('row', { name: /^Grade 2 4 0 0 0 0 0 0 4$/ })).toHaveCount(1);
  await expect(block(page, 'illnessByGrade').getByRole('row', { name: /^Total 8 3 3 3 3 1 3 24$/ })).toHaveCount(1);

  const facts = page.getByTestId('facts-standsOut');
  await expect(facts).toContainText('Flu was the largest illness group at 8 entries, up from 2 in October.');
  await expect(facts).toContainText('Grade 2 had more entries than any other grade: 4.');
  await expect(facts).toContainText('4 of the 24 entries (17%) were covered by a notification email.');
  await expect(facts).toContainText('2 of the 24 entries were for staff.');

  // The workbook is one school year, so the year's page sets nothing against a year that is not in it.
  await page.getByRole('button', { name: 'Annual', exact: true }).click();
  await expect(value(page, 'entries')).toHaveText('61');
  await expect(block(page, 'illnessTable').locator('thead th')).toHaveText(['Illness group', 'Entries', 'Notified']);
  await expect(block(page, 'trend').getByRole('row', { name: 'November 2026 24' })).toHaveCount(1);
});

test('acceptance check 20: clusters are found, and only clusters', async ({ page }) => {
  await november(page);
  const list = block(page, 'clusterList');

  // Four flu entries in 2nd grade in five days. Three of the four were covered by the email to that grade.
  expect(await rows(list)).toEqual(['Flu Grade 2 4 9 November 2026 13 November 2026 3 of 4']);
  // Three strep entries in 5th grade on the 3rd, 6th and 11th are nine days from first to last: not a cluster.
  await expect(list).not.toContainText('Strep');

  // 3 within 10 days: the strep run is one now, and it comes first because it began first.
  await openRules(page);
  await page.getByLabel('Notified within this many days of each other', { exact: true }).fill('10');
  await page.getByRole('button', { name: 'Done' }).click();
  expect(await rows(list)).toEqual(['Strep Grade 5 3 3 November 2026 11 November 2026 0 of 3', 'Flu Grade 2 4 9 November 2026 13 November 2026 3 of 4']);
  await expect(value(page, 'clusters')).toHaveText('2');
  await expect(list).toContainText('Each run of 3 or more entries of one illness in one grade, notified within 10 days of each other.');

  // 5 or more: neither is.
  await openRules(page);
  await page.getByLabel('A cluster is at least this many entries', { exact: true }).fill('5');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('none-clusterList')).toHaveText('No run of 5 or more entries of one illness in one grade within 10 days.');
  await expect(value(page, 'clusters')).toHaveText('0');

  // A number the rule cannot use becomes the nearest it can, and the page says the rule that was applied.
  await openRules(page);
  await page.getByLabel('A cluster is at least this many entries', { exact: true }).fill('1');
  await page.getByLabel('Notified within this many days of each other', { exact: true }).fill('0');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(list).toContainText('Each run of 2 or more entries of one illness in one grade, notified within 1 days of each other.');
  await openRules(page);
  await expect(page.getByLabel('A cluster is at least this many entries', { exact: true })).toHaveValue('2');
  await expect(page.getByLabel('Notified within this many days of each other', { exact: true })).toHaveValue('1');
});

test('acceptance check 21: the rules can be changed', async ({ page }) => {
  await november(page);
  const illness = block(page, 'illnessTable');
  const divisions = block(page, 'divisionTable');

  // "Tummy ache" is a wording no rule knows, so two entries sit under Other or not stated.
  await expect(illness.getByRole('row', { name: /^Stomach illness 1 / })).toHaveCount(1);
  await expect(illness.getByRole('row', { name: /^Other or not stated 3 / })).toHaveCount(1);
  await openRules(page);
  await addKeyword(page, 'illnessRules', 'Stomach illness', 'tummy');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(illness.getByRole('row', { name: /^Stomach illness 3 / })).toHaveCount(1);
  await expect(illness.getByRole('row', { name: /^Other or not stated 1 / })).toHaveCount(1);
  await expect(page.getByTestId('facts-standsOut')).toContainText('Entries with a diagnosis no rule recognised, or with none: 1.');
  // The total has not moved: the entries changed group, nothing more.
  await expect(value(page, 'entries')).toHaveText('24');

  // "Bridge class" is a grade value no rule knows. It is named beside the report once for each list of
  // rules that does not know it, and counted under Other in both tables.
  const notice = page.getByTestId('unmatched-note');
  await expect(notice).toHaveText([
    '2 rows have a value under “Grade” that no rule in “Grades” matches: “Bridge class”. Add it there under Change targets and rules.',
    '2 rows have a value under “Grade” that no rule in “Divisions” matches: “Bridge class”. Add it there under Change targets and rules.',
  ]);
  await expect(divisions.getByRole('row', { name: /^Other 1 / })).toHaveCount(1);
  await expect(divisions.getByRole('row', { name: /^Lower School 15 / })).toHaveCount(1);

  // Given a division, the Other count falls and the notice about divisions goes.
  await openRules(page);
  await addKeyword(page, 'divisionRules', 'Lower School', 'bridge class');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(divisions.getByRole('row', { name: /^Lower School 16 / })).toHaveCount(1);
  await expect(divisions.getByRole('row', { name: /^Other / })).toHaveCount(0);
  await expect(notice).toHaveText([/no rule in “Grades” matches: “Bridge class”/]);

  // Given a grade of its own, it has its own row, and nothing is left to say.
  const grades = block(page, 'gradeTable');
  await expect(grades.getByRole('row', { name: /^Other 1 / })).toHaveCount(1);
  await openRules(page);
  const gradeRules = page.locator('[data-setting="gradeRules"]');
  await gradeRules.getByRole('button', { name: 'Add a topic at the top' }).click();
  await gradeRules.getByLabel('Topic 1 name').fill('Bridge class');
  await gradeRules.getByLabel('Keywords for Bridge class').fill('bridge class');
  await gradeRules.getByLabel('Keywords for Bridge class').press('Enter');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(grades.getByRole('row', { name: /^Bridge class 1 / })).toHaveCount(1);
  await expect(grades.getByRole('row', { name: /^Other / })).toHaveCount(0);
  await expect(notice).toHaveCount(0);
});

test('acceptance check 22: nothing personal leaves the file, and nothing is kept', async ({ page }, testInfo) => {
  await addWorkbook(page);
  // Health data is held for the session unless the user chooses to keep it.
  await expect(page.getByRole('button', { name: /^This session only/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.getByRole('heading', { name: 'Ready for this session' })).toBeVisible();
  expect(await page.locator('body').innerText()).not.toMatch(PERSONAL);
  await page.getByRole('button', { name: 'Build the report' }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();

  // No name and no note on the page in any month, with the rules open, or in what is printed.
  for (const month of ['November 2026', 'October 2026', 'August 2026']) {
    await page.getByLabel('Report period').selectOption({ label: month });
    expect(await page.locator('body').innerText()).not.toMatch(PERSONAL);
  }
  await openRules(page);
  for (const peek of await page.locator('.rules details.peek summary').all()) await peek.click();
  expect(await page.locator('dialog.settings').innerText()).not.toMatch(PERSONAL);
  await page.getByRole('button', { name: 'Done' }).click();

  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.emulateMedia({ media: 'print' });
  expect(await page.locator('body').innerText()).not.toMatch(PERSONAL);
  await page.emulateMedia({ media: 'screen' });

  // Nor in the web page file.
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download web page' }).click();
  const download = await downloading;
  const path = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(path);
  const html = readFileSync(path, 'utf8');
  expect(html).toContain('Illness Tracking');
  expect(html).not.toMatch(PERSONAL);

  // Nothing from the workbook is in the browser's storage while the report is open, or after a reload.
  expect(await everythingStored(page)).not.toMatch(FROM_THE_FILE);
  await page.reload();
  await expect(page.getByRole('button', { name: /Your data/ })).toContainText('0');
  const kept = await everythingStored(page);
  expect(kept).not.toMatch(FROM_THE_FILE);
  expect(kept).not.toMatch(/illness/i);
});

test('kept on the computer by choice, the data and its backup still hold no name and no note', async ({ page }) => {
  await addWorkbook(page);
  await page.getByRole('button', { name: /^Keep on this computer/ }).click();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.getByTestId('saved-summary')).toBeVisible();

  // The rows are in the browser now: the four columns the report reads, and nothing else from the file.
  const kept = await everythingStored(page);
  expect(kept).toContain('Tummy ache');
  expect(kept).not.toMatch(PERSONAL);

  await page.getByRole('button', { name: /Your data/ }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download a backup' }).click();
  const backup = readFileSync(await (await downloading).path(), 'utf8');
  expect(JSON.parse(backup).datasets[0].rows).toHaveLength(61);
  expect(backup).not.toMatch(PERSONAL);
});

