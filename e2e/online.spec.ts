import { expect, test, type Page } from '@playwright/test';
import { primary } from './helpers';

/** Plays a whole short game across two browser contexts (two "phones"). */
test('full short game across two devices reaches the end screen with kept cards on both', async ({ browser }) => {
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();

  // Host creates a room.
  await host.goto('/');
  await host.getByRole('link', { name: 'Create a room' }).click();
  await host.getByLabel('Your name').fill('Sam');
  await host.getByRole('radio', { name: /^Short/ }).check();
  await host.getByRole('button', { name: 'Create room' }).click();
  await expect(host).toHaveURL(/\/r\/[A-Z2-9]{6}$/);
  const url = host.url();
  await expect(host.getByRole('button', { name: 'Waiting for a player…' })).toBeDisabled();

  // Guest opens the link and joins.
  await guest.goto(url);
  await expect(guest.getByRole('heading', { name: 'Sam wants to play' })).toBeVisible();
  await guest.getByLabel('Your name').fill('Alex');
  await guest.getByRole('button', { name: 'Join game' }).click();
  await expect(guest.getByText('Waiting for Sam to start')).toBeVisible();

  // A third device sees "room full".
  const thirdCtx = await browser.newContext();
  const third = await thirdCtx.newPage();
  await third.goto(url);
  await expect(third.getByRole('heading', { name: 'This room is full' })).toBeVisible();
  await thirdCtx.close();

  await host.getByRole('button', { name: 'Start game' }).click();
  await expect(host.getByRole('heading', { name: 'Perception' })).toBeVisible();

  const pages = { Sam: host, Alex: guest };
  const other = (p: Page) => (p === host ? guest : host);
  let kept = 0;
  let wrote = false;
  let writtenCardsSeen = 0;
  const stages: string[] = [];

  for (let step = 0; step < 200; step++) {
    // Wait for both pages to agree on a screen.
    const heading = host.locator('h1');
    if (await host.locator('.game').isVisible()) {
      await playCard();
      continue;
    }
    const text = ((await heading.first().textContent()) ?? '').toLowerCase();
    if (text.includes('not really strangers anymore')) break;
    if (text.includes('take a breath')) {
      await expect(guest.getByRole('heading', { name: /take a breath/i })).toBeVisible();
      await guest.getByRole('button', { name: /continue to/i }).click();
      await expect(host.getByRole('heading', { name: /take a breath/i })).toBeHidden();
      continue;
    }
    // Round intro.
    stages.push(text);
    await expect(guest.locator('h1')).toHaveText((await heading.textContent())!);
    await guest.getByRole('button', { name: /start (round|the closing)/i }).click();
    await expect(host.locator('.game')).toBeVisible();
  }

  async function playCard() {
    const turn = (await host.locator('.turn .who').textContent())!;
    const isWild = /wildcard/i.test(turn);
    const pos = (await host.locator('.topbar-row').textContent())!;
    if (/written by/i.test((await host.locator('.face-front .meta').textContent()) ?? '')) writtenCardsSeen++;
    await expect(guest.locator('.topbar-row')).toHaveText(pos);
    let asker: Page;
    if (isWild) {
      asker = guest; // either player may flip a wildcard
    } else {
      const name = /^(\w+), ask/.exec(turn.trim())![1] as 'Sam' | 'Alex';
      asker = pages[name];
      // The answerer cannot draw.
      await expect(primary(other(asker))).toBeDisabled();
      await expect(other(asker).getByRole('button', { name: 'Draw the card' })).toHaveCount(0);
    }
    await asker.getByRole('button', { name: /draw the card|reveal the wildcard/i }).click();
    // Both see the face.
    for (const p of [host, guest]) await expect(p.locator('.card.flipped .card-text')).not.toBeEmpty();
    const cardText = (await host.locator('.card-text').textContent())!;
    await expect(guest.locator('.card-text')).toHaveText(cardText);

    if (await host.locator('.write-panel textarea').isVisible()) {
      // Write-your-own: each player writes one; the other sees only progress.
      await host.getByLabel('Your question for Alex').fill('What song makes you think of me?');
      await host.getByRole('button', { name: 'Add my question' }).click();
      await expect(host.getByText('✓ Your question is in.')).toBeVisible();
      await expect(guest.getByText('Sam: ✓ done')).toBeVisible();
      await expect(guest.getByText('What song makes you think of me?')).toHaveCount(0);
      await guest.getByLabel('Your question for Sam').fill('Where would you take me on a perfect day?');
      await guest.getByRole('button', { name: 'Add my question' }).click();
      wrote = true;
      for (const p of [host, guest]) {
        await expect(async () => {
          expect((await p.locator('.topbar-row').textContent()) !== pos).toBe(true);
        }).toPass();
      }
      return;
    }

    if (pos.includes('1 /')) {
      await other(asker).getByRole('button', { name: /keep/i }).click();
      await expect(asker.getByRole('button', { name: /kept/i })).toBeVisible();
      kept++;
    }
    if (!isWild) {
      const answerer = other(asker);
      await expect(primary(asker)).toBeDisabled(); // gated on Done answering
      await answerer.getByRole('button', { name: 'Done answering' }).click();
      await expect(primary(asker)).toBeEnabled();
    }
    await primary(asker).click();
    // Wait until the card moved on for both.
    for (const p of [host, guest]) {
      await expect(async () => {
        const gone = !(await p.locator('.game').isVisible()) || (await p.locator('.topbar-row').textContent()) !== pos;
        expect(gone).toBe(true);
      }).toPass();
    }
  }

  expect(stages.map((s) => s.trim())).toEqual(['perception', 'connection', 'reflection', 'closing']);
  expect(wrote).toBe(true);
  expect(writtenCardsSeen).toBe(2);
  for (const p of [host, guest]) {
    await expect(p.getByRole('heading', { name: /not really strangers anymore/i })).toBeVisible();
    await expect(p.locator('.kept-list li')).toHaveCount(kept);
  }
  expect(kept).toBe(4);

  // Refreshing at the end keeps the seat and state.
  await guest.reload();
  await expect(guest.getByRole('heading', { name: /not really strangers anymore/i })).toBeVisible();

  // Play again: new room, same players.
  await host.getByRole('button', { name: 'Play again' }).click();
  await expect(host).not.toHaveURL(url);
  await expect(host.getByText('Lobby', { exact: false }).first()).toBeVisible();
  await expect(guest.getByText('A new game is ready')).toBeVisible();
  await guest.getByRole('button', { name: 'Play again' }).click();
  await expect(guest).toHaveURL(host.url());
  await expect(host.getByRole('button', { name: 'Start game' })).toBeEnabled();

  await hostCtx.close();
  await guestCtx.close();
});

test('refresh mid-game restores the same seat and state; pass is limited', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const guest = await (await browser.newContext()).newPage();
  await host.goto('/create');
  await host.getByLabel('Your name').fill('Sam');
  // This test is about passes; keep the write-your-own card out of the way.
  await host.getByRole('checkbox', { name: /Write-your-own/ }).uncheck();
  await host.getByRole('button', { name: 'Create room' }).click();
  await expect(host).toHaveURL(/\/r\//);
  await guest.goto(host.url());
  await guest.getByLabel('Your name').fill('Alex');
  await guest.getByRole('button', { name: 'Join game' }).click();
  await host.getByRole('button', { name: 'Start game' }).click();
  await host.getByRole('button', { name: 'Start round' }).click();
  await expect(guest.locator('.game')).toBeVisible();

  const turn = (await host.locator('.turn .who').textContent())!;
  const asker = turn.startsWith('Sam') ? host : guest;
  const answerer = asker === host ? guest : host;
  await asker.getByRole('button', { name: 'Draw the card' }).click();
  await expect(answerer.locator('.card.flipped')).toBeVisible();

  await answerer.reload();
  await expect(answerer.locator('.card.flipped')).toBeVisible();
  await expect(answerer.getByRole('button', { name: 'Done answering' })).toBeVisible();

  // Pass twice; the third is disabled. The asker stays the same.
  for (const left of [1, 0]) {
    await answerer.getByRole('button', { name: /pass \(\d left\)/i }).click();
    await expect(asker.locator('.turn .who')).toHaveText(turn);
    await expect(asker.locator('.card.flipped')).toHaveCount(0);
    if (await asker.getByRole('button', { name: 'Reveal the wildcard' }).isVisible()) {
      await asker.getByRole('button', { name: 'Reveal the wildcard' }).click();
      await asker.getByRole('button', { name: 'Skip' }).click();
    }
    await asker.getByRole('button', { name: 'Draw the card' }).click();
    await expect(answerer.getByRole('button', { name: `Pass (${left} left)` })).toBeVisible();
  }
  await expect(answerer.getByRole('button', { name: 'Pass (0 left)' })).toBeDisabled();
});

test('unknown room shows a friendly error', async ({ page }) => {
  await page.goto('/r/ZZZZZZ');
  await expect(page.getByRole('heading', { name: 'Room not found' })).toBeVisible();
});
