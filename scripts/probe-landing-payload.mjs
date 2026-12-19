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
//   node scripts/probe-landing-payload.mjs payload --base <https-origin> [--now <ISO-8601 UTC>]
//   node scripts/probe-landing-payload.mjs posthog --host <hostname> [--host <hostname>...] --now <ISO-8601 UTC> --window-days <7|28>
//   node scripts/probe-landing-payload.mjs self-test
// Exit codes: 0 success | 1 measurement or query failure | 2 usage error.

import net from 'node:net';
import { chromium, devices } from '@playwright/test';

// Node's default 250 ms connect-attempt timeout is shorter than some networks' connect latency,
// so fetch fails with `fetch failed` and cause ETIMEDOUT; 5 s keeps happy-eyeballs for unreachable families while letting slow links connect.
net.setDefaultAutoSelectFamilyAttemptTimeout(5000);

const HERO_SELECTOR = '[data-home-composition="darkroom-atelier"] section img';
const FRAME_CONTROL_SELECTOR = 'button[aria-label^="Show studio frame"]';
const IOS_NOTE = 'Real iOS Safari was not measured (Chromium emulation only).';
const POSTHOG_DEFAULT_API_HOST = 'https://us.i.posthog.com';
const WIRE_BYTES_NOTE =
  "Wire bytes (entry JS, CSS and the first-load image totals) are Chromium's encoded length for each response, not a body-only size; they vary slightly between runs and typically sit a few hundred bytes above a body-only curl count.";
const USAGE = [
  'Usage:',
  '  node scripts/probe-landing-payload.mjs payload --base <https-origin> [--now <ISO-8601 UTC>]',
  '  node scripts/probe-landing-payload.mjs posthog --host <hostname> [--host <hostname>...] --now <ISO-8601 UTC> --window-days <7|28>',
  '  node scripts/probe-landing-payload.mjs self-test',
].join('\n');

const ISO_UTC_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const POSTHOG_COLUMNS = ['host', 'device_type', 'lcp_p75', 'n'];

const MIME_BY_FORMAT = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
};

class UsageError extends Error {}

class MeasurementError extends Error {}

class ConfigurationError extends Error {}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isValidHostname(value) {
  if (value.length === 0 || value.length > 253) return false;
  const labels = value.split('.');
  if (labels.length < 2) return false;
  return labels.every((label) => HOST_LABEL.test(label));
}

function isValidUtcTimestamp(value) {
  if (!ISO_UTC_TIMESTAMP.test(value)) return false;
  if (Number.isNaN(Date.parse(value))) return false;
  const [datePart, timePart] = value.slice(0, -1).split('T');
  const [year, month, day] = datePart.split('-').map(Number);
  const [timeWithoutFraction] = timePart.split('.');
  const [hour, minute, second] = timeWithoutFraction.split(':').map(Number);
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day &&
    check.getUTCHours() === hour &&
    check.getUTCMinutes() === minute &&
    check.getUTCSeconds() === second
  );
}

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
  return page.evaluate(
    (selector) => document.querySelector(selector)?.currentSrc ?? null,
    HERO_SELECTOR
  );
}

async function pollFrameControlCount(page) {
  const deadline = Date.now() + 5_000;
  for (;;) {
    const count = await page.evaluate(
      (selector) => document.querySelectorAll(selector).length,
      FRAME_CONTROL_SELECTOR
    );
    if (count > 0) return count;
    if (Date.now() >= deadline) return 0;
    await sleep(250);
  }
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
  const requestOptions = { headers: { 'accept-encoding': 'identity' } };
  let response;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    response = await context.request.get(url, requestOptions);
    if (response.status() !== 429 || attempt === 1) break;
    await sleep(30_000);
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
      failedSrc = await readHeroCurrentSrc(page);
    } catch {}
    throw new MeasurementError(`hero image failed to load${failedSrc ? `: ${failedSrc}` : ''}`);
  }

  const firstPaintedUrl = await readHeroCurrentSrc(page);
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
    if (current !== null && current !== firstPaintedUrl) {
      throw new MeasurementError('rotation before first network idle');
    }
    await Promise.race([idlePromise, sleep(250)]);
  }
  await idlePromise;
  if (idleError) {
    throw new MeasurementError(`networkidle not reached within 60 s: ${errorMessage(idleError)}`);
  }

  const pageFacts = await page.evaluate((heroSelector) => {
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
    };
  }, HERO_SELECTOR);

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
    for (const response of [...entryScripts, ...entryStylesheets]) {
      if (response.decodedBytes === null) {
        throw new MeasurementError(
          `missing required measurement: decoded bytes for ${response.url}`
        );
      }
    }
  }

  let browserAcceptEncoding = null;
  if (profile.key === 'desktop') {
    browserAcceptEncoding = firstPaintedResponse.acceptEncoding;
    if (!browserAcceptEncoding) {
      throw new MeasurementError('missing required measurement: browser accept-encoding');
    }
  }

  const imageResponses = responses.filter((response) => response.resourceType === 'image');
  const totalFirstLoadImageBytes = imageResponses.reduce(
    (sum, response) => sum + response.wireBytes,
    0
  );

  const controlCount = await pollFrameControlCount(page);
  const reel = await observeReelFrames(page, firstPaintedUrl, controlCount);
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
    controls: controlCount,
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
    lines.push(`Browser Accept-Encoding: ${result.browserAcceptEncoding}`);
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
  lines.push('');
  lines.push(
    `Total first-load image bytes: ${result.totalFirstLoadImageBytes} bytes across ${result.imageCount} images`
  );
  if (profile.key === 'desktop') {
    lines.push('');
    lines.push('### Entry JS');
    lines.push('');
    lines.push(...renderEntryTable(result.entryScripts));
    lines.push('');
    lines.push(
      `JS total: ${sumWire(result.entryScripts)} wire / ${sumDecoded(result.entryScripts)} decoded bytes`
    );
    lines.push('');
    lines.push('### Entry CSS');
    lines.push('');
    lines.push(...renderEntryTable(result.entryStylesheets));
    lines.push('');
    lines.push(
      `CSS total: ${sumWire(result.entryStylesheets)} wire / ${sumDecoded(result.entryStylesheets)} decoded bytes`
    );
    lines.push('');
    lines.push(WIRE_BYTES_NOTE);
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
  if (now !== null && !isValidUtcTimestamp(now)) {
    throw new UsageError('--now must be an ISO-8601 UTC timestamp');
  }
  return { base: parsed.origin, now };
}

function computeWindow(now, windowDays) {
  const [year, month, day] = now.slice(0, 10).split('-').map(Number);
  const untilDate = new Date(Date.UTC(year, month - 1, day));
  const sinceDate = new Date(untilDate.getTime() - windowDays * 86_400_000);
  const formatDay = (date) => `${date.toISOString().slice(0, 10)} 00:00:00`;
  return { since: formatDay(sinceDate), until: formatDay(untilDate) };
}

function escapeHogqlString(value) {
  return value.replaceAll("'", "''");
}

function buildLcpHogql(range, hosts) {
  const hostList = hosts.map((host) => `'${escapeHogqlString(host)}'`).join(', ');
  return [
    'select properties.$host as host, properties.$device_type as device_type,',
    '  quantile(0.75)(properties.$web_vitals_LCP_value) as lcp_p75,',
    '  count(properties.$web_vitals_LCP_value) as n',
    'from events',
    "where event = '$web_vitals'",
    `  and timestamp >= toDateTime('${range.since}', 'UTC')`,
    `  and timestamp < toDateTime('${range.until}', 'UTC')`,
    `  and properties.$host in (${hostList})`,
    "  and properties.$pathname = '/'",
    'group by host, device_type',
    'order by lcp_p75 desc',
  ].join('\n');
}

function parsePostHogResponse(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
  if (body.error !== undefined && body.error !== null) return null;
  const { columns, results } = body;
  if (!Array.isArray(columns) || columns.length !== POSTHOG_COLUMNS.length) return null;
  for (let i = 0; i < POSTHOG_COLUMNS.length; i += 1) {
    if (columns[i] !== POSTHOG_COLUMNS[i]) return null;
  }
  if (!Array.isArray(results)) return null;
  const rows = [];
  for (const entry of results) {
    if (!Array.isArray(entry) || entry.length !== 4) return null;
    const [host, deviceType, lcpP75, n] = entry;
    if (lcpP75 !== null && !(typeof lcpP75 === 'number' && Number.isFinite(lcpP75))) {
      return null;
    }
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) return null;
    if (lcpP75 === null && n !== 0) return null;
    rows.push({ host, deviceType, lcpP75, n });
  }
  return rows;
}

function redactionSecrets(apiKey, projectId) {
  return {
    key: typeof apiKey === 'string' && apiKey.length > 0 ? apiKey : null,
    projectId: typeof projectId === 'string' && projectId.length > 0 ? projectId : null,
  };
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function redactText(text, secrets) {
  let result = String(text);
  if (secrets.key !== null) {
    result = result.replaceAll(secrets.key, '<redacted>');
  }
  if (secrets.projectId !== null) {
    const wholeToken = new RegExp(`(?<!\\d)${escapeRegExp(secrets.projectId)}(?!\\d)`, 'g');
    result = result.replace(wholeToken, '<redacted>');
  }
  return result;
}

function writeRedacted(stream, text, secrets) {
  const redacted = text
    .split('\n')
    .map((line) => redactText(line, secrets))
    .join('\n');
  stream.write(redacted.endsWith('\n') ? redacted : `${redacted}\n`);
}

function isHttpsUrl(value) {
  if (!/^https:\/\//i.test(value)) return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function posthogEnv(env) {
  const apiKey =
    typeof env.POSTHOG_PERSONAL_API_KEY === 'string' ? env.POSTHOG_PERSONAL_API_KEY.trim() : '';
  const projectId = typeof env.POSTHOG_PROJECT_ID === 'string' ? env.POSTHOG_PROJECT_ID.trim() : '';
  const configuredHost =
    typeof env.POSTHOG_API_HOST === 'string' ? env.POSTHOG_API_HOST.trim() : '';
  const apiHost = configuredHost.length > 0 ? configuredHost : POSTHOG_DEFAULT_API_HOST;
  const apiHostValid = isHttpsUrl(apiHost);
  const missing = [];
  if (apiKey.length === 0) missing.push('POSTHOG_PERSONAL_API_KEY');
  if (projectId.length === 0) missing.push('POSTHOG_PROJECT_ID');
  return { apiKey, projectId, apiHost, apiHostValid, missing };
}

function describePostHogHttpFailure(status, body) {
  let line = `PostHog query failed: HTTP ${status}`;
  if (
    body !== null &&
    typeof body === 'object' &&
    typeof body.code === 'string' &&
    body.code.length > 0
  ) {
    const code = body.code.replaceAll('\n', ' ').replaceAll('\r', ' ');
    line += ` (code: ${code})`;
  }
  if (status === 401 || status === 403 || status === 404) {
    line += ' (check POSTHOG_API_HOST; PostHog private queries use https://us.posthog.com)';
  }
  return line;
}

function describePostHogNetworkError(error) {
  const message = errorMessage(error);
  const cause = error && typeof error === 'object' ? error.cause : undefined;
  const codes = [];
  if (cause !== null && typeof cause === 'object') {
    const members = Array.isArray(cause.errors) ? cause.errors : [];
    for (const member of members) {
      if (
        member !== null &&
        typeof member === 'object' &&
        typeof member.code === 'string' &&
        member.code.length > 0 &&
        !codes.includes(member.code)
      ) {
        codes.push(member.code);
      }
    }
    if (typeof cause.code === 'string' && cause.code.length > 0 && !codes.includes(cause.code)) {
      codes.push(cause.code);
    }
  }
  if (codes.length > 0) {
    return `${message} (${codes.join(', ')})`;
  }
  if (error && typeof error === 'object' && error.name === 'TimeoutError') {
    return `${message} (TimeoutError)`;
  }
  return message;
}

async function postHogQuery({ apiHost, projectId, apiKey, query, fetchImpl = fetch }) {
  const base = apiHost.replace(/\/+$/, '');
  let response;
  let bodyText;
  try {
    response = await fetchImpl(`${base}/api/projects/${encodeURIComponent(projectId)}/query/`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        query: { kind: 'HogQLQuery', query },
      }),
      signal: AbortSignal.timeout(60_000),
    });
    bodyText = await response.text();
  } catch (error) {
    return {
      ok: false,
      retryable: true,
      line: `PostHog query failed: ${describePostHogNetworkError(error)}`,
    };
  }
  let body = null;
  if (bodyText.length > 0) {
    try {
      body = JSON.parse(bodyText);
    } catch {
      body = null;
    }
  }
  if (!response.ok) {
    return { ok: false, retryable: false, line: describePostHogHttpFailure(response.status, body) };
  }
  const rows = parsePostHogResponse(body);
  if (rows === null) {
    return { ok: false, retryable: false, line: 'Unexpected PostHog response' };
  }
  return { ok: true, rows };
}

async function postHogQueryWithRetry({
  apiHost,
  projectId,
  apiKey,
  query,
  fetchImpl = fetch,
  retryDelayMs = 5_000,
  stderr = process.stderr,
  secrets = redactionSecrets(apiKey, projectId),
}) {
  const maxAttempts = 3;
  let outcome = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    outcome = await postHogQuery({ apiHost, projectId, apiKey, query, fetchImpl });
    if (outcome.ok || !outcome.retryable) {
      if (!outcome.ok) writeRedacted(stderr, outcome.line, secrets);
      return outcome;
    }
    if (attempt < maxAttempts) {
      writeRedacted(
        stderr,
        `${outcome.line}; retrying in 5 s (attempt ${attempt} of ${maxAttempts})`,
        secrets
      );
      await sleep(retryDelayMs);
    }
  }
  writeRedacted(stderr, outcome.line, secrets);
  return outcome;
}

function renderPostHogPreamble(hosts, windowDays, range) {
  return [
    '## Home-route LCP p75 (PostHog web-vitals)',
    `Hosts: ${hosts.join(', ')}`,
    `Window: ${range.since} to ${range.until} UTC (${windowDays} complete days)`,
  ];
}

function renderHogqlBlock(query) {
  return ['```sql', ...query.split('\n'), '```'];
}

function renderPostHogQueryPreview(hosts, windowDays, range, query) {
  return [...renderPostHogPreamble(hosts, windowDays, range), '', ...renderHogqlBlock(query)].join(
    '\n'
  );
}

function posthogTableRow(host, device, rows) {
  const row = rows.find((entry) => entry.host === host && entry.deviceType === device);
  if (!row) return [host, device, '-', '-', '0'];
  const ms = row.lcpP75 === null ? null : Math.round(row.lcpP75);
  const msCell = ms === null ? '-' : String(ms);
  const secondsCell = ms === null ? '-' : (ms / 1000).toFixed(2);
  const nCell = row.n < 100 ? `${row.n} ⚠ low sample` : String(row.n);
  return [host, device, msCell, secondsCell, nCell];
}

function excludedDeviceLabel(deviceType) {
  return typeof deviceType === 'string' && deviceType.length > 0 ? deviceType : 'unknown';
}

function renderPostHogReport({ hosts, windowDays, range, query, rows }) {
  const lines = renderPostHogPreamble(hosts, windowDays, range);
  lines.push('');
  lines.push(...renderHogqlBlock(query));
  lines.push('');
  const tableRows = [];
  for (const host of hosts) {
    for (const device of ['Desktop', 'Mobile']) {
      tableRows.push(posthogTableRow(host, device, rows));
    }
  }
  lines.push(...renderTable(['Host', 'Device', 'LCP p75 (ms)', 'LCP p75 (s)', 'n'], tableRows));
  const excludedLines = [];
  for (const host of hosts) {
    const excluded = rows.filter(
      (row) =>
        row.host === host &&
        row.deviceType !== 'Desktop' &&
        row.deviceType !== 'Mobile' &&
        row.n > 0
    );
    if (excluded.length > 0) {
      excludedLines.push(
        `Excluded device types (${host}): ${excluded.map((row) => `${excludedDeviceLabel(row.deviceType)}: n = ${row.n}`).join('; ')}`
      );
    }
  }
  if (excludedLines.length > 0) {
    lines.push('');
    lines.push(...excludedLines);
  }
  return lines.join('\n');
}

async function runPosthog(options) {
  const range = computeWindow(options.now, options.windowDays);
  const query = buildLcpHogql(range, options.hosts);
  const env = posthogEnv(process.env);
  const secrets = redactionSecrets(env.apiKey, env.projectId);
  if (!env.apiHostValid) {
    throw new ConfigurationError('POSTHOG_API_HOST must be an https URL');
  }
  if (env.missing.length > 0) {
    writeRedacted(
      process.stdout,
      renderPostHogQueryPreview(options.hosts, options.windowDays, range, query),
      secrets
    );
    throw new UsageError(`Missing environment variables: ${env.missing.join(', ')}`);
  }
  const outcome = await postHogQueryWithRetry({
    apiHost: env.apiHost,
    projectId: env.projectId,
    apiKey: env.apiKey,
    query,
    secrets,
  });
  if (!outcome.ok) return 1;
  const report = renderPostHogReport({
    hosts: options.hosts,
    windowDays: options.windowDays,
    range,
    query,
    rows: outcome.rows,
  });
  writeRedacted(process.stdout, report, secrets);
  return 0;
}

function parsePosthogArgs(argv) {
  const hosts = [];
  let now = null;
  let windowDays = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--host' || arg === '--now' || arg === '--window-days') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) {
        throw new UsageError(`${arg} requires a value`);
      }
      if (arg === '--host') {
        if (hosts.includes(value)) throw new UsageError(`--host repeated: ${value}`);
        if (!isValidHostname(value)) {
          throw new UsageError(
            `--host must be a lowercase hostname with at least one dot: ${value}`
          );
        }
        hosts.push(value);
      } else if (arg === '--now') now = value;
      else windowDays = value;
      i += 1;
    } else {
      throw new UsageError(`unknown argument for posthog: ${arg}`);
    }
  }
  if (hosts.length === 0) throw new UsageError('at least one --host is required');
  if (now === null) throw new UsageError('--now is required');
  if (!isValidUtcTimestamp(now)) {
    throw new UsageError('--now must be an ISO-8601 UTC timestamp');
  }
  if (windowDays === null) throw new UsageError('--window-days is required');
  if (windowDays !== '7' && windowDays !== '28') {
    throw new UsageError('--window-days must be 7 or 28');
  }
  return { hosts, now, windowDays: Number(windowDays) };
}

function selfTestAssert(condition, checkName, detail) {
  if (!condition) {
    throw new Error(`self-test failed: ${checkName}${detail ? `: ${detail}` : ''}`);
  }
}

async function runSelfTest() {
  const range = { since: '2026-12-12 00:00:00', until: '2026-12-19 00:00:00' };
  const hosts = ['a.example', 'b.example'];
  const query = buildLcpHogql(range, hosts);
  const checks = [
    {
      name: 'window computation',
      run: () => {
        const seven = computeWindow('2026-12-19T15:00:00Z', 7);
        selfTestAssert(
          seven.since === '2026-12-12 00:00:00' && seven.until === '2026-12-19 00:00:00',
          'window computation',
          `7 days gave ${seven.since} to ${seven.until}`
        );
        const twentyEight = computeWindow('2026-12-19T15:00:00Z', 28);
        selfTestAssert(
          twentyEight.since === '2026-11-21 00:00:00' &&
            twentyEight.until === '2026-12-19 00:00:00',
          'window computation',
          `28 days gave ${twentyEight.since} to ${twentyEight.until}`
        );
      },
    },
    {
      name: 'HogQL rendering',
      run: () => {
        selfTestAssert(
          query.includes("toDateTime('2026-12-12 00:00:00', 'UTC')"),
          'HogQL rendering',
          'missing since bound'
        );
        selfTestAssert(
          query.includes("< toDateTime('2026-12-19 00:00:00', 'UTC')"),
          'HogQL rendering',
          'missing until bound'
        );
        selfTestAssert(
          query.includes("properties.$host in ('a.example', 'b.example')"),
          'HogQL rendering',
          'missing host list'
        );
        selfTestAssert(
          query.includes("properties.$pathname = '/'"),
          'HogQL rendering',
          'missing pathname predicate'
        );
      },
    },
    {
      name: 'report rendering',
      run: () => {
        const report = renderPostHogReport({
          hosts: ['a.example', 'b.example'],
          windowDays: 7,
          range,
          query,
          rows: [
            { host: 'a.example', deviceType: 'Desktop', lcpP75: 900, n: 99 },
            { host: 'a.example', deviceType: 'Tablet', lcpP75: 1200, n: 3 },
            { host: 'b.example', deviceType: 'Desktop', lcpP75: 900, n: 100 },
            { host: 'b.example', deviceType: null, lcpP75: 800, n: 2 },
            { host: 'b.example', deviceType: '', lcpP75: 700, n: 1 },
          ],
        });
        const lines = report.split('\n');
        const low = lines.find((line) => line.startsWith('| a.example | Desktop |'));
        selfTestAssert(
          low?.includes(' ⚠ low sample') === true,
          'report rendering',
          'n = 99 lacks low-sample marker'
        );
        const enough = lines.find((line) => line.startsWith('| b.example | Desktop |'));
        selfTestAssert(
          enough !== undefined && !enough.includes('⚠'),
          'report rendering',
          'n = 100 carries low-sample marker'
        );
        selfTestAssert(
          lines.includes('| a.example | Mobile | - | - | 0 |'),
          'report rendering',
          'missing Mobile row is not - | - | 0'
        );
        selfTestAssert(
          lines.includes('Excluded device types (a.example): Tablet: n = 3'),
          'report rendering',
          'Tablet row missing from excluded line'
        );
        selfTestAssert(
          !lines.some((line) => line.startsWith('|') && line.includes('Tablet')),
          'report rendering',
          'Tablet rendered as a table row'
        );
        selfTestAssert(
          lines.includes('Excluded device types (b.example): unknown: n = 2; unknown: n = 1'),
          'report rendering',
          'null/empty device_type did not render as unknown'
        );
      },
    },
    {
      name: 'response validation',
      run: () => {
        const wellFormed = ['host', 'device_type', 'lcp_p75', 'n'];
        selfTestAssert(
          parsePostHogResponse({ columns: ['host'], results: [[1]] }) === null,
          'response validation',
          'wrong columns accepted'
        );
        selfTestAssert(
          parsePostHogResponse({
            columns: wellFormed,
            results: [['h', 'Desktop', 'x', 3]],
          }) === null,
          'response validation',
          'non-numeric lcp_p75 accepted'
        );
        selfTestAssert(
          parsePostHogResponse({
            columns: wellFormed,
            results: [['h', 'Desktop', null, 5]],
          }) === null,
          'response validation',
          'null lcp_p75 with n > 0 accepted'
        );
        selfTestAssert(
          parsePostHogResponse({
            columns: wellFormed,
            results: [['h', 'Desktop', 900, 5]],
            error: 'boom',
          }) === null,
          'response validation',
          'error body accepted'
        );
        const accepted = parsePostHogResponse({
          columns: wellFormed,
          results: [['h', 'Desktop', 900, 5]],
        });
        selfTestAssert(
          Array.isArray(accepted) && accepted.length === 1,
          'response validation',
          'well-formed body rejected'
        );
      },
    },
    {
      name: 'redaction',
      run: () => {
        const secrets = redactionSecrets('k123', '987');
        selfTestAssert(
          redactText('HTTP 401 k123 /projects/987', secrets) ===
            'HTTP 401 <redacted> /projects/<redacted>',
          'redaction',
          'secret values not redacted'
        );
        selfTestAssert(
          redactText('n = 1987', secrets) === 'n = 1987',
          'redaction',
          'project ID redacted inside a longer number'
        );
      },
    },
    {
      name: 'format sniff',
      run: () => {
        const samples = [
          [Buffer.from([0xff, 0xd8, 0xff]), 'jpeg'],
          [Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'png'],
          [Buffer.from('RIFF0000WEBP'), 'webp'],
          [Buffer.from('0000ftypavif'), 'avif'],
          [Buffer.from('GIF89a'), 'gif'],
        ];
        for (const [bytes, expected] of samples) {
          selfTestAssert(
            sniffImageFormat(bytes) === expected,
            'format sniff',
            `expected ${expected}, got ${sniffImageFormat(bytes)}`
          );
        }
        selfTestAssert(
          sniffImageFormat([0, 1, 2]) === 'unknown',
          'format sniff',
          'unknown magic number not unknown'
        );
      },
    },
    {
      name: 'PostHog request outcomes',
      run: async () => {
        const baseRequest = {
          apiHost: 'https://us.i.posthog.com',
          projectId: '98/7',
          apiKey: 'k123',
          query,
        };
        let seenRequest = null;
        const respondingFetch = (status, body) => async (url, init) => {
          seenRequest = { url, init };
          return {
            ok: status >= 200 && status < 300,
            status,
            text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
          };
        };

        // (a) Well-formed 2xx body returns success and renders the report.
        const success = await postHogQuery({
          ...baseRequest,
          fetchImpl: respondingFetch(200, {
            columns: POSTHOG_COLUMNS,
            results: [['a.example', 'Desktop', 900.4, 120]],
          }),
        });
        selfTestAssert(
          success.ok === true && success.rows.length === 1,
          'PostHog request outcomes',
          'well-formed 2xx body was rejected'
        );
        selfTestAssert(
          seenRequest?.url === 'https://us.i.posthog.com/api/projects/98%2F7/query/' &&
            seenRequest.init.method === 'POST' &&
            seenRequest.init.signal instanceof AbortSignal &&
            seenRequest.init.headers.authorization === 'Bearer k123' &&
            JSON.parse(seenRequest.init.body).query.kind === 'HogQLQuery',
          'PostHog request outcomes',
          'request URL, method, signal, headers or body wrong'
        );
        const successReport = renderPostHogReport({
          hosts: ['a.example'],
          windowDays: 7,
          range,
          query,
          rows: success.rows,
        });
        selfTestAssert(
          successReport.includes('| a.example | Desktop | 900 | 0.90 | 120 |'),
          'PostHog request outcomes',
          'well-formed 2xx response did not render the report'
        );

        // (b) HTTP 401 with a code prints the failure line and host hint only.
        const unauthorized = await postHogQuery({
          ...baseRequest,
          fetchImpl: respondingFetch(401, {
            code: 'authentication_failed',
            detail: 'body-detail-must-not-print',
            type: 'authentication_error',
          }),
        });
        const unauthorizedLine =
          'PostHog query failed: HTTP 401 (code: authentication_failed) (check POSTHOG_API_HOST; PostHog private queries use https://us.posthog.com)';
        selfTestAssert(
          unauthorized.ok === false && unauthorized.line === unauthorizedLine,
          'PostHog request outcomes',
          `401 failure line wrong: ${unauthorized.line}`
        );

        // (c) Malformed 2xx body prints Unexpected PostHog response.
        const malformed = await postHogQuery({
          ...baseRequest,
          fetchImpl: respondingFetch(200, {
            columns: ['host'],
            results: [['body-detail-must-not-print']],
          }),
        });
        selfTestAssert(
          malformed.ok === false && malformed.line === 'Unexpected PostHog response',
          'PostHog request outcomes',
          `malformed 2xx line wrong: ${malformed.line}`
        );

        // (d) Rejected fetch prints the error message.
        const rejected = await postHogQuery({
          ...baseRequest,
          fetchImpl: async () => {
            throw new Error('offline-now');
          },
        });
        selfTestAssert(
          rejected.ok === false && rejected.line === 'PostHog query failed: offline-now',
          'PostHog request outcomes',
          `rejected fetch line wrong: ${rejected.line}`
        );

        // Each failure prints once through the redacting writer, code only.
        let printed = '';
        const capture = {
          write: (chunk) => {
            printed += chunk;
          },
        };
        const outcomeSecrets = redactionSecrets('k123', '987');
        for (const outcome of [unauthorized, malformed, rejected]) {
          writeRedacted(capture, outcome.line, outcomeSecrets);
        }
        selfTestAssert(
          printed ===
            `${unauthorizedLine}\nUnexpected PostHog response\nPostHog query failed: offline-now\n`,
          'PostHog request outcomes',
          `failure output duplicated or leaked body text: ${JSON.stringify(printed)}`
        );
      },
    },
    {
      name: 'network retry',
      run: async () => {
        selfTestAssert(
          net.getDefaultAutoSelectFamilyAttemptTimeout() === 5000,
          'network retry',
          'default autoSelectFamily attempt timeout is not 5000 ms'
        );
        const baseRequest = {
          apiHost: 'https://us.i.posthog.com',
          projectId: '98/7',
          apiKey: 'k123',
          query,
          secrets: redactionSecrets('k123', '987'),
        };
        const makeCapture = () => {
          const state = { text: '' };
          return {
            state,
            stream: {
              write: (chunk) => {
                state.text += chunk;
              },
            },
          };
        };

        // (a) One network rejection then a well-formed 2xx response succeeds.
        let retryOnceCalls = 0;
        const retryOnceCapture = makeCapture();
        const retryOnce = await postHogQueryWithRetry({
          ...baseRequest,
          retryDelayMs: 0,
          stderr: retryOnceCapture.stream,
          fetchImpl: async () => {
            retryOnceCalls += 1;
            if (retryOnceCalls === 1) {
              throw new TypeError('fetch failed', {
                cause: { code: 'UND_ERR_CONNECT_TIMEOUT' },
              });
            }
            return {
              ok: true,
              status: 200,
              text: async () =>
                JSON.stringify({
                  columns: POSTHOG_COLUMNS,
                  results: [['a.example', 'Desktop', 900, 120]],
                }),
            };
          },
        });
        selfTestAssert(
          retryOnce.ok === true && retryOnceCalls === 2,
          'network retry',
          'one network rejection did not retry into success'
        );
        const retryOnceReport = renderPostHogReport({
          hosts: ['a.example'],
          windowDays: 7,
          range,
          query,
          rows: retryOnce.rows,
        });
        selfTestAssert(
          retryOnceReport.includes('| a.example | Desktop | 900 | 0.90 | 120 |'),
          'network retry',
          'retried success did not render the report'
        );
        selfTestAssert(
          retryOnceCapture.state.text ===
            'PostHog query failed: fetch failed (UND_ERR_CONNECT_TIMEOUT); retrying in 5 s (attempt 1 of 3)\n',
          'network retry',
          `retry-once stderr wrong: ${JSON.stringify(retryOnceCapture.state.text)}`
        );

        // (b) Three network rejections give two retry lines and one final line.
        let retryAllCalls = 0;
        const retryAllCapture = makeCapture();
        const retryAll = await postHogQueryWithRetry({
          ...baseRequest,
          retryDelayMs: 0,
          stderr: retryAllCapture.stream,
          fetchImpl: async () => {
            retryAllCalls += 1;
            throw new TypeError('fetch failed', { cause: { code: 'UND_ERR_SOCKET' } });
          },
        });
        selfTestAssert(
          retryAll.ok === false && retryAllCalls === 3,
          'network retry',
          'three network rejections did not fail after 3 attempts'
        );
        const retryAllLines = retryAllCapture.state.text.split('\n').filter((line) => line !== '');
        const retryLines = retryAllLines.filter((line) => line.includes('; retrying in 5 s'));
        const finalLines = retryAllLines.filter((line) => !line.includes('; retrying in 5 s'));
        selfTestAssert(
          retryAllLines.length === 3 &&
            retryLines.length === 2 &&
            finalLines.length === 1 &&
            retryLines[0] ===
              'PostHog query failed: fetch failed (UND_ERR_SOCKET); retrying in 5 s (attempt 1 of 3)' &&
            retryLines[1] ===
              'PostHog query failed: fetch failed (UND_ERR_SOCKET); retrying in 5 s (attempt 2 of 3)' &&
            finalLines[0] === 'PostHog query failed: fetch failed (UND_ERR_SOCKET)',
          'network retry',
          `retry-all stderr wrong: ${JSON.stringify(retryAllCapture.state.text)}`
        );

        // (c) An AggregateError cause names each unique inner code, then retries into success.
        let aggregateCalls = 0;
        const aggregateCapture = makeCapture();
        const aggregate = await postHogQueryWithRetry({
          ...baseRequest,
          retryDelayMs: 0,
          stderr: aggregateCapture.stream,
          fetchImpl: async () => {
            aggregateCalls += 1;
            if (aggregateCalls === 1) {
              throw new TypeError('fetch failed', {
                cause: new AggregateError(
                  [
                    Object.assign(new Error('inner-detail-must-not-print'), {
                      code: 'ETIMEDOUT',
                    }),
                    Object.assign(new Error('inner-detail-must-not-print'), {
                      code: 'ETIMEDOUT',
                    }),
                    Object.assign(new Error('inner-detail-must-not-print'), {
                      code: 'ECONNREFUSED',
                    }),
                  ],
                  'aggregate-detail-must-not-print'
                ),
              });
            }
            return {
              ok: true,
              status: 200,
              text: async () =>
                JSON.stringify({
                  columns: POSTHOG_COLUMNS,
                  results: [['a.example', 'Desktop', 900, 120]],
                }),
            };
          },
        });
        selfTestAssert(
          aggregate.ok === true && aggregateCalls === 2,
          'network retry',
          'aggregate cause rejection did not retry into success'
        );
        const aggregateLines = aggregateCapture.state.text
          .split('\n')
          .filter((line) => line !== '');
        selfTestAssert(
          aggregateLines.length === 1 &&
            aggregateLines[0] ===
              'PostHog query failed: fetch failed (ETIMEDOUT, ECONNREFUSED); retrying in 5 s (attempt 1 of 3)',
          'network retry',
          `aggregate retry stderr wrong: ${JSON.stringify(aggregateCapture.state.text)}`
        );

        // (d) An HTTP status is never retried.
        let httpCalls = 0;
        const httpCapture = makeCapture();
        const httpFailure = await postHogQueryWithRetry({
          ...baseRequest,
          retryDelayMs: 0,
          stderr: httpCapture.stream,
          fetchImpl: async () => {
            httpCalls += 1;
            return { ok: false, status: 500, text: async () => '' };
          },
        });
        selfTestAssert(
          httpFailure.ok === false && httpCalls === 1,
          'network retry',
          'HTTP 500 was retried'
        );
        selfTestAssert(
          httpCapture.state.text === 'PostHog query failed: HTTP 500\n' &&
            httpFailure.line === 'PostHog query failed: HTTP 500',
          'network retry',
          `HTTP 500 output wrong: ${JSON.stringify(httpCapture.state.text)}`
        );
      },
    },
  ];
  for (const check of checks) await check.run();
  return `self-test ok (${checks.length} checks)`;
}

async function main(argv) {
  const [command, ...rest] = argv;
  if (command === 'payload') {
    const options = parsePayloadArgs(rest);
    const report = await runPayload(options);
    process.stdout.write(`${report}\n`);
    return 0;
  }
  if (command === 'posthog') {
    const options = parsePosthogArgs(rest);
    return await runPosthog(options);
  }
  if (command === 'self-test') {
    if (rest.length > 0) throw new UsageError(`unknown argument for self-test: ${rest[0]}`);
    process.stdout.write(`${await runSelfTest()}\n`);
    return 0;
  }
  throw new UsageError(command ? `unknown subcommand: ${command}` : 'missing subcommand');
}

const cliCommand = process.argv[2];
const cliPosthogEnv = cliCommand === 'posthog' ? posthogEnv(process.env) : null;
const cliSecrets = cliPosthogEnv
  ? redactionSecrets(cliPosthogEnv.apiKey, cliPosthogEnv.projectId)
  : redactionSecrets('', '');
try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  if (error instanceof ConfigurationError) {
    writeRedacted(process.stderr, error.message, cliSecrets);
    process.exitCode = 2;
  } else if (error instanceof UsageError) {
    writeRedacted(process.stderr, error.message, cliSecrets);
    writeRedacted(process.stderr, USAGE, cliSecrets);
    process.exitCode = 2;
  } else {
    writeRedacted(process.stderr, errorMessage(error), cliSecrets);
    process.exitCode = 1;
  }
}
