import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const sample = (name: string) => fileURLToPath(new URL(`../../samples/${name}`, import.meta.url));
const filePicker = (page: Page) => page.getByLabel('Choose a CSV or Excel file');
const stat = (page: Page, label: string) =>
  page.getByTestId('saved-summary').locator('.stat', { hasText: label }).locator('b');

// A sentence that appears in every made-up ticket message, and in no column the report uses.
const MESSAGE_TEXT = 'Could someone take a look?';

async function goToTickets(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: /^IT Tickets/ }).click();
  await page.getByRole('button', { name: 'Continue with IT Tickets, monthly' }).click();
  await expect(page.getByRole('heading', { name: 'Add your data' })).toBeVisible();
}

async function addFile(page: Page, path: string) {
  await filePicker(page).setInputFiles(path);
  await expect(page.getByTestId('match-summary')).toBeVisible();
}

async function saveFirstFile(page: Page) {
  await goToTickets(page);
  await addFile(page, sample('tickets-sample.csv'));
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.getByTestId('saved-summary')).toBeVisible();
}

/** Reads the browser's own storage directly, without going through the app. */
async function stored(page: Page) {
  return page.evaluate(async () => {
    const request = indexedDB.open('report-builder');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const all = (name: string) =>
      new Promise<unknown[]>((resolve, reject) => {
        const read = db.transaction(name).objectStore(name).getAll();
        read.onsuccess = () => resolve(read.result);
        read.onerror = () => reject(read.error);
      });
    const result = { metas: (await all('datasets')) as Record<string, unknown>[], rows: await all('rows') };
    db.close();
    return result;
  });
}

test('columns are matched by name, and the ones left behind are named', async ({ page }) => {
  await goToTickets(page);
  await addFile(page, sample('tickets-sample.csv'));

  await expect(page.getByTestId('match-summary')).toHaveText('7 of 7 required columns matched');
  await expect(page.getByLabel('Column for Closed', { exact: true })).toHaveValue(/\d+/);
  await expect(page.getByLabel('Column for Closed', { exact: true }).locator('option:checked')).toHaveText('Last Closed At');
  await expect(page.getByTestId('unused-columns')).toContainText('Original Message');
  await expect(page.getByTestId('unused-columns')).toContainText('will not be saved');

  await page.getByLabel('Column for Status', { exact: true }).selectOption({ label: 'Choose a column' });
  await expect(page.getByTestId('match-summary')).toHaveText('1 required column still needs a match');
  await expect(page.getByRole('button', { name: 'Save and continue' })).toBeDisabled();

  // Picking a column that feeds another field moves it rather than using it twice.
  await page.getByLabel('Column for Status', { exact: true }).selectOption({ label: 'Last Closed By' });
  await expect(page.getByLabel('Column for Closed by', { exact: true }).locator('option:checked')).toHaveText('Not used');
});

test('unreadable values are counted before anything is saved', async ({ page }) => {
  await goToTickets(page);
  await addFile(page, sample('tickets-sample.csv'));
  await page.getByLabel('Column for First reply, minutes').selectOption({ label: 'Original Message' });
  await expect(page.getByRole('note')).toContainText('996 of 996 values could not be read as a number');
  // A required field where nothing is readable is a wrong match, so saving waits.
  await expect(page.locator('[data-field="firstReplyMinutes"]')).toContainText('Check');
  await expect(page.getByText('Nothing in the column matched to First reply, minutes could be read.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save and continue' })).toBeDisabled();
});

test('saving keeps only the matched columns and survives a reload', async ({ page }) => {
  await saveFirstFile(page);
  await expect(stat(page, 'New')).toHaveText('996');
  await expect(stat(page, 'Total now')).toHaveText('996');

  const { metas, rows } = await stored(page);
  expect(metas).toHaveLength(1);
  expect(metas[0]).toMatchObject({ name: 'Help desk tickets', rowCount: 996, keyField: 'ticketId' });
  expect(metas[0].fieldKeys).not.toContain('message');
  expect(JSON.stringify(rows)).not.toContain(MESSAGE_TEXT);
  expect(JSON.stringify(rows)).toContain('#HD');

  await goToTickets(page);
  await expect(page.getByRole('heading', { name: 'Already saved' })).toBeVisible();
  await expect(page.getByText('996 rows · last used')).toBeVisible();
});

test('a later export is merged in, not doubled', async ({ page }) => {
  await saveFirstFile(page);
  await page.getByRole('button', { name: 'Add another file' }).click();
  await addFile(page, sample('tickets-sample-next.csv'));

  await expect(page.getByRole('button', { name: /^Add to Help desk tickets/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Add to saved data' }).click();

  await expect(stat(page, 'New')).toHaveText('77');
  await expect(stat(page, 'Updated')).toHaveText('4');
  await expect(stat(page, 'Unchanged')).toHaveText('919');
  await expect(stat(page, 'Total now')).toHaveText('1,073');

  const { metas, rows } = await stored(page);
  expect(metas).toHaveLength(1);
  const ids = (rows[0] as unknown[][]).map((row) => row[0]);
  expect(ids).toHaveLength(1073);
  expect(new Set(ids).size).toBe(1073);
});

test('a session-only dataset writes nothing to storage and is gone after a reload', async ({ page }) => {
  await goToTickets(page);
  await addFile(page, sample('tickets-sample.csv'));
  await page.getByRole('button', { name: /^This session only/ }).click();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.getByRole('heading', { name: 'Ready for this session' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Your data/ })).toContainText('1');

  expect(await stored(page)).toEqual({ metas: [], rows: [] });

  await page.reload();
  await expect(page.getByRole('button', { name: /Your data/ })).toContainText('0');
  await page.getByRole('button', { name: /Your data/ }).click();
  await expect(page.getByTestId('nothing-stored')).toBeVisible();
});

test('a report built on session-only data leaves no trace: no saved wording, look, or place in "Pick up where you left off"', async ({ page }) => {
  await goToTickets(page);
  await addFile(page, sample('tickets-sample.csv'));
  await page.getByRole('button', { name: /^This session only/ }).click();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.getByRole('button', { name: 'Build the report' }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();

  // A change to the look and to the wording holds while the tab is open...
  await page.getByRole('button', { name: 'Grayscale', exact: true }).click();
  const title = page.getByTestId('report-page').getByRole('heading', { level: 1 });
  await title.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('A month at the help desk');
  await page.getByRole('heading', { name: 'Wording' }).click();
  await page.getByRole('button', { name: /Step 2: Data/ }).click();
  await expect(page.getByRole('heading', { name: 'Add your data' })).toBeVisible();
  await page.getByRole('button', { name: /Step 3: Review/ }).click();
  await expect(page.getByTestId('report-page')).toHaveAttribute('data-scheme', 'grayscale');
  await expect(title).toHaveText('A month at the help desk');

  // ...and none of it is written to the browser.
  const reports = await page.evaluate(async () => {
    const request = indexedDB.open('report-builder');
    const db = await new Promise<IDBDatabase>((resolve) => (request.onsuccess = () => resolve(request.result)));
    const all = await new Promise<unknown[]>((resolve) => {
      const read = db.transaction('reports').objectStore('reports').getAll();
      read.onsuccess = () => resolve(read.result);
    });
    db.close();
    return all;
  });
  expect(reports).toEqual([]);
  expect(await stored(page)).toEqual({ metas: [], rows: [] });
  await page.getByRole('button', { name: /Step 1: Report/ }).click();
  await expect(page.getByTestId('recent')).toHaveCount(0);

  await page.reload();
  await expect(page.getByTestId('recent')).toHaveCount(0);
  await page.getByRole('button', { name: /Your data/ }).click();
  await expect(page.getByTestId('nothing-stored')).toBeVisible();
  await expect(page.getByTestId('report-edits')).toHaveCount(0);
});

test('deleting a dataset leaves nothing in storage', async ({ page }) => {
  await saveFirstFile(page);
  await page.getByRole('button', { name: /Your data/ }).click();
  await expect(page.getByTestId('dataset')).toContainText('Help desk tickets');
  await expect(page.getByTestId('dataset')).toContainText('IT Tickets · 996 rows');

  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Delete it' }).click();
  await expect(page.getByTestId('nothing-stored')).toBeVisible();
  expect(await stored(page)).toEqual({ metas: [], rows: [] });

  await page.reload();
  await expect(page.getByRole('button', { name: /Your data/ })).toContainText('0');
});

test('"delete everything" clears storage', async ({ page }) => {
  await saveFirstFile(page);
  await page.getByRole('button', { name: /Your data/ }).click();
  await page.getByRole('button', { name: 'Delete everything' }).click();
  await page.getByRole('group', { name: 'Delete everything?' }).getByRole('button', { name: 'Delete everything' }).click();
  await expect(page.getByTestId('nothing-stored')).toBeVisible();
  expect(await stored(page)).toEqual({ metas: [], rows: [] });
});

test('a dataset unused past its limit is removed the next time the app opens', async ({ page }) => {
  await goToTickets(page);
  await addFile(page, sample('tickets-sample.csv'));
  await page.getByRole('button', { name: /^Delete after 90 days without use/ }).click();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.getByTestId('saved-summary')).toBeVisible();
  expect((await stored(page)).metas[0].retention).toEqual({ kind: 'days', days: 90 });

  // Pretend it was last used 100 days ago.
  await page.evaluate(async () => {
    const request = indexedDB.open('report-builder');
    const db = await new Promise<IDBDatabase>((resolve) => (request.onsuccess = () => resolve(request.result)));
    const store = db.transaction('datasets', 'readwrite').objectStore('datasets');
    const all = await new Promise<{ lastUsedAt: number }[]>((resolve) => {
      const read = store.getAll();
      read.onsuccess = () => resolve(read.result);
    });
    all[0].lastUsedAt = Date.now() - 100 * 86_400_000;
    await new Promise<void>((resolve) => (store.put(all[0]).onsuccess = () => resolve()));
    db.close();
  });

  await page.reload();
  await page.getByRole('button', { name: /Your data/ }).click();
  await expect(page.getByRole('status')).toContainText('Help desk tickets was removed when the app opened');
  await expect(page.getByTestId('nothing-stored')).toBeVisible();
  expect(await stored(page)).toEqual({ metas: [], rows: [] });
});

test('changing a saved dataset to session-only takes it out of storage', async ({ page }) => {
  await saveFirstFile(page);
  await page.getByRole('button', { name: /Your data/ }).click();
  await page.getByLabel('How long to keep it').selectOption('session');
  await expect(page.getByTestId('dataset')).toContainText('Held in memory only');
  expect(await stored(page)).toEqual({ metas: [], rows: [] });
});

test('a backup holds only the matched columns and can be restored', async ({ page }) => {
  await saveFirstFile(page);
  await page.getByRole('button', { name: /Your data/ }).click();

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download a backup' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^report-builder-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const path = await download.path();
  const text = readFileSync(path, 'utf8');
  expect(text).not.toContain(MESSAGE_TEXT);
  expect(JSON.parse(text).datasets[0].rows).toHaveLength(996);

  await page.getByRole('button', { name: 'Delete everything' }).click();
  await page.getByRole('group', { name: 'Delete everything?' }).getByRole('button', { name: 'Delete everything' }).click();
  await expect(page.getByTestId('nothing-stored')).toBeVisible();

  await page.getByLabel('Choose a backup file to restore').setInputFiles(path);
  await expect(page.getByRole('status')).toContainText('1 dataset was restored');
  await expect(page.getByTestId('dataset')).toContainText('996 rows');
  expect((await stored(page)).metas).toHaveLength(1);

  await page.getByLabel('Choose a backup file to restore').setInputFiles(sample('tickets-sample.csv'));
  await expect(page.getByRole('alert')).toContainText('This file is not a Report Builder backup.');
});

test('reading, matching and saving all work with the network off', async ({ page, context }) => {
  await goToTickets(page);
  await context.setOffline(true);
  await addFile(page, sample('tickets-sample.csv'));
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(stat(page, 'Total now')).toHaveText('996');
  expect((await stored(page)).metas).toHaveLength(1);
});

// Real exports never live in the repo. Point REPORT_BUILDER_REAL_DATA at a folder that holds them.
const realDir = process.env.REPORT_BUILDER_REAL_DATA;
const realFiles = realDir && existsSync(realDir) ? readdirSync(realDir) : [];
const realCsv = realFiles.find((f) => f.endsWith('.csv'));
const realXlsx = realFiles.find((f) => f.endsWith('.xlsx') && /ticket/i.test(f));

test('real data: the export alone gives 2,947 tickets, and the workbook brings it to 3,262', async ({ page }) => {
  test.skip(!realCsv || !realXlsx, 'needs REPORT_BUILDER_REAL_DATA');
  await goToTickets(page);
  await addFile(page, join(realDir!, realCsv!));
  await expect(page.getByTestId('match-summary')).toHaveText('7 of 7 required columns matched');
  await expect(page.getByRole('note')).toHaveCount(0);
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(stat(page, 'Total now')).toHaveText('2,947');

  await page.getByRole('button', { name: 'Add another file' }).click();
  await addFile(page, join(realDir!, realXlsx!));
  await expect(page.getByTestId('match-summary')).toHaveText('7 of 7 required columns matched');
  await expect(page.getByRole('note')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add to saved data' }).click();
  await expect(stat(page, 'New')).toHaveText('315');
  await expect(stat(page, 'Total now')).toHaveText('3,262');

  const { metas, rows } = await stored(page);
  const saved = rows[0] as unknown[][];
  expect(new Set(saved.map((row) => row[0])).size).toBe(3262);
  // Only the report's own fields are stored. Ticket messages run to hundreds of
  // characters, so no long text means none came along.
  const template = JSON.parse(readFileSync(new URL('../../templates/it-tickets.json', import.meta.url), 'utf8'));
  const allowed = template.fields.map((f: { key: string }) => f.key);
  for (const key of metas[0].fieldKeys as string[]) expect(allowed).toContain(key);
  const longest = Math.max(...saved.flat().map((v) => (typeof v === 'string' ? v.length : 0)));
  expect(longest).toBeLessThan(400);
});
