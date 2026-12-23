import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';

// Focused follow-up for labels/contrast and the private gate. The completed
// recovery/privacy browser scenario is not repeated.
const url = `https://${process.env.REPLIT_EXPO_DEV_DOMAIN}/`;
const browser = await chromium.launch({ executablePath: '/repl/tools/bin/chromium', headless: true, args: ['--no-sandbox'] });
const results = [];
const errors = [];
await mkdir('generated-artifacts', { recursive: true });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.name));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('nav-profile').waitFor({ timeout: 120000 });
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 375, height: 812 }]) {
    await page.setViewportSize(viewport);
    const prefix = viewport.width > 980 ? 'nav' : 'bottom-tab';
    for (const tab of ['profile', 'activity', 'queue']) {
      await page.getByTestId(`${prefix}-${tab}`).click();
      const report = await new AxeBuilder({ page }).analyze();
      const violations = report.violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => ({
        id: v.id, nodes: v.nodes.map(n => ({ target: n.target, html: n.html, summary: n.failureSummary })),
      }));
      results.push({ viewport, tab, violations, passed: violations.length === 0 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
  }
  await page.goto(new URL('/private', url).href, { waitUntil: 'domcontentloaded' });
  await page.getByText('Private experience is locked.', { exact: true }).waitFor();
  assert.equal(await page.locator('input').count(), 0);
  await page.getByRole('button', { name: 'Back to fictional demo', exact: true }).click();
  await page.getByTestId('diagram-step-0').waitFor();
  results.push({ label: 'Private access/sign-in/uploads remain locked; Back returns to browser demo', passed: true });
  assert.deepEqual(errors, []);
  assert.deepEqual(results.filter(result => !result.passed), []);
  console.log(`Passed ${results.length} focused desktop/phone accessibility and private-gate checks.`);
} finally {
  await writeFile('generated-artifacts/accessibility-results.json', JSON.stringify({ results, runtimeErrors: errors, completedAt: new Date().toISOString() }, null, 2));
  await browser.close();
}
