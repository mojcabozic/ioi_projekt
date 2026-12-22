import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

for (const target of [
  { name: 'Explore', url: '/' },
  { name: 'Compare', url: '/compare' },
  { name: 'Data & methods', url: '/methods' },
]) {
  test(`accessibility checks: ${target.name}`, async ({ page }) => {
    await page.goto(target.url);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('main')).toBeVisible();
    if (target.name === 'Explore') {
      await expect(page.getByTestId('map-area')).toHaveCount(212);
    }
    if (target.name === 'Compare') {
      await expect(page.locator('[data-testid^="map-svg-"]')).toHaveCount(2);
    }
    if (target.name === 'Data & methods') {
      await expect(page.getByRole('heading', { name: 'What this dashboard measures' })).toBeVisible();
    }
    await page.waitForTimeout(600);
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  });
}
