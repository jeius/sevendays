// #377, the local Site-tab browser probe. Starts admin's Vite on a free
// loopback port with the `scripts/probe-site-tab/` fixture (`SiteTab` alone,
// mocked server boundary), drives Chromium through the real component and
// fails on non-loopback requests or assertion errors. No Worker, credentials
// or database. Main-side tooling only: never part of pnpm check or the
// deployed smoke/visual suites (ADR-0022). Browser/server cleanup runs in
// `finally`.
//
// Usage:
//   pnpm exec playwright install chromium   (once)
//   node scripts/probe-site-tab.mjs
//   node scripts/probe-site-tab.mjs --manual   (prints the URL and serves)

import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const checkout = resolve(scriptDir, '..');
const configPath = resolve(scriptDir, 'probe-site-tab/vite.config.mjs');
const manual = process.argv.includes('--manual');

const results = [];
let exitCode = 0;
let vite;
let browser;
let teardownPromise;

function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`);
}

async function runCase(name, fn) {
  try {
    const detail = await fn();
    record(name, true, detail ?? 'ok');
  } catch (error) {
    record(name, false, error instanceof Error ? error.message : String(error));
  }
}

function freeLoopbackPort() {
  return new Promise((resolvePort, rejectPort) => {
    const server = createServer();
    server.once('error', rejectPort);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolvePort(port));
    });
  });
}

function isLoopback(hostname) {
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1';
}

function signalVite(signal) {
  if (!vite) return;
  try {
    process.kill(-vite.pid, signal);
  } catch {
    try {
      vite.kill(signal);
    } catch {
      // group already gone
    }
  }
}

function viteGroupAlive() {
  if (!vite) return false;
  try {
    process.kill(-vite.pid, 0);
    return true;
  } catch {
    return false;
  }
}

function killViteSync() {
  if (!vite) return;
  signalVite('SIGTERM');
  signalVite('SIGKILL');
}

async function teardown() {
  if (teardownPromise) return teardownPromise;
  teardownPromise = (async () => {
    try {
      if (browser) await browser.close();
    } catch {
      // browser already gone
    }
    if (vite) {
      if (vite.exitCode === null) signalVite('SIGTERM');
      for (let attempt = 0; attempt < 5 && viteGroupAlive(); attempt += 1) {
        signalVite('SIGKILL');
        await new Promise((r) => setTimeout(r, 200));
      }
    }
  })();
  return teardownPromise;
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    const code = signal === 'SIGINT' ? 130 : 143;
    killViteSync();
    setTimeout(() => process.exit(code), 15_000);
    void teardown().finally(() => process.exit(code));
  });
}

async function waitForServer(url, viteProcess) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (viteProcess.exitCode !== null) return false;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (response.status === 200) return true;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

let appUrl = '';

async function gotoCase(page, mode) {
  await page.goto(`${appUrl}?case=${mode}`, { waitUntil: 'load', timeout: 60_000 });
  const site = page.locator('[data-settings-section="site"]');
  await expect(site).toBeVisible({ timeout: 30_000 });
  const save = site.getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeVisible({ timeout: 30_000 });
  return { site, save };
}

async function resolveErrorId(page, control, message, options = {}) {
  const describedBy = await control.getAttribute('aria-describedby');
  expect(describedBy, 'aria-describedby must name the error message').toBeTruthy();
  const tokens = (describedBy ?? '').split(/\s+/).filter(Boolean);
  const entries = await page.evaluate(
    ({ ids, expectedMessage, withinSummary }) =>
      ids.map((id) => {
        const owners = Array.from(document.querySelectorAll('[id]')).filter(
          (node) => node.id === id
        );
        const owner = owners[0] ?? null;
        return {
          id,
          ownerCount: owners.length,
          containsMessage: owner ? (owner.textContent ?? '').includes(expectedMessage) : false,
          inSummary: owner ? owner.closest('[data-site-error-summary]') !== null : false,
          needsSummary: withinSummary,
        };
      }),
    { ids: tokens, expectedMessage: message, withinSummary: Boolean(options.withinSummary) }
  );

  for (const entry of entries) {
    expect(entry.ownerCount, `exactly one element owns error id ${entry.id}`).toBe(1);
  }
  const matching = entries.filter((entry) => entry.containsMessage);
  expect(matching, `exactly one describedby target contains "${message}"`).toHaveLength(1);
  if (options.withinSummary) {
    expect(matching[0].inSummary, `"${message}" lives in the summary entry`).toBe(true);
  }
  return matching[0].id;
}

async function expectInlineAssociation(page, label, message) {
  const control = page.getByLabel(label, { exact: true });
  // Assert the visible message first so a missing mount/resolution fails
  // before the association checks (the RED evidence is a visible message
  // with no aria-invalid/description, not a mount error).
  await expect(page.getByText(message, { exact: true })).toBeVisible();
  await expect(control).toHaveAttribute('aria-invalid', 'true');
  await expect(control).toHaveAccessibleDescription(message);
  const errorId = await resolveErrorId(page, control, message);
  return { control, errorId };
}

async function discard(page) {
  const site = page.locator('[data-settings-section="site"]');
  await site.getByRole('button', { name: 'Discard', exact: true }).click();
  const confirm = page.getByRole('button', { name: 'Discard changes', exact: true });
  await expect(confirm).toBeVisible();
  await confirm.click();
  await expect(confirm).toBeHidden({ timeout: 5000 });
}

async function expectClean(page, removedIds = []) {
  await expect(page.locator('[aria-invalid="true"], [data-site-error-summary]')).toHaveCount(0);
  if (removedIds.length === 0) return;
  const stale = await page.evaluate((ids) => {
    const wanted = new Set(ids);
    return {
      owned: Array.from(document.querySelectorAll('[id]'))
        .filter((node) => wanted.has(node.id))
        .map((node) => node.id),
      referenced: Array.from(document.querySelectorAll('[aria-describedby]'))
        .flatMap((node) =>
          (node.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean)
        )
        .filter((token) => wanted.has(token)),
    };
  }, removedIds);
  expect(stale).toEqual({ owned: [], referenced: [] });
}

async function collectErrorIds(page) {
  return page.evaluate(() => {
    const referenced = Array.from(document.querySelectorAll('[aria-describedby]')).flatMap((node) =>
      (node.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean)
    );
    const summaryIds = Array.from(document.querySelectorAll('[data-site-error-summary] [id]')).map(
      (node) => node.id
    );
    return [...new Set([...referenced, ...summaryIds])];
  });
}

async function resetErrorTargetVisits(page) {
  await page.evaluate(() => {
    window.errorTargetVisits = [];
    if (window.__errorTargetFocusListenerInstalled) return;
    window.__errorTargetFocusListenerInstalled = true;
    document.addEventListener('focusin', (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (!target.closest('[data-settings-section="site"]')) return;
      const isSummary = target.matches('[data-site-error-summary]');
      if (!isSummary && !target.matches('[data-site-inline-error]')) return;
      window.errorTargetVisits.push(
        isSummary ? 'summary' : (target.getAttribute('aria-label') ?? target.tagName)
      );
    });
  });
}

async function getErrorTargetVisits(page) {
  return page.evaluate(() => window.errorTargetVisits ?? []);
}

async function caseClientAssociations(page) {
  const { save } = await gotoCase(page, 'ok');
  const email = page.getByLabel('Studio email', { exact: true });
  const instagram = page.getByLabel('Instagram URL', { exact: true });
  await email.fill('not-an-email');
  await instagram.fill('instagram.com/sevendays');
  await expect(save).toBeEnabled();
  await save.press('Enter');

  const emailError = await expectInlineAssociation(
    page,
    'Studio email',
    'Enter a valid email address.'
  );
  const instagramError = await expectInlineAssociation(
    page,
    'Instagram URL',
    'Enter a full URL (https://…).'
  );
  expect(emailError.errorId).not.toBe(instagramError.errorId);
  expect(await page.evaluate(() => window.saveCalls)).toBe(0);

  await expect(save).toBeEnabled();
  await save.press('Enter');
  const emailRetry = await expectInlineAssociation(
    page,
    'Studio email',
    'Enter a valid email address.'
  );
  const instagramRetry = await expectInlineAssociation(
    page,
    'Instagram URL',
    'Enter a full URL (https://…).'
  );
  expect(emailRetry.errorId).toBe(emailError.errorId);
  expect(instagramRetry.errorId).toBe(instagramError.errorId);
  expect(await page.evaluate(() => window.saveCalls)).toBe(0);
  return `email=${emailError.errorId} instagram=${instagramError.errorId} saveCalls=0`;
}

async function caseMixedAssociations(page) {
  const { site, save } = await gotoCase(page, 'mixed');
  const brand = page.getByLabel('Brand name', { exact: true });
  await brand.fill('Studio');
  await expect(save).toBeEnabled();
  await save.press('Enter');

  const brandError = await expectInlineAssociation(page, 'Brand name', 'Server brand error.');
  const emailError = await expectInlineAssociation(page, 'Studio email', 'Server email error.');
  expect(brandError.errorId).not.toBe(emailError.errorId);

  const summary = site.locator('[data-site-error-summary]');
  await expect(summary).toBeVisible();
  await expect(summary).toHaveAccessibleName('Fix the highlighted fields.');
  await expect(summary.locator('li')).toHaveCount(1);

  const story = page.getByLabel('About story', { exact: true });
  await expect(story).toHaveAttribute('aria-invalid', 'true');
  await expect(story).toHaveAccessibleDescription('Server story error.');
  const storyErrorId = await resolveErrorId(page, story, 'Server story error.', {
    withinSummary: true,
  });
  await expect(page.getByText('Server story error.', { exact: true })).toBeVisible();
  expect(
    await page.evaluate(() => (document.body.innerText.match(/Server story error\./g) ?? []).length)
  ).toBe(1);
  return `brand=${brandError.errorId} email=${emailError.errorId} story=${storyErrorId}`;
}

async function caseClearAndReset(page) {
  // From the client failure, correct the email: only its association/message goes.
  const clientCase = await gotoCase(page, 'ok');
  const email = page.getByLabel('Studio email', { exact: true });
  const instagram = page.getByLabel('Instagram URL', { exact: true });
  await email.fill('not-an-email');
  await instagram.fill('instagram.com/sevendays');
  await expect(clientCase.save).toBeEnabled();
  await clientCase.save.press('Enter');

  const emailError = await expectInlineAssociation(
    page,
    'Studio email',
    'Enter a valid email address.'
  );
  const instagramError = await expectInlineAssociation(
    page,
    'Instagram URL',
    'Enter a full URL (https://…).'
  );

  await email.fill('studio@example.com');
  await expect(page.getByText('Enter a valid email address.', { exact: true })).toHaveCount(0);
  expect(await email.getAttribute('aria-invalid')).toBeNull();
  expect(await email.getAttribute('aria-describedby')).toBeNull();
  expect(await email.getAttribute('data-site-inline-error')).toBeNull();
  const emailIdGone = await page.evaluate(
    (id) => ({
      owned: Array.from(document.querySelectorAll('[id]')).some((node) => node.id === id),
      referenced: Array.from(document.querySelectorAll('[aria-describedby]')).some((node) =>
        (node.getAttribute('aria-describedby') ?? '').split(/\s+/).includes(id)
      ),
    }),
    emailError.errorId
  );
  expect(emailIdGone).toEqual({ owned: false, referenced: false });
  await expect(instagram).toHaveAttribute('aria-invalid', 'true');
  await expect(instagram).toHaveAccessibleDescription('Enter a full URL (https://…).');
  expect(await resolveErrorId(page, instagram, 'Enter a full URL (https://…).')).toBe(
    instagramError.errorId
  );

  await discard(page);
  await expect(email).toHaveValue('');
  await expect(instagram).toHaveValue('');
  await expect(clientCase.save).toBeDisabled();
  await expectClean(page, [emailError.errorId, instagramError.errorId]);

  // Repeat Discard from mixed.
  const mixedCase = await gotoCase(page, 'mixed');
  const brand = page.getByLabel('Brand name', { exact: true });
  await brand.fill('Studio');
  await mixedCase.save.press('Enter');
  await expectInlineAssociation(page, 'Brand name', 'Server brand error.');
  await expectInlineAssociation(page, 'Studio email', 'Server email error.');
  const story = page.getByLabel('About story', { exact: true });
  await expect(story).toHaveAttribute('aria-invalid', 'true');
  await expect(story).toHaveAccessibleDescription('Server story error.');
  await expect(mixedCase.site.locator('[data-site-error-summary]')).toBeVisible();
  const mixedErrorIds = await collectErrorIds(page);
  expect(mixedErrorIds.length).toBeGreaterThan(0);

  await discard(page);
  await expect(brand).toHaveValue('');
  await expect(email).toHaveValue('');
  await expect(story).toHaveValue('');
  await expect(mixedCase.save).toBeDisabled();
  await expectClean(page, mixedErrorIds);

  // On `?case=ok`, correct an invalid draft and save: new clean baseline.
  const okCase = await gotoCase(page, 'ok');
  await email.fill('not-an-email');
  await expect(okCase.save).toBeEnabled();
  await okCase.save.press('Enter');
  const clientError = await expectInlineAssociation(
    page,
    'Studio email',
    'Enter a valid email address.'
  );
  await email.fill('studio@example.com');
  await expect(okCase.save).toBeEnabled();
  await okCase.save.press('Enter');
  await expect(okCase.site.locator('[data-section-actions] [role="status"]')).toHaveText('Saved');
  await expect(okCase.save).toBeDisabled();
  await expect(email).toHaveValue('studio@example.com');
  await expectClean(page, [clientError.errorId]);
  return 'client id cleared, discards reset, ok save baseline clean';
}

async function caseClientRetry(page) {
  const { save } = await gotoCase(page, 'ok');
  const email = page.getByLabel('Studio email', { exact: true });
  const instagram = page.getByLabel('Instagram URL', { exact: true });
  await email.fill('not-an-email');
  await instagram.fill('instagram.com/sevendays');
  await expect(save).toBeEnabled();

  for (let attempt = 0; attempt < 2; attempt += 1) {
    await resetErrorTargetVisits(page);
    await save.press('Enter');
    await expect(page.getByText('Enter a full URL (https://…).', { exact: true })).toBeVisible();
    await expect(instagram).toBeFocused();
    const errorTargetVisits = await getErrorTargetVisits(page);
    expect(errorTargetVisits).toHaveLength(1);
    expect(await page.evaluate(() => window.saveCalls)).toBe(0);
  }

  await email.fill('studio@example.com');
  await expect(email).toBeFocused();
  await expect(instagram).toHaveAccessibleDescription('Enter a full URL (https://…).');
  return 'both attempts focus Instagram once; typing keeps email focused';
}

async function caseServerPageOrder(page) {
  const { site, save } = await gotoCase(page, 'mixed&hold=1');
  const brand = page.getByLabel('Brand name', { exact: true });
  const email = page.getByLabel('Studio email', { exact: true });
  await brand.fill('Studio');
  await expect(save).toBeEnabled();
  await resetErrorTargetVisits(page);
  await save.press('Enter');
  await expect(brand).toBeDisabled();
  await page.evaluate(() => window.releaseSave());
  await expect(page.getByText('Server brand error.', { exact: true })).toBeVisible();
  await expect(brand).toBeEnabled();
  await expect(brand).toBeFocused();
  const errorTargetVisits = await getErrorTargetVisits(page);
  expect(errorTargetVisits).toHaveLength(1);
  await expect(email).toHaveAccessibleDescription('Server email error.');
  await expect(site.locator('[data-site-error-summary]')).toBeVisible();
  return 'brand focused once after delayed release despite email detail first; summary visible';
}

async function caseSummaryFallback(page) {
  const { save } = await gotoCase(page, 'story');
  const story = page.getByLabel('About story', { exact: true });
  await story.fill('A new story.');
  await expect(save).toBeEnabled();
  await resetErrorTargetVisits(page);
  await save.press('Enter');
  await expect(page.getByText('Server story error.', { exact: true })).toBeVisible();
  await expect(page.locator('[data-site-error-summary]')).toBeFocused();
  await expect(story).toHaveAccessibleDescription('Server story error.');
  const errorTargetVisits = await getErrorTargetVisits(page);
  expect(errorTargetVisits).toHaveLength(1);
  return 'summary focused once; story message available from textarea';
}

async function caseNoSpuriousFocus(page) {
  // Clicking Save programmatically keeps focus on the error target so a
  // spurious focus pass would be visible as a moved activeElement.
  const mixedCase = await gotoCase(page, 'mixed');
  const mixedBrand = page.getByLabel('Brand name', { exact: true });
  await mixedBrand.fill('Studio');
  await expect(mixedCase.save).toBeEnabled();
  await mixedCase.save.press('Enter');
  await expect(page.getByText('Server brand error.', { exact: true })).toBeVisible();
  await expect(mixedBrand).toBeFocused();
  await expect(mixedCase.site.locator('[data-site-error-summary]')).toHaveCount(1);
  await page.evaluate(() => window.history.replaceState(null, '', '?case=toast'));
  await resetErrorTargetVisits(page);
  await mixedCase.save.evaluate((button) => button.click());
  await expect(page.getByText('Save failed.', { exact: true })).toBeVisible();
  let errorTargetVisits = await getErrorTargetVisits(page);
  expect(errorTargetVisits).toEqual([]);
  await expect(mixedBrand).toBeFocused();
  await expect(mixedCase.site.locator('[data-site-error-summary]')).toHaveCount(0);

  const toastCase = await gotoCase(page, 'toast');
  const toastBrand = page.getByLabel('Brand name', { exact: true });
  await toastBrand.fill('Studio');
  await expect(toastCase.save).toBeEnabled();
  await resetErrorTargetVisits(page);
  await toastCase.save.press('Enter');
  await expect(page.getByText('Save failed.', { exact: true })).toBeVisible();
  errorTargetVisits = await getErrorTargetVisits(page);
  expect(errorTargetVisits).toEqual([]);
  await expect(toastCase.site.locator('[data-site-error-summary]')).toHaveCount(0);

  const okCase = await gotoCase(page, 'ok');
  const okBrand = page.getByLabel('Brand name', { exact: true });
  await okBrand.fill('Studio');
  await expect(okCase.save).toBeEnabled();
  await resetErrorTargetVisits(page);
  await okCase.save.press('Enter');
  await expect(okCase.site.locator('[data-section-actions] [role="status"]')).toHaveText('Saved');
  errorTargetVisits = await getErrorTargetVisits(page);
  expect(errorTargetVisits).toEqual([]);
  await expect(okCase.site.locator('[data-site-error-summary]')).toHaveCount(0);
  return 'mixed→toast keeps focus on Brand with no error-target visits; toast and ok leave visits empty with no summary';
}

async function expectFocusedTargetUnoccluded(page) {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
  const hit = await page.evaluate(() => {
    const target = document.activeElement;
    if (!(target instanceof HTMLElement)) {
      return { ok: false, reason: 'no focused element' };
    }
    const rect = target.getBoundingClientRect();
    const point = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    const atPoint = document.elementFromPoint(point.x, point.y);
    const label = target.matches('[data-site-error-summary]')
      ? 'summary'
      : (target.getAttribute('aria-label') ?? target.tagName);
    return {
      ok: atPoint instanceof Node && (atPoint === target || target.contains(atPoint)),
      label,
      rect: { top: rect.top, bottom: rect.bottom },
      scrollY: window.scrollY,
      hit: atPoint
        ? {
            tag: atPoint.tagName,
            text: (atPoint.textContent ?? '').trim().slice(0, 80),
          }
        : null,
    };
  });
  expect(
    hit.ok,
    `focused ${hit.label ?? 'element'} centre hit ${JSON.stringify(hit.hit)}; rect=${JSON.stringify(hit.rect)} scrollY=${hit.scrollY}`
  ).toBe(true);
  return hit;
}

async function caseScrolledVisibility(page) {
  const runs = [
    { width: 1280, height: 720, mode: 'mixed', scroll: 300, label: 'Brand name' },
    { width: 390, height: 844, mode: 'mixed', scroll: 300, label: 'Brand name' },
    { width: 390, height: 844, mode: 'mixed', scroll: 420, label: 'Brand name' },
    { width: 390, height: 844, mode: 'story', scroll: 250, label: 'About story' },
  ];
  const observations = [];
  try {
    for (const run of runs) {
      await page.setViewportSize({ width: run.width, height: run.height });
      const { save } = await gotoCase(page, run.mode);
      const field = page.getByLabel(run.label, { exact: true });
      await field.fill(run.mode === 'story' ? 'A new story.' : 'Studio');
      await expect(save).toBeEnabled();
      await page.evaluate((offset) => window.scrollTo(0, offset), run.scroll);
      expect(await page.evaluate(() => Math.round(window.scrollY))).toBe(run.scroll);
      await resetErrorTargetVisits(page);
      await save.press('Enter');
      await expect(
        page.getByText(run.mode === 'story' ? 'Server story error.' : 'Server brand error.', {
          exact: true,
        })
      ).toBeVisible();
      if (run.mode === 'story') {
        await expect(page.locator('[data-site-error-summary]')).toBeFocused();
      } else {
        await expect(field).toBeFocused();
      }
      const hit = await expectFocusedTargetUnoccluded(page);
      expect(await getErrorTargetVisits(page)).toHaveLength(1);
      observations.push(
        `${run.width} ${run.mode} @${run.scroll}: ${hit.label} y=${hit.rect.top.toFixed(0)}-${hit.rect.bottom.toFixed(0)} scrollY=${Math.round(hit.scrollY)}`
      );
    }
  } finally {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  return observations.join('; ');
}

async function runProbe() {
  const context = await browser.newContext();
  const page = await context.newPage();
  const nonLoopbackRequests = [];
  const pageErrors = [];

  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });
  page.on('console', (message) => {
    if (message.type() === 'error') {
      console.log(`  [console.error] ${message.text().slice(0, 300)}`);
    }
  });
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      !isLoopback(url.hostname.replace(/^\[|\]$/g, ''))
    ) {
      nonLoopbackRequests.push(url.href);
      await route.abort();
      return;
    }
    await route.continue();
  });

  try {
    await runCase('client associations', () => caseClientAssociations(page));
    await runCase('mixed associations', () => caseMixedAssociations(page));
    await runCase('clear and reset', () => caseClearAndReset(page));
    await runCase('client retry', () => caseClientRetry(page));
    await runCase('server page order', () => caseServerPageOrder(page));
    await runCase('summary fallback', () => caseSummaryFallback(page));
    await runCase('no spurious focus', () => caseNoSpuriousFocus(page));
    await runCase('scrolled visibility', () => caseScrolledVisibility(page));
  } finally {
    await context.close();
  }

  if (nonLoopbackRequests.length > 0) {
    console.error(`non-loopback requests attempted: ${nonLoopbackRequests.join(', ')}`);
    exitCode = 1;
  }
  if (pageErrors.length > 0) {
    console.error(`page errors: ${pageErrors.join(' | ')}`);
    exitCode = 1;
  }
  return { nonLoopbackRequests, pageErrors };
}

let diagnostic = { nonLoopbackRequests: [], pageErrors: [] };

try {
  const port = await freeLoopbackPort();
  const base = `http://127.0.0.1:${port}`;
  appUrl = `${base}/scripts/probe-site-tab/index.html`;
  vite = spawn(
    'pnpm',
    [
      '--filter',
      '@sevendays/admin',
      'exec',
      'vite',
      '--config',
      configPath,
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--strictPort',
    ],
    { cwd: checkout, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }
  );
  let viteLog = '';
  vite.stdout.on('data', (chunk) => (viteLog += chunk));
  vite.stderr.on('data', (chunk) => (viteLog += chunk));

  const up = await waitForServer(appUrl, vite);
  if (!up) {
    throw new Error(`Vite did not come up at ${appUrl}\n${viteLog.slice(-3000)}`);
  }

  if (manual) {
    console.log(`probe-site-tab manual: ${appUrl}`);
    console.log('Serving until interrupted (Ctrl+C to stop).');
    await new Promise(() => {});
  } else {
    browser = await chromium.launch();
    diagnostic = await runProbe();
  }
} catch (error) {
  console.error(
    `probe error: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`
  );
  exitCode = 1;
} finally {
  await teardown();
}

if (manual) {
  // Reaching here means startup failed; the normal manual wait is signal-driven.
  process.exit(exitCode);
} else {
  if (exitCode === 0 && results.length > 0 && results.some((result) => !result.ok)) {
    exitCode = 1;
  }
  if (results.length === 0) exitCode = 1;
  console.log(
    JSON.stringify(
      {
        checkout,
        url: appUrl,
        cases: results,
        failures: results.filter((result) => !result.ok).map((result) => result.name),
        ...diagnostic,
      },
      null,
      2
    )
  );
  process.exit(exitCode);
}
