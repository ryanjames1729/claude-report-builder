import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const sample = fileURLToPath(new URL('../../samples/tickets-sample.csv', import.meta.url));
const footer = (page: Page) => page.getByTestId('site-footer');
const darkSwitch = (page: Page) => page.getByRole('switch', { name: 'Dark mode' });
const ground = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
const LIGHT = '#f5f7fb';
const DARK = '#131228';

async function expectFooter(page: Page) {
  await expect(footer(page)).toBeVisible();
  await expect(footer(page).locator('p')).toHaveText([
    `© ${new Date().getFullYear()} Carolina Day School · Technology Office`,
    'Built by Pixel and Pines Labs',
  ]);
}

test('the footer is under every screen, and never in the printed or exported report', async ({ page }, testInfo) => {
  await page.goto('./');
  await expectFooter(page);

  await page.getByRole('button', { name: /^IT Tickets/ }).click();
  await page.getByRole('button', { name: 'Continue with IT Tickets, monthly' }).click();
  await expectFooter(page);

  await page.getByLabel('Choose a CSV or Excel file').setInputFiles(sample);
  await expect(page.getByTestId('match-summary')).toBeVisible();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.getByRole('button', { name: 'Build the report' }).click();
  await expect(page.getByTestId('report-page')).toBeVisible();
  await expectFooter(page);
  // It belongs to the app, not to the report.
  await expect(page.getByTestId('report-page')).not.toContainText('Pixel and Pines');

  await page.getByRole('button', { name: /^Your data/ }).click();
  await expectFooter(page);
  await page.getByRole('button', { name: /^Your data/ }).click();

  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expectFooter(page);
  await page.emulateMedia({ media: 'print' });
  await expect(footer(page)).toBeHidden();
  await page.emulateMedia({ media: 'screen' });

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download web page' }).click();
  const download = await downloading;
  const path = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(path);
  const html = readFileSync(path, 'utf8');
  expect(html).not.toContain('Pixel and Pines');
  expect(html).not.toContain('Technology Office');
});

test('the footer sits at the bottom of the window on a short screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 2400 });
  await page.goto('./');
  const box = await footer(page).boundingBox();
  expect(box).not.toBeNull();
  expect(Math.round(box!.y + box!.height)).toBe(2400);
});

test.describe('on a computer set to light', () => {
  test.use({ colorScheme: 'light' });

  test('the switch turns dark mode on and off, and the choice is remembered', async ({ page }) => {
    await page.goto('./');
    await expect(darkSwitch(page)).toHaveAttribute('aria-checked', 'false');
    expect(await ground(page)).toBe(LIGHT);

    await darkSwitch(page).click();
    await expect(darkSwitch(page)).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await ground(page)).toBe(DARK);

    // Still dark after the page is opened again, and before the app itself has started.
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(darkSwitch(page)).toHaveAttribute('aria-checked', 'true');
    expect(await ground(page)).toBe(DARK);

    await darkSwitch(page).click();
    await expect(darkSwitch(page)).toHaveAttribute('aria-checked', 'false');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    expect(await ground(page)).toBe(LIGHT);
  });

  test('the switch works from the keyboard', async ({ page }) => {
    await page.goto('./');
    await darkSwitch(page).focus();
    await page.keyboard.press('Space');
    await expect(darkSwitch(page)).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Enter');
    await expect(darkSwitch(page)).toHaveAttribute('aria-checked', 'false');
  });

  test('the report page stays paper in dark mode', async ({ page }) => {
    await page.goto('./');
    await darkSwitch(page).click();
    await page.getByRole('button', { name: /^IT Tickets/ }).click();
    await page.getByRole('button', { name: 'Continue with IT Tickets, monthly' }).click();
    await page.getByLabel('Choose a CSV or Excel file').setInputFiles(sample);
    await expect(page.getByTestId('match-summary')).toBeVisible();
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await page.getByRole('button', { name: 'Build the report' }).click();
    const sheet = page.getByTestId('report-page');
    await expect(sheet).toBeVisible();
    expect(await sheet.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)');
    expect(await ground(page)).toBe(DARK);
  });
});

test.describe('on a computer set to dark', () => {
  test.use({ colorScheme: 'dark' });

  test('the app starts dark, and the switch can still choose light', async ({ page }) => {
    await page.goto('./');
    await expect(darkSwitch(page)).toHaveAttribute('aria-checked', 'true');
    // Nothing has been chosen yet: the app is only following the system.
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.*/);
    expect(await ground(page)).toBe(DARK);

    await darkSwitch(page).click();
    await expect(darkSwitch(page)).toHaveAttribute('aria-checked', 'false');
    expect(await ground(page)).toBe(LIGHT);
    await page.reload();
    await expect(darkSwitch(page)).toHaveAttribute('aria-checked', 'false');
    expect(await ground(page)).toBe(LIGHT);
  });
});
