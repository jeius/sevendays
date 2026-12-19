// #408 / #407 landing payload baseline probe for the Image Renditions epic.
// Three measurement points, all taken with this exact script unchanged:
//   1. The baseline now (the #408 comment).
//   2. After the #192 flip deploys (a whole window later, #420).
//   3. After Renditions deploys (a whole window later, #420).
// Later points rerun `payload` unchanged, with the same Desktop 1440x900 DPR 1
// and Phone 390x844 DPR 3 profiles (Chromium emulation).
// Deployed-only owner tooling: never in `pnpm check`, main-only (ADR-0022).
// The canonical record is the #408 comment.
//
// Usage:
//   node scripts/probe-landing-payload.mjs payload --base <https-origin> [--now <ISO-8601>]
// Exit codes: 0 success | 1 measurement failure | 2 usage error.

import { chromium, devices } from '@playwright/test';

const HERO_SELECTOR = '[data-home-composition="darkroom-atelier"] section img';
const FRAME_CONTROL_SELECTOR = 'button[aria-label^="Show studio frame"]';
const IOS_NOTE = 'Real iOS Safari was not measured (Chromium emulation only).';
const USAGE =
  'Usage: node scripts/probe-landing-payload.mjs payload --base <https-origin> [--now <ISO-8601>]';

const MIME_BY_FORMAT = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
};

class UsageError extends Error {}

class MeasurementError extends Error {}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function phoneContextOptions() {
  const options = {};
  for (const [key, value] of Object.entries(devices['iPhone 13'])) {
    if (key !== 'defaultBrowserType') options[key] = value;
  }
  return {
    ...options,
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  };
}

const PHONE_OPTIONS = phoneContextOptions();

const PROFILES = [
  {
    key: 'desktop',
    label: 'desktop',
    heading: 'Desktop (1440×900, DPR 1)',
    mobile: false,
    expected: { width: 1440, height: 900, dpr: 1 },
    contextOptions: {
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      serviceWorkers: 'block',
    },
  },
  {
    key: 'phone',
    label: 'phone',
    heading: 'Phone (390×844, DPR 3)',
    mobile: PHONE_OPTIONS.isMobile === true,
    expected: { width: 390, height: 844, dpr: 3 },
    contextOptions: PHONE_OPTIONS,
  },
];

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function formatNumber(value) {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function escapeTableCell(value) {
  return String(value).replaceAll('|', '\\|').replaceAll('\n', ' ');
}

function headerValue(headers, name) {
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(headers ?? {})) {
    if (key.toLowerCase() === wanted) return value;
  }
  return null;
}

function browserEnvWithoutPosthog() {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !key.toUpperCase().startsWith('POSTHOG_')) {
      env[key] = value;
    }
  }
  return env;
}

async function launchBrowser() {
  return chromium.launch({ env: browserEnvWithoutPosthog() });
}

function matchesAscii(bytes, offset, text) {
  if (bytes.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function sniffImageFormat(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'png';
  }
  if (bytes.length >= 12 && matchesAscii(bytes, 0, 'RIFF') && matchesAscii(bytes, 8, 'WEBP')) {
    return 'webp';
  }
  if (bytes.length >= 12 && matchesAscii(bytes, 4, 'ftypavif')) return 'avif';
  if (bytes.length >= 3 && matchesAscii(bytes, 0, 'GIF')) return 'gif';
  return 'unknown';
}

function installLcpObserver() {
  window.__probeLcp = { url: null, tag: null };
  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const element = entry.element;
        window.__probeLcp = {
          url: typeof entry.url === 'string' && entry.url.length > 0 ? entry.url : null,
          tag: element?.tagName ? element.tagName : null,
        };
      }
    });
    observer.observe({ type: 'largest-contentful-paint', buffered: true });
  } catch {
    // The observer only names the LCP element; an unavailable entry reads as unknown.
  }
}

const heroLocator = (page) => page.locator(HERO_SELECTOR).first();

function readHeroCurrentSrc(page) {
  return heroLocator(page).evaluate((img) => img.currentSrc || img.src || null);
}

async function collectResponse(response) {
  const request = response.request();
  const url = response.url();
  const resourceType = request.resourceType();
  const status = response.status();
  const sizes = await request.sizes();
  const requestHeaders = await request.allHeaders();
  const responseHeaders = response.headers();
  let acceptEncoding = headerValue(requestHeaders, 'accept-encoding');
  if (acceptEncoding === null) {
    acceptEncoding = await request.headerValue('accept-encoding');
  }
  let body = null;
  try {
    body = await response.body();
  } catch {
    body = null;
  }
  return {
    url,
    resourceType,
    status,
    acceptEncoding,
    wireBytes: sizes.responseBodySize,
    decodedBytes: body === null ? null : body.length,
    headers: {
      contentType: headerValue(responseHeaders, 'content-type'),
      contentEncoding: headerValue(responseHeaders, 'content-encoding'),
      etag: headerValue(responseHeaders, 'etag'),
      lastModified: headerValue(responseHeaders, 'last-modified'),
    },
  };
}

async function measureColdTtfb(browser, profile, base, loadNumber) {
  const context = await browser.newContext(profile.contextOptions);
  try {
    const page = await context.newPage();
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    const responseStart = await page.evaluate(() => {
      const navigation = performance.getEntriesByType('navigation')[0];
      return navigation ? navigation.responseStart : null;
    });
    if (typeof responseStart !== 'number' || !Number.isFinite(responseStart)) {
      throw new MeasurementError(
        `missing required measurement: navigation responseStart on ${profile.label} cold load ${loadNumber}`
      );
    }
    return responseStart;
  } finally {
    await context.close();
  }
}

async function observeReelFrames(page, firstPaintedUrl, controlCount) {
  if (controlCount === 0) {
    return { mode: 'static', frames: [firstPaintedUrl] };
  }
  const observed = [firstPaintedUrl];
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const current = await readHeroCurrentSrc(page);
    if (current && !observed.includes(current)) observed.push(current);
    if (current === firstPaintedUrl && observed.length >= 2) break;
    await sleep(250);
  }
  if (observed.length !== controlCount) {
    throw new MeasurementError(
      `Reel frames observed (${observed.length}) differ from the frame controls (${controlCount})`
    );
  }
  return { mode: 'rotating', frames: observed };
}

async function decodeImageDimensions(page, base64, mime, url) {
  try {
    return await page.evaluate(
      async ({ b64, type }) => {
        const blob = await (await fetch(`data:${type};base64,${b64}`)).blob();
        const bitmap = await createImageBitmap(blob);
        const dimensions = { width: bitmap.width, height: bitmap.height };
        if (typeof bitmap.close === 'function') bitmap.close();
        return dimensions;
      },
      { b64: base64, type: mime }
    );
  } catch (error) {
    throw new MeasurementError(
      `failed to decode image dimensions for ${url}: ${errorMessage(error)}`
    );
  }
}

async function measureFrame(page, context, url, isFirstPainted, firstPaintedResponse) {
  let response = await context.request.get(url, { headers: { 'accept-encoding': 'identity' } });
  if (response.status() === 429) {
    await sleep(30_000);
    response = await context.request.get(url, { headers: { 'accept-encoding': 'identity' } });
  }
  const status = response.status();
  if (status >= 400) {
    throw new MeasurementError(`frame request failed: ${url} returned HTTP ${status}`);
  }
  const headers = response.headers();
  const contentEncoding = headerValue(headers, 'content-encoding');
  if (contentEncoding !== null) {
    throw new MeasurementError(
      `frame response carries content-encoding (${contentEncoding}): ${url}`
    );
  }
  const contentType = headerValue(headers, 'content-type');
  const etag = headerValue(headers, 'etag');
  const lastModified = headerValue(headers, 'last-modified');
  let body;
  try {
    body = await response.body();
  } catch (error) {
    throw new MeasurementError(`failed to read frame body for ${url}: ${errorMessage(error)}`);
  }
  const format = sniffImageFormat(body);
  const mime =
    MIME_BY_FORMAT[format] ??
    (contentType ? contentType.split(';')[0].trim() : 'application/octet-stream');
  const dimensions = await decodeImageDimensions(page, body.toString('base64'), mime, url);
  const identityBytes = body.length;
  let bytesCell;
  let sourceCell;
  if (isFirstPainted) {
    const browserBytes = firstPaintedResponse.wireBytes;
    if (browserBytes === identityBytes) {
      bytesCell = String(browserBytes);
      sourceCell = 'browser load';
    } else {
      bytesCell = `${browserBytes} / ${identityBytes}`;
      sourceCell = 'browser load / identity GET';
    }
  } else {
    bytesCell = String(identityBytes);
    sourceCell = 'identity GET';
  }
  return {
    url,
    firstPainted: isFirstPainted,
    formatHeader: contentType ?? '-',
    formatBytes: format,
    naturalPx: `${dimensions.width}×${dimensions.height}`,
    bytesCell,
    sourceCell,
    etag: etag ?? '-',
    lastModified: lastModified ?? '-',
  };
}

function describeLcpElement(lcp, firstPaintedUrl) {
  const url = lcp?.url ?? null;
  const tag = lcp?.tag ?? null;
  if (url && url === firstPaintedUrl) return 'the first-painted hero frame';
  if (tag && tag.toUpperCase() === 'IMG') return `IMG ${url ?? 'unknown'}`;
  if (tag) return `non-image ${tag}`;
  if (url) return `IMG ${url}`;
  return 'non-image unknown';
}

function summarizeTtfb(values) {
  if (values.length !== 5) {
    throw new MeasurementError(
      `missing required measurement: 5 TTFB cold loads (got ${values.length})`
    );
  }
  const sorted = [...values].sort((a, b) => a - b);
  return {
    median: sorted[2].toFixed(1),
    min: sorted[0].toFixed(1),
    max: sorted[4].toFixed(1),
  };
}

async function measureFirstLoad(context, profile, base) {
  const page = await context.newPage();
  const responseEntries = [];
  let responseWindowOpen = true;

  await page.addInitScript(installLcpObserver);
  page.on('response', (response) => {
    if (!responseWindowOpen) return;
    const url = response.url();
    const promise = collectResponse(response).then(
      (value) => ({ ok: true, value }),
      (error) => ({ ok: false, error })
    );
    responseEntries.push({ url, promise });
  });

  try {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  } catch (error) {
    throw new MeasurementError(`navigation to ${base}/ failed: ${errorMessage(error)}`);
  }

  const hero = heroLocator(page);
  try {
    await hero.waitFor({ state: 'attached', timeout: 15_000 });
  } catch {
    throw new MeasurementError(`hero locator not found within 15 s: ${HERO_SELECTOR}`);
  }

  let heroState;
  try {
    const handle = await page.waitForFunction(
      (selector) => {
        const img = document.querySelector(selector);
        if (!img) return null;
        if (img.complete) return img.naturalWidth > 0 ? 'loaded' : 'failed';
        return null;
      },
      HERO_SELECTOR,
      { timeout: 15_000 }
    );
    heroState = await handle.jsonValue();
  } catch {
    throw new MeasurementError('hero image did not load within 15 s');
  }
  if (heroState !== 'loaded') {
    let failedSrc = null;
    try {
      failedSrc = await hero.evaluate((img) => img.currentSrc || img.src || null);
    } catch {}
    throw new MeasurementError(`hero image failed to load${failedSrc ? `: ${failedSrc}` : ''}`);
  }

  const firstPaintedUrl = await hero.evaluate((img) => img.currentSrc || img.src || null);
  if (!firstPaintedUrl) {
    throw new MeasurementError('missing required measurement: first-painted hero currentSrc');
  }

  let idleSettled = false;
  let idleError = null;
  const idlePromise = page.waitForLoadState('networkidle', { timeout: 60_000 }).then(
    () => {
      idleSettled = true;
      responseWindowOpen = false;
    },
    (error) => {
      idleSettled = true;
      idleError = error;
      responseWindowOpen = false;
    }
  );
  while (!idleSettled) {
    const current = await readHeroCurrentSrc(page);
    if (current !== firstPaintedUrl) {
      throw new MeasurementError('rotation before first network idle');
    }
    await Promise.race([idlePromise, sleep(250)]);
  }
  await idlePromise;
  if (idleError) {
    throw new MeasurementError(`networkidle not reached within 60 s: ${errorMessage(idleError)}`);
  }

  const pageFacts = await page.evaluate(
    ({ heroSelector, controlSelector }) => {
      const img = document.querySelector(heroSelector);
      let slot = img ? img.parentElement : null;
      while (slot && getComputedStyle(slot).overflow === 'visible') slot = slot.parentElement;
      const rect = img ? img.getBoundingClientRect() : null;
      const navigation = performance.getEntriesByType('navigation')[0];
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio,
        userAgent: navigator.userAgent,
        lcp: window.__probeLcp ?? null,
        ttfb: navigation ? navigation.responseStart : null,
        slot: slot ? { width: slot.clientWidth, height: slot.clientHeight } : null,
        imageBox: rect ? { width: rect.width, height: rect.height } : null,
        controls: document.querySelectorAll(controlSelector).length,
      };
    },
    { heroSelector: HERO_SELECTOR, controlSelector: FRAME_CONTROL_SELECTOR }
  );

  const { expected } = profile;
  if (
    pageFacts.innerWidth !== expected.width ||
    pageFacts.innerHeight !== expected.height ||
    pageFacts.devicePixelRatio !== expected.dpr
  ) {
    throw new MeasurementError(
      `viewport guard failed for ${profile.label}: innerWidth ${pageFacts.innerWidth}, innerHeight ${pageFacts.innerHeight}, devicePixelRatio ${pageFacts.devicePixelRatio}; expected ${expected.width}×${expected.height} at DPR ${expected.dpr}`
    );
  }
  if (!pageFacts.slot) {
    throw new MeasurementError('missing required measurement: hero clip ancestor');
  }
  if (!pageFacts.imageBox) {
    throw new MeasurementError('missing required measurement: hero image box');
  }
  if (typeof pageFacts.ttfb !== 'number' || !Number.isFinite(pageFacts.ttfb)) {
    throw new MeasurementError(
      `missing required measurement: navigation responseStart on ${profile.label}`
    );
  }

  const settled = await Promise.all(responseEntries.map((entry) => entry.promise));
  const responses = [];
  for (let i = 0; i < settled.length; i += 1) {
    const outcome = settled[i];
    if (!outcome.ok) {
      throw new MeasurementError(
        `response measurement failed for ${responseEntries[i].url}: ${errorMessage(outcome.error)}`
      );
    }
    responses.push(outcome.value);
  }

  const firstPaintedResponse = responses.find((response) => response.url === firstPaintedUrl);
  if (!firstPaintedResponse) {
    throw new MeasurementError(
      `missing required measurement: first-painted frame browser response (${firstPaintedUrl})`
    );
  }

  let entryScripts = [];
  let entryStylesheets = [];
  if (profile.key === 'desktop') {
    entryScripts = responses.filter((response) => response.resourceType === 'script');
    entryStylesheets = responses.filter((response) => response.resourceType === 'stylesheet');
    if (entryScripts.length === 0) {
      throw new MeasurementError('missing required measurement: entry script response');
    }
    if (entryStylesheets.length === 0) {
      throw new MeasurementError('missing required measurement: entry stylesheet response');
    }
  }

  let browserAcceptEncoding = null;
  if (profile.key === 'desktop') {
    const documentResponse =
      responses.find(
        (response) => response.resourceType === 'document' && response.url === `${base}/`
      ) ?? responses.find((response) => response.resourceType === 'document');
    browserAcceptEncoding =
      documentResponse?.acceptEncoding ??
      responses.find((response) => response.acceptEncoding)?.acceptEncoding ??
      null;
  }

  const imageResponses = responses.filter((response) => response.resourceType === 'image');
  const totalFirstLoadImageBytes = imageResponses.reduce(
    (sum, response) => sum + response.wireBytes,
    0
  );

  const reel = await observeReelFrames(page, firstPaintedUrl, pageFacts.controls);
  const frames = [];
  for (const url of reel.frames) {
    frames.push(
      await measureFrame(page, context, url, url === firstPaintedUrl, firstPaintedResponse)
    );
  }

  return {
    firstPaintedUrl,
    lcp: pageFacts.lcp,
    slot: pageFacts.slot,
    imageBox: pageFacts.imageBox,
    controls: pageFacts.controls,
    reelMode: reel.mode,
    frames,
    totalFirstLoadImageBytes,
    imageCount: imageResponses.length,
    entryScripts,
    entryStylesheets,
    browserAcceptEncoding,
    viewport: {
      width: pageFacts.innerWidth,
      height: pageFacts.innerHeight,
      dpr: pageFacts.devicePixelRatio,
      mobile: profile.mobile,
      userAgent: pageFacts.userAgent,
    },
    ttfb: pageFacts.ttfb,
  };
}

async function measureProfile(browser, profile, base, measuredAt) {
  const context = await browser.newContext(profile.contextOptions);
  let firstLoad;
  try {
    firstLoad = await measureFirstLoad(context, profile, base);
  } finally {
    await context.close();
  }
  const ttfbValues = [firstLoad.ttfb];
  for (let loadNumber = 2; loadNumber <= 5; loadNumber += 1) {
    ttfbValues.push(await measureColdTtfb(browser, profile, base, loadNumber));
  }
  return {
    measuredAt,
    ...firstLoad,
    ttfb: summarizeTtfb(ttfbValues),
  };
}

function renderTable(headers, rows) {
  const lines = [];
  lines.push(`| ${headers.join(' | ')} |`);
  lines.push(`| ${headers.map(() => '---').join(' | ')} |`);
  for (const row of rows) {
    lines.push(`| ${row.map(escapeTableCell).join(' | ')} |`);
  }
  return lines;
}

function compareStrings(left, right) {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function renderEntryTable(entries) {
  const sorted = [...entries].sort(
    (left, right) => right.wireBytes - left.wireBytes || compareStrings(left.url, right.url)
  );
  return renderTable(
    ['url', 'content-encoding', 'wire bytes', 'decoded bytes'],
    sorted.map((entry) => [
      entry.url,
      entry.headers.contentEncoding ?? '-',
      entry.wireBytes,
      entry.decodedBytes === null ? 'n/a' : entry.decodedBytes,
    ])
  );
}

function sumWire(entries) {
  return entries.reduce((sum, entry) => sum + entry.wireBytes, 0);
}

function sumDecoded(entries) {
  if (entries.some((entry) => entry.decodedBytes === null)) return 'n/a';
  return entries.reduce((sum, entry) => sum + entry.decodedBytes, 0);
}

function renderProfile(profile, result) {
  const lines = [];
  lines.push(`## ${profile.heading}`);
  lines.push(
    `Measured ${result.measuredAt} · viewport ${result.viewport.width}×${result.viewport.height} · DPR ${formatNumber(result.viewport.dpr)} · mobile ${result.viewport.mobile} · UA ${result.viewport.userAgent}`
  );
  if (profile.key === 'desktop') {
    lines.push(`Browser Accept-Encoding: ${result.browserAcceptEncoding ?? 'unknown'}`);
  }
  lines.push('');
  lines.push('### Hero');
  lines.push(
    `Slot: ${result.slot.width}×${result.slot.height} CSS px · image box: ${formatNumber(result.imageBox.width)}×${formatNumber(result.imageBox.height)} CSS px · LCP element: ${describeLcpElement(result.lcp, result.firstPaintedUrl)}`
  );
  lines.push(
    result.reelMode === 'rotating'
      ? `Reel mode: rotating (${result.frames.length} frames)`
      : 'Reel mode: static (1 frame)'
  );
  lines.push('');
  lines.push(
    ...renderTable(
      [
        'frame',
        'url',
        'format (header)',
        'format (bytes)',
        'natural px',
        'bytes',
        'source',
        'etag',
        'last-modified',
      ],
      result.frames.map((frame, index) => [
        frame.firstPainted ? `${index + 1} (first-painted)` : String(index + 1),
        frame.url,
        frame.formatHeader,
        frame.formatBytes,
        frame.naturalPx,
        frame.bytesCell,
        frame.sourceCell,
        frame.etag,
        frame.lastModified,
      ])
    )
  );
  lines.push(
    `Total first-load image bytes: ${result.totalFirstLoadImageBytes} bytes across ${result.imageCount} images`
  );
  if (profile.key === 'desktop') {
    lines.push('');
    lines.push('### Entry JS');
    lines.push('');
    lines.push(...renderEntryTable(result.entryScripts));
    lines.push(
      `JS total: ${sumWire(result.entryScripts)} wire / ${sumDecoded(result.entryScripts)} decoded bytes`
    );
    lines.push('');
    lines.push('### Entry CSS');
    lines.push('');
    lines.push(...renderEntryTable(result.entryStylesheets));
    lines.push(
      `CSS total: ${sumWire(result.entryStylesheets)} wire / ${sumDecoded(result.entryStylesheets)} decoded bytes`
    );
    lines.push(
      `Wire bytes are Chromium's encoded length for each response, response headers included on HTTP/2; the edge re-encodes every request, so they vary slightly between runs and typically sit a few hundred bytes above a body-only curl count.`
    );
  }
  lines.push('');
  lines.push('### Server response time (context for #416)');
  lines.push(
    `TTFB median of 5 cold loads: ${result.ttfb.median} ms (min ${result.ttfb.min}, max ${result.ttfb.max})`
  );
  return lines;
}

function renderPayloadReport(results) {
  const lines = [];
  for (const { profile, result } of results) {
    lines.push(...renderProfile(profile, result));
    lines.push('');
  }
  lines.push(IOS_NOTE);
  return lines.join('\n');
}

async function runPayload(options) {
  const measuredAt = options.now ?? new Date().toISOString();
  const browser = await launchBrowser();
  try {
    const results = [];
    for (const profile of PROFILES) {
      const result = await measureProfile(browser, profile, options.base, measuredAt);
      results.push({ profile, result });
    }
    return renderPayloadReport(results);
  } finally {
    await browser.close();
  }
}

function parsePayloadArgs(argv) {
  let baseValue = null;
  let now = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--base' || arg === '--now') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) {
        throw new UsageError(`${arg} requires a value`);
      }
      if (arg === '--base') baseValue = value;
      else now = value;
      i += 1;
    } else {
      throw new UsageError(`unknown argument for payload: ${arg}`);
    }
  }
  if (!baseValue) throw new UsageError('--base is required');
  let parsed;
  try {
    parsed = new URL(baseValue);
  } catch {
    throw new UsageError('--base must be an https origin');
  }
  if (parsed.protocol !== 'https:') {
    throw new UsageError('--base must be an https origin');
  }
  const path = parsed.pathname === '/' ? '' : parsed.pathname;
  if (parsed.username || parsed.password || path || parsed.search || parsed.hash) {
    throw new UsageError('--base must be an https origin with no path, query or fragment');
  }
  if (now !== null && Number.isNaN(Date.parse(now))) {
    throw new UsageError('--now must be an ISO-8601 timestamp');
  }
  return { base: parsed.origin, now };
}

async function main(argv) {
  const [command, ...rest] = argv;
  if (command === 'payload') {
    const options = parsePayloadArgs(rest);
    const report = await runPayload(options);
    process.stdout.write(`${report}\n`);
    return 0;
  }
  throw new UsageError(command ? `unknown subcommand: ${command}` : 'missing subcommand');
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  if (error instanceof UsageError) {
    console.error(error.message);
    console.error(USAGE);
    process.exitCode = 2;
  } else {
    console.error(errorMessage(error));
    process.exitCode = 1;
  }
}
