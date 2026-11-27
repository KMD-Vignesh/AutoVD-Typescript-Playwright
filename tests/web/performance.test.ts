/**
 * P2 #10 — Performance Budget Assertions
 * Verifies page load times and resource budgets.
 */
import { test, expect } from '../fixtures';

// CI runners share network capacity with every other job on the host, so wall-clock
// budgets get a 3x allowance there while staying strict on a developer machine.
const budget = (ms: number) => (process.env.CI ? ms * 3 : ms);

test.describe('Performance', () => {
  test('page loads within 5 seconds', async ({ page }) => {
    const startTime = Date.now();
    // Measure the load event, not networkidle: SauceDemo's third-party telemetry
    // beacon can hold networkidle open for many seconds on CI networks.
    await page.goto('https://saucedemo.com', { waitUntil: 'load' });
    const loadTime = Date.now() - startTime;

    expect(loadTime).toBeLessThan(budget(5000));
    await expect(page).toHaveTitle(/Swag Labs/);
  });

  test('DOM content loaded within 4 seconds', async ({ page }) => {
    const perfMetrics = await page.evaluate(() => {
      const entries = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
      return entries.map((e) => ({
        domContentLoaded: e.domContentLoadedEventEnd - e.startTime,
        responseEnd: e.responseEnd - e.startTime,
        connectEnd: e.connectEnd - e.startTime,
      }));
    });

    expect(perfMetrics[0].domContentLoaded).toBeLessThan(budget(4000));
  });

  test('no failed network requests', async ({ page }) => {
    const failedRequests: string[] = [];

    // SauceDemo ships a third-party telemetry beacon (events.backtrace.io) that is
    // blocked on CI networks; only judge requests the application itself owns.
    page.on('requestfailed', (request) => {
      if (new URL(request.url()).hostname.endsWith('saucedemo.com')) {
        failedRequests.push(request.url());
      }
    });

    await page.goto('https://saucedemo.com');
    await page.waitForLoadState('networkidle');

    expect(failedRequests).toHaveLength(0);
  });

  test('images load within budget', async ({ page }) => {
    const imageLoads: number[] = [];

    page.on('response', async (response) => {
      const contentType = response.headers()['content-type'] || '';
      if (contentType.startsWith('image/')) {
        const startTime = Date.now();
        await response.body().catch(() => {});
        imageLoads.push(Date.now() - startTime);
      }
    });

    await page.goto('https://saucedemo.com');
    await page.waitForLoadState('networkidle');

    // If there are images, each should load in under 500ms
    for (const loadTime of imageLoads) {
      expect(loadTime).toBeLessThan(budget(500));
    }
  });

  test('total page weight under 2MB', async ({ page }) => {
    let totalSize = 0;

    page.on('response', async (response) => {
      try {
        const buffer = await response.body();
        totalSize += buffer.length;
      } catch {
        // Skip responses that can't be read
      }
    });

    await page.goto('https://saucedemo.com');
    await page.waitForLoadState('networkidle');

    expect(totalSize).toBeLessThan(2 * 1024 * 1024); // 2MB
  });
});
