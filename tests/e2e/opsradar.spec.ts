import { expect, test } from '@playwright/test';

test.describe('OpsRadar Full E2E & Responsive Verification', () => {
  test('war-room topology radar, chaos fault cascade + AI Commander RCA & trace waterfall', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto('/war-room');

    await expect(page.locator('h1')).toContainText('Service Dependency Topology');
    await expect(page.locator('canvas').first()).toBeVisible();
    await expect(page.getByText('Incident Queue (PostgreSQL)')).toBeVisible();

    // Inject DB pool exhaustion chaos scenario (auto-authenticates Demo JWT)
    await page.getByLabel('Chaos fault scenario').selectOption('db_pool_exhaustion');
    await page.getByRole('button', { name: 'Execute Scenario' }).click();
    await expect(page.getByText(/MESH: CRITICAL/)).toBeVisible();
    await page.waitForTimeout(350);
    await page.screenshot({ path: 'artifacts-warroom.png', fullPage: true });

    // Jump to AI Commander RCA & distributed trace waterfall
    await page.getByRole('button', { name: 'Summon AI Commander' }).first().click();
    await expect(page.locator('h1')).toContainText('AI Incident Commander');
    await expect(page.getByText(/ROOT: postgres-primary/i)).toBeVisible();
    await expect(page.getByText(/Distributed OpenTelemetry Trace Waterfall/i)).toBeVisible();
    await page.waitForTimeout(350);
    await page.screenshot({ path: 'artifacts-commander.png', fullPage: true });

    // Recover healthy baseline cleanly so stack ends clean
    await page.goto('/war-room');
    await page.getByLabel('Chaos fault scenario').selectOption('recover_all');
    await page.getByRole('button', { name: 'Execute Scenario' }).click();
    await expect(page.getByText(/MESH: HEALTHY/)).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('duckdb log sql injection block, valid sql execution, slos & custom otlp ingest', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto('/logs');

    await expect(page.locator('h1')).toContainText('Zero-Trust DuckDB LogQL');
    await expect(page.getByText(/row\(s\) returned/)).toBeVisible();
    await page.waitForTimeout(250);
    await page.screenshot({ path: 'artifacts-logs.png', fullPage: true });

    // Verify AST/sandbox blocks read_text('/etc/passwd') cleanly
    await page.getByRole('button', { name: 'Test Injection Block' }).click();
    await expect(page.getByText(/Blocked by AST\/DuckDB Sandbox/i)).toBeVisible();

    // SLOs + OTLP custom span ingestion + GraphQL @BatchMapping
    await page.goto('/slos');
    await expect(page.locator('h1')).toContainText('SLO Error Budgets');
    await page.getByRole('button', { name: 'Ingest OTLP Span' }).click();
    await expect(page.getByText(/total spans in DuckDB/i)).toBeVisible();
    await page.getByRole('button', { name: /Verify GraphQL/i }).click();
    await expect(page.getByText(/GraphQL @BatchMapping hydrated/i)).toBeVisible();
  });

  test('mobile responsive 390px layout has zero horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/war-room');
    await expect(page.locator('canvas').first()).toBeVisible();
    await page.waitForTimeout(300);
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(hasOverflow).toBe(false);
    await page.screenshot({ path: 'artifacts-mobile.png', fullPage: true });
  });
});
