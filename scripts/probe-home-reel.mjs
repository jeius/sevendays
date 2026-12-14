// #381 slice 2, the local homepage-reel browser probe. Starts its own
// loopback fixture API (raw JSON success bodies for the six homepage GETs,
// fixture images incl. a deliberate 404, writes rejected) and the named
// checkout's landing dev server (API_URL via a fixture env file), then
// drives Chromium through the real SSR loader over five case groups
// (static modes, 5s rotation + manual selection, pause/resume, reduced
// motion, read/image failure) plus the #382 uploaded-frame case (one
// reel-only frame in the unchanged public shape leads statically for
// both rotation flags). Browser page.route() cannot intercept the
// initial SSR reel request, so the stub answers it. Main-side tooling
// only: never part of pnpm check or the deployed smoke/visual suites
// (ADR-0022). Every owned process is shut down in `finally`.
//
// Usage:
//   pnpm exec playwright install chromium   (once)
//   node scripts/probe-home-reel.mjs --checkout <path> --port <port>
// The stub API port is derived (10000 + landing port) so it can never
// collide with the real API on 8787.

import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const checkoutArg = args[args.indexOf('--checkout') + 1];
const portArg = args[args.indexOf('--port') + 1];
const usage = 'Usage: node scripts/probe-home-reel.mjs --checkout <path> --port <port>';
if (
  args.indexOf('--checkout') === -1 ||
  !checkoutArg ||
  args.indexOf('--port') === -1 ||
  !portArg ||
  !/^\d+$/.test(portArg) ||
  Number(portArg) < 1 ||
  Number(portArg) > 65535
) {
  console.error(usage);
  process.exit(1);
}
const checkout = resolve(checkoutArg);
const port = Number(portArg);
const stubPort = 10000 + port;
const base = `http://127.0.0.1:${port}`;
const stubOrigin = `http://127.0.0.1:${stubPort}`;

// Match EMPTY_SITE_SETTINGS (packages/types/src/site-settings.ts).
const EMPTY_SITE_SETTINGS = {
  brandName: null,
  brandTagline: null,
  logoImageUrl: null,
  homeTitle: null,
  homeDescription: null,
  packagesTitle: null,
  packagesDescription: null,
  branchesTitle: null,
  branchesDescription: null,
  servicesTitle: null,
  servicesDescription: null,
  aboutTitle: null,
  aboutDescription: null,
  aboutStory: null,
  kickerGallery: null,
  kickerPackages: null,
  kickerServices: null,
  kickerTestimonials: null,
  socialInstagram: null,
  socialFacebook: null,
  socialTiktok: null,
  bannerTitle: null,
  bannerBody: null,
  bannerIsActive: false,
  contactEmail: null,
  contactPhone: null,
};

const BUILTIN_ALT =
  'Photographer holding a Canon DSLR by the studio window (the studio’s own photo)';

// 1x1 transparent PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

const frame = (n, title, image = `frame${n}.png`) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  photoUrl: `${stubOrigin}/images/${image}`,
  title,
});

// Mutable fixture scenario: each case varies ONLY the reel response.
const scenario = { status: 200, body: { rotationEnabled: false, frames: [] } };
let writeAttempts = 0;

const stub = createServer((req, res) => {
  const url = new URL(req.url ?? '/', stubOrigin);
  const json = (status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (req.method !== 'GET') {
    writeAttempts += 1;
    json(405, { error: 'probe stub rejects writes' });
    return;
  }
  switch (url.pathname) {
    case '/api/v1/site-settings':
      return json(200, EMPTY_SITE_SETTINGS);
    case '/api/v1/service-packages':
    case '/api/v1/studio-services':
    case '/api/v1/testimonials':
      return json(200, []);
    case '/api/v1/gallery':
      return json(200, { categories: [], photos: [] });
    case '/api/v1/home-reel':
      return json(scenario.status, scenario.body);
    default:
      if (url.pathname.startsWith('/images/') && url.pathname !== '/images/broken.png') {
        res.writeHead(200, { 'content-type': 'image/png' });
        res.end(PNG);
        return;
      }
      return json(404, { error: 'not found' });
  }
});

const results = [];
function check(caseName, ok, detail) {
  results.push({ caseName, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${caseName}: ${detail}`);
}

let landing;
let browser;
let tmp;
let devVarsPath;
let devVarsCreated = false;
let exitCode = 0;

// Idempotent teardown shared by `finally` and the signal handlers: Ctrl-C
// must not skip cleanup (or strand the detached landing process group).
// Every step is individually guarded (and the close steps time-boxed): a
// hung browser/stub close must never skip the landing kill or the file
// removal: verified by a SIGINT probe, which stranded all three before
// this hardening.
let teardownPromise = null;
function teardown() {
  if (!teardownPromise) {
    teardownPromise = (async () => {
      const step = async (fn, timeoutMs) => {
        try {
          if (timeoutMs) {
            // Attach a catch BEFORE racing: the abandoned loser promise
            // (a slow browser close) must not surface as an unhandled
            // rejection and kill the process mid-teardown.
            const running = fn();
            running.catch(() => {});
            await Promise.race([running, new Promise((r) => setTimeout(r, timeoutMs))]);
          } else {
            await fn();
          }
        } catch {
          // teardown continues to the next step regardless
        }
      };
      // Landing kill + file removal FIRST: in the SIGINT probe the
      // process died ~50ms into browser.close() (before any later step
      // could run), stranding the landing group and .dev.vars. Cleanup
      // that must not strand therefore precedes the browser/stub closes.
      await step(async () => {
        if (!landing) return;
        const groupAlive = () => {
          try {
            process.kill(-landing.pid, 0);
            return true;
          } catch {
            return false;
          }
        };
        const signalGroup = (signal) => {
          try {
            process.kill(-landing.pid, signal);
          } catch {
            try {
              landing.kill(signal);
            } catch {
              // group already gone
            }
          }
        };
        if (landing.exitCode === null) signalGroup('SIGTERM');
        // Escalate until the group is actually gone (the pnpm wrapper
        // may report exit while vite/workerd children linger, and a
        // single SIGKILL raced one signal-test run): bounded loop.
        for (let attempt = 0; attempt < 6 && groupAlive(); attempt += 1) {
          signalGroup('SIGKILL');
          await new Promise((r) => setTimeout(r, 500));
        }
      });
      // Remove ONLY the .dev.vars this probe created (never a developer's).
      if (devVarsPath && devVarsCreated) {
        await rm(devVarsPath, { force: true }).catch(() => {});
      }
      if (tmp) await rm(tmp, { recursive: true, force: true }).catch(() => {});
      await step(async () => {
        if (browser) await browser.close();
      }, 5000);
      await step(async () => {
        stub.closeAllConnections?.();
        await new Promise((r) => stub.close(() => r()));
      }, 3000);
    })();
  }
  return teardownPromise;
}
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    const code = signal === 'SIGINT' ? 130 : 143;
    // Synchronous critical cleanup FIRST: in the SIGINT probe the
    // process died ~100ms into async teardown (the Playwright driver
    // exits on the signal and the process follows before later awaited
    // steps run). Kill the landing group and remove probe-created
    // files synchronously, before any await can be preempted.
    try {
      if (landing) {
        try {
          process.kill(-landing.pid, 'SIGTERM');
        } catch {
          landing.kill('SIGTERM');
        }
        try {
          process.kill(-landing.pid, 'SIGKILL');
        } catch {
          try {
            landing.kill('SIGKILL');
          } catch {
            // group already gone
          }
        }
      }
    } catch {}
    if (devVarsPath && devVarsCreated) {
      try {
        rmSync(devVarsPath, { force: true });
      } catch {}
    }
    if (tmp) {
      try {
        rmSync(tmp, { recursive: true, force: true });
      } catch {}
    }
    // Hard fallback: exit nonzero even if teardown somehow stalls.
    setTimeout(() => process.exit(code), 20_000);
    void teardown()
      .catch(() => {})
      .finally(() => {
        process.exit(code);
      });
  });
}

async function waitForCounter(page, expected, timeoutMs = 8000) {
  await page.waitForFunction((exp) => document.body?.innerText.includes(exp) ?? false, expected, {
    timeout: timeoutMs,
  });
}

const heroImg = (page) =>
  page.locator('[data-home-composition="darkroom-atelier"] section img').first();

async function gotoHome(page) {
  await page.goto(`${base}/`, { waitUntil: 'networkidle', timeout: 60_000 });
  await page.waitForSelector('[data-home-composition="darkroom-atelier"]', { timeout: 30_000 });
}

try {
  await new Promise((resolveListen) => stub.listen(stubPort, '127.0.0.1', resolveListen));
  tmp = await mkdtemp(join(tmpdir(), 'probe-home-reel-'));
  const envFile = join(tmp, 'fixture.env');
  await writeFile(envFile, `API_URL=${stubOrigin}\n`);
  // The Cloudflare vite plugin runs dev SSR inside workerd, whose env
  // comes from .dev.vars (gitignored): process/dotenv env alone never
  // reaches process.env.API_URL in the worker (verified locally). Write
  // the same fixture value there ONLY when absent: an existing developer
  // file is never backed up, overwritten, or removed: refuse to run.
  devVarsPath = join(checkout, 'apps/landing/.dev.vars');
  let devVarsExists = true;
  try {
    await access(devVarsPath);
  } catch {
    devVarsExists = false;
  }
  if (devVarsExists) {
    throw new Error(
      `refusing to run: ${devVarsPath} already exists (the probe never overwrites a developer .dev.vars); move it aside and re-run`
    );
  }
  await writeFile(devVarsPath, `API_URL=${stubOrigin}\n`);
  devVarsCreated = true;

  landing = spawn(
    'pnpm',
    [
      '--filter',
      '@sevendays/landing',
      'exec',
      'dotenv',
      '-e',
      envFile,
      '--',
      'vite',
      'dev',
      '--port',
      String(port),
      '--strictPort',
    ],
    { cwd: checkout, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }
  );
  let landingLog = '';
  landing.stdout.on('data', (d) => (landingLog += d));
  landing.stderr.on('data', (d) => (landingLog += d));

  const deadline = Date.now() + 120_000;
  let up = false;
  while (Date.now() < deadline) {
    if (landing.exitCode !== null) break;
    try {
      const res = await fetch(`${base}/`, { signal: AbortSignal.timeout(3000) });
      if (res.status < 500) {
        up = true;
        break;
      }
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (!up) {
    console.error(`landing dev server did not come up on ${base}\n${landingLog.slice(-3000)}`);
    process.exitCode = 1;
  } else {
    browser = await chromium.launch();
    const context = await browser.newContext();
    const page = await context.newPage();
    page.on('console', (m) => {
      if (m.type() === 'error') console.log(`  [console.error] ${m.text().slice(0, 200)}`);
    });

    // Case 1: Off with multiple, On with none, On with one: static, no controls.
    const staticCases = [
      {
        name: 'static/off-multiple',
        body: { rotationEnabled: false, frames: [frame(1, 'Frame One'), frame(2, 'Frame Two')] },
        alt: 'Frame One',
      },
      {
        name: 'static/on-none',
        body: { rotationEnabled: true, frames: [] },
        alt: BUILTIN_ALT,
      },
      {
        name: 'static/on-one',
        body: { rotationEnabled: true, frames: [frame(1, 'Frame One')] },
        alt: 'Frame One',
      },
    ];
    for (const c of staticCases) {
      scenario.status = 200;
      scenario.body = c.body;
      await gotoHome(page);
      const alt1 = await heroImg(page).getAttribute('alt');
      const pauseCount = await page.getByLabel('Pause studio reel').count();
      const segmentCount = await page.getByLabel(/Show studio frame/).count();
      await page.waitForTimeout(5500);
      const alt2 = await heroImg(page).getAttribute('alt');
      check(
        c.name,
        alt1 === c.alt && alt2 === c.alt && pauseCount === 0 && segmentCount === 0,
        `alt="${alt2}" controls=${pauseCount + segmentCount}, unchanged past one interval`
      );
    }

    // Case 1b (#382): an uploaded reel-only frame arrives in the SAME
    // public shape ({id, photoUrl, title}); its alt rides `title`. One
    // such frame is a static lead for both rotation flags: one hero
    // image with the supplied alt+src, no playback controls, and the
    // page's edition links unchanged from the static baseline.
    const pageHrefs = async (p) =>
      [
        ...new Set(
          await p.locator('a[href]').evaluateAll((els) => els.map((e) => e.getAttribute('href')))
        ),
      ].sort();
    scenario.status = 200;
    scenario.body = { rotationEnabled: true, frames: [frame(1, 'Frame One')] };
    await gotoHome(page);
    const baselineHrefs = await pageHrefs(page);
    const uploaded = frame(7, 'Studio portrait', 'uploaded.jpg');
    for (const rotationEnabled of [false, true]) {
      scenario.status = 200;
      scenario.body = { rotationEnabled, frames: [uploaded] };
      await gotoHome(page);
      const heroCount = await page
        .locator('[data-home-composition="darkroom-atelier"] section img')
        .count();
      const uploadedAlt = await heroImg(page).getAttribute('alt');
      const uploadedSrc = await heroImg(page).getAttribute('src');
      const uploadedPause = await page.getByLabel('Pause studio reel').count();
      const uploadedSegments = await page.getByLabel(/Show studio frame/).count();
      const uploadedHrefs = await pageHrefs(page);
      const hrefsUnchanged = JSON.stringify(uploadedHrefs) === JSON.stringify(baselineHrefs);
      if (!rotationEnabled) await page.waitForTimeout(5500);
      const uploadedAltHeld = await heroImg(page).getAttribute('alt');
      check(
        `uploaded-frame/${rotationEnabled ? 'on' : 'off'}-single`,
        heroCount === 1 &&
          uploadedAlt === 'Studio portrait' &&
          uploadedAltHeld === 'Studio portrait' &&
          uploadedSrc === uploaded.photoUrl &&
          uploadedPause === 0 &&
          uploadedSegments === 0 &&
          hrefsUnchanged,
        `alt="${uploadedAltHeld}" src=${uploadedSrc} heroImgs=${heroCount} controls=${uploadedPause + uploadedSegments} editionLinksUnchanged=${hrefsUnchanged}`
      );
    }

    const threeFrames = {
      rotationEnabled: true,
      frames: [frame(1, 'Frame One'), frame(2, 'Frame Two'), frame(3, 'Frame Three')],
    };

    // Case 2: On with three frames: advance, staff-order traversal, wrap, manual jump.
    scenario.status = 200;
    scenario.body = threeFrames;
    await gotoHome(page);
    await waitForCounter(page, '01 / 03');
    const altOnLoad = await heroImg(page).getAttribute('alt');
    const activeSegmentClass = await page
      .getByLabel('Show studio frame 1')
      .locator('span')
      .getAttribute('class');
    await waitForCounter(page, '02 / 03', 9000);
    const altAfterAdvance = await heroImg(page).getAttribute('alt');
    await page.getByLabel('Show studio frame 3').click();
    await waitForCounter(page, '03 / 03');
    const altAfterJump = await heroImg(page).getAttribute('alt');
    await waitForCounter(page, '01 / 03', 9000);
    check(
      'rotating/three-frames',
      altOnLoad === 'Frame One' &&
        altAfterAdvance === 'Frame Two' &&
        altAfterJump === 'Frame Three' &&
        (activeSegmentClass ?? '').includes('animate-reel-progress'),
      `load="${altOnLoad}" → advance="${altAfterAdvance}" segmentProgress=${(activeSegmentClass ?? '').includes('animate-reel-progress')} → jump="${altAfterJump}" → wrapped to 01 / 03`
    );

    // Case 3: Pause holds past one interval; Resume advances again.
    scenario.status = 200;
    scenario.body = threeFrames;
    await gotoHome(page);
    await waitForCounter(page, '01 / 03');
    await page.getByLabel('Pause studio reel').click();
    await page.waitForTimeout(6000);
    const pausedText = await page.evaluate(() => document.body.innerText);
    const stillFirst =
      pausedText.includes('01 / 03') && (await heroImg(page).getAttribute('alt')) === 'Frame One';
    await page.getByLabel('Resume studio reel').click();
    await waitForCounter(page, '02 / 03', 9000);
    check(
      'pause-resume',
      stillFirst,
      `held 01 / 03 for 6s while paused=${stillFirst}, advanced after Resume`
    );

    // Case 4: Reduced motion: no auto-advance, no CSS progression, manual works.
    const reducedContext = await browser.newContext({ reducedMotion: 'reduce' });
    const reducedPage = await reducedContext.newPage();
    scenario.status = 200;
    scenario.body = threeFrames;
    await gotoHome(reducedPage);
    await waitForCounter(reducedPage, '01 / 03');
    await reducedPage.waitForTimeout(6000);
    const reducedText = await reducedPage.evaluate(() => document.body.innerText);
    const animName = await reducedPage
      .getByLabel('Show studio frame 1')
      .locator('span')
      .evaluate((el) => getComputedStyle(el).animationName);
    const heldReduced = reducedText.includes('01 / 03');
    await reducedPage.getByLabel('Show studio frame 2').click();
    await waitForCounter(reducedPage, '02 / 03');
    const altReducedManual = await heroImg(reducedPage).getAttribute('alt');
    await reducedPage.waitForTimeout(5500);
    const altReducedHeld = await heroImg(reducedPage).getAttribute('alt');
    check(
      'reduced-motion',
      heldReduced &&
        animName === 'none' &&
        altReducedManual === 'Frame Two' &&
        altReducedHeld === 'Frame Two',
      `held 01 / 03=${heldReduced} activeSegmentAnimation=${animName} manual→"${altReducedManual}" held="${altReducedHeld}"`
    );
    await reducedContext.close();

    // Case 5a: Failed reel read: homepage + built-in photo still render.
    scenario.status = 500;
    scenario.body = { error: 'fixture failure' };
    await gotoHome(page);
    const altReadFail = await heroImg(page).getAttribute('alt');
    check(
      'failure/read',
      altReadFail === BUILTIN_ALT && (await page.getByLabel('Pause studio reel').count()) === 0,
      `alt="${altReadFail}" no controls`
    );

    // Case 5b: A later frame's image 404s: switch to built-in still, controls torn down.
    scenario.status = 200;
    scenario.body = {
      rotationEnabled: true,
      frames: [
        frame(1, 'Frame One'),
        frame(9, 'Broken Frame', 'broken.png'),
        frame(3, 'Frame Three'),
      ],
    };
    await gotoHome(page);
    await waitForCounter(page, '01 / 03');
    await page.getByLabel('Show studio frame 2').click();
    await page.waitForFunction(
      (alt) => {
        const img = document.querySelector(
          '[data-home-composition="darkroom-atelier"] section img'
        );
        return img?.getAttribute('alt') === alt;
      },
      BUILTIN_ALT,
      { timeout: 8000 }
    );
    const controlsAfterFailure = await page.getByLabel('Pause studio reel').count();
    await page.waitForTimeout(5500);
    const altImageFailHeld = await heroImg(page).getAttribute('alt');
    check(
      'failure/image',
      controlsAfterFailure === 0 && altImageFailHeld === BUILTIN_ALT,
      `switched to built-in alt="${altImageFailHeld}" controls=${controlsAfterFailure}, held past one interval`
    );

    // Case 5c: the FIRST curated frame 404s before hydration (client JS
    // delayed long enough for the SSR image to fail first): React's
    // onError never fires for it, so the post-hydration guard must latch
    // the built-in still, tear controls down, and never advance.
    scenario.status = 200;
    scenario.body = {
      rotationEnabled: true,
      frames: [
        frame(9, 'Broken Frame', 'broken.png'),
        frame(2, 'Frame Two'),
        frame(3, 'Frame Three'),
      ],
    };
    const delayedContext = await browser.newContext();
    const delayedPage = await delayedContext.newPage();
    // Delay ONLY the first script (the client entry): hydration cannot
    // start until it lands seconds later, while the SSR <img> 404 from
    // the stub completes almost immediately. Delaying every chunk would
    // stall networkidle past the navigation timeout.
    let entryDelayed = false;
    await delayedPage.route('**/*', async (route) => {
      if (route.request().resourceType() === 'script' && !entryDelayed) {
        entryDelayed = true;
        await new Promise((r) => setTimeout(r, 5000));
      }
      await route.continue();
    });
    await gotoHome(delayedPage);
    await delayedPage.waitForFunction(
      (alt) => {
        const img = document.querySelector(
          '[data-home-composition="darkroom-atelier"] section img'
        );
        return img?.getAttribute('alt') === alt;
      },
      BUILTIN_ALT,
      { timeout: 15000 }
    );
    const controlsAfterDelayedFailure = await delayedPage.getByLabel('Pause studio reel').count();
    await delayedPage.waitForTimeout(5500);
    const altDelayedHeld = await heroImg(delayedPage).getAttribute('alt');
    check(
      'failure/delayed-hydration-image',
      controlsAfterDelayedFailure === 0 && altDelayedHeld === BUILTIN_ALT,
      `pre-hydration 404 fell back to built-in alt="${altDelayedHeld}" controls=${controlsAfterDelayedFailure}, held past one interval`
    );
    await delayedContext.close();

    await context.close();
  }
} catch (err) {
  console.error('probe error:', err);
  exitCode = 1;
} finally {
  await teardown();
}

const failures = results.filter((r) => !r.ok);
console.log(
  JSON.stringify(
    {
      checkout,
      port,
      stubPort,
      cases: results.length,
      failures: failures.map((f) => f.caseName),
      writeAttempts,
    },
    null,
    2
  )
);
if (failures.length > 0 || results.length === 0 || writeAttempts > 0) exitCode = 1;
process.exit(exitCode || process.exitCode || 0);
