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
//   Add --loading [home,services] for loading only (omit IDs for all routes).
//   Add --images for the #410 image cases only (hero priority/fallback,
//   lazy logos, remote covers, built-in WebP, no-retry on built-in 404).
// The stub API port is derived (10000 + landing port) so it can never
// collide with the real API on 8787.

import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { loadingCaseIds, loadingResponses, runLoadingChecks } from './probe-landing-loading.mjs';

const args = process.argv.slice(2);
const checkoutArg = args[args.indexOf('--checkout') + 1];
const portArg = args[args.indexOf('--port') + 1];
const usage =
  'Usage: node scripts/probe-home-reel.mjs --checkout <path> --port <port> [--loading [ids]] [--images]';
const loading = args.includes('--loading');
const images = args.includes('--images');
const list = args[args.indexOf('--loading') + 1];
const cases = loading && list != null && !list.startsWith('--') ? list.split(',') : loadingCaseIds;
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

// #410 task 3: large, distinguishable viewer photos (1x1 stand-ins cannot
// zoom past 1x in the library). Served by the stub like ASYMMETRIC_SVG.
const viewerSvg = (
  label,
  fill,
  accent
) => `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200" viewBox="0 0 1600 1200">
  <rect width="1600" height="1200" fill="${fill}"/>
  <circle cx="400" cy="300" r="180" fill="${accent}"/>
  <rect x="1000" y="700" width="400" height="300" fill="${accent}"/>
  <text x="800" y="640" font-family="sans-serif" font-size="120" fill="#ffffff" text-anchor="middle">${label}</text>
</svg>`;
const VIEWER_SVGS = {
  '/images/viewer-1.svg': viewerSvg('Viewer one', '#1f6feb', '#ff00ff'),
  '/images/viewer-2.svg': viewerSvg('Viewer two', '#8250df', '#00ffff'),
  '/images/viewer-3.svg': viewerSvg('Viewer three', '#2ea043', '#ffff00'),
  '/images/viewer-4.svg': viewerSvg('Viewer four', '#d29922', '#ff7b72'),
  '/images/viewer-cover.svg': viewerSvg('Viewer cover', '#8957e5', '#79c0ff'),
};

// #411 task 4: Service Package cover fixtures. Distinct URLs per candidate
// and an Original/legacy URL so request logs prove the Original is never
// fetched while a Rendition exists and legacy rows keep their URL.
const coverSvg = (width, height, label, fill) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="${fill}"/>
  <circle cx="${width / 2}" cy="${height / 2}" r="${Math.min(width, height) / 4}" fill="#ffffff" opacity="0.85"/>
  <text x="${width / 2}" y="${height / 2}" font-family="sans-serif" font-size="${Math.round(width / 8)}" fill="#111111" text-anchor="middle">${label}</text>
</svg>`;
const COVER_SVGS = {
  '/images/cover-original.svg': coverSvg(2048, 1536, 'Cover original', '#f85149'),
  '/images/cover-800.svg': coverSvg(800, 600, 'Cover 800', '#1f6feb'),
  '/images/cover-1600.svg': coverSvg(1600, 1200, 'Cover 1600', '#2ea043'),
  '/images/cover-2048.svg': coverSvg(2048, 1536, 'Cover 2048', '#8250df'),
  '/images/legacy-cover.svg': coverSvg(1600, 1200, 'Legacy cover', '#d29922'),
};

// Mutable fixture scenario: each case varies ONLY the reel response.
const scenario = { status: 200, body: { rotationEnabled: false, frames: [] } };
let writeAttempts = 0;

// Only the loading run gates reads. Resolve every waiter on a path together,
// including any retries. A cache hit instead of a real GET is a test failure.
const gates = new Map();
let responses;
// #410 task 3: populated gallery/package fixtures for the viewer walk,
// scoped to that section (undefined = the reel stub's empty gallery).
let viewerResponses;
const fixtures = {
  select(id, outcome) {
    responses = loadingResponses(id, outcome, EMPTY_SITE_SETTINGS, frame);
  },
  hold(path) {
    if (gates.has(path)) throw new Error(`already holding ${path}`);
    gates.set(path, { read: Promise.withResolvers(), released: Promise.withResolvers() });
  },
  async waitForRead(path) {
    const gate = gates.get(path);
    if (!gate) throw new Error(`not holding ${path}`);
    const timer = setTimeout(() => gate.read.reject(new Error(`no held GET ${path}`)), 10_000);
    try {
      await gate.read.promise;
    } finally {
      clearTimeout(timer);
    }
  },
  release(path) {
    gates.get(path)?.released.resolve();
    gates.delete(path);
  },
};

const stub = createServer(async (req, res) => {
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
  if (loading && !images && responses?.has(url.pathname)) {
    const { status = 200, body } = responses.get(url.pathname);
    const gate = gates.get(url.pathname);
    if (gate) {
      gate.read.resolve();
      await gate.released.promise;
    }
    return json(status, body);
  }
  if (images && viewerResponses?.has(url.pathname)) {
    const { status = 200, body } = viewerResponses.get(url.pathname);
    return json(status, body);
  }
  switch (url.pathname) {
    case '/api/v1/site-settings':
      return json(200, EMPTY_SITE_SETTINGS);
    // The root also revalidates with Home. A missing branch fixture would
    // leave its retries waiting on the paused motion clock.
    case '/api/v1/branches':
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
      if (VIEWER_SVGS[url.pathname]) {
        res.writeHead(200, { 'content-type': 'image/svg+xml' });
        res.end(VIEWER_SVGS[url.pathname]);
        return;
      }
      if (COVER_SVGS[url.pathname]) {
        res.writeHead(200, { 'content-type': 'image/svg+xml' });
        res.end(COVER_SVGS[url.pathname]);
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
    for (const path of gates.keys()) fixtures.release(path);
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
async function checkFramed(page, caseName, framing, alignment, holdScale = null) {
  if (holdScale === null) await settleHero(page);
  const sectionBox = await heroSection(page).boundingBox();
  const imgBox = await heroImg(page).boundingBox();
  if (!sectionBox || !imgBox) {
    check(caseName, false, 'hero section or image not visible');
    return;
  }
  const box = { width: sectionBox.width, height: sectionBox.height };
  const expected = expectedPlacement(ASYMMETRIC, box, framing, alignment);
  // The hold scales the projected rectangle about the saved source point.
  const width = expected.size.width * (holdScale ?? 1);
  const height = expected.size.height * (holdScale ?? 1);
  const expectedLeft =
    sectionBox.x +
    box.width / 2 -
    expected.size.width / 2 +
    expected.offset.x +
    (expected.size.width - width) * framing.x;
  const expectedTop =
    sectionBox.y +
    box.height / 2 -
    expected.size.height / 2 +
    expected.offset.y +
    (expected.size.height - height) * framing.y;
  const dx = Math.abs(imgBox.x - expectedLeft);
  const dy = Math.abs(imgBox.y - expectedTop);
  const dw = Math.abs(imgBox.width - width);
  const dh = Math.abs(imgBox.height - height);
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
  // Motion fixtures put the saved focus on the marker: it must remain visible.
  let markerOk = holdScale === null;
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

// Pause freezes a possibly non-unit scale. Disable the hold just for the
// original at-rest crop measurements, leaving the real-time advance intact.
async function pauseAtCrop(page) {
  await page.getByLabel('Pause studio reel').click();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => {
    const img = document.querySelector('[data-home-composition="darkroom-atelier"] section img');
    const transform = getComputedStyle(img).transform;
    return transform === 'none' || new DOMMatrixReadOnly(transform).a === 1;
  });
}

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
  await pauseAtCrop(page);
  await checkFramed(page, `framing/${vp}/rotating-first`, FRAMING_A, { x: 0.5, y: 0.2 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.getByLabel('Resume studio reel').click();
  await waitForCounter(page, '02 / 02', 9000);
  await pauseAtCrop(page);
  await checkFramed(page, `framing/${vp}/rotating-advance`, FRAMING_B, { x: 0.5, y: 0.2 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  scenario.body = {
    rotationEnabled: true,
    frames: [framedFrame(32, 'Framed B', FRAMING_B), framedFrame(31, 'Framed A', FRAMING_A)],
  };
  await gotoHome(page);
  await pauseAtCrop(page);
  await checkFramed(page, `framing/${vp}/reorder`, FRAMING_B, { x: 0.5, y: 0.2 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  scenario.body = { rotationEnabled: false, frames: [framedFrame(31, 'Unframed static')] };
  await gotoHome(page);
  await checkUnframed(page, `framing/${vp}/reset-static`, { x: 1, y: 0.5 });

  scenario.body = {
    rotationEnabled: true,
    frames: [framedFrame(31, 'Unframed first'), framedFrame(32, 'Framed second', FRAMING_B)],
  };
  await gotoHome(page);
  await pauseAtCrop(page);
  await checkUnframed(page, `framing/${vp}/reset-rotating`, { x: 0.5, y: 0.2 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });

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

// #400: measure the image's own transform, not the section bounds or the
// wrapper's 420 ms dissolve. The virtual clock only advances between samples.
async function sampleHold(page, ms = 0) {
  if (ms) await page.clock.runFor(ms);
  return heroImg(page).evaluate((img) => {
    const style = getComputedStyle(img);
    const matrix = new DOMMatrixReadOnly(style.transform === 'none' ? undefined : style.transform);
    const [x, y] = style.transformOrigin.split(' ').map(parseFloat);
    return {
      scale: matrix.a,
      counter: document.body.innerText.match(/\d\d \/ \d\d/)?.[0],
      paused: !!document.querySelector('[aria-label="Resume studio reel"]'),
      atRest: style.transform === 'none',
      dissolve: getComputedStyle(img.parentElement).animationName,
      legacyAnchor:
        style.objectPosition === '50% 20%' &&
        Math.abs(x - img.offsetWidth * 0.5) <= 1 &&
        Math.abs(y - img.offsetHeight * 0.2) <= 1 &&
        matrix.a === matrix.d &&
        matrix.e === 0 &&
        matrix.f === 0,
    };
  });
}

async function checkAlternation(page) {
  await gotoHome(page);
  for (const [i, counter] of ['01 / 03', '02 / 03', '03 / 03', '01 / 03'].entries()) {
    const inward = i % 2 === 0;
    const samples = [];
    for (const ms of [0, 499, 751, 1250, 1250, 1249]) samples.push(await sampleHold(page, ms));
    const scales = samples.map((s) => s.scale);
    check(
      `motion/hold-${i + 1}-${inward ? 'in' : 'out'}`,
      samples.every((s) => s.counter === counter) &&
        near(scales[0], inward ? 1 : 1.03, 0.001) &&
        near(scales.at(-1), inward ? 1.03 : 1, 0.001) &&
        scales.slice(1).every((s, j) => (inward ? s > scales[j] : s < scales[j])),
      `${samples[0].counter} scales=${scales.join(' → ')} (0…4999 ms)`
    );
    if (i === 0) {
      check(
        'motion/legacy-anchor',
        samples.every((s) => s.legacyAnchor && s.dissolve === 'plateDissolve'),
        `image anchored at 50% 20%=${samples[2].legacyAnchor} wrapper=${samples[2].dissolve}`
      );
    }
    await page.clock.runFor(1);
  }
}

async function checkSelections(page) {
  await gotoHome(page);
  const late = await sampleHold(page, 4500);
  await page.getByLabel('Show studio frame 3').click();
  const jump = await sampleHold(page);
  const truncated = await sampleHold(page, 499);
  const cut = await sampleHold(page, 1);
  check(
    'motion/late-skip',
    late.counter === '01 / 03' &&
      jump.counter === '03 / 03' &&
      near(jump.scale, 1.03, 0.001) &&
      truncated.counter === jump.counter &&
      truncated.scale < jump.scale &&
      truncated.scale > 1.027 &&
      cut.counter === '01 / 03' &&
      near(cut.scale, 1, 0.001),
    `4500 ms jump=${jump.scale} 4999 ms=${truncated.scale} 5000 ms=${cut.counter} @ ${cut.scale}`
  );

  for (const retarget of [false, true]) {
    await gotoHome(page);
    const moving = await sampleHold(page, 2100);
    await page.getByLabel('Pause studio reel').click();
    const frozen = await sampleHold(page);
    await page.getByLabel('Show studio frame 1').click();
    const held = await sampleHold(page, 6000);
    check(
      `motion/paused-same${retarget ? '-before-skip' : ''}`,
      moving.scale > 1 &&
        moving.scale < 1.03 &&
        near(frozen.scale, moving.scale, 0.001) &&
        held.paused &&
        held.counter === '01 / 03' &&
        held.scale === frozen.scale,
      `2100 ms=${moving.scale} frozen=${frozen.scale} held=${held.counter} @ ${held.scale}`
    );
    if (retarget) await page.getByLabel('Show studio frame 3').click();
    const start = await sampleHold(page);
    const still = await sampleHold(page, 5500);
    await page.getByLabel('Resume studio reel').click();
    const resumed = await sampleHold(page);
    const continued = await sampleHold(page, 1200);
    const remaining = await sampleHold(page, 1700);
    const end = await sampleHold(page, 2099);
    const next = await sampleHold(page, 1);
    check(
      `motion/resume-${retarget ? 'after-skip' : 'same'}`,
      start.counter === (retarget ? '03 / 03' : '01 / 03') &&
        near(start.scale, retarget ? 1.03 : frozen.scale, 0.001) &&
        still.paused &&
        still.scale === start.scale &&
        still.counter === start.counter &&
        resumed.scale === still.scale &&
        (retarget
          ? continued.scale < resumed.scale &&
            remaining.scale < continued.scale &&
            remaining.scale > 1
          : continued.scale > resumed.scale && near(remaining.scale, 1.03, 0.001)) &&
        end.counter === start.counter &&
        near(end.scale, retarget ? 1 : 1.03, 0.001) &&
        next.counter === (retarget ? '01 / 03' : '02 / 03'),
      `${start.counter} @ ${start.scale} held=${still.scale} resumed=${resumed.scale} → ${continued.scale} → ${remaining.scale} → ${end.scale} cut=${next.counter}`
    );
  }
}

async function checkRevalidation(page, threeFrames) {
  const [one, two, three] = threeFrames.frames;
  for (const [change, frames] of [
    ['replacement', [frame(4, 'Frame Four'), two, three]],
    ['reorder', [three, one, two]],
  ]) {
    for (const paused of [false, true]) {
      scenario.body = threeFrames;
      await gotoHome(page);
      const moving = await sampleHold(page, 2100);
      if (paused) await page.getByLabel('Pause studio reel').click();
      const previous = await heroImg(page).elementHandle();
      // Re-run the home loader in place. A reload would discard the hold,
      // the interval and the user's pause choice along with the old image.
      scenario.body = { rotationEnabled: true, frames };
      await page.evaluate(() => window.__TSR_ROUTER__.invalidate());
      await page.getByAltText(frames[0].title, { exact: true }).waitFor({ timeout: 8000 });
      const start = await sampleHold(page);
      const frozen = paused ? await sampleHold(page, 5500) : start;
      if (paused) await page.getByLabel('Resume studio reel').click();
      const continued = await sampleHold(page, 1200);
      const detached = await previous.evaluate((img) => !img.isConnected);
      await previous.dispose();
      const end = await sampleHold(page, paused ? 3799 : 1699);
      const next = await sampleHold(page, 1);
      check(
        `motion/revalidate-${change}-${paused ? 'paused' : 'playing'}`,
        detached &&
          moving.scale > 1 &&
          start.dissolve === 'plateDissolve' &&
          start.paused === paused &&
          near(start.scale, 1.03, 0.001) &&
          frozen.scale === start.scale &&
          frozen.paused === paused &&
          !continued.paused &&
          continued.scale < start.scale &&
          end.scale < continued.scale &&
          [start, frozen, continued, end].every((s) => s.counter === '01 / 03') &&
          next.counter === '02 / 03' &&
          near(next.scale, 1, 0.001) &&
          (await heroImg(page).getAttribute('alt')) === frames[1].title,
        `detached=${detached} ${moving.scale} → ${frames[0].title} @ ${start.scale} held=${frozen.scale} → ${continued.scale} → ${end.scale} cut=${next.counter} @ ${next.scale}`
      );
    }
  }
  scenario.body = threeFrames;
}

async function checkLiveReduction(page) {
  await gotoHome(page);
  const moving = await sampleHold(page, 2100);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => {
    const img = document.querySelector('[data-home-composition="darkroom-atelier"] section img');
    return getComputedStyle(img).transform === 'none';
  });
  const reduced = await sampleHold(page, 5500);
  await page.getByLabel('Show studio frame 3').click();
  const manual = await sampleHold(page, 5500);
  await page.getByLabel('Pause studio reel').click();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForFunction(() => {
    const img = document.querySelector('[data-home-composition="darkroom-atelier"] section img');
    return getComputedStyle(img).transform !== 'none';
  });
  const restored = await sampleHold(page, 5500);
  check(
    'motion/live-reduction',
    moving.scale > 1 &&
      reduced.atRest &&
      reduced.counter === '01 / 03' &&
      manual.atRest &&
      manual.counter === '03 / 03' &&
      restored.paused &&
      restored.counter === manual.counter &&
      near(restored.scale, 1.03, 0.001),
    `moving=${moving.scale} reduced=${reduced.scale} manual=${manual.counter} @ ${manual.scale} restored paused=${restored.paused} @ ${restored.scale}`
  );
}

async function checkMovingFocus(page) {
  // The magenta marker is the focus. Clamp it off the hero center on
  // opposite axes at phone and desktop widths to catch center-based zoom.
  const focus = FRAMING_A;
  scenario.body = {
    rotationEnabled: true,
    frames: [framedFrame(31, 'Framed A', focus), framedFrame(32, 'Framed B', FRAMING_B)],
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoHome(page);
  const alignment = { x: 0.5, y: 0.2 };
  const first = await sampleHold(page, 1250);
  await checkFramed(page, 'motion/focus-phone', focus, alignment, first.scale);
  const second = await sampleHold(page, 3250);
  await checkFramed(page, 'motion/focus-phone-closer', focus, alignment, second.scale);
  const before = await heroImg(page).evaluate((img) => img.offsetWidth);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForFunction(
    (width) =>
      document.querySelector('[data-home-composition="darkroom-atelier"] section img')
        .offsetWidth !== width,
    before
  );
  const resized = await sampleHold(page);
  await checkFramed(page, 'motion/focus-desktop-resized', focus, alignment, resized.scale);
  check(
    'motion/framed-hold',
    first.scale > 1 &&
      second.scale > first.scale &&
      second.scale === resized.scale &&
      first.dissolve === 'plateDissolve',
    `${first.scale} → ${second.scale} resized=${resized.scale} wrapper=${first.dissolve}`
  );
}

// #410 task 2: the image-policy walk, independent of the timer-dependent
// default walk. The active hero frame is eager/high (initially, after a
// controlled-clock frame change, and on the built-in fallback), while
// logos stay lazy, remote covers carry no invented dimensions, and the
// built-in hero is exactly /photos/cover_photo.webp. A curated 404 (before
// hydration or on a later frame) falls back once; a built-in 404 never
// retries. The framed case proves natural-size measurement still lands
// through LandingImage's forwarded ref/onLoad.
async function heroImgAttrs(page) {
  return heroImg(page).evaluate((img) => ({
    src: img.getAttribute('src'),
    alt: img.getAttribute('alt'),
    loading: img.getAttribute('loading'),
    fetchPriority: img.getAttribute('fetchpriority') ?? img.fetchPriority ?? null,
    width: img.getAttribute('width'),
    height: img.getAttribute('height'),
  }));
}

const isEagerHigh = (attrs) => attrs.loading === 'eager' && attrs.fetchPriority === 'high';

async function waitForHeroAlt(page, alt, timeout = 8000) {
  await page.waitForFunction(
    (expected) => {
      const img = document.querySelector('[data-home-composition="darkroom-atelier"] section img');
      return img?.getAttribute('alt') === expected;
    },
    alt,
    { timeout }
  );
}

async function runImageCases() {
  const threeFrames = {
    rotationEnabled: true,
    frames: [frame(1, 'Frame One'), frame(2, 'Frame Two'), frame(3, 'Frame Three')],
  };

  // Controlled clock (runMotionCases' pattern): initial frame, then a
  // 5,000 ms tick advances to frame two. Attributes are read synchronously
  // (entrance animations stay frozen under the paused clock, so no settle).
  {
    const context = await browser.newContext();
    const page = await context.newPage();
    const now = Date.now();
    await page.clock.install({ time: new Date(now - 60_000) });
    await page.clock.pauseAt(new Date(now));
    scenario.status = 200;
    scenario.body = threeFrames;
    await gotoHome(page);
    const initial = await heroImgAttrs(page);
    check(
      'images/hero-initial-priority',
      isEagerHigh(initial) && initial.src === threeFrames.frames[0].photoUrl,
      `loading=${initial.loading} fetchPriority=${initial.fetchPriority} src=${initial.src}`
    );
    check(
      'images/remote-cover-no-dimensions',
      initial.width === null && initial.height === null,
      `width=${initial.width} height=${initial.height} src=${initial.src}`
    );
    await page.clock.runFor(5000);
    const advanced = await sampleHold(page);
    const after = await heroImgAttrs(page);
    check(
      'images/hero-after-frame-change',
      advanced.counter === '02 / 03' &&
        isEagerHigh(after) &&
        after.src === threeFrames.frames[1].photoUrl,
      `${advanced.counter} loading=${after.loading} fetchPriority=${after.fetchPriority} src=${after.src}`
    );
    await context.close();
  }

  // Built-in hero (empty reel): exact WebP URL with real dimensions,
  // eager/high; header/footer logos lazy decorative with the logo's size.
  {
    const context = await browser.newContext();
    const page = await context.newPage();
    scenario.status = 200;
    scenario.body = { rotationEnabled: true, frames: [] };
    await gotoHome(page);
    await settleHero(page);
    const builtin = await heroImgAttrs(page);
    check(
      'images/builtin-hero-webp',
      builtin.src === '/photos/cover_photo.webp' &&
        builtin.width === '2000' &&
        builtin.height === '1333',
      `src=${builtin.src} width=${builtin.width} height=${builtin.height}`
    );
    check(
      'images/builtin-hero-priority',
      isEagerHigh(builtin),
      `loading=${builtin.loading} fetchPriority=${builtin.fetchPriority}`
    );
    const logoAttrs = (locator) =>
      locator.evaluate((img) => ({
        src: img.getAttribute('src'),
        alt: img.getAttribute('alt'),
        ariaHidden: img.getAttribute('aria-hidden'),
        loading: img.getAttribute('loading'),
        fetchPriority: img.getAttribute('fetchpriority') ?? img.fetchPriority ?? null,
        width: img.getAttribute('width'),
        height: img.getAttribute('height'),
      }));
    const headerLogo = await logoAttrs(page.locator('header img').first());
    const footerLogo = await logoAttrs(page.locator('footer img').first());
    const logoOk = (logo) =>
      logo.alt === '' &&
      logo.ariaHidden === 'true' &&
      logo.loading === 'lazy' &&
      logo.fetchPriority !== 'high' &&
      logo.width === '751' &&
      logo.height === '492' &&
      (logo.src ?? '').endsWith('/photos/sd.png');
    check(
      'images/lazy-logos',
      logoOk(headerLogo) && logoOk(footerLogo),
      `header=${JSON.stringify(headerLogo)} footer=${JSON.stringify(footerLogo)}`
    );
    await context.close();
  }

  // Curated 404 on a later frame: one fallback to the built-in, eager/high.
  {
    const context = await browser.newContext();
    const page = await context.newPage();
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
    await waitForHeroAlt(page, BUILTIN_ALT);
    await settleHero(page);
    const fallback = await heroImgAttrs(page);
    const controls = await page.getByLabel('Pause studio reel').count();
    check(
      'images/curated-404-later-frame-fallback',
      controls === 0 && fallback.src === '/photos/cover_photo.webp',
      `src=${fallback.src} alt="${fallback.alt}" controls=${controls}`
    );
    check(
      'images/fallback-priority',
      isEagerHigh(fallback),
      `loading=${fallback.loading} fetchPriority=${fallback.fetchPriority}`
    );
    await context.close();
  }

  // Framed hero: natural-size measurement (ref + onLoad) through
  // LandingImage still places the image exactly (checkFramed settles).
  {
    const context = await browser.newContext();
    const page = await context.newPage();
    scenario.status = 200;
    scenario.body = {
      rotationEnabled: false,
      frames: [framedFrame(31, 'Framed static', FRAMING_A)],
    };
    await gotoHome(page);
    await checkFramed(page, 'images/framed-natural-framing', FRAMING_A, { x: 1, y: 0.5 });
    const framed = await heroImgAttrs(page);
    check(
      'images/framed-hero-priority',
      isEagerHigh(framed),
      `loading=${framed.loading} fetchPriority=${framed.fetchPriority} src=${framed.src}`
    );
    await context.close();
  }

  // Curated 404 before hydration: delayed first script, SSR 404 completes
  // first; the post-hydration guard latches the built-in (eager/high).
  {
    const context = await browser.newContext();
    const page = await context.newPage();
    scenario.status = 200;
    scenario.body = {
      rotationEnabled: true,
      frames: [
        frame(9, 'Broken Frame', 'broken.png'),
        frame(2, 'Frame Two'),
        frame(3, 'Frame Three'),
      ],
    };
    let entryDelayed = false;
    await page.route('**/*', async (route) => {
      if (route.request().resourceType() === 'script' && !entryDelayed) {
        entryDelayed = true;
        await new Promise((r) => setTimeout(r, 5000));
      }
      await route.continue();
    });
    await gotoHome(page);
    await waitForHeroAlt(page, BUILTIN_ALT, 15_000);
    const controls = await page.getByLabel('Pause studio reel').count();
    const fallback = await heroImgAttrs(page);
    check(
      'images/curated-404-before-hydration',
      controls === 0 && fallback.src === '/photos/cover_photo.webp' && isEagerHigh(fallback),
      `src=${fallback.src} loading=${fallback.loading} fetchPriority=${fallback.fetchPriority} controls=${controls}`
    );
    await context.close();
  }

  // Built-in 404: stays on the built-in, no retry loop (request count
  // must be flat across a real-time dwell).
  {
    const context = await browser.newContext();
    const page = await context.newPage();
    scenario.status = 200;
    scenario.body = { rotationEnabled: true, frames: [] };
    let builtinRequests = 0;
    await page.route('**/*cover_photo.webp*', async (route) => {
      builtinRequests += 1;
      await route.fulfill({ status: 404, contentType: 'image/webp', body: '' });
    });
    await gotoHome(page);
    await page.waitForTimeout(1500);
    const first = builtinRequests;
    await page.waitForTimeout(2500);
    const attrs = await heroImgAttrs(page);
    const controls = await page.getByLabel('Pause studio reel').count();
    check(
      'images/builtin-404-no-retry',
      first >= 1 &&
        builtinRequests === first &&
        attrs.src === '/photos/cover_photo.webp' &&
        attrs.alt === BUILTIN_ALT &&
        controls === 0,
      `requests ${first}→${builtinRequests} src=${attrs.src} alt="${attrs.alt}" controls=${controls}`
    );
    await context.close();
  }

  // #410 task 3: the shared image policy in BOTH viewers, through all three
  // entry points. Populated fixtures from loadingResponses (package-detail
  // seeded, so detailFixture + its slug ride along) with the reel key
  // removed (scenario still drives the reel) and the 1x1 stand-ins swapped
  // for large distinguishable SVGs. No request-count inference from
  // preload: 2; the assertions are on the rendered slides only.
  {
    const words = ['one', 'two', 'three', 'four'];
    scenario.status = 200;
    scenario.body = { rotationEnabled: false, frames: [] };
    viewerResponses = loadingResponses('package-detail', 'long', EMPTY_SITE_SETTINGS, frame);
    viewerResponses.delete('/api/v1/home-reel');
    const galleryBody = viewerResponses.get('/api/v1/gallery').body;
    const categoryId = galleryBody.categories[0].id;
    galleryBody.photos = words.map((word, i) => ({
      id: frame(41 + i).id,
      photoUrl: `${stubOrigin}/images/viewer-${i + 1}.svg`,
      title: `Viewer photo ${word}`,
      caption: `Viewer caption ${word}`,
      categoryId,
    }));
    const detailBody = viewerResponses.get('/api/v1/service-packages/portrait-package-1').body;
    detailBody.coverImageUrl = `${stubOrigin}/images/viewer-cover.svg`;
    viewerResponses.get('/api/v1/service-packages').body[0].coverImageUrl =
      detailBody.coverImageUrl;

    const currentSlide = (page) =>
      page.evaluate(() => {
        const current = document.querySelector('.yarl__slide_current');
        const img = current?.querySelector('img.yarl__slide_image');
        const wrapper = current?.querySelector('.yarl__slide_wrapper');
        const transform = wrapper ? getComputedStyle(wrapper).transform : '';
        let scale = null;
        if (transform && transform !== 'none') {
          try {
            scale = new DOMMatrixReadOnly(transform).a;
          } catch {}
        }
        const rect = img?.getBoundingClientRect();
        return {
          label: current?.getAttribute('aria-label') ?? null,
          src: img?.getAttribute('src') ?? null,
          alt: img?.getAttribute('alt') ?? null,
          loading: img?.getAttribute('loading') ?? null,
          complete: Boolean(img?.complete),
          naturalWidth: img?.naturalWidth ?? 0,
          naturalHeight: img?.naturalHeight ?? 0,
          objectFit: img ? getComputedStyle(img).objectFit : null,
          ratio: rect?.height ? rect.width / rect.height : null,
          hasError: Boolean(current?.querySelector('.yarl__slide_error')),
          isLoading: img ? img.classList.contains('yarl__slide_image_loading') : null,
          scale,
          counter:
            document.querySelector('.yarl__portal .yarl__counter')?.textContent?.trim() ?? null,
          caption: current?.querySelector('.yarl__slide_description')?.textContent?.trim() ?? null,
        };
      });

    const waitForCurrentSlide = (page, suffix) =>
      page.waitForFunction(
        (expected) => {
          const current = document.querySelector('.yarl__slide_current');
          const img = current?.querySelector('img.yarl__slide_image');
          return Boolean(
            img?.getAttribute('src')?.endsWith(expected) &&
              img.complete &&
              img.naturalWidth > 0 &&
              !img.classList.contains('yarl__slide_image_loading')
          );
        },
        suffix,
        { timeout: 10_000 }
      );

    const allSlideLoadings = (page) =>
      page.evaluate(() =>
        [...document.querySelectorAll('.yarl__portal img.yarl__slide_image')].map((img) =>
          img.getAttribute('loading')
        )
      );

    const uncroppedOk = (info) =>
      info.objectFit === 'contain' &&
      info.naturalWidth === 1600 &&
      info.naturalHeight === 1200 &&
      info.ratio !== null &&
      Math.abs(info.ratio - 1600 / 1200) < 0.05;

    const checkZoom = async (page, caseName) => {
      const portal = page.locator('.yarl__portal');
      await portal.getByLabel('Zoom in').click();
      await page.waitForFunction(
        () => {
          const wrapper = document.querySelector('.yarl__slide_current .yarl__slide_wrapper');
          return Boolean(wrapper?.style.transform?.startsWith('scale('));
        },
        null,
        { timeout: 10_000 }
      );
      await page.waitForTimeout(700);
      const info = await currentSlide(page);
      check(
        caseName,
        info.scale !== null && info.scale > 1.01 && !info.hasError,
        `zoomScale=${info.scale} src=${info.src}`
      );
      const zoomOut = portal.getByLabel('Zoom out');
      if ((await zoomOut.count()) > 0) {
        await zoomOut.click().catch(() => {});
        await page.waitForTimeout(300);
      }
    };

    const checkEscapeRestoresFocus = async (page, caseName, expected) => {
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('.yarl__portal'), null, {
        timeout: 10_000,
      });
      const focused = await page.evaluate((exp) => {
        const el = document.activeElement;
        const imgAlt = el?.querySelector?.('img')?.getAttribute('alt') ?? null;
        const ariaLabel = el?.getAttribute?.('aria-label') ?? null;
        return {
          ariaLabel,
          imgAlt,
          ok: Boolean(
            (exp.ariaLabel && ariaLabel === exp.ariaLabel) || (exp.imgAlt && imgAlt === exp.imgAlt)
          ),
        };
      }, expected);
      check(caseName, focused.ok, JSON.stringify(focused));
    };

    // Home wall (/): captions law OFF, rapid + keyboard navigation, zoom.
    {
      const context = await browser.newContext();
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      await gotoHome(page);
      const trigger = page
        .locator('[data-strip="gallery"]')
        .getByLabel('Viewer photo one', { exact: true });
      await trigger.click();
      await waitForCounter(page, '1 / 4');
      await waitForCurrentSlide(page, 'viewer-1.svg');
      const loadings = await allSlideLoadings(page);
      const first = await currentSlide(page);
      check(
        'viewer/home-slides-not-lazy',
        loadings.length > 0 && loadings.every((value) => value !== 'lazy') && first.complete,
        `slideLoadings=${JSON.stringify(loadings)} current=${first.loading} complete=${first.complete}`
      );
      check(
        'viewer/home-uncropped-contain',
        uncroppedOk(first),
        `objectFit=${first.objectFit} ratio=${first.ratio} natural=${first.naturalWidth}x${first.naturalHeight}`
      );
      const captionCount = await page.locator('.yarl__portal .yarl__slide_description').count();
      check(
        'viewer/home-captions-gated-off',
        captionCount === 0,
        `portalCaptions=${captionCount} currentCaption=${first.caption}`
      );
      const portal = page.locator('.yarl__portal');
      const next = portal.getByLabel('Next photo');
      const prev = portal.getByLabel('Previous photo');
      for (let i = 0; i < 3; i += 1) await next.click();
      await waitForCounter(page, '4 / 4');
      await waitForCurrentSlide(page, 'viewer-4.svg');
      for (let i = 0; i < 2; i += 1) await prev.click();
      await waitForCounter(page, '2 / 4');
      await waitForCurrentSlide(page, 'viewer-2.svg');
      const rapid = await currentSlide(page);
      check(
        'viewer/home-rapid-next-prev',
        rapid.counter === '2 / 4' &&
          (rapid.src ?? '').endsWith('viewer-2.svg') &&
          rapid.complete &&
          !rapid.hasError &&
          !rapid.isLoading,
        `counter=${rapid.counter} src=${rapid.src} complete=${rapid.complete} error=${rapid.hasError}`
      );
      await page.keyboard.press('ArrowRight');
      await waitForCounter(page, '3 / 4');
      await waitForCurrentSlide(page, 'viewer-3.svg');
      await page.keyboard.press('ArrowLeft');
      await waitForCounter(page, '2 / 4');
      await waitForCurrentSlide(page, 'viewer-2.svg');
      const keys = await currentSlide(page);
      check(
        'viewer/home-keyboard-navigation',
        keys.counter === '2 / 4' && (keys.src ?? '').endsWith('viewer-2.svg') && keys.complete,
        `counter=${keys.counter} src=${keys.src}`
      );
      await checkZoom(page, 'viewer/home-zoom-above-1');
      await checkEscapeRestoresFocus(page, 'viewer/home-escape-restores-focus', {
        ariaLabel: 'Viewer photo one',
        imgAlt: 'Viewer photo one',
      });
      await context.close();
    }

    // About portfolio (/about): captions law ON behind the filtered tab.
    {
      const context = await browser.newContext();
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      await page.goto(`${base}/about`, { waitUntil: 'networkidle', timeout: 60_000 });
      await page.waitForSelector('[data-portfolio-grid]', { timeout: 30_000 });
      const tab = page.locator('[data-gallery-tabs] button').first();
      await tab.click();
      const pressed = await tab.getAttribute('aria-pressed');
      const trigger = page.locator('[data-portfolio-grid] button').first();
      await trigger.waitFor({ state: 'visible', timeout: 10_000 });
      await trigger.click();
      await waitForCounter(page, '1 / 4');
      await waitForCurrentSlide(page, 'viewer-1.svg');
      const loadings = await allSlideLoadings(page);
      const first = await currentSlide(page);
      check(
        'viewer/about-slides-not-lazy',
        pressed === 'true' &&
          loadings.length > 0 &&
          loadings.every((v) => v !== 'lazy') &&
          first.complete,
        `tabPressed=${pressed} slideLoadings=${JSON.stringify(loadings)} current=${first.loading} complete=${first.complete}`
      );
      check(
        'viewer/about-uncropped-contain',
        uncroppedOk(first),
        `objectFit=${first.objectFit} ratio=${first.ratio} natural=${first.naturalWidth}x${first.naturalHeight}`
      );
      check(
        'viewer/about-captions-gated-on',
        first.caption === 'Viewer caption one',
        `caption=${JSON.stringify(first.caption)}`
      );
      await page.keyboard.press('ArrowRight');
      await waitForCounter(page, '2 / 4');
      await waitForCurrentSlide(page, 'viewer-2.svg');
      const keys = await currentSlide(page);
      check(
        'viewer/about-keyboard-navigation',
        keys.counter === '2 / 4' &&
          (keys.src ?? '').endsWith('viewer-2.svg') &&
          keys.caption === 'Viewer caption two',
        `counter=${keys.counter} src=${keys.src} caption=${JSON.stringify(keys.caption)}`
      );
      await checkZoom(page, 'viewer/about-zoom-above-1');
      await checkEscapeRestoresFocus(page, 'viewer/about-escape-restores-focus', {
        ariaLabel: null,
        imgAlt: 'Viewer photo one',
      });
      await context.close();
    }

    // Package cover (/packages/<slug>): lone image, no arrows, zoom only.
    {
      const context = await browser.newContext();
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      await page.goto(`${base}/packages/portrait-package-1`, {
        waitUntil: 'networkidle',
        timeout: 60_000,
      });
      const trigger = page
        .locator('button')
        .filter({ has: page.locator('img[alt="Portrait package 1"]') })
        .first();
      await trigger.waitFor({ state: 'visible', timeout: 15_000 });
      await trigger.click();
      await page.waitForSelector('.yarl__slide_current', { timeout: 10_000 });
      await waitForCurrentSlide(page, 'viewer-cover.svg');
      const loadings = await allSlideLoadings(page);
      const first = await currentSlide(page);
      check(
        'viewer/cover-slide-not-lazy',
        loadings.length > 0 && loadings.every((v) => v !== 'lazy') && first.complete,
        `slideLoadings=${JSON.stringify(loadings)} current=${first.loading} complete=${first.complete}`
      );
      check(
        'viewer/cover-uncropped-contain',
        uncroppedOk(first),
        `objectFit=${first.objectFit} ratio=${first.ratio} natural=${first.naturalWidth}x${first.naturalHeight}`
      );
      const portal = page.locator('.yarl__portal');
      const arrows =
        (await portal.getByLabel('Previous photo').count()) +
        (await portal.getByLabel('Next photo').count());
      check('viewer/cover-no-arrows', arrows === 0, `arrowButtons=${arrows}`);
      await checkZoom(page, 'viewer/cover-zoom-above-1');
      await checkEscapeRestoresFocus(page, 'viewer/cover-escape-restores-focus', {
        ariaLabel: null,
        imgAlt: 'Portrait package 1',
      });
      await context.close();
    }

    // #415 task 3: viewer surfaces across desktop/touch widths, light/dark
    // and reduced motion. Each fresh context opens all three entry points
    // through the lazy boundary: Home at its original second-column index,
    // About with captions behind the filtered tab, and the package cover
    // (Zoom only, no arrows). Escape closes and restores the opener in every
    // configuration.
    for (const config of [
      {
        label: 'desktop-light',
        viewport: { width: 1440, height: 900 },
        colorScheme: 'light',
        reducedMotion: 'no-preference',
        touch: false,
      },
      {
        label: 'desktop-dark-reduced',
        viewport: { width: 1440, height: 900 },
        colorScheme: 'dark',
        reducedMotion: 'reduce',
        touch: false,
      },
      {
        label: 'touch-light-reduced',
        viewport: { width: 390, height: 844 },
        colorScheme: 'light',
        reducedMotion: 'reduce',
        touch: true,
      },
      {
        label: 'touch-dark',
        viewport: { width: 390, height: 844 },
        colorScheme: 'dark',
        reducedMotion: 'no-preference',
        touch: true,
      },
    ]) {
      const context = await browser.newContext({
        viewport: config.viewport,
        colorScheme: config.colorScheme,
        reducedMotion: config.reducedMotion,
        hasTouch: config.touch,
        isMobile: config.touch,
      });
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      const activate = async (locator) => {
        await locator.scrollIntoViewIfNeeded().catch(() => {});
        if (config.touch) await locator.tap();
        else await locator.click();
      };

      try {
        await gotoHome(page);
        const homeTrigger = page
          .locator('[data-strip="gallery"]')
          .getByLabel('Viewer photo two', { exact: true });
        await activate(homeTrigger);
        await waitForCounter(page, '2 / 4');
        await waitForCurrentSlide(page, 'viewer-2.svg');
        const homeInfo = await currentSlide(page);
        const homePortal = await page.evaluate(() => {
          const portal = document.querySelector('.yarl__portal');
          const container = document.querySelector('.yarl__container');
          return {
            portalPosition: portal ? getComputedStyle(portal).position : null,
            containerBackground: container ? getComputedStyle(container).backgroundColor : null,
            captions: document.querySelectorAll('.yarl__portal .yarl__slide_description').length,
          };
        });
        check(
          `viewer/matrix-home-${config.label}`,
          homeInfo.counter === '2 / 4' &&
            (homeInfo.src ?? '').endsWith('viewer-2.svg') &&
            homeInfo.alt === 'Viewer photo two' &&
            uncroppedOk(homeInfo) &&
            homePortal.portalPosition === 'fixed' &&
            homePortal.containerBackground === 'rgb(0, 0, 0)' &&
            homePortal.captions === 0,
          `counter=${homeInfo.counter} src=${homeInfo.src} portal=${homePortal.portalPosition}/${homePortal.containerBackground} captions=${homePortal.captions} objectFit=${homeInfo.objectFit}`
        );
        await checkEscapeRestoresFocus(page, `viewer/matrix-home-escape-${config.label}`, {
          ariaLabel: 'Viewer photo two',
          imgAlt: 'Viewer photo two',
        });

        await page.goto(`${base}/about`, { waitUntil: 'networkidle', timeout: 60_000 });
        await page.waitForSelector('[data-portfolio-grid]', { timeout: 30_000 });
        await page.locator('[data-gallery-tabs] button').first().click();
        const aboutTrigger = page.locator('[data-portfolio-grid] button').first();
        await aboutTrigger.waitFor({ state: 'visible', timeout: 10_000 });
        await activate(aboutTrigger);
        await waitForCounter(page, '1 / 4');
        await waitForCurrentSlide(page, 'viewer-1.svg');
        const aboutInfo = await currentSlide(page);
        const aboutPortal = await page.evaluate(() => {
          const portal = document.querySelector('.yarl__portal');
          return {
            portalPosition: portal ? getComputedStyle(portal).position : null,
            captionFont: document.querySelector('.yarl__portal .yarl__slide_description')
              ? getComputedStyle(document.querySelector('.yarl__portal .yarl__slide_description'))
                  .fontFamily
              : null,
          };
        });
        check(
          `viewer/matrix-about-${config.label}`,
          aboutInfo.counter === '1 / 4' &&
            (aboutInfo.src ?? '').endsWith('viewer-1.svg') &&
            aboutInfo.caption === 'Viewer caption one' &&
            uncroppedOk(aboutInfo) &&
            aboutPortal.portalPosition === 'fixed' &&
            (aboutPortal.captionFont ?? '').toLowerCase().includes('mono'),
          `counter=${aboutInfo.counter} caption=${JSON.stringify(aboutInfo.caption)} portal=${aboutPortal.portalPosition} captionFont=${aboutPortal.captionFont}`
        );
        await checkEscapeRestoresFocus(page, `viewer/matrix-about-escape-${config.label}`, {
          ariaLabel: null,
          imgAlt: 'Viewer photo one',
        });

        await page.goto(`${base}/packages/portrait-package-1`, {
          waitUntil: 'networkidle',
          timeout: 60_000,
        });
        const coverTrigger = page
          .locator('button')
          .filter({ has: page.locator('img[alt="Portrait package 1"]') })
          .first();
        await coverTrigger.waitFor({ state: 'visible', timeout: 15_000 });
        await activate(coverTrigger);
        await page.waitForSelector('.yarl__slide_current', { timeout: 10_000 });
        await waitForCurrentSlide(page, 'viewer-cover.svg');
        const coverInfo = await currentSlide(page);
        const coverPortal = page.locator('.yarl__portal');
        const coverArrows =
          (await coverPortal.getByLabel('Previous photo').count()) +
          (await coverPortal.getByLabel('Next photo').count());
        const coverPosition = await page.evaluate(() => {
          const portal = document.querySelector('.yarl__portal');
          return portal ? getComputedStyle(portal).position : null;
        });
        check(
          `viewer/matrix-cover-${config.label}`,
          (coverInfo.src ?? '').endsWith('viewer-cover.svg') &&
            coverInfo.alt === 'Portrait package 1' &&
            uncroppedOk(coverInfo) &&
            coverArrows === 0 &&
            coverPosition === 'fixed',
          `src=${coverInfo.src} alt=${coverInfo.alt} arrows=${coverArrows} portal=${coverPosition}`
        );
        await checkEscapeRestoresFocus(page, `viewer/matrix-cover-escape-${config.label}`, {
          ariaLabel: null,
          imgAlt: 'Portrait package 1',
        });
      } finally {
        await context.close();
      }
    }

    // Cover exclusion: a coverless package renders the initials placeholder
    // and no zoom trigger or viewer portal.
    {
      const previousCover = detailBody.coverImageUrl;
      detailBody.coverImageUrl = null;
      const context = await browser.newContext();
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      try {
        await page.goto(`${base}/packages/portrait-package-1`, {
          waitUntil: 'networkidle',
          timeout: 60_000,
        });
        await page.getByText('Cover photo coming soon').waitFor({ timeout: 15_000 });
        const triggerCount = await page
          .locator('button')
          .filter({ has: page.locator('img[alt="Portrait package 1"]') })
          .count();
        await page.getByText('Cover photo coming soon').click();
        const portalCount = await page.locator('.yarl__portal').count();
        check(
          'viewer/cover-exclusion-no-trigger',
          triggerCount === 0 && portalCount === 0,
          `coverTrigger=${triggerCount} portal=${portalCount}`
        );
      } finally {
        detailBody.coverImageUrl = previousCover;
        await context.close();
      }
    }

    // Missing slide: the built-in error UI shows, then a valid neighbor
    // recovers clean (no stuck blank, no wrong photo).
    {
      galleryBody.photos[1] = {
        ...galleryBody.photos[1],
        photoUrl: `${stubOrigin}/images/broken.png`,
        title: 'Viewer photo broken',
      };
      const context = await browser.newContext();
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      await gotoHome(page);
      await page
        .locator('[data-strip="gallery"]')
        .getByLabel('Viewer photo one', { exact: true })
        .click();
      await waitForCounter(page, '1 / 4');
      await waitForCurrentSlide(page, 'viewer-1.svg');
      await page.locator('.yarl__portal').getByLabel('Next photo').click();
      await page.waitForFunction(
        () => Boolean(document.querySelector('.yarl__slide_current .yarl__slide_error')),
        null,
        { timeout: 10_000 }
      );
      const broken = await currentSlide(page);
      check(
        'viewer/missing-slide-error-ui',
        broken.hasError && broken.counter === '2 / 4',
        `counter=${broken.counter} src=${broken.src} error=${broken.hasError}`
      );
      await page.locator('.yarl__portal').getByLabel('Next photo').click();
      await waitForCounter(page, '3 / 4');
      await waitForCurrentSlide(page, 'viewer-3.svg');
      const recovered = await currentSlide(page);
      check(
        'viewer/missing-slide-recovers',
        !recovered.hasError && recovered.complete && (recovered.src ?? '').endsWith('viewer-3.svg'),
        `counter=${recovered.counter} src=${recovered.src} error=${recovered.hasError}`
      );
      await context.close();
    }
    viewerResponses = undefined;
  }

  // #410 task 4: delayed gallery images must not move home content, and the
  // owner-selected Option A slots (portrait 4:5 / landscape 5:4 by original
  // index parity, button-owned) must hold their ratio before and after decode.
  // Static builtin hero, real featured-cover/service slots (aspect-boxed in
  // the app already) and six held gallery responses alternating portrait /
  // landscape by original index (0 portrait). Only image responses are
  // held (page.route fulfil after release); route data loads normally.
  // A buffered layout-shift observer is installed before navigation,
  // fonts are awaited but images are not, then the page is measured,
  // scrolled through the held lazy gallery, measured again, and the held
  // images are released in groups of two with decode awaited per group.
  // Rectangles are document-relative (scroll-independent; reduced motion
  // disables the center-column drift). Shift attribution covers the
  // gallery itself plus displaced siblings at/below it (following strips,
  // footer, service/cover boxes) via serialized source descriptions and
  // raw previous/current rects, preserved in the check details.
  {
    const delaySvg = (i) => {
      const portrait = i % 2 === 0;
      const width = portrait ? 900 : 1200;
      const height = portrait ? 1200 : 900;
      const fills = ['#1f6feb', '#d29922', '#2ea043', '#8250df', '#f85149', '#0891b2'];
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${fills[i]}"/><circle cx="${width / 2}" cy="${height / 2}" r="${Math.min(width, height) / 4}" fill="#ffffff" opacity="0.85"/><text x="${width / 2}" y="${height / 2}" font-family="sans-serif" font-size="72" fill="#111111" text-anchor="middle">Delay ${i + 1} ${portrait ? 'portrait' : 'landscape'}</text></svg>`;
    };
    const delayUrl = (i) => `${stubOrigin}/images/gallery-delay-${i + 1}.svg`;
    const evidenceDir = join(
      checkout,
      '.superpowers/sdd/2026-12-22-410-landing-image/task-4-green-delayed'
    );
    await mkdir(evidenceDir, { recursive: true });

    const measureLandmarks = (page) =>
      page.evaluate(() => {
        const rectOf = (el, key) => {
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return {
            key,
            x: r.x + scrollX,
            y: r.y + scrollY,
            width: r.width,
            height: r.height,
            label: el.getAttribute('aria-label'),
          };
        };
        const all = (selector, prefix) =>
          [...document.querySelectorAll(selector)].map((el, i) => rectOf(el, `${prefix}-${i}`));
        const landmarks = [
          rectOf(
            document.querySelector('[data-home-composition="darkroom-atelier"] > section'),
            'hero'
          ),
          rectOf(document.querySelector('header'), 'header'),
          rectOf(document.querySelector('header img'), 'header-logo'),
          rectOf(document.querySelector('[data-strip="featured"]'), 'featured-strip'),
          ...all('[data-strip="featured"] a[href^="/packages/"]', 'cover'),
          rectOf(document.querySelector('[data-strip="gallery"]'), 'gallery-strip'),
          rectOf(document.querySelector('[data-strip="services"]'), 'following-strip'),
          ...all('[data-strip="services"] a[href^="/book"]', 'service'),
          rectOf(document.querySelector('[data-strip="testimonials"]'), 'testimonials-strip'),
          rectOf(document.querySelector('footer'), 'footer'),
          rectOf(document.querySelector('footer img'), 'footer-logo'),
        ].filter(Boolean);
        const tiles = [...document.querySelectorAll('[data-strip="gallery"] button')].map(
          (btn, i) => {
            const img = btn.querySelector('img');
            return {
              ...rectOf(btn, `tile-${i}`),
              src: img?.getAttribute('src') ?? null,
              painted: Boolean(img?.complete && img.naturalWidth > 0),
              naturalWidth: img?.naturalWidth ?? 0,
              naturalHeight: img?.naturalHeight ?? 0,
            };
          }
        );
        return { landmarks, tiles };
      });

    for (const viewport of [
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
    ]) {
      for (const theme of ['light', 'dark']) {
        const label = `${viewport.width}x${viewport.height}-${theme}`;
        const context = await browser.newContext({
          viewport,
          colorScheme: theme,
          reducedMotion: 'reduce',
        });
        const page = await context.newPage();
        page.setDefaultTimeout(15_000);
        scenario.status = 200;
        scenario.body = { rotationEnabled: false, frames: [] };
        viewerResponses = loadingResponses('package-detail', 'long', EMPTY_SITE_SETTINGS, frame);
        viewerResponses.delete('/api/v1/home-reel');
        const galleryBody = viewerResponses.get('/api/v1/gallery').body;
        galleryBody.photos = Array.from({ length: 6 }, (_, i) => ({
          id: frame(61 + i).id,
          photoUrl: delayUrl(i),
          title: `Delay gallery ${i + 1}`,
          caption: null,
          categoryId: galleryBody.categories[0].id,
        }));

        const heldRequests = [];
        const gatesByUrl = new Map();
        const gateFor = (url) => {
          if (!gatesByUrl.has(url)) gatesByUrl.set(url, Promise.withResolvers());
          return gatesByUrl.get(url);
        };
        await page.route('**/images/gallery-delay-*.svg', async (route) => {
          const url = route.request().url();
          heldRequests.push(url);
          await gateFor(url).promise;
          const index = Number(/gallery-delay-(\d+)\.svg/.exec(url)[1]) - 1;
          await route.fulfill({
            status: 200,
            contentType: 'image/svg+xml',
            body: delaySvg(index),
          });
        });
        await page.addInitScript(() => {
          window.__410Shifts = [];
          try {
            new PerformanceObserver((list) => {
              for (const entry of list.getEntries()) {
                window.__410Shifts.push({
                  value: entry.value,
                  hadRecentInput: entry.hadRecentInput,
                  startTime: entry.startTime,
                  sources: (entry.sources ?? []).map((source) => {
                    const node = source.node;
                    let desc = null;
                    try {
                      if (node && node.nodeType === 1) {
                        desc = {
                          tag: node.tagName,
                          ariaLabel: node.getAttribute('aria-label'),
                          alt: node.getAttribute('alt'),
                          strip: node.closest('[data-strip]')?.getAttribute('data-strip') ?? null,
                          inGallery: Boolean(node.closest('[data-strip="gallery"]')),
                          text: (node.innerText ?? node.textContent ?? '').trim().slice(0, 60),
                        };
                      }
                    } catch {}
                    const conv = (r) =>
                      r
                        ? { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height }
                        : null;
                    return {
                      node: desc,
                      previousRect: conv(source.previousRect),
                      currentRect: conv(source.currentRect),
                    };
                  }),
                });
              }
            }).observe({ type: 'layout-shift', buffered: true });
          } catch {}
        });

        await page.goto(`${base}/`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
        await page.waitForSelector('[data-strip="gallery"] button', { timeout: 30_000 });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(500);

        // Scroll through the whole held lazy gallery (top to bottom in
        // half-viewport steps, repeated) so every lazy image is requested.
        for (let pass = 0; pass < 3 && heldRequests.length < 6; pass += 1) {
          await page.evaluate(
            async (step) => {
              for (let y = 0; y < document.body.scrollHeight; y += step) {
                scrollTo(0, y);
                await new Promise((r) => setTimeout(r, 200));
              }
              scrollTo(0, document.body.scrollHeight);
              await new Promise((r) => setTimeout(r, 300));
            },
            Math.round(viewport.height / 2)
          );
        }
        const deadline = Date.now() + 10_000;
        while (heldRequests.length < 6 && Date.now() < deadline) {
          await page.waitForTimeout(250);
        }
        await page.evaluate(() => scrollTo(0, 0));
        await page.waitForTimeout(500);
        const before = await measureLandmarks(page);
        const galleryTopBefore = before.landmarks.find((l) => l.key === 'gallery-strip')?.y ?? 0;
        const beforeShiftCount = await page.evaluate(() => window.__410Shifts.length);
        await page
          .locator('[data-strip="gallery"]')
          .scrollIntoViewIfNeeded()
          .catch(() => {});
        await page.screenshot({ path: join(evidenceDir, `${label}-before.png`) });

        // Release by group of two, awaiting successful decode per group.
        for (const group of [
          [0, 1],
          [2, 3],
          [4, 5],
        ]) {
          for (const i of group) gateFor(delayUrl(i)).resolve();
          await page.waitForFunction(
            (idxs) => {
              const imgs = [...document.querySelectorAll('[data-strip="gallery"] button img')];
              return idxs.every((n) =>
                imgs.some(
                  (img) =>
                    img.getAttribute('src')?.includes(`gallery-delay-${n + 1}.svg`) &&
                    img.complete &&
                    img.naturalWidth > 0
                )
              );
            },
            group,
            { timeout: 10_000 }
          );
          await page.evaluate(async (idxs) => {
            const imgs = [...document.querySelectorAll('[data-strip="gallery"] button img')];
            await Promise.all(
              imgs
                .filter((img) =>
                  idxs.some((n) => img.getAttribute('src')?.includes(`gallery-delay-${n + 1}.svg`))
                )
                .map((img) => img.decode().catch(() => {}))
            );
          }, group);
        }
        await page.waitForTimeout(500);
        await page.evaluate(() => scrollTo(0, 0));
        await page.waitForTimeout(300);
        const after = await measureLandmarks(page);
        await page
          .locator('[data-strip="gallery"]')
          .scrollIntoViewIfNeeded()
          .catch(() => {});
        await page.screenshot({ path: join(evidenceDir, `${label}-after.png`) });

        const allShifts = await page.evaluate(() => window.__410Shifts);
        const rawShifts = allShifts.slice(beforeShiftCount).filter((s) => !s.hadRecentInput);
        const imageShifts = rawShifts.filter(
          (entry) =>
            entry.sources.length === 0 ||
            entry.sources.some(
              (source) =>
                source.node?.inGallery ||
                source.node?.strip != null ||
                (source.node?.ariaLabel ?? '').startsWith('Delay gallery') ||
                (source.currentRect?.y ?? -1) >= galleryTopBefore - 1 ||
                (source.previousRect?.y ?? -1) >= galleryTopBefore - 1
            )
        );
        console.log(
          `DELAYED ${label} heldRequests=${heldRequests.length} rawShifts=${rawShifts.length} imageShifts=${imageShifts.length} before=${JSON.stringify(before)} after=${JSON.stringify(after)}`
        );

        const named = (m) => [
          ...m.landmarks.map((l) => ({ key: l.key, ...l })),
          ...m.tiles.map((t) => ({ key: t.key, ...t })),
        ];
        const afterByKey = new Map(named(after).map((r) => [r.key, r]));
        let maxDeltaPx = 0;
        const offenders = [];
        for (const b of named(before)) {
          const a = afterByKey.get(b.key);
          if (!a) continue;
          const d = {
            key: b.key,
            dx: Math.abs(a.x - b.x),
            dy: Math.abs(a.y - b.y),
            dw: Math.abs(a.width - b.width),
            dh: Math.abs(a.height - b.height),
          };
          const md = Math.max(d.dx, d.dy, d.dw, d.dh);
          maxDeltaPx = Math.max(maxDeltaPx, md);
          if (md > 1) offenders.push(d);
        }

        // Option A ratio pin: geometric (expected height from the actual
        // button width) per tile, mapped by original index parsed from its
        // own src, never from photo metadata. Portrait 4:5 ⇒ h = w·5/4;
        // landscape 5:4 ⇒ h = w·4/5. Measured on the button slot itself.
        const ratioDeltas = (tiles) =>
          tiles
            .map((tile) => {
              const match = /gallery-delay-(\d+)\.svg/.exec(tile.src ?? '');
              if (!match) return null;
              const orig = Number(match[1]) - 1;
              const expectedHeight = orig % 2 === 0 ? (tile.width * 5) / 4 : (tile.width * 4) / 5;
              return {
                orig,
                ratio: orig % 2 === 0 ? '4:5' : '5:4',
                width: tile.width,
                height: tile.height,
                expectedHeight,
                deltaPx: Math.abs(tile.height - expectedHeight),
              };
            })
            .filter(Boolean)
            .sort((a, b) => a.orig - b.orig);
        const beforeRatios = ratioDeltas(before.tiles);
        const afterRatios = ratioDeltas(after.tiles);
        console.log(
          `RATIOS ${label} before=${JSON.stringify(beforeRatios)} after=${JSON.stringify(afterRatios)}`
        );

        check(
          `home/gallery-populated@${label}`,
          after.tiles.length >= 6,
          `tiles=${after.tiles.length}`
        );
        check(
          `home/delayed-requests-painted@${label}`,
          heldRequests.length >= 6 && after.tiles.filter((t) => t.painted).length >= 6,
          `heldRequests=${heldRequests.length} painted=${after.tiles.filter((t) => t.painted).length}`
        );
        check(
          `home/slots-reserved@${label}`,
          before.tiles.length === after.tiles.length &&
            before.tiles.every((tile) => tile.height > 0),
          JSON.stringify(before.tiles)
        );
        check(
          `home/gallery-slot-ratios-before-decode@${label}`,
          beforeRatios.length >= 6 && beforeRatios.every((r) => r.deltaPx <= 1),
          JSON.stringify(beforeRatios)
        );
        check(
          `home/gallery-slot-ratios-after-decode@${label}`,
          afterRatios.length >= 6 && afterRatios.every((r) => r.deltaPx <= 1),
          JSON.stringify(afterRatios)
        );
        check(
          `home/hero-tiles-following-strip-footer-stable@${label}`,
          maxDeltaPx <= 1,
          `delta=${maxDeltaPx}px offenders=${JSON.stringify(offenders)} rawShifts=${rawShifts.length} before=${JSON.stringify(before)} after=${JSON.stringify(after)}`
        );
        check(
          `home/no-image-shifts@${label}`,
          imageShifts.length === 0,
          JSON.stringify(imageShifts)
        );

        // Thumbnail → viewer mapping over the unfiltered sequence: the
        // slide must be the clicked photo at its ORIGINAL index (counter
        // n/6), uncropped (contain, fixture natural size), however the
        // columns happen to order the thumbnails in the DOM. Escape must
        // close the viewer and restore focus to that exact button.
        const openThumbnail = async (orig, kind) => {
          const title = `Delay gallery ${orig + 1}`;
          const trigger = page.locator('[data-strip="gallery"]').getByLabel(title, { exact: true });
          await trigger.scrollIntoViewIfNeeded();
          const placement = await trigger.evaluate((btn) => {
            const column = btn.parentElement;
            const grid = column?.parentElement;
            return {
              columnIndex: grid ? [...grid.children].indexOf(column) : -1,
              domOrder: [...document.querySelectorAll('[data-strip="gallery"] button')].indexOf(
                btn
              ),
            };
          });
          await trigger.click();
          await waitForCounter(page, `${orig + 1} / 6`);
          await page.waitForFunction(
            (expected) => {
              const img = document.querySelector('.yarl__slide_current img.yarl__slide_image');
              return Boolean(
                img?.getAttribute('src')?.endsWith(expected) &&
                  img.complete &&
                  img.naturalWidth > 0 &&
                  !img.classList.contains('yarl__slide_image_loading')
              );
            },
            `gallery-delay-${orig + 1}.svg`,
            { timeout: 10_000 }
          );
          const slide = await page.evaluate(() => {
            const img = document.querySelector('.yarl__slide_current img.yarl__slide_image');
            return {
              src: img?.getAttribute('src') ?? null,
              alt: img?.getAttribute('alt') ?? null,
              objectFit: img ? getComputedStyle(img).objectFit : null,
              naturalWidth: img?.naturalWidth ?? 0,
              naturalHeight: img?.naturalHeight ?? 0,
              counter:
                document.querySelector('.yarl__portal .yarl__counter')?.textContent?.trim() ?? null,
            };
          });
          const expectedNatural =
            orig % 2 === 0 ? { width: 900, height: 1200 } : { width: 1200, height: 900 };
          check(
            `home/thumbnail-${kind}@${label}`,
            slide.counter === `${orig + 1} / 6` &&
              (slide.src ?? '').endsWith(`gallery-delay-${orig + 1}.svg`) &&
              slide.alt === title &&
              slide.objectFit === 'contain' &&
              slide.naturalWidth === expectedNatural.width &&
              slide.naturalHeight === expectedNatural.height &&
              (kind !== 'second-column' || placement.columnIndex === 1) &&
              (kind !== 'last-row' || placement.domOrder >= 0),
            `clicked=${title} orig=${orig} placement=${JSON.stringify(placement)} slide=${JSON.stringify(slide)}`
          );
          await page.keyboard.press('Escape');
          await page.waitForFunction(() => !document.querySelector('.yarl__portal'), null, {
            timeout: 10_000,
          });
          const focused = await page.evaluate(
            (expected) => ({
              tag: document.activeElement?.tagName ?? null,
              ariaLabel: document.activeElement?.getAttribute('aria-label') ?? null,
              expected,
              viewerClosed: !document.querySelector('.yarl__portal'),
            }),
            title
          );
          check(
            `home/thumbnail-${kind}-focus@${label}`,
            focused.tag === 'BUTTON' && focused.ariaLabel === title && focused.viewerClosed,
            JSON.stringify(focused)
          );
        };
        if (viewport.width > 768) await openThumbnail(1, 'second-column');
        await openThumbnail(5, 'last-row');
        await context.close();
      }
    }
    viewerResponses = undefined;
  }

  // #411 task 4: responsive Service Package covers across catalog, detail
  // and home, plus cover zoom. Fixtures carry one converted package (its
  // compatibility URL still points at an Original, which must never render
  // or be requested), one legacy URL-only package with the older response
  // shape (no coverImage key) and one coverless package (placeholder).
  // SSR attributes are inspected from the live server; each surface then
  // runs in a fresh context at 390x844 DPR 3 and 1440x900 DPR 2 with cover
  // image responses held until pre-decode geometry is measured, then
  // released and decoded for candidate and layout checks.
  {
    scenario.status = 200;
    scenario.body = { rotationEnabled: false, frames: [] };
    viewerResponses = loadingResponses('package-detail', 'long', EMPTY_SITE_SETTINGS, frame);
    viewerResponses.delete('/api/v1/home-reel');

    const coverUrls = {
      original: `${stubOrigin}/images/cover-original.svg`,
      legacy: `${stubOrigin}/images/legacy-cover.svg`,
      u800: `${stubOrigin}/images/cover-800.svg`,
      u1600: `${stubOrigin}/images/cover-1600.svg`,
      u2048: `${stubOrigin}/images/cover-2048.svg`,
    };
    const candidateDims = new Map([
      [coverUrls.u800, { width: 800, height: 600 }],
      [coverUrls.u1600, { width: 1600, height: 1200 }],
      [coverUrls.u2048, { width: 2048, height: 1536 }],
    ]);
    const candidateUrls = new Set(candidateDims.keys());
    const expectedSrcSet = `${coverUrls.u800} 800w, ${coverUrls.u1600} 1600w, ${coverUrls.u2048} 2048w`;
    const coverSizes = {
      catalog:
        '(min-width: 1024px) 476px, (min-width: 640px) calc(50vw - 36px), calc(100vw - 48px)',
      detail: '(min-width: 1024px) 586px, (min-width: 768px) calc(60vw - 29px), calc(100vw - 48px)',
      home: '(min-width: 1152px) 720px, (min-width: 1024px) calc(66.67vw - 48px), calc(100vw - 48px)',
    };
    const convertedCover = {
      src: coverUrls.u1600,
      width: 1600,
      height: 1200,
      srcset: [
        { src: coverUrls.u800, width: 800, height: 600 },
        { src: coverUrls.u1600, width: 1600, height: 1200 },
        { src: coverUrls.u2048, width: 2048, height: 1536 },
      ],
    };

    const packageList = viewerResponses.get('/api/v1/service-packages').body;
    const convertedPkg = packageList[0];
    convertedPkg.coverImageUrl = coverUrls.original;
    convertedPkg.coverImage = convertedCover;
    const legacyPkg = packageList[1];
    legacyPkg.coverImageUrl = coverUrls.legacy;
    delete legacyPkg.coverImage;
    const missingPkg = packageList[2];
    missingPkg.coverImageUrl = null;
    missingPkg.coverImage = null;
    const detailResponse = viewerResponses.get('/api/v1/service-packages/portrait-package-1');
    const sharedDetail = detailResponse.body;
    detailResponse.body = { ...sharedDetail, ...convertedPkg };
    viewerResponses.set('/api/v1/service-packages/portrait-package-2', {
      body: { ...sharedDetail, ...legacyPkg },
    });
    viewerResponses.set('/api/v1/service-packages/portrait-package-3', {
      body: { ...sharedDetail, ...missingPkg },
    });

    const parseImgAttrs = (html) => {
      const images = [];
      for (const match of html.matchAll(/<img\b[^>]*>/gi)) {
        const inner = match[0].replace(/^<\s*img\b/i, '').replace(/\/?>$/, '');
        const attrs = {};
        const pattern = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g;
        for (const attrMatch of inner.matchAll(pattern)) {
          const name = attrMatch[1]?.toLowerCase();
          if (name) attrs[name] = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? '';
        }
        images.push(attrs);
      }
      return images;
    };
    const findImgByAlt = (html, alt) =>
      parseImgAttrs(html).find((attrs) => attrs.alt === alt) ?? null;
    const hasImgWithAlt = (html, alt) => parseImgAttrs(html).some((attrs) => attrs.alt === alt);
    const convertedAttrsOk = (attrs, sizes) =>
      attrs !== null &&
      attrs.src === coverUrls.u1600 &&
      attrs.srcset === expectedSrcSet &&
      attrs.sizes === sizes &&
      attrs.width === '1600' &&
      attrs.height === '1200' &&
      attrs.loading === 'lazy' &&
      attrs.fetchpriority === undefined &&
      !(attrs.srcset ?? '').includes('cover-original');
    const legacyAttrsOk = (attrs, alt) =>
      attrs !== null &&
      attrs.alt === alt &&
      attrs.src === coverUrls.legacy &&
      attrs.loading === 'lazy' &&
      attrs.srcset === undefined &&
      attrs.sizes === undefined &&
      attrs.width === undefined &&
      attrs.height === undefined &&
      attrs.fetchpriority === undefined;

    const ssrCatalog = await (await fetch(`${base}/packages`)).text();
    const ssrCatalogConverted = findImgByAlt(ssrCatalog, 'Portrait package 1');
    const ssrCatalogLegacy = findImgByAlt(ssrCatalog, 'Portrait package 2');
    check(
      'package-cover/ssr-catalog-converted',
      convertedAttrsOk(ssrCatalogConverted, coverSizes.catalog),
      JSON.stringify(ssrCatalogConverted)
    );
    check(
      'package-cover/ssr-catalog-legacy',
      legacyAttrsOk(ssrCatalogLegacy, 'Portrait package 2'),
      JSON.stringify(ssrCatalogLegacy)
    );
    check(
      'package-cover/ssr-catalog-missing',
      !hasImgWithAlt(ssrCatalog, 'Portrait package 3'),
      `images=${JSON.stringify(parseImgAttrs(ssrCatalog).map((attrs) => attrs.alt))}`
    );

    const ssrDetail = await (await fetch(`${base}/packages/portrait-package-1`)).text();
    const ssrDetailConverted = findImgByAlt(ssrDetail, 'Portrait package 1');
    check(
      'package-cover/ssr-detail-converted',
      convertedAttrsOk(ssrDetailConverted, coverSizes.detail),
      JSON.stringify(ssrDetailConverted)
    );
    const ssrLegacyDetail = await (await fetch(`${base}/packages/portrait-package-2`)).text();
    const ssrLegacyDetailImg = findImgByAlt(ssrLegacyDetail, 'Portrait package 2');
    check(
      'package-cover/ssr-detail-legacy',
      legacyAttrsOk(ssrLegacyDetailImg, 'Portrait package 2'),
      JSON.stringify(ssrLegacyDetailImg)
    );

    const ssrHome = await (await fetch(`${base}/`)).text();
    const ssrHomeConverted = findImgByAlt(ssrHome, 'Portrait package 1');
    const ssrHomeLegacy = findImgByAlt(ssrHome, 'Portrait package 2');
    check(
      'package-cover/ssr-home-converted',
      convertedAttrsOk(ssrHomeConverted, coverSizes.home),
      JSON.stringify(ssrHomeConverted)
    );
    check(
      'package-cover/ssr-home-legacy',
      legacyAttrsOk(ssrHomeLegacy, 'Portrait package 2'),
      JSON.stringify(ssrHomeLegacy)
    );
    check(
      'package-cover/ssr-home-missing',
      !hasImgWithAlt(ssrHome, 'Portrait package 3'),
      `images=${JSON.stringify(parseImgAttrs(ssrHome).map((attrs) => attrs.alt))}`
    );

    const surfaces = [
      {
        name: 'catalog',
        path: '/packages',
        expectedSizes: coverSizes.catalog,
        coverSelector: 'img[alt="Portrait package 1"]',
        legacySelector: 'img[alt="Portrait package 2"]',
        missingSelector: 'a[href="/packages/portrait-package-3"]',
        widths: { 390: 342, 1440: 476 },
      },
      {
        name: 'detail',
        path: '/packages/portrait-package-1',
        expectedSizes: coverSizes.detail,
        coverSelector: 'button img[alt="Portrait package 1"]',
        widths: { 390: 342, 1440: 586 },
      },
      {
        name: 'home',
        path: '/',
        expectedSizes: coverSizes.home,
        coverSelector: '[data-strip="featured"] img[alt="Portrait package 1"]',
        legacySelector: '[data-strip="featured"] img[alt="Portrait package 2"]',
        missingSelector: '[data-strip="featured"] a[href="/packages/portrait-package-3"]',
        widths: { 390: 342, 1440: 720 },
      },
    ];
    const coverViewports = [
      { name: 'phone-390x844-dpr3', width: 390, height: 844, dpr: 3 },
      { name: 'desktop-1440x900-dpr2', width: 1440, height: 900, dpr: 2 },
    ];
    const docRect = (locator) =>
      locator.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height };
      });
    const waitDecoded = async (locator) => {
      await locator.evaluate(async (img) => {
        if (!img.complete) {
          await new Promise((resolve) => {
            const done = () => resolve();
            img.addEventListener('load', done, { once: true });
            img.addEventListener('error', done, { once: true });
            setTimeout(done, 8000);
          });
        }
        await img.decode().catch(() => {});
      });
    };
    const imgInfo = (locator) =>
      locator.evaluate((img) => {
        const rect = img.getBoundingClientRect();
        return {
          srcAttr: img.getAttribute('src'),
          srcsetAttr: img.getAttribute('srcset'),
          sizesAttr: img.getAttribute('sizes'),
          widthAttr: img.getAttribute('width'),
          heightAttr: img.getAttribute('height'),
          loadingAttr: img.getAttribute('loading'),
          fetchPriorityAttr: img.getAttribute('fetchpriority'),
          currentSrc: img.currentSrc,
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
          complete: img.complete,
          rect: { width: rect.width, height: rect.height },
        };
      });
    const stableRect = (first, second) =>
      Boolean(first && second) &&
      ['x', 'y', 'width', 'height'].every((key) => Math.abs(first[key] - second[key]) <= 1);

    for (const viewport of coverViewports) {
      for (const surface of surfaces) {
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
          deviceScaleFactor: viewport.dpr,
          reducedMotion: 'reduce',
        });
        const gate = Promise.withResolvers();
        try {
          const page = await context.newPage();
          page.setDefaultTimeout(15_000);
          const requests = [];
          page.on('request', (request) => requests.push(request.url()));
          const held = [];
          await page.route(
            /\/images\/(?:cover-original|cover-800|cover-1600|cover-2048|legacy-cover)\.svg$/,
            async (route) => {
              held.push(route.request().url());
              await gate.promise;
              await route.continue();
            }
          );
          await page.goto(`${base}${surface.path}`, {
            waitUntil: 'domcontentloaded',
            timeout: 60_000,
          });
          const cover = page.locator(surface.coverSelector);
          await cover.waitFor({ state: 'attached', timeout: 30_000 });
          await page
            .waitForFunction(() => window.__TSR_ROUTER__ != null, null, { timeout: 15_000 })
            .catch(() => {});
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(300);
          await cover.scrollIntoViewIfNeeded();
          const legacy = surface.legacySelector ? page.locator(surface.legacySelector) : null;
          if (legacy) {
            await legacy.waitFor({ state: 'attached', timeout: 30_000 });
            await legacy.scrollIntoViewIfNeeded();
          }
          const heldDeadline = Date.now() + 8000;
          const expectedHeld = legacy ? 2 : 1;
          while (held.length < expectedHeld && Date.now() < heldDeadline) {
            await page.waitForTimeout(100);
          }
          const before = {
            cover: await docRect(cover),
            legacy: legacy ? await docRect(legacy) : null,
          };
          gate.resolve();
          await waitDecoded(cover);
          if (legacy) await waitDecoded(legacy);
          const after = {
            cover: await docRect(cover),
            legacy: legacy ? await docRect(legacy) : null,
          };

          const coverInfo = await imgInfo(cover);
          const picked = candidateDims.get(coverInfo.currentSrc);
          const convertedDomOk =
            coverInfo.srcAttr === coverUrls.u1600 &&
            coverInfo.srcsetAttr === expectedSrcSet &&
            coverInfo.sizesAttr === surface.expectedSizes &&
            coverInfo.widthAttr === '1600' &&
            coverInfo.heightAttr === '1200' &&
            coverInfo.loadingAttr === 'lazy' &&
            coverInfo.fetchPriorityAttr === null &&
            picked !== undefined &&
            coverInfo.naturalWidth > 0 &&
            coverInfo.naturalHeight > 0 &&
            coverInfo.complete;
          check(
            `package-cover/${surface.name}/converted@${viewport.name}`,
            convertedDomOk,
            JSON.stringify({ info: coverInfo, picked, held })
          );

          let legacyInfo = null;
          if (legacy) {
            legacyInfo = await imgInfo(legacy);
            const legacyOk =
              legacyInfo.srcAttr === coverUrls.legacy &&
              legacyInfo.currentSrc === coverUrls.legacy &&
              legacyInfo.srcsetAttr === null &&
              legacyInfo.sizesAttr === null &&
              legacyInfo.widthAttr === null &&
              legacyInfo.heightAttr === null &&
              legacyInfo.loadingAttr === 'lazy' &&
              legacyInfo.fetchPriorityAttr === null &&
              legacyInfo.naturalWidth === 1600 &&
              legacyInfo.naturalHeight === 1200 &&
              legacyInfo.complete;
            check(
              `package-cover/${surface.name}/legacy@${viewport.name}`,
              legacyOk,
              JSON.stringify(legacyInfo)
            );
          }

          if (surface.missingSelector) {
            const missing = page.locator(surface.missingSelector);
            const missingCount = await missing.count();
            const missingInfo =
              missingCount === 1
                ? await missing.first().evaluate((el) => ({
                    hasImg: Boolean(el.querySelector('img')),
                    text: el.textContent ?? '',
                  }))
                : null;
            check(
              `package-cover/${surface.name}/missing@${viewport.name}`,
              missingCount === 1 &&
                missingInfo !== null &&
                !missingInfo.hasImg &&
                missingInfo.text.includes('Cover photo coming soon'),
              JSON.stringify({ missingCount, missingInfo })
            );
          }

          const estimate = surface.widths[viewport.width];
          const widthDelta = Math.abs(coverInfo.rect.width - estimate);
          const legacyWidthOk = legacyInfo ? Math.abs(legacyInfo.rect.width - estimate) <= 3 : true;
          check(
            `package-cover/${surface.name}/width@${viewport.name}`,
            widthDelta <= 3 && legacyWidthOk && coverInfo.rect.height > 0,
            `rendered=${coverInfo.rect.width.toFixed(2)} legacy=${legacyInfo?.rect.width.toFixed(2) ?? 'n/a'} estimate=${estimate} delta=${widthDelta.toFixed(2)}`
          );

          check(
            `package-cover/${surface.name}/stable@${viewport.name}`,
            stableRect(before.cover, after.cover) &&
              (!before.legacy || stableRect(before.legacy, after.legacy)),
            JSON.stringify({ before, after })
          );

          const originalRequests = requests.filter((u) => u === coverUrls.original);
          const candidateRequests = requests.filter((u) => candidateUrls.has(u));
          const legacyRequests = requests.filter((u) => u === coverUrls.legacy);
          check(
            `package-cover/${surface.name}/requests@${viewport.name}`,
            originalRequests.length === 0 &&
              candidateRequests.includes(coverInfo.currentSrc) &&
              (!surface.legacySelector || legacyRequests.length > 0),
            `original=${originalRequests.length} candidates=${JSON.stringify(candidateRequests)} legacy=${legacyRequests.length} currentSrc=${coverInfo.currentSrc}`
          );

          if (surface.name === 'detail') {
            const trigger = page
              .locator('button')
              .filter({ has: page.locator('img[alt="Portrait package 1"]') })
              .first();
            await trigger.click();
            await page.waitForSelector('.yarl__slide_current', { timeout: 10_000 });
            await page.waitForFunction(
              () => {
                const img = document.querySelector('.yarl__slide_current img.yarl__slide_image');
                return Boolean(
                  img?.complete &&
                    img.naturalWidth > 0 &&
                    !img.classList.contains('yarl__slide_image_loading')
                );
              },
              null,
              { timeout: 10_000 }
            );
            const slideInfo = await page.evaluate(() => {
              const current = document.querySelector('.yarl__slide_current');
              const img = current?.querySelector('img.yarl__slide_image');
              return {
                alt: img?.getAttribute('alt') ?? null,
                srcAttr: img?.getAttribute('src') ?? null,
                srcsetAttr: img?.getAttribute('srcset') ?? null,
                sizesAttr: img?.getAttribute('sizes') ?? null,
                currentSrc: img?.currentSrc ?? null,
                naturalWidth: img?.naturalWidth ?? 0,
                naturalHeight: img?.naturalHeight ?? 0,
                complete: Boolean(img?.complete),
                hasError: Boolean(current?.querySelector('.yarl__slide_error')),
              };
            });
            const slidePicked = candidateDims.get(slideInfo.currentSrc);
            check(
              `package-cover/detail/zoom-slide@${viewport.name}`,
              slideInfo.alt === 'Portrait package 1' &&
                candidateUrls.has(slideInfo.srcAttr) &&
                candidateUrls.has(slideInfo.currentSrc) &&
                slideInfo.currentSrc !== coverUrls.original &&
                slidePicked !== undefined &&
                slideInfo.naturalWidth === slidePicked.width &&
                slideInfo.naturalHeight === slidePicked.height &&
                slideInfo.complete &&
                !slideInfo.hasError,
              JSON.stringify({ ...slideInfo, picked: slidePicked })
            );
            const portal = page.locator('.yarl__portal');
            await portal.getByLabel('Zoom in').click();
            await page.waitForFunction(
              () => {
                const wrapper = document.querySelector('.yarl__slide_current .yarl__slide_wrapper');
                return Boolean(wrapper?.style.transform?.startsWith('scale('));
              },
              null,
              { timeout: 10_000 }
            );
            await page.waitForTimeout(700);
            const zoomed = await page.evaluate(() => {
              const wrapper = document.querySelector('.yarl__slide_current .yarl__slide_wrapper');
              const transform = wrapper ? getComputedStyle(wrapper).transform : '';
              let scale = null;
              if (transform && transform !== 'none') {
                try {
                  scale = new DOMMatrixReadOnly(transform).a;
                } catch {}
              }
              const img = document.querySelector('.yarl__slide_current img.yarl__slide_image');
              return {
                scale,
                hasError: Boolean(
                  document.querySelector('.yarl__slide_current .yarl__slide_error')
                ),
                currentSrc: img?.currentSrc ?? null,
              };
            });
            check(
              `package-cover/detail/zoom@${viewport.name}`,
              zoomed.scale !== null &&
                zoomed.scale > 1.01 &&
                !zoomed.hasError &&
                candidateUrls.has(zoomed.currentSrc),
              JSON.stringify(zoomed)
            );
            await page.keyboard.press('Escape');
            await page.waitForFunction(() => !document.querySelector('.yarl__portal'), null, {
              timeout: 10_000,
            });
            const focused = await page.evaluate(() => {
              const el = document.activeElement;
              return {
                tag: el?.tagName ?? null,
                buttonWithCover: Boolean(el?.querySelector?.('img[alt="Portrait package 1"]')),
                viewerClosed: !document.querySelector('.yarl__portal'),
              };
            });
            check(
              `package-cover/detail/focus-return@${viewport.name}`,
              focused.buttonWithCover && focused.viewerClosed,
              JSON.stringify(focused)
            );
          }
        } finally {
          gate.resolve();
          await context.close().catch(() => {});
        }
      }
    }
    viewerResponses = undefined;
  }
}

async function runMotionCases(threeFrames, staticCases) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const now = Date.now();
  await page.clock.install({ time: new Date(now - 60_000) });
  await page.clock.pauseAt(new Date(now));
  scenario.status = 200;
  scenario.body = threeFrames;
  await checkAlternation(page);
  await checkSelections(page);
  await checkRevalidation(page, threeFrames);
  await checkLiveReduction(page);
  await checkMovingFocus(page);

  for (const c of [
    ...staticCases,
    {
      name: 'failure/image',
      body: { rotationEnabled: true, frames: [frame(1, 'Broken', 'broken.png'), frame(2, 'Two')] },
      alt: BUILTIN_ALT,
    },
    { name: 'failure/read', status: 500, body: { error: 'fixture failure' }, alt: BUILTIN_ALT },
  ]) {
    scenario.status = c.status ?? 200;
    scenario.body = c.body;
    await gotoHome(page);
    // Only the original rack-focus entrance is allowed on these stills.
    await heroImg(page).evaluate((img) =>
      Promise.all(
        [img, img.parentElement]
          .flatMap((node) => node.getAnimations())
          .filter((a) => a.animationName === 'rackFocus')
          .map((a) => a.finished)
      )
    );
    const mid = await sampleHold(page, 2100);
    const after = await sampleHold(page, 3500);
    const alt = await heroImg(page).getAttribute('alt');
    check(
      `motion/${c.name}`,
      alt === c.alt && mid.scale === 1 && after.scale === 1 && !mid.counter && !after.counter,
      `alt="${alt}" at 2100 ms=${mid.scale} 5600 ms=${after.scale}`
    );
  }
  await context.close();
}

try {
  if (loading && !images) fixtures.select(cases[0], 'long');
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
      const res = await fetch(loading && !images ? `${base}/share-your-story` : `${base}/`, {
        signal: AbortSignal.timeout(3000),
      });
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
  } else if (images) {
    browser = await chromium.launch();
    await runImageCases();
  } else if (loading) {
    browser = await chromium.launch();
    await runLoadingChecks({ browser, base, cases, fixtures });
    check('loading', true, `all selected routes: ${cases.join(', ')}`);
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

    await runMotionCases(threeFrames, staticCases);
    await context.close();
  }
} catch (err) {
  if (loading && !images) check('loading', false, err.message);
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
      ...(loading && !images ? { loading: cases } : { cases: results.length }),
      failures: failures.map((f) => f.caseName),
      writeAttempts,
    },
    null,
    2
  )
);
if (failures.length > 0 || results.length === 0 || writeAttempts > 0) exitCode = 1;
process.exit(exitCode || process.exitCode || 0);
