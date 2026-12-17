import { expect, test } from '@playwright/test';
import { primary } from './helpers';

test('pass-the-phone: full short game with no network', async ({ page, context }) => {
  await page.goto('/play');
  await page.getByLabel('Player 1').fill('Sam');
  await page.getByLabel('Player 2').fill('Alex');
  await page.getByRole('radio', { name: /^Short/ }).check();

  // From here on, any request to the server fails.
  await context.setOffline(true);
  const apiCalls: string[] = [];
  page.on('request', (r) => r.url().includes('/api/') && apiCalls.push(r.url()));

  await page.getByRole('button', { name: 'Start game' }).click();
  const stages: string[] = [];
  let kept = 0;
  let wrote = 0;
  for (let i = 0; i < 200; i++) {
    if (await page.locator('.game').isVisible()) {
      const pos = await page.locator('.topbar-row').innerText();
      await page.locator('button.card').click();
      await expect(page.locator('.card.flipped')).toBeVisible();
      if (await page.locator('.write-panel textarea').isVisible()) {
        await page.getByLabel('write a question for').fill('First written question?');
        await page.getByRole('button', { name: 'Add my question' }).click();
        await expect(page.getByText(/is done\. Hand the phone/)).toBeVisible();
        await page.getByLabel('write a question for').fill('Second written question?');
        await page.getByRole('button', { name: 'Add my question' }).click();
        await expect(page.locator('.face-back')).toBeVisible();
        wrote++;
        continue;
      }
      if (pos.includes('2 /')) {
        await page.getByRole('button', { name: /keep/i }).click();
        kept++;
      }
      await primary(page).click();
      continue;
    }
    const h = ((await page.locator('h1').first().textContent()) ?? '').toLowerCase();
    if (h.includes('anymore')) break;
    if (h.includes('take a breath')) {
      await page.getByRole('button', { name: /continue to/i }).click();
    } else {
      stages.push(h);
      await page.getByRole('button', { name: /start (round|the closing)/i }).click();
    }
  }
  expect(stages).toEqual(['perception', 'connection', 'reflection', 'closing']);
  expect(wrote).toBe(1);
  await expect(page.locator('.kept-list li')).toHaveCount(kept);
  expect(apiCalls).toEqual([]);
});

test('pass-the-phone: progress survives a reload', async ({ page }) => {
  await page.goto('/play');
  await page.getByLabel('Player 1').fill('Sam');
  await page.getByLabel('Player 2').fill('Alex');
  await page.getByRole('button', { name: 'Start game' }).click();
  await page.getByRole('button', { name: 'Start round' }).click();
  await page.locator('button.card').click();
  const text = (await page.locator('.card-text').textContent())!;
  await page.reload();
  await expect(page.locator('.card-text')).toHaveText(text);
});

test('reduced motion: no 3D flip', async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto('/play');
  await page.getByLabel('Player 1').fill('A');
  await page.getByLabel('Player 2').fill('B');
  await page.getByRole('button', { name: 'Start game' }).click();
  await page.getByRole('button', { name: 'Start round' }).click();
  await page.locator('button.card').click();
  const transform = await page.locator('.card.flipped').evaluate((el) => getComputedStyle(el).transform);
  expect(transform).toBe('none');
  await expect(page.locator('.face-front')).toHaveCSS('opacity', '1');
  await ctx.close();
});

test('pass-the-phone: playing only Reflection goes straight to it, then the closing', async ({ page }) => {
  await page.goto('/play');
  await page.getByLabel('Player 1').fill('Sam');
  await page.getByLabel('Player 2').fill('Alex');
  await page.getByRole('checkbox', { name: /^Perception/ }).uncheck();
  await page.getByRole('checkbox', { name: /^Connection/ }).uncheck();
  // The last selected round can't be unchecked.
  await expect(page.getByRole('checkbox', { name: /^Reflection/ })).toBeDisabled();
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(page.getByText('Round 1 of 1')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Reflection' })).toBeVisible();
  // Jump to the end of the round and check the breath screen points at the closing.
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('nrs:local:v1')!);
    s.phase = 'roundEnd';
    localStorage.setItem('nrs:local:v1', JSON.stringify(s));
  });
  await page.reload();
  await expect(page.getByRole('button', { name: 'Continue to the closing' })).toBeVisible();
});

test('start page: "Pass the phone" begins a new game; "Resume" continues the saved one', async ({ page }) => {
  await page.goto('/play');
  await page.getByLabel('Player 1').fill('Sam');
  await page.getByLabel('Player 2').fill('Alex');
  await page.getByRole('button', { name: 'Start game' }).click();
  await page.getByRole('button', { name: 'Start round' }).click();
  await page.locator('button.card').click();
  const text = (await page.locator('.card-text').textContent())!;

  // Resume continues the same game, on the same card.
  await page.goto('/');
  await page.getByRole('link', { name: 'Resume your pass-the-phone game' }).click();
  await expect(page.locator('.card-text')).toHaveText(text);

  // "Pass the phone" shows a fresh setup; backing out keeps the saved game.
  await page.goto('/');
  await page.getByRole('link', { name: 'Pass the phone (one device)' }).click();
  await expect(page.getByRole('heading', { name: 'Who’s playing?' })).toBeVisible();
  await page.goto('/');
  await page.getByRole('link', { name: 'Resume your pass-the-phone game' }).click();
  await expect(page.locator('.card-text')).toHaveText(text);

  // Starting the new game replaces the save, and a reload stays in the new game.
  await page.goto('/');
  await page.getByRole('link', { name: 'Pass the phone (one device)' }).click();
  await page.getByLabel('Player 1').fill('Jo');
  await page.getByLabel('Player 2').fill('Kai');
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(page).toHaveURL(/\/play$/);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Start round' })).toBeVisible();
});
