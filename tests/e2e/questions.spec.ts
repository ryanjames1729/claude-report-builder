import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page, type TestInfo } from '@playwright/test';

const daily = fileURLToPath(new URL('../../samples/attendance-daily-sample.csv', import.meta.url));
const value = (page: Page, metric: string) => page.locator(`[data-metric="${metric}"] .figure-value`);
const text = (page: Page, id: string) => page.locator(`[data-edit="${id}"] .editable-text`);
const section = (page: Page) => page.getByTestId('questions');
const panel = (page: Page) => page.getByTestId('questions-panel');
/** The box in the rail that holds a question's wording. */
const asked = (page: Page, number: number) => panel(page).getByRole('textbox', { name: `Question ${number}`, exact: true });
/** The menu in the rail that says which figure a question is answered from. Its name starts with the words on the screen. */
const figureOf = (page: Page, number: number) => panel(page).getByRole('combobox', { name: new RegExp(`^Answered from\\s*, question ${number}\\b`) });

/** Builds the Daily Attendance report from the made-up sample. It opens on October 2026, the last whole month. */
async function buildReport(page: Page, keep = false) {
  await page.goto('./');
  await page.getByRole('button', { name: /^Attendance/ }).click();
  await page.getByRole('button', { name: 'Continue with Attendance, monthly' }).click();
  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(daily);
  await expect(page.getByTestId('match-summary')).toHaveText('3 of 3 required columns matched');
  if (keep) await page.getByRole('button', { name: /^Keep on this computer/ }).click();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.getByRole('button', { name: 'Build the report' }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('October 2026');
}

async function ask(page: Page, question: string) {
  await page.getByLabel('New question').fill(question);
  await page.getByRole('button', { name: 'Add question' }).click();
  await expect(page.getByLabel('New question')).toHaveValue('');
}

/** Replaces a piece of report text the way a person would: click, select all, type, click away. */
async function retype(page: Page, id: string, words: string) {
  await text(page, id).click();
  await page.keyboard.press('ControlOrMeta+a');
  if (words === '') await page.keyboard.press('Delete');
  else await page.keyboard.type(words);
  await page.getByRole('heading', { name: 'Wording' }).click();
}

async function savedReports(page: Page) {
  return page.evaluate(async () => {
    const request = indexedDB.open('report-builder');
    const db = await new Promise<IDBDatabase>((resolve) => (request.onsuccess = () => resolve(request.result)));
    const all = await new Promise<Record<string, unknown>[]>((resolve) => {
      const read = db.transaction('reports').objectStore('reports').getAll();
      read.onsuccess = () => resolve(read.result);
    });
    db.close();
    return all;
  });
}

/** Everything the page has put in the browser's stores, as one piece of text. */
async function everythingStored(page: Page) {
  return page.evaluate(async () => {
    const found: unknown[] = [{ ...localStorage }, { ...sessionStorage }, document.cookie];
    for (const { name } of await indexedDB.databases()) {
      const request = indexedDB.open(name!);
      const db = await new Promise<IDBDatabase>((resolve) => (request.onsuccess = () => resolve(request.result)));
      for (const store of db.objectStoreNames) {
        found.push(
          await new Promise((resolve) => {
            const read = db.transaction(store).objectStore(store).getAll();
            read.onsuccess = () => resolve(read.result);
          }),
        );
      }
      db.close();
    }
    return JSON.stringify(found);
  });
}

async function downloadHtml(page: Page, testInfo: TestInfo) {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download web page' }).click();
  const download = await downloading;
  const path = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(path);
  return readFileSync(path, 'utf8');
}

const ABSENCES = 'Did absences go up from last month?';
const OCTOBER_ANSWER = 'Days absent in October 2026: 184, up from 168 in September 2026 (+16).';

test('acceptance check 15: a typed question is answered under the summary, from the figures on the tiles', async ({ page }) => {
  await buildReport(page);
  // With no question typed, the page has no such section.
  await expect(section(page)).toHaveCount(0);

  await ask(page, ABSENCES);
  await expect(section(page).getByRole('heading', { level: 2 })).toHaveText('Questions this report answers');
  await expect(section(page).getByRole('heading', { level: 3 })).toHaveText(ABSENCES);
  await expect(text(page, 'answer:q1')).toHaveText(OCTOBER_ANSWER);

  // The same figures as the tile, this month and the one before.
  await expect(value(page, 'absentDays')).toHaveText('184');
  await page.getByLabel('Report period').selectOption({ label: 'September 2026' });
  await expect(value(page, 'absentDays')).toHaveText('168');
  await page.getByLabel('Report period').selectOption({ label: 'October 2026' });

  // The rail says which figure the answer was drawn from.
  await expect(figureOf(page, 1).locator('option:checked')).toHaveText('Days absent (matched)');

  // The section comes after the summary and before the first figures.
  const order = await page.evaluate(() => {
    const at = (selector: string) => document.querySelector(selector)!;
    const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    return [before(at('.page-standfirst'), at('[data-testid="questions"]')), before(at('[data-testid="questions"]'), at('[data-testid="key-figures"]'))];
  });
  expect(order).toEqual([true, true]);
});

test('the figure behind an answer can be changed, and the question reworded, from the rail', async ({ page }) => {
  await buildReport(page);
  await ask(page, ABSENCES);
  const figure = figureOf(page, 1);

  await figure.selectOption({ label: 'Days late' });
  await expect(text(page, 'answer:q1')).toHaveText('Days late in October 2026: 67, down from 80 in September 2026 (−13).');
  await expect(value(page, 'lateDays')).toHaveText('67');
  await expect(figure.locator('option:checked')).toHaveText('Days late');

  // Back to matching by the question's words.
  await figure.selectOption({ label: 'Match from the question’s words' });
  await expect(text(page, 'answer:q1')).toHaveText(OCTOBER_ANSWER);

  // Rewording keeps the question's place and matches again.
  await asked(page, 1).fill('Are more students arriving late?');
  await asked(page, 1).press('Enter');
  await expect(section(page).getByRole('heading', { level: 3 })).toHaveText('Are more students arriving late?');
  await expect(text(page, 'answer:q1')).toHaveText('Days late in October 2026: 67, down from 80 in September 2026 (−13).');

  // An emptied question goes back to what it was.
  await asked(page, 1).fill('   ');
  await asked(page, 1).press('Tab');
  await expect(asked(page, 1)).toHaveValue('Are more students arriving late?');

  await panel(page).getByRole('button', { name: 'Remove question 1' }).click();
  await expect(section(page)).toHaveCount(0);
  await expect(asked(page, 1)).toHaveCount(0);
});

test('acceptance check 16: questions carry over to other periods and survive a reload; answers follow the data', async ({ page }) => {
  await buildReport(page, true);
  await ask(page, ABSENCES);
  await expect(text(page, 'answer:q1')).toHaveText(OCTOBER_ANSWER);

  // Another month: the same question, that month's figures. The sample starts partway through August,
  // so September's total is not called up or down on it.
  await page.getByLabel('Report period').selectOption({ label: 'September 2026' });
  await expect(section(page).getByRole('heading', { level: 3 })).toHaveText(ABSENCES);
  await expect(text(page, 'answer:q1')).toHaveText(
    'Days absent in September 2026: 168. The data covers only part of August 2026, so the two totals are not compared.',
  );

  // A reworded answer belongs to its month.
  await page.getByLabel('Report period').selectOption({ label: 'October 2026' });
  await retype(page, 'answer:q1', 'Yes: 184 days, 16 more than September.');
  await expect(page.locator('[data-edit="answer:q1"]')).toContainText('Edited');
  await page.getByLabel('Report period').selectOption({ label: 'September 2026' });
  await expect(text(page, 'answer:q1')).toContainText('Days absent in September 2026: 168.');
  await page.getByLabel('Report period').selectOption({ label: 'October 2026' });
  await expect(text(page, 'answer:q1')).toHaveText('Yes: 184 days, 16 more than September.');

  // The quarterly report asks the same question of the quarter.
  await page.getByRole('group', { name: 'Period size' }).getByRole('button', { name: 'Quarterly' }).click();
  await expect(section(page).getByRole('heading', { level: 3 })).toHaveText(ABSENCES);
  await expect(text(page, 'answer:q1')).toContainText(/^Days absent in Q4 2026: /);
  await page.getByRole('group', { name: 'Period size' }).getByRole('button', { name: 'Monthly' }).click();

  // After a reload the question and the rewording are still there, and the automatic answer can be brought back.
  expect((await savedReports(page))[0].questions).toEqual([{ id: 'q1', text: ABSENCES }]);
  await page.reload();
  await page.getByTestId('recent').getByRole('button', { name: 'Open' }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();
  await page.getByLabel('Report period').selectOption({ label: 'October 2026' });
  await expect(asked(page, 1)).toHaveValue(ABSENCES);
  await expect(text(page, 'answer:q1')).toHaveText('Yes: 184 days, 16 more than September.');
  await page.locator('[data-edit="answer:q1"]').getByRole('button', { name: /^Reset answer to: .* to the automatic text$/ }).click();
  await expect(text(page, 'answer:q1')).toHaveText(OCTOBER_ANSWER);
});

test('acceptance check 16: a question asked of session-only data is not written to the browser', async ({ page }) => {
  await buildReport(page);
  await ask(page, ABSENCES);
  await expect(text(page, 'answer:q1')).toHaveText(OCTOBER_ANSWER);

  // Within the session it behaves as a kept report does: it carries to another month, and a rewording stays with its month.
  await page.getByLabel('Report period').selectOption({ label: 'September 2026' });
  await expect(text(page, 'answer:q1')).toContainText('Days absent in September 2026: 168.');
  await page.getByLabel('Report period').selectOption({ label: 'October 2026' });
  await retype(page, 'answer:q1', 'Yes: sixteen more days than September.');
  await asked(page, 1).fill('Are absences rising?');
  await asked(page, 1).press('Enter');
  await expect(section(page).getByRole('heading', { level: 3 })).toHaveText('Are absences rising?');
  await expect(text(page, 'answer:q1')).toHaveText('Yes: sixteen more days than September.');

  // Nothing of it is in any of the browser's stores: not the questions, old or reworded, and not the answer.
  expect(await savedReports(page)).toEqual([]);
  const stored = await everythingStored(page);
  expect(stored).not.toMatch(/absences go up|absences rising|sixteen more days/i);

  await page.reload();
  await expect(page.getByTestId('recent')).toHaveCount(0);
  expect(await savedReports(page)).toEqual([]);
  expect(await everythingStored(page)).not.toMatch(/absences go up|absences rising|sixteen more days/i);
});

test('a question that asks why, with no figure to go with it, is on the page with a box, and the rail says so', async ({ page }) => {
  await buildReport(page);
  await ask(page, 'Why is the cafeteria so busy?');

  await expect(figureOf(page, 1).locator('option:checked')).toHaveText('No figure found');
  await expect(panel(page).getByTestId('no-figure')).toHaveCount(0);
  await expect(panel(page).getByTestId('yours-to-write')).toHaveText('The numbers cannot answer this, and no figure fits it. The page gives a box for your answer.');
  await expect(section(page).getByRole('heading', { level: 3 })).toHaveText('Why is the cafeteria so busy?');
  await expect(page.locator('[data-edit="answer:q1"]')).toHaveCount(0);
  await expect(page.locator('[data-edit="answerOwn:q1"]')).toHaveCount(1);
});

test('a question that asks which group gets the figure and a box, not a total passed off as the answer', async ({ page }) => {
  await buildReport(page);
  await ask(page, 'Which grade has the most absences?');

  await expect(section(page).locator('[data-question="q1"]')).toContainText('Yours to write');
  await expect(text(page, 'answer:q1')).toContainText('Days absent in October 2026: 184');
  await expect(page.locator('[data-edit="answerOwn:q1"]')).toHaveCount(1);
  // Until it is written, the finished page leaves it off.
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();
  await expect(section(page)).toHaveCount(0);
});

test('acceptance check 17: a why question gets the figures and a box to write in, and is exported only once answered', async ({ page }, testInfo) => {
  await buildReport(page);
  await ask(page, 'Why did attendance fall?');

  const question = section(page).locator('[data-question="q1"]');
  await expect(question).toContainText('Yours to write');
  await expect(text(page, 'answer:q1')).toHaveText('Attendance rate in October 2026: 96.3%, down from 96.7% in September 2026 (−0.4 pts).');
  await expect(text(page, 'answerOwn:q1')).toHaveText('');
  await expect(panel(page).getByTestId('yours-to-write')).toHaveText('The numbers cannot answer this on their own. The page gives the figure and a box for your answer.');

  // Nothing written: the finished page leaves the question, and so the whole section, off.
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();
  await expect(section(page)).toHaveCount(0);
  expect(await downloadHtml(page, testInfo)).not.toContain('Why did attendance fall?');
  await page.getByRole('button', { name: 'Back to review' }).click();

  // Written: it is on the finished page and in the exported file, with nothing of the editor.
  await retype(page, 'answerOwn:q1', 'Two weeks of flu in the lower grades.');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(section(page)).toContainText('Why did attendance fall?');
  await expect(section(page)).toContainText('Two weeks of flu in the lower grades.');
  await expect(section(page)).not.toContainText('Yours to write');
  await expect(section(page).locator('[contenteditable]')).toHaveCount(0);
  const html = await downloadHtml(page, testInfo);
  expect(html).toContain('Questions this report answers');
  expect(html).toContain('Why did attendance fall?');
  expect(html).toContain('Attendance rate in October 2026: 96.3%, down from 96.7% in September 2026');
  expect(html).toContain('Two weeks of flu in the lower grades.');
  expect(html).not.toContain('Yours to write');
  await page.getByRole('button', { name: 'Back to review' }).click();

  // Cleared again: off the finished page again.
  await retype(page, 'answerOwn:q1', '');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(section(page)).toHaveCount(0);
});

test('acceptance check 17: a question no figure fits adds nothing to the page until a figure is chosen or an answer written', async ({ page }) => {
  await buildReport(page);
  await ask(page, 'Is the cafeteria popular?');

  await expect(panel(page).getByTestId('no-figure')).toContainText('No figure found for this question');
  await expect(section(page)).toHaveCount(0);
  const figure = figureOf(page, 1);
  await expect(figure.locator('option:checked')).toHaveText('No figure found');
  // The menu lists the figures to choose from: the five on the tiles first.
  await expect(figure.locator('option')).toContainText(['No figure found', 'Attendance rate', 'Days absent', 'Days late', 'Students with no absence', 'Students chronically absent']);

  // Choosing to write the answer puts the question on the page with a box, and nothing from the numbers.
  await figure.selectOption({ label: 'No figure: I will write the answer' });
  await expect(panel(page).getByTestId('no-figure')).toHaveCount(0);
  await expect(section(page).getByRole('heading', { level: 3 })).toHaveText('Is the cafeteria popular?');
  await expect(page.locator('[data-edit="answer:q1"]')).toHaveCount(0);
  await retype(page, 'answerOwn:q1', 'The report does not measure this.');
  await expect(text(page, 'answerOwn:q1')).toHaveText('The report does not measure this.');

  // Choosing a figure answers it from that figure.
  await figure.selectOption({ label: 'Attendance rate' });
  await expect(text(page, 'answer:q1')).toContainText('Attendance rate in October 2026: 96.3%');
});

test('a report holds eight questions, and the panel works from the keyboard alone', async ({ page }) => {
  await buildReport(page);
  await page.getByLabel('New question').focus();
  for (let i = 1; i <= 8; i++) {
    await page.keyboard.type(i === 1 ? 'Did tardies go down?' : `How many unexcused absences, take ${i}?`);
    await page.keyboard.press('Enter');
    await expect(asked(page, i)).toHaveCount(1);
  }
  await expect(text(page, 'answer:q1')).toContainText('Days late in October 2026: 67');
  await expect(panel(page).getByTestId('questions-full')).toHaveText('8 questions is the most a report holds. Remove one to add another.');
  await expect(page.getByLabel('New question')).toHaveCount(0);

  // The last control in a full rail can still be reached and used.
  await panel(page).getByRole('button', { name: 'Remove question 8' }).focus();
  await page.keyboard.press('Enter');
  await expect(asked(page, 8)).toHaveCount(0);
  await expect(page.getByLabel('New question')).toBeVisible();
});

test('printing leaves out an unanswered why question and every mark of the editor', async ({ page }) => {
  await buildReport(page);
  await ask(page, ABSENCES);
  await ask(page, 'Why did attendance fall?');
  await page.emulateMedia({ media: 'print' });

  // Printed straight from Review: the answered question prints, the unanswered one does not.
  await expect(section(page).locator('[data-question="q1"]')).toBeVisible();
  await expect(text(page, 'answer:q1')).toBeVisible();
  await expect(section(page).locator('[data-question="q2"]')).toBeHidden();
  await expect(section(page).getByText('Written from the numbers')).toBeHidden();
  await expect(panel(page)).toBeHidden();

  // With only the why question, and nothing written under it, the section does not print at all.
  await page.emulateMedia({ media: 'screen' });
  await panel(page).getByRole('button', { name: 'Remove question 1' }).click();
  await page.emulateMedia({ media: 'print' });
  await expect(section(page)).toBeHidden();

  // Once it is written, the question, its figures and the answer all print, here and from the Export step.
  await page.emulateMedia({ media: 'screen' });
  await retype(page, 'answerOwn:q2', 'Two weeks of flu in the lower grades.');
  for (const step of ['review', 'export']) {
    if (step === 'export') await page.getByRole('button', { name: 'Export', exact: true }).click();
    await page.emulateMedia({ media: 'print' });
    await expect(section(page).getByRole('heading', { level: 3 })).toBeVisible();
    await expect(section(page).locator('[data-question="q2"]')).toBeVisible();
    await expect(section(page).getByText('Attendance rate in October 2026: 96.3%')).toBeVisible();
    await expect(section(page).getByText('Two weeks of flu in the lower grades.')).toBeVisible();
    await expect(section(page).getByText('Yours to write')).toBeHidden();
    await page.emulateMedia({ media: 'screen' });
  }
});

test('a budget report answers a question from the figure on its tile', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: /^Department Budget/ }).click();
  await page.getByRole('button', { name: /^Annual/ }).click();
  await page.getByRole('button', { name: 'Continue with Department Budget, annual' }).click();
  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(fileURLToPath(new URL('../../samples/budget-sample.csv', import.meta.url)));
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.getByRole('button', { name: 'Build the report' }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();

  await ask(page, 'How much is left?');
  await expect(value(page, 'remaining')).toHaveText('$501,115');
  await expect(figureOf(page, 1).locator('option:checked')).toHaveText('Remaining (matched)');
  await expect(text(page, 'answer:q1')).toContainText(/^Remaining in 2026–27: \$501,115/);

  // Spending for a year that is not over is not called up or down on a whole one.
  await ask(page, 'Did spending go up from last year?');
  await expect(text(page, 'answer:q2')).toContainText(/^Spent in 2026–27: \$389,285\. /);
  await expect(text(page, 'answer:q2')).not.toContainText(/up from|down from/);
});

test('a retention report answers from the whole list, and says there is no earlier period', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: /^Retention/ }).click();
  await page.getByRole('button', { name: 'Continue with Retention, whole list' }).click();
  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(fileURLToPath(new URL('../../samples/retention-sample.csv', import.meta.url)));
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.getByRole('button', { name: 'Build the report' }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();

  await ask(page, 'How many students are expected to leave?');
  await expect(value(page, 'projectedLeave')).toHaveText('34.05');
  await expect(text(page, 'answer:q1')).toHaveText(
    'Projected to leave: 34.05. This report counts every row in the file, so there is no earlier period to compare with.',
  );

  // A figure that waits on enrolment says what to type in.
  await ask(page, 'What is the attrition rate?');
  await expect(text(page, 'answer:q2')).toHaveText(
    'Projected attrition rate: no figure yet. It needs “Students enrolled this year” typed in under Change targets and rules.',
  );
  // No student is named in an answer: the report has no field for a name.
  await expect(section(page)).not.toContainText(/Alvarez|Brandt|Brooks|Castellan|Fischer|Haddad|Idowu|Lindqvist|Marlowe|Nakamura|Okafor|Petrov|Quinn|Raman|Sato|Whitlock/);
});
