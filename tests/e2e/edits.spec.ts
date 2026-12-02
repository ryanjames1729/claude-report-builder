import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';

const sample = (name: string) => fileURLToPath(new URL(`../../samples/${name}`, import.meta.url));
const text = (page: Page, id: string) => page.locator(`[data-edit="${id}"] .editable-text`);
const value = (page: Page, metric: string) => page.locator(`[data-metric="${metric}"] .figure-value`);

async function addSampleData(page: Page) {
  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(sample('tickets-sample-next.csv'));
  await expect(page.getByTestId('match-summary')).toBeVisible();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.getByRole('button', { name: 'Build the report' }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();
}

async function buildSampleReport(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: /^IT Tickets/ }).click();
  await page.getByRole('button', { name: 'Continue with IT Tickets, monthly' }).click();
  await addSampleData(page);
}

/** Replaces a piece of report text the way a person would: click, select all, type, click away. */
async function retype(page: Page, target: Locator, words: string) {
  await target.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(words);
  await page.getByRole('heading', { name: 'Wording' }).click();
}

async function reopen(page: Page) {
  await page.reload();
  await page.getByTestId('recent').getByRole('button', { name: 'Open' }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();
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

test('edits stick: wording survives a reload, belongs to its month, and can be reset', async ({ page }) => {
  await buildSampleReport(page);
  await retype(page, text(page, 'title'), 'February at the help desk');
  await retype(page, text(page, 'narrative:nextSteps'), 'Set a turnaround target for device repairs.');
  await expect(page.getByTestId('edit-count')).toHaveText('2 edits in February 2027');

  // A heading stays a heading while it is editable.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('February at the help desk');

  await reopen(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('February at the help desk');
  await expect(text(page, 'narrative:nextSteps')).toHaveText('Set a turnaround target for device repairs.');

  // Another month has its own wording.
  await page.getByLabel('Report period').selectOption({ label: 'January 2027' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('IT Tickets: January 2027');
  await expect(text(page, 'narrative:nextSteps')).toHaveText('');
  await expect(page.getByTestId('edit-count')).toHaveCount(0);

  await page.getByLabel('Report period').selectOption({ label: 'February 2027' });
  await page.getByRole('button', { name: 'Reset headline to the automatic text' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('IT Tickets: February 2027');
  await expect(page.getByTestId('edit-count')).toHaveText('1 edit in February 2027');
});

test('the summary can be rewritten and reset to the automatic sentence', async ({ page }) => {
  await buildSampleReport(page);
  const auto = 'February was busier than January: 76 tickets came in, 76 were closed, and the open backlog ended at 13, where it started.';
  await expect(text(page, 'standfirst')).toHaveText(auto);
  await retype(page, text(page, 'standfirst'), 'A steady month.');
  await expect(text(page, 'standfirst')).toHaveText('A steady month.');
  await expect(page.locator('[data-edit="standfirst"]')).toContainText('Edited');

  await page.getByRole('button', { name: 'Reset summary to the automatic text' }).click();
  await expect(text(page, 'standfirst')).toHaveText(auto);

  // Escape abandons what was typed.
  await text(page, 'caption:volume').click();
  await page.keyboard.type(' and more');
  await page.keyboard.press('Escape');
  await expect(text(page, 'caption:volume')).toHaveText('Tickets opened and resolved, last 13 months.');
  await expect(page.getByTestId('edit-count')).toHaveCount(0);
});

test('figures, charts and tables cannot be typed over', async ({ page }) => {
  await buildSampleReport(page);
  for (const selector of ['.figure-value', '.figure-label', '.data-table td', '.data-table th', '.chart-plot']) {
    await expect(page.locator(`.report-page ${selector}`).first()).not.toHaveAttribute('contenteditable', /.*/);
  }
});

test('changing a target recomputes the report', async ({ page }) => {
  await buildSampleReport(page);
  await expect(value(page, 'resolvedOnTarget')).toHaveText('63.2%');

  await page.getByRole('button', { name: 'Change targets and rules' }).click();
  await page.getByLabel('Resolved within').fill('48');
  await page.getByRole('button', { name: 'Done' }).click();

  await expect(value(page, 'resolvedOnTarget')).toHaveText('78.9%');
  await expect(page.locator('[data-metric="resolvedOnTarget"]')).toContainText('Resolved within 48 hours');
  await expect(page.locator('[data-metric="resolvedOnTarget"]')).toContainText('60 of 76 closed');
  await expect(page.getByTestId('settings-changed')).toHaveText('1 setting changed from the defaults.');

  // The setting belongs to the report, not the month, and survives a reload.
  await reopen(page);
  await expect(value(page, 'resolvedOnTarget')).toHaveText('78.9%');
  await page.getByRole('button', { name: 'Change targets and rules' }).click();
  await page.locator('[data-setting="resolveTargetHours"]').getByRole('button', { name: 'Reset to default' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(value(page, 'resolvedOnTarget')).toHaveText('63.2%');
  await expect(page.getByTestId('settings-changed')).toHaveCount(0);
});

test('adding a topic rule moves tickets, and an edited sentence says when its numbers have moved', async ({ page }) => {
  await buildSampleReport(page);
  const topics = page.locator('[data-block="topicTable"]');
  await expect(topics.getByRole('row', { name: /^Accounts & passwords 19/ })).toHaveCount(1);

  const first = text(page, 'fact:patterns:0');
  await expect(first).toHaveText('Accounts & passwords is the largest topic at 19 tickets, up from 8 in January.');
  await retype(page, first, 'Password trouble led the month.');

  await page.getByRole('button', { name: 'Change targets and rules' }).click();
  const topicRules = page.locator('[data-setting="topicRules"]');
  await topicRules.getByRole('button', { name: 'Add a topic at the top' }).click();
  const rule = topicRules.getByTestId('rule').first();
  await rule.getByLabel('Topic 1 name').fill('Sign-in page');
  await rule.getByLabel('Keywords for Sign-in page').fill('sign-in page');
  await rule.getByLabel('Keywords for Sign-in page').press('Enter');
  // The dialog counts across all the data, not just this month.
  await expect(rule.locator('.rule-count')).not.toHaveText('0');
  await page.getByRole('button', { name: 'Done' }).click();

  await expect(topics.getByRole('row', { name: /^Sign-in page 3/ })).toHaveCount(1);
  await expect(topics.getByRole('row', { name: /^Accounts & passwords 16/ })).toHaveCount(1);

  // The largest topic is now a different one, so the sentence the user rewrote is out of date.
  const stale = page.locator('[data-edit="fact:patterns:0"]');
  await expect(stale).toContainText('The numbers behind this changed after you edited it.');
  await expect(stale).toContainText('Printing & copiers is the largest topic at 18 tickets, up from 14 in January.');
  await stale.getByRole('button', { name: 'Keep mine' }).click();
  await expect(stale).not.toContainText('The numbers behind this changed');
  await expect(first).toHaveText('Password trouble led the month.');
});

test('sentences can be removed, brought back, and added to', async ({ page }) => {
  await buildSampleReport(page);
  const patterns = page.getByTestId('facts-patterns');
  const before = await patterns.getByRole('listitem').count();

  await patterns.getByRole('listitem').nth(1).hover();
  await patterns.getByRole('button', { name: 'Remove sentence 2' }).click();
  await expect(patterns.getByRole('listitem')).toHaveCount(before - 1);

  await patterns.getByRole('button', { name: 'Bring back the removed sentence' }).click();
  await expect(patterns.getByRole('listitem')).toHaveCount(before);

  await patterns.getByRole('button', { name: 'Add a sentence' }).click();
  await patterns.locator('[data-edit^="fact:patterns:own:"] .editable-text').click();
  await page.keyboard.type('The new sign-in page drove most of the password tickets.');
  await page.getByRole('heading', { name: 'Wording' }).click();
  await expect(patterns.getByRole('listitem').last()).toContainText('The new sign-in page drove most of the password tickets.');
  await expect(patterns.getByRole('listitem')).toHaveCount(before + 1);
});

test('colour schemes restyle the page and charts, and the choice survives a reload', async ({ page }) => {
  await buildSampleReport(page);
  const sheet = page.getByTestId('report-page');
  const titleColour = () => page.getByRole('heading', { level: 1 }).evaluate((h) => getComputedStyle(h).color);
  const firstBar = () => page.locator('[data-block="volume"] svg path[fill]').first().getAttribute('fill');

  await expect(sheet).toHaveAttribute('data-scheme', 'default');
  await expect(page.getByRole('group', { name: 'Colour scheme' }).getByRole('button')).toHaveCount(6);

  await page.getByRole('button', { name: 'CDS', exact: true }).click();
  await expect(sheet).toHaveAttribute('data-scheme', 'cds');
  expect(await titleColour()).toBe('rgb(0, 58, 112)'); // the school navy, #003A70
  expect(await sheet.evaluate((el) => getComputedStyle(el).getPropertyValue('--series-2'))).toBe('#C8102E');

  await page.getByRole('button', { name: 'Grayscale', exact: true }).click();
  await expect(sheet).toHaveAttribute('data-scheme', 'grayscale');
  expect(await titleColour()).toBe('rgb(17, 17, 17)');
  // Without colour, the second series is hatched in bars and dashed in lines.
  await expect(page.locator('[data-block="volume"] svg pattern')).toHaveCount(1);
  await expect(page.locator('[data-block="volume"] svg path[fill^="url("]').first()).toBeVisible();
  await expect(page.locator('[data-block="targets"] svg path[stroke-dasharray]')).toHaveCount(1);
  expect(await firstBar()).toBe('var(--series-1)');

  await reopen(page);
  await expect(page.getByTestId('report-page')).toHaveAttribute('data-scheme', 'grayscale');
  await expect(page.getByRole('button', { name: 'Grayscale', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Default', exact: true }).click();
  await expect(page.getByTestId('report-page')).toHaveAttribute('data-scheme', 'default');
  await expect(page.locator('[data-block="volume"] svg pattern')).toHaveCount(0);
});

test('a report whose data is gone stays listed, and its edits return with the file', async ({ page }) => {
  await buildSampleReport(page);
  await retype(page, text(page, 'title'), 'February at the help desk');
  await page.getByRole('button', { name: 'Grayscale', exact: true }).click();

  await page.getByRole('button', { name: /Your data/ }).click();
  await expect(page.getByTestId('report-edits')).toContainText('1 report');
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Delete it' }).click();
  await expect(page.getByTestId('nothing-stored')).toBeVisible();
  await expect(page.getByTestId('report-edits')).toBeVisible();

  await page.getByRole('button', { name: /Step 1: Report/ }).click();
  const recent = page.getByTestId('recent');
  await expect(recent).toContainText('IT Tickets · Monthly');
  await expect(recent).toContainText('February 2027 · Help desk tickets');
  await expect(recent).toContainText('its data is no longer stored');

  await recent.getByRole('button', { name: 'Add its file again' }).click();
  await expect(page.getByRole('heading', { name: 'Add your data' })).toBeVisible();
  await addSampleData(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('February at the help desk');
  await expect(page.getByTestId('report-page')).toHaveAttribute('data-scheme', 'grayscale');
});

test('report edits hold no rows, travel in the backup, and go with "delete everything"', async ({ page }) => {
  await buildSampleReport(page);
  await retype(page, text(page, 'narrative:nextSteps'), 'Walk the oldest tickets in the next meeting.');

  const saved = await savedReports(page);
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({ id: 'it-tickets|help desk tickets', templateId: 'it-tickets', datasetName: 'Help desk tickets' });
  expect(JSON.stringify(saved)).not.toContain('#HD');

  await page.getByRole('button', { name: /Your data/ }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download a backup' }).click();
  const backup = JSON.parse(readFileSync(await (await downloading).path(), 'utf8'));
  expect(backup.reports).toHaveLength(1);
  expect(JSON.stringify(backup.reports)).toContain('Walk the oldest tickets in the next meeting.');

  await page.getByRole('button', { name: 'Delete everything' }).click();
  await page.getByRole('group', { name: 'Delete everything?' }).getByRole('button', { name: 'Delete everything' }).click();
  await expect(page.getByTestId('nothing-stored')).toBeVisible();
  await expect(page.getByTestId('report-edits')).toHaveCount(0);
  expect(await savedReports(page)).toEqual([]);
});

test('a second dataset of the same type needs its own name', async ({ page }) => {
  await buildSampleReport(page);
  await page.getByRole('button', { name: /Step 2: Data/ }).click();
  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(sample('tickets-sample.csv'));
  await expect(page.getByTestId('match-summary')).toBeVisible();
  await page.getByRole('button', { name: /^Start a new dataset/ }).click();
  await page.getByLabel('Name for this data').fill('help desk tickets');
  await expect(page.getByText('You already have data with that name.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save and continue' })).toBeDisabled();
  await page.getByLabel('Name for this data').fill('Help desk tickets, archive');
  await expect(page.getByRole('button', { name: 'Save and continue' })).toBeEnabled();
});
