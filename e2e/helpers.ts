import type { Page } from '@playwright/test';

export const primary = (page: Page) => page.locator('.controls .btn-primary');

