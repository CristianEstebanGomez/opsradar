import { expect, test } from '@playwright/test';

test.describe('OpsRadar Full E2E & Responsive Verification', () => {
  test('war-room boots clean healthy, runs chaos cascade, and completes interactive AI Commander workflow', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('response', (res) => {
      if (res.status() >= 400) errors.push(`${res.status()} ${res.url()}`);
    });

    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto('/war-room');

    await expect(page.locator('h1')).toContainText('Service Dependency Topology');
    await expect(page.getByText('MESH: HEALTHY').first()).toBeVisible();
    await expect(page.locator('canvas').first()).toBeVisible();
    await expect(page.getByText('Incident Queue (PostgreSQL)')).toBeVisible();

    // Inject DB pool exhaustion chaos scenario
    await page.getByLabel('Chaos fault scenario').selectOption('db_pool_exhaustion');
    await page.getByRole('button', { name: 'Execute Scenario' }).click();
    await expect(page.getByText('MESH: CRITICAL').first()).toBeVisible();
    await page.waitForTimeout(350);
    await page.screenshot({ path: 'artifacts-warroom.png', fullPage: true });

    // Jump into interactive AI Commander
    await page.getByRole('button', { name: 'Summon AI Commander' }).first().click();
    await expect(page.locator('h1')).toContainText('AI Incident Commander');
    await expect(page.getByText(/ROOT: postgres-primary/i)).toBeVisible();

    // Ask interactive triage prompt and verify grounded tailored reply + timeline update
    await page.getByRole('button', { name: 'Draft Customer Status Update' }).click();
    await expect(page.getByText(/STATUS UPDATE DRAFT/i)).toBeVisible();
    await expect(page.getByText(/AI_COMMANDER_QUERY/).first()).toBeVisible();
    await expect(page.getByText(/Distributed OpenTelemetry Trace Waterfall/i)).toBeVisible();
    await page.waitForTimeout(350);
    await page.screenshot({ path: 'artifacts-commander.png', fullPage: true });

    // Remediate via Auto-Fix button directly inside Commander
    await page.getByRole('button', { name: /Apply Auto-Fix/i }).click();
    await expect(page.getByText(/cluster restored to HEALTHY/i)).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('duckdb logql, non-failing AST verifier guard, slos & otlp ingest emit zero console/network errors', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('response', (res) => {
      if (res.status() >= 400) errors.push(`${res.status()} ${res.url()}`);
    });

    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto('/logs');

    await expect(page.locator('h1')).toContainText('Zero-Trust DuckDB LogQL');
    await expect(page.getByText(/row\(s\) returned/)).toBeVisible();
    await page.waitForTimeout(250);
    await page.screenshot({ path: 'artifacts-logs.png', fullPage: true });

    // Verify AST/sandbox guard reports safely cleanly without firing red 400 errors
    await page.getByRole('button', { name: 'Verify SQL Injection Guard' }).click();
    await expect(page.getByText(/BLOCKED SAFELY/i)).toBeVisible();

    // SLOs + OTLP custom span ingestion + GraphQL @BatchMapping
    await page.goto('/slos');
    await expect(page.locator('h1')).toContainText('SLO Error Budgets');
    await page.getByRole('button', { name: 'Ingest OTLP Span' }).click();
    await expect(page.getByText(/total spans in DuckDB/i)).toBeVisible();
    await page.getByRole('button', { name: /Inspect GraphQL/i }).click();
    await expect(page.getByText(/Zero N\+1 DataLoader Pattern/i)).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('mobile responsive 390px layout has zero horizontal overflow', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/war-room');
    await expect(page.locator('canvas').first()).toBeVisible();
    await page.waitForTimeout(300);
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(hasOverflow).toBe(false);
    await page.screenshot({ path: 'artifacts-mobile.png', fullPage: true });
    expect(errors).toEqual([]);
  });
});
