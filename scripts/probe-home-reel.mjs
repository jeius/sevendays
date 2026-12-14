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

// #383: an asymmetric 400x300 image with bright quadrants and three visible
// off-center markers. The probe knows every marker's natural coordinate, so
// it can predict where each must land on screen for a given framing.
const ASYMMETRIC = { width: 400, height: 300 };
const MARKERS = {
  magenta: { x: 120, y: 90 },
  cyan: { x: 280, y: 210 },
  yellow: { x: 200, y: 150 },
};
const ASYMMETRIC_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="${ASYMMETRIC.width}" height="${ASYMMETRIC.height}" viewBox="0 0 ${ASYMMETRIC.width} ${ASYMMETRIC.height}">
  <rect width="200" height="150" fill="#d29922"/>
  <rect x="200" width="200" height="150" fill="#8250df"/>
  <rect y="150" width="200" height="150" fill="#1f6feb"/>
  <rect x="200" y="150" width="200" height="150" fill="#2ea043"/>
  <circle cx="${MARKERS.magenta.x}" cy="${MARKERS.magenta.y}" r="26" fill="#ff00ff"/>
  <circle cx="${MARKERS.cyan.x}" cy="${MARKERS.cyan.y}" r="26" fill="#00ffff"/>
  <circle cx="${MARKERS.yellow.x}" cy="${MARKERS.yellow.y}" r="20" fill="#ffff00"/>
</svg>`;

const frame = (n, title, image = `frame${n}.png`) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  photoUrl: `${stubOrigin}/images/${image}`,
  title,
});

// #383: a frame carrying the one normalized source focus (or none at all:
// an absent key, never `framing: undefined`).
const framedFrame = (n, title, framing, image = 'asymmetric.svg') => ({
  ...frame(n, title, image),
  ...(framing ? { framing } : {}),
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
      if (url.pathname === '/images/asymmetric.svg') {
        res.writeHead(200, { 'content-type': 'image/svg+xml' });
        res.end(ASYMMETRIC_SVG);
        return;
      }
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

const heroSection = (page) =>
  page.locator('[data-home-composition="darkroom-atelier"] section').first();

// #383: wait until the saved-focus placement has been measured and every
// entrance animation has finished, so geometry is read at rest.
async function settleHero(page) {
  await page.waitForFunction(
    () => {
      const img = document.querySelector('[data-home-composition="darkroom-atelier"] section img');
      if (!img) return false;
      const wrapper = img.parentElement;
      const animations = [...(img.getAnimations?.() ?? []), ...(wrapper?.getAnimations?.() ?? [])];
      return animations.every((animation) => animation.playState !== 'running');
    },
    null,
    { timeout: 10_000 }
  );
}

// Independent projection written from the plan text (cover scale x zoom,
// centre-relative offset, clamped to the covered edge). Never imported from
// the app under test.
function expectedPlacement(source, box, framing, alignment) {
  const scale =
    Math.max(box.width / source.width, box.height / source.height) * (framing?.zoom ?? 1);
  const size = { width: source.width * scale, height: source.height * scale };
  const clampValue = (value, min, max) => Math.min(max, Math.max(min, value));
  const axis = (rendered, boxLength, focus, align) => {
    const halfOverflow = (rendered - boxLength) / 2;
    return focus === undefined
      ? (0.5 - align) * 2 * halfOverflow
      : clampValue((0.5 - focus) * rendered, -halfOverflow, halfOverflow);
  };
  return {
    size,
    offset: {
      x: axis(size.width, box.width, framing?.x, alignment.x),
      y: axis(size.height, box.height, framing?.y, alignment.y),
    },
  };
}

// Decode the real screenshot in the page and return the requested pixels.
async function samplePixels(page, clip, points) {
  const shot = await page.screenshot({ clip });
  return page.evaluate(
    async ({ b64, samplePoints }) => {
      const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob();
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');
      context.drawImage(bitmap, 0, 0);
      return samplePoints.map(([x, y]) =>
        Array.from(context.getImageData(Math.round(x), Math.round(y), 1, 1).data)
      );
    },
    { b64: shot.toString('base64'), samplePoints: points }
  );
}

const near = (actual, expected, tolerance = 1) => Math.abs(actual - expected) <= tolerance;

// #383: a framed hero must place the scaled image exactly where the shared
// projection says, cover the whole visible box, and show the magenta marker
// at its predicted pixel when it is not legitimately cropped away.
async function checkFramed(page, caseName, framing, alignment) {
  await settleHero(page);
  const sectionBox = await heroSection(page).boundingBox();
  const imgBox = await heroImg(page).boundingBox();
  if (!sectionBox || !imgBox) {
    check(caseName, false, 'hero section or image not visible');
    return;
  }
  const box = { width: sectionBox.width, height: sectionBox.height };
  const expected = expectedPlacement(ASYMMETRIC, box, framing, alignment);
  const expectedLeft = sectionBox.x + box.width / 2 - expected.size.width / 2 + expected.offset.x;
  const expectedTop = sectionBox.y + box.height / 2 - expected.size.height / 2 + expected.offset.y;
  const dx = Math.abs(imgBox.x - expectedLeft);
  const dy = Math.abs(imgBox.y - expectedTop);
  const dw = Math.abs(imgBox.width - expected.size.width);
  const dh = Math.abs(imgBox.height - expected.size.height);
  const covered =
    imgBox.x <= sectionBox.x + 1 &&
    imgBox.y <= sectionBox.y + 1 &&
    imgBox.x + imgBox.width >= sectionBox.x + box.width - 1 &&
    imgBox.y + imgBox.height >= sectionBox.y + box.height - 1;

  const marker = MARKERS.magenta;
  const markerX = imgBox.x + (marker.x / ASYMMETRIC.width) * imgBox.width;
  const markerY = imgBox.y + (marker.y / ASYMMETRIC.height) * imgBox.height;
  const expectedMarkerX =
    sectionBox.x +
    box.width / 2 +
    expected.offset.x +
    (marker.x / ASYMMETRIC.width - 0.5) * expected.size.width;
  const expectedMarkerY =
    sectionBox.y +
    box.height / 2 +
    expected.offset.y +
    (marker.y / ASYMMETRIC.height - 0.5) * expected.size.height;
  const markerDx = Math.abs(markerX - expectedMarkerX);
  const markerDy = Math.abs(markerY - expectedMarkerY);

  // #383: the framed path must end as opaque as the unframed path. The
  // entrance keyframes (fill: both) now sit on the wrapper, so the product
  // of the image's ancestors must be 1 at rest, never the base 0.65.
  const effectiveOpacity = await heroImg(page).evaluate((element) => {
    let opacity = 1;
    for (let node = element; node && node !== document.documentElement; node = node.parentElement) {
      opacity *= Number(getComputedStyle(node).opacity);
    }
    return opacity;
  });
  const opacityOk = Math.abs(effectiveOpacity - 1) < 0.01;

  const viewportSize = page.viewportSize();
  const clip = {
    x: Math.max(0, sectionBox.x),
    y: Math.max(0, sectionBox.y),
    width: Math.min(viewportSize.width, sectionBox.x + box.width) - Math.max(0, sectionBox.x),
    height: Math.min(viewportSize.height, sectionBox.y + box.height) - Math.max(0, sectionBox.y),
  };
  const markerInClip =
    markerX >= clip.x &&
    markerX <= clip.x + clip.width &&
    markerY >= clip.y &&
    markerY <= clip.y + clip.height;
  let markerOk = true;
  let pixelDetail = 'marker cropped away (skipped)';
  if (markerInClip) {
    const [[r, g, b]] = await samplePixels(page, clip, [[markerX - clip.x, markerY - clip.y]]);
    markerOk = r > g + 20 && b > g + 20;
    pixelDetail = `markerPixel=rgb(${r},${g},${b}) magenta=${markerOk}`;
  }

  check(
    caseName,
    dx <= 1 &&
      dy <= 1 &&
      dw <= 1 &&
      dh <= 1 &&
      markerDx <= 1 &&
      markerDy <= 1 &&
      covered &&
      markerOk &&
      opacityOk,
    `Δ=(${dx.toFixed(2)},${dy.toFixed(2)},${dw.toFixed(2)},${dh.toFixed(2)}) markerΔ=(${markerDx.toFixed(2)},${markerDy.toFixed(2)}) covered=${covered} opacity=${effectiveOpacity.toFixed(2)} ${pixelDetail} box=${box.width.toFixed(0)}x${box.height.toFixed(0)}`
  );
}

// #383: no saved focus keeps the shipped object-position rule (static
// right/center, rotating 50% / 20%) and the plain full-box image.
async function checkUnframed(page, caseName, alignment) {
  const sectionBox = await heroSection(page).boundingBox();
  const img = heroImg(page);
  const imgBox = await img.boundingBox();
  if (!sectionBox || !imgBox) {
    check(caseName, false, 'hero section or image not visible');
    return;
  }
  const objectPosition = await img.evaluate((element) => getComputedStyle(element).objectPosition);
  const inlineTransform = await img.evaluate((element) => element.style.transform);
  const expectedPosition = `${alignment.x * 100}% ${alignment.y * 100}%`;
  const boxCovers =
    near(imgBox.x, sectionBox.x) &&
    near(imgBox.y, sectionBox.y) &&
    near(imgBox.width, sectionBox.width) &&
    near(imgBox.height, sectionBox.height);
  check(
    caseName,
    boxCovers && objectPosition === expectedPosition && inlineTransform === '',
    `objectPosition="${objectPosition}" expected="${expectedPosition}" boxCovers=${boxCovers} inlineTransform="${inlineTransform}"`
  );
}

const FRAMING_A = { x: 0.3, y: 0.3, zoom: 1.5 };
const FRAMING_B = { x: 0.7, y: 0.7, zoom: 2 };

async function runFramingCases(page, viewport) {
  const vp = `${viewport.width}x${viewport.height}`;
  await page.setViewportSize(viewport);
  scenario.status = 200;

  scenario.body = { rotationEnabled: false, frames: [framedFrame(31, 'Framed static', FRAMING_A)] };
  await gotoHome(page);
  await checkFramed(page, `framing/${vp}/static`, FRAMING_A, { x: 1, y: 0.5 });

  scenario.body = {
    rotationEnabled: true,
    frames: [framedFrame(31, 'Framed A', FRAMING_A), framedFrame(32, 'Framed B', FRAMING_B)],
  };
  await gotoHome(page);
  await page.getByLabel('Pause studio reel').click();
  await checkFramed(page, `framing/${vp}/rotating-first`, FRAMING_A, { x: 0.5, y: 0.2 });
  await page.getByLabel('Resume studio reel').click();
  await waitForCounter(page, '02 / 02', 9000);
  await page.getByLabel('Pause studio reel').click();
  await checkFramed(page, `framing/${vp}/rotating-advance`, FRAMING_B, { x: 0.5, y: 0.2 });

  scenario.body = {
    rotationEnabled: true,
    frames: [framedFrame(32, 'Framed B', FRAMING_B), framedFrame(31, 'Framed A', FRAMING_A)],
  };
  await gotoHome(page);
  await page.getByLabel('Pause studio reel').click();
  await checkFramed(page, `framing/${vp}/reorder`, FRAMING_B, { x: 0.5, y: 0.2 });

  scenario.body = { rotationEnabled: false, frames: [framedFrame(31, 'Unframed static')] };
  await gotoHome(page);
  await checkUnframed(page, `framing/${vp}/reset-static`, { x: 1, y: 0.5 });

  scenario.body = {
    rotationEnabled: true,
    frames: [framedFrame(31, 'Unframed first'), framedFrame(32, 'Framed second', FRAMING_B)],
  };
  await gotoHome(page);
  await page.getByLabel('Pause studio reel').click();
  await checkUnframed(page, `framing/${vp}/reset-rotating`, { x: 0.5, y: 0.2 });

  // Resize without reload: the ResizeObserver must re-measure the new box.
  const other = viewport.width === 390 ? { width: 1280, height: 720 } : { width: 390, height: 844 };
  scenario.body = { rotationEnabled: false, frames: [framedFrame(31, 'Framed static', FRAMING_A)] };
  await gotoHome(page);
  await checkFramed(page, `framing/${vp}/resize-before`, FRAMING_A, { x: 1, y: 0.5 });
  await page.setViewportSize(other);
  await checkFramed(page, `framing/${vp}/resize-without-reload`, FRAMING_A, { x: 1, y: 0.5 });
  await page.setViewportSize(viewport);

  // Cached image load: the same URL again, complete before hydration.
  await gotoHome(page);
  await checkFramed(page, `framing/${vp}/cached-reload`, FRAMING_A, { x: 1, y: 0.5 });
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

    // Case 4b (#383): reduced motion still places a framed image exactly.
    scenario.status = 200;
    scenario.body = {
      rotationEnabled: true,
      frames: [framedFrame(31, 'Framed A', FRAMING_A), framedFrame(32, 'Framed B', FRAMING_B)],
    };
    await gotoHome(reducedPage);
    await checkFramed(reducedPage, 'framing/reduced-motion', FRAMING_A, { x: 0.5, y: 0.2 });
    await reducedContext.close();

    // Case 4c (#383): both editions' hero boxes: static, rotating, reorder,
    // Reset, resize without reload and a cached image, at phone and desktop.
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 1280, height: 720 },
    ]) {
      await runFramingCases(page, viewport);
    }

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

    // Case 5b2 (#383): a framed active image fails: same built-in fallback.
    scenario.status = 200;
    scenario.body = {
      rotationEnabled: true,
      frames: [
        framedFrame(31, 'Framed A', FRAMING_A),
        framedFrame(9, 'Broken Framed', FRAMING_A, 'broken.png'),
      ],
    };
    await gotoHome(page);
    await waitForCounter(page, '01 / 02');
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
    const controlsAfterFramedFailure = await page.getByLabel('Pause studio reel').count();
    const altFramedFailure = await heroImg(page).getAttribute('alt');
    check(
      'framing/active-image-failure',
      controlsAfterFramedFailure === 0 && altFramedFailure === BUILTIN_ALT,
      `switched to built-in alt="${altFramedFailure}" controls=${controlsAfterFramedFailure}`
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
