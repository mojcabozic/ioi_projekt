import { expect, test, type Page } from '@playwright/test';

async function openExplore(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('map-area')).toHaveCount(212);
  await expect(page.getByRole('combobox', { name: 'Search municipality' })).toBeVisible();
}

async function focusBySearch(page: Page, query: string) {
  const combo = page.getByRole('combobox', { name: /Search (municipality|region)/ });
  await combo.fill(query);
  await combo.press('Enter');
}

test('select a municipality by map and search, verify top destination and exact tooltip/count, change year, switch to regions', async ({
  page,
}) => {
  await openExplore(page);

  // Select a municipality directly on the map using a visible point inside its path.
  const mapArea = page.locator('[data-testid="map-area"][data-area-id="001"]');
  await mapArea.scrollIntoViewIfNeeded();
  const point = await mapArea.evaluate((element) => {
    const path = element as SVGPathElement;
    const rect = path.getBoundingClientRect();
    for (let fy = 0.15; fy <= 0.85; fy += 0.1) {
      for (let fx = 0.15; fx <= 0.85; fx += 0.1) {
        const x = rect.left + rect.width * fx;
        const y = rect.top + rect.height * fy;
        if (document.elementFromPoint(x, y) === path) return { x, y };
      }
    }
    return null;
  });
  expect(point).not.toBeNull();
  await page.mouse.click(point!.x, point!.y);
  await expect(page.locator('.detail-title-row h2')).toHaveText('Ajdovščina');

  // Search for Kamnik and confirm its largest destination and exact count.
  await focusBySearch(page, 'Kamnik');
  await expect(page.locator('.detail-title-row h2')).toHaveText('Kamnik');
  await expect(page).toHaveURL(/focus=043/);
  const outgoing = page.getByRole('region', { name: 'Top outgoing destinations' });
  await expect(outgoing.getByRole('button', { name: 'Ljubljana' })).toBeVisible();
  await expect(outgoing).toContainText('4,389');
  await expect(outgoing).toContainText('51.2%');

  const arc = page.locator(
    '[data-testid="flow-arc"][data-origin="043"][data-destination="061"]',
  );
  await expect(arc).toHaveAttribute(
    'aria-label',
    /Residents of Kamnik working in Ljubljana: 4,389/,
  );
  await arc.focus();
  await expect(page.getByTestId('flow-tooltip')).toContainText(
    'Residents of Kamnik working in Ljubljana: 4,389',
  );
  await expect(page.getByTestId('flow-arc')).toHaveCount(1);
  const highlightedEndpoints = await page
    .locator('.map-area.is-flow-endpoint')
    .evaluateAll((elements) => elements.map((element) => element.getAttribute('data-area-id')));
  expect(highlightedEndpoints.sort()).toEqual(['043', '061']);
  await expect(page.locator('.map-area.is-flow-muted')).toHaveCount(210);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('flow-tooltip')).toContainText('Pinned');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('flow-tooltip')).toHaveCount(0);
  await expect(page.getByTestId('flow-arc')).toHaveCount(12);

  // Changing year updates every dependent view.
  await page.locator('#explore-year-select').selectOption('2019');
  await expect(page).toHaveURL(/year=2019/);
  await expect(page.locator('.headline-card')).toContainText('64.4');
  await expect(page.getByRole('region', { name: 'Top outgoing destinations' })).toContainText(
    '4,624',
  );

  // Municipality → region switch focuses the containing region.
  await page.getByRole('button', { name: 'Statistical regions' }).click();
  await expect(page).toHaveURL(/level=region/);
  await expect(page).toHaveURL(/focus=8/);
  await expect(page.locator('.detail-title-row h2')).toHaveText('Osrednjeslovenska');
  await expect(page.getByTestId('map-area')).toHaveCount(12);

  // Region → municipality clears focus to national overview.
  await page.getByRole('button', { name: 'Municipalities' }).click();
  await expect(page).not.toHaveURL(/focus=/);
  await expect(page.locator('.detail-title-row h2')).toHaveText('Slovenia');
});

test('compare 2019 vs 2025 with shared link set and exact counts', async ({ page }) => {
  await openExplore(page);
  await page.getByRole('link', { name: 'Compare' }).click();
  await expect(page).toHaveURL(/\/compare/);
  await expect(page.locator('[data-testid^="map-svg-"]')).toHaveCount(2);
  await expect(page.getByText(/the same origin–destination pairs/i)).toBeVisible();

  await focusBySearch(page, 'Kamnik');
  await expect(page.locator('#compare-detail-heading')).toHaveText('Kamnik: 2019 vs 2025');
  const flowSection = page.getByRole('region', { name: 'Selected flows: 2019 vs 2025' });
  const row = flowSection.getByRole('row', { name: /Kamnik → Ljubljana/ });
  await expect(row).toContainText('4,624');
  await expect(row).toContainText('4,389');
  await expect(row).toContainText('−235');
  const baselineArc = page.locator(
    '[data-testid="map-svg-compare-baseline"] [data-testid="flow-arc"][data-origin="043"][data-destination="061"]',
  );
  const comparisonArc = page.locator(
    '[data-testid="map-svg-compare-comparison"] [data-testid="flow-arc"][data-origin="043"][data-destination="061"]',
  );
  await expect(baselineArc).toBeVisible();
  await expect(comparisonArc).toBeVisible();
});

test('data & methods view, table search/sort and CSV download, no external runtime requests', async ({
  page,
}) => {
  const externalRequests: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (!url.startsWith('http://127.0.0.1:4173') && !url.startsWith('data:') && !url.startsWith('blob:')) {
      externalRequests.push(url);
    }
  });
  await openExplore(page);
  await expect(page.getByRole('region', { name: 'Top outgoing destinations' })).toHaveCount(0);

  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Data & methods' }).click();
  await expect(page).toHaveURL(/\/methods/);
  await expect(page.getByRole('heading', { name: 'What this dashboard measures' })).toBeVisible();
  await expect(page.locator('.source-card')).toHaveCount(3);
  await expect(page.locator('.data-table tbody tr')).toHaveCount(1484);
  const activeHeader = page.locator('.data-table thead th.is-active-metric');
  await expect(activeHeader).toContainText('Migration index');

  await page.locator('#table-search').fill('Kamnik');
  await expect(page.locator('.data-table tbody tr')).toHaveCount(7);
  await expect(page.locator('.data-table tbody')).toContainText('Kamnik');
  await page.locator('#table-search').fill('');
  await expect(page.locator('.data-table tbody tr')).toHaveCount(1484);

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download CSV' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('ioi-indicators-municipalities.csv');

  await page.getByRole('button', { name: 'Statistical regions' }).click();
  await expect(page.locator('.data-table tbody tr')).toHaveCount(84);
  await expect(page.locator('.data-table thead th.is-active-metric')).toContainText(
    'Migration index (published)',
  );
  expect(externalRequests).toEqual([]);
});

test('mobile viewport stacks content without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openExplore(page);
  const widths = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(widths.scroll).toBeLessThanOrEqual(widths.client);
  await expect(page.getByRole('button', { name: 'Reset' })).toBeVisible();
  await focusBySearch(page, 'Kamnik');
  await expect(page.locator('.detail-title-row h2')).toHaveText('Kamnik');
  const afterFocus = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(afterFocus.scroll).toBeLessThanOrEqual(afterFocus.client);
});

test('keyboard-only flow: search, focus arc, pin tooltip and dismiss with Escape', async ({
  page,
}) => {
  await openExplore(page);
  // Tab to the search combobox without using the mouse.
  let reached = false;
  for (let i = 0; i < 30; i += 1) {
    await page.keyboard.press('Tab');
    const isCombobox = await page.evaluate(
      () => document.activeElement?.getAttribute('role') === 'combobox',
    );
    if (isCombobox) {
      reached = true;
      break;
    }
  }
  expect(reached).toBe(true);
  await page.keyboard.type('Kamnik');
  await page.keyboard.press('Enter');
  await expect(page.locator('.detail-title-row h2')).toHaveText('Kamnik');

  let reachedArc = false;
  for (let i = 0; i < 20; i += 1) {
    await page.keyboard.press('Tab');
    const isArc = await page.evaluate(
      () => document.activeElement?.getAttribute('data-testid') === 'flow-arc',
    );
    if (isArc) {
      reachedArc = true;
      break;
    }
  }
  expect(reachedArc).toBe(true);
  await expect(page.getByTestId('flow-tooltip')).toContainText(
    'Residents of Kamnik working in Ljubljana: 4,389',
  );
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('flow-tooltip')).toContainText('Pinned');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('flow-tooltip')).toHaveCount(0);
});
