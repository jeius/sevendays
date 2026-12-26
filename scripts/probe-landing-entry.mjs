// #415 task 1: the cold homepage entry-byte baseline probe.
//
// Measures the built landing Worker over three fresh Chromium contexts against
// an isolated loopback fixture API. JS and CSS bytes are decoded response body
// lengths for same-origin transfers observed from before navigation to `/`
// through network idle (60 s max), deduplicated per transfer (requestId), with
// preloads classified by response MIME and request evidence. The report keeps
// each accounted request's metadata, fixture markers, revision/build profile
// and failures; no bodies or secrets are recorded.
//
// Local-only owner tooling: never part of pnpm check or CI (ADR-0022).
//
// Usage:
//   node scripts/probe-landing-entry.mjs \
//     --checkout <repo-root> --port 4415 --out .scratch/415/before.json
//
// The built Worker is staged outside the checkout (without Wrangler's config
// redirect, service binding, or .dev.vars) and served by the landing
// workspace's Wrangler on 127.0.0.1:<port>. The fixture stub listens on
// 127.0.0.1:<port + 10000>, answers only the expected home reads and
// deterministic images, rejects unexpected traffic and counts writes.

import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import {
  access,
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { loadingResponses } from './probe-landing-loading.mjs';

const FIXTURE_MARKER = 'sevendays-415-home-long';
const VIEWPORT = { width: 1440, height: 900 };
const NETWORK_IDLE_TIMEOUT_MS = 60_000;
const WORKER_START_TIMEOUT_MS = 120_000;
const WORKER_PORT_OFFSET = 10_000;
const POST_NAVIGATION_TIMEOUT_MS = 5_000;
const SAMPLE_COUNT = 3;

const HERO_SELECTOR = '[data-home-composition="darkroom-atelier"] section img';
const HOME_COMPOSITION_MARKER = 'data-home-composition="darkroom-atelier"';
const EXPECTED_API_PATHS = [
  '/api/v1/branches',
  '/api/v1/gallery',
  '/api/v1/home-reel',
  '/api/v1/service-packages',
  '/api/v1/site-settings',
  '/api/v1/studio-services',
  '/api/v1/testimonials',
];
const SSR_MARKERS = {
  composition: HOME_COMPOSITION_MARKER,
  homeTitle: 'Portraits in natural light.',
  homeDescription: 'From graduation photos to family portraits, plan a session at our studio.',
  galleryFirst: 'Graduation 1',
  galleryLast: 'Graduation 6',
  reelFirst: 'Portrait one',
  reelSecond: 'Portrait two',
  reelLead: `frame1.png`,
  reelControls: 'Show studio frame 2',
};

// Match EMPTY_SITE_SETTINGS (packages/types/src/site-settings.ts) and
// probe-home-reel.mjs: the fixture uses the same empty settings shape.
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

// 1x1 transparent PNG: deterministic decoded hero/branch/gallery image.
const DETERMINISTIC_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

const JS_MIME_TYPES = new Set([
  'text/javascript',
  'application/javascript',
  'application/x-javascript',
  'text/ecmascript',
  'application/ecmascript',
  'application/node',
]);
const CSS_MIME_TYPES = new Set(['text/css']);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const TELEMETRY_ENV_KEYS = [
  'VITE_SENTRY_DSN',
  'VITE_SENTRY_RELEASE',
  'VITE_SENTRY_ENVIRONMENT',
  'VITE_POSTHOG_KEY',
  'VITE_POSTHOG_HOST',
];
const ENV_FILES_REFUSED = [
  '.env',
  '.env.local',
  '.env.production',
  '.env.production.local',
  '.env.development',
];
const NON_LOOPBACK_ROUTE =
  /^(?:https?|wss?):\/\/(?!(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$))/i;

const USAGE =
  'Usage: node scripts/probe-landing-entry.mjs --checkout <path> --port <port> [--viewer] --out <path>';
const EXIT_USAGE = 2;
const EXIT_INCOMPLETE = 1;

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function normalizeMime(value) {
  return typeof value === 'string' ? value.split(';', 1)[0].trim().toLowerCase() : '';
}

function isLoopbackHostname(hostname) {
  return LOOPBACK_HOSTS.has(String(hostname).toLowerCase());
}

function normalizeOrigin(origin) {
  if (typeof origin !== 'string' || origin.trim() === '') {
    throw new Error('origin must be a loopback http(s) origin');
  }
  let url;
  try {
    url = new URL(origin);
  } catch {
    throw new Error('origin must be a valid loopback http(s) origin');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('origin must be a loopback http(s) origin');
  }
  if (!isLoopbackHostname(url.hostname)) {
    throw new Error(`origin must be loopback, refused ${url.hostname}`);
  }
  if (
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    throw new Error('origin must be a bare loopback http(s) origin');
  }
  return url.origin;
}

function validateResponseRow(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) {
    throw new Error('response row must be an object');
  }
  if (typeof row.requestId !== 'string' || row.requestId.length === 0) {
    throw new Error('response row requires a non-empty requestId');
  }
  if (typeof row.url !== 'string' || row.url.length === 0) {
    throw new Error(`response row ${row.requestId} requires a url`);
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(row.url);
  } catch {
    throw new Error(`response row ${row.requestId} has an invalid url`);
  }
  if (typeof row.resourceType !== 'string') {
    throw new Error(`response row ${row.requestId} requires a resourceType`);
  }
  if (typeof row.mimeType !== 'string') {
    throw new Error(`response row ${row.requestId} requires a mimeType`);
  }
  if (!Number.isInteger(row.status) || row.status < 0) {
    throw new Error(`response row ${row.requestId} has an invalid status`);
  }
  if (row.decodedBytes !== null && (!Number.isInteger(row.decodedBytes) || row.decodedBytes < 0)) {
    throw new Error(
      `response row ${row.requestId} decodedBytes must be a nonnegative integer or null`
    );
  }
  return { url: parsedUrl, normalizedMime: normalizeMime(row.mimeType) };
}

function entryClassFor(resourceType, normalizedMime) {
  // Preload requests arrive with resourceType "other" in Chromium, so MIME
  // plus the allowed request evidence decides the class; hashed filenames do
  // not. HTML link sizes are never parsed or added.
  if (
    JS_MIME_TYPES.has(normalizedMime) &&
    (resourceType === 'script' || resourceType === 'other')
  ) {
    return 'js';
  }
  if (
    CSS_MIME_TYPES.has(normalizedMime) &&
    (resourceType === 'stylesheet' || resourceType === 'other')
  ) {
    return 'css';
  }
  return null;
}

function sameObservation(left, right) {
  return (
    left.requestId === right.requestId &&
    left.url === right.url &&
    left.resourceType === right.resourceType &&
    left.mimeType === right.mimeType &&
    left.status === right.status &&
    left.decodedBytes === right.decodedBytes
  );
}

function accountEntryTransfers(origin, responses) {
  const normalizedOrigin = normalizeOrigin(origin);
  if (!Array.isArray(responses)) {
    throw new Error('responses must be an array');
  }
  const seen = new Map();
  const counted = [];
  let jsBytes = 0;
  let cssBytes = 0;

  for (const row of responses) {
    const { url, normalizedMime } = validateResponseRow(row);
    if (url.origin !== normalizedOrigin) continue;
    const entryClass = entryClassFor(row.resourceType, normalizedMime);
    if (entryClass === null) continue;

    if (row.status < 200 || row.status >= 300) {
      throw new Error(
        `incomplete cold load: entry ${entryClass} response failed with HTTP ${row.status}: ${row.url}`
      );
    }
    if (row.decodedBytes === null) {
      throw new Error(`incomplete cold load: unreadable decoded bytes for ${row.url}`);
    }

    const observation = {
      requestId: row.requestId,
      url: row.url,
      resourceType: row.resourceType,
      mimeType: normalizedMime,
      status: row.status,
      decodedBytes: row.decodedBytes,
    };
    const existing = seen.get(row.requestId);
    if (existing) {
      if (!sameObservation(existing, observation)) {
        throw new Error(
          `incomplete cold load: conflicting observations for request ${row.requestId}`
        );
      }
      continue;
    }
    seen.set(row.requestId, observation);
    counted.push(observation);
    if (entryClass === 'js') jsBytes += row.decodedBytes;
    else cssBytes += row.decodedBytes;
  }

  if (jsBytes === 0) {
    throw new Error('incomplete cold load: zero JS entry transfers');
  }
  if (cssBytes === 0) {
    throw new Error('incomplete cold load: zero CSS entry transfers');
  }

  // Keep the per-request list sorted by decoded bytes (largest first), then
  // URL and request id so equal-byte transfer order is deterministic.
  counted.sort(
    (left, right) =>
      right.decodedBytes - left.decodedBytes ||
      left.url.localeCompare(right.url) ||
      left.requestId.localeCompare(right.requestId)
  );
  return { jsBytes, cssBytes, requests: counted };
}

export function entryTotals(origin, responses) {
  const { jsBytes, cssBytes } = accountEntryTransfers(origin, responses);
  return { jsBytes, cssBytes };
}

export function assertCompleteColdLoad(sample) {
  if (!sample || typeof sample !== 'object') {
    throw new Error('incomplete cold load: missing sample');
  }
  if (sample.timedOut === true) {
    throw new Error('incomplete cold load: timed out before network idle');
  }
  if (sample.fixtureMarkerPresent !== true) {
    throw new Error('incomplete cold load: missing fixture marker');
  }
  return entryTotals(sample.origin, sample.responses);
}

function fixtureFrame(stubOrigin) {
  return (n, title, image = `frame${n}.png`) => ({
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    photoUrl: `${stubOrigin}/images/${image}`,
    title,
  });
}

function collectStubImagePaths(value, stubOrigin, found = new Set()) {
  if (typeof value === 'string') {
    try {
      const url = new URL(value);
      if (url.origin === stubOrigin && url.pathname.startsWith('/images/')) {
        found.add(url.pathname);
      }
    } catch {
      // Not a URL; fixture fields include plain copy strings.
    }
    return found;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStubImagePaths(item, stubOrigin, found);
    return found;
  }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) collectStubImagePaths(item, stubOrigin, found);
  }
  return found;
}

function createFixture(stubOrigin, fixtureOptions = {}) {
  const responses = loadingResponses('home', 'long', EMPTY_SITE_SETTINGS, fixtureFrame(stubOrigin));
  let loadingResponsesLabel = 'home/long/EMPTY_SITE_SETTINGS/probe-frame';
  if (fixtureOptions.aboutCategories) {
    const gallery = responses.get('/api/v1/gallery');
    const body = gallery?.body;
    if (
      !body ||
      !Array.isArray(body.categories) ||
      body.categories.length !== 1 ||
      !Array.isArray(body.photos)
    ) {
      throw new Error('viewer fixture requires the single-category home gallery payload');
    }
    const frame = fixtureFrame(stubOrigin);
    const family = { id: frame(100).id, name: 'Family' };
    const photos = body.photos.map((photo, index) =>
      index >= 3 ? { ...photo, categoryId: family.id } : photo
    );
    responses.set('/api/v1/gallery', {
      body: { ...body, categories: [...body.categories, family], photos },
    });
    loadingResponsesLabel += '+about-categories';
  }
  const apiPaths = [...responses.keys()].sort();
  const imagePaths = [...collectStubImagePaths([...responses.values()], stubOrigin)].sort();
  if (apiPaths.length === 0) throw new Error('fixture has no API responses');
  if (imagePaths.length === 0) throw new Error('fixture has no deterministic image paths');

  const hits = { api: {}, images: {} };
  const unexpectedRequests = [];
  const writes = [];
  let totalRequests = 0;
  let writeAttempts = 0;
  let server = null;

  const recordHit = (bucket, pathname) => {
    hits[bucket][pathname] = (hits[bucket][pathname] ?? 0) + 1;
  };

  const handler = (req, res) => {
    totalRequests += 1;
    let url;
    try {
      url = new URL(req.url ?? '/', stubOrigin);
    } catch {
      unexpectedRequests.push({ method: req.method, path: String(req.url) });
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'malformed fixture request' }));
      return;
    }
    if (req.method !== 'GET') {
      writeAttempts += 1;
      writes.push({ method: req.method, path: url.pathname });
      res.writeHead(405, {
        'content-type': 'application/json',
        'x-fixture-marker': FIXTURE_MARKER,
      });
      res.end(JSON.stringify({ error: 'probe fixture rejects writes' }));
      return;
    }
    if (responses.has(url.pathname)) {
      const { status = 200, body } = responses.get(url.pathname);
      recordHit('api', url.pathname);
      res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'x-fixture-marker': FIXTURE_MARKER,
      });
      res.end(JSON.stringify(body));
      return;
    }
    if (imagePaths.includes(url.pathname)) {
      recordHit('images', url.pathname);
      res.writeHead(200, {
        'content-type': 'image/png',
        'x-fixture-marker': FIXTURE_MARKER,
      });
      res.end(DETERMINISTIC_PNG);
      return;
    }
    unexpectedRequests.push({ method: req.method, path: url.pathname, search: url.search });
    res.writeHead(404, { 'content-type': 'application/json', 'x-fixture-marker': FIXTURE_MARKER });
    res.end(JSON.stringify({ error: 'unexpected fixture request' }));
  };

  const identity = {
    loadingResponses: loadingResponsesLabel,
    marker: FIXTURE_MARKER,
    responsePayloadSha256: sha256Hex(
      JSON.stringify([...responses.entries()].sort(([left], [right]) => left.localeCompare(right)))
    ),
    imagePayloadSha256: sha256Hex(DETERMINISTIC_PNG),
  };

  return {
    marker: FIXTURE_MARKER,
    identity,
    apiPaths,
    imagePaths,
    responses,
    hits,
    unexpectedRequests,
    writes,
    get writeAttempts() {
      return writeAttempts;
    },
    get totalRequests() {
      return totalRequests;
    },
    snapshot() {
      return {
        api: { ...hits.api },
        images: { ...hits.images },
        totalRequests,
        writeAttempts,
      };
    },
    delta(before) {
      const deltaBucket = (bucket) => {
        const result = {};
        for (const path of Object.keys(hits[bucket])) {
          const difference = (hits[bucket][path] ?? 0) - (before[bucket][path] ?? 0);
          if (difference !== 0) result[path] = difference;
        }
        return result;
      };
      return {
        api: deltaBucket('api'),
        images: deltaBucket('images'),
        totalRequests: totalRequests - before.totalRequests,
        writeAttempts: writeAttempts - before.writeAttempts,
      };
    },
    async listen(port) {
      if (server) throw new Error('fixture server already started');
      server = createServer(handler);
      await new Promise((resolveListen, rejectListen) => {
        server.once('error', rejectListen);
        server.listen(port, '127.0.0.1', () => {
          server.off('error', rejectListen);
          resolveListen();
        });
      });
      return server;
    },
    async close() {
      if (!server) return true;
      const closing = server;
      server = null;
      await new Promise((resolveClose) => {
        const timer = setTimeout(resolveClose, 3000);
        timer.unref?.();
        closing.closeAllConnections?.();
        closing.close(() => {
          clearTimeout(timer);
          resolveClose();
        });
      });
      return !closing.listening;
    },
  };
}

function gitOutput(checkout, args) {
  return execFileSync('git', args, {
    cwd: checkout,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex');
}

async function sha256File(path) {
  return sha256Hex(await readFile(path));
}

async function pathExists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function listFilesRecursive(root, skipDirectories = new Set()) {
  const files = [];
  const visit = async (directory) => {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.wrangler') {
        continue;
      }
      const fullPath = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (skipDirectories.has(entry.name)) continue;
        await visit(fullPath);
      } else if (entry.isFile()) {
        files.push(fullPath);
      }
    }
  };
  if (!(await pathExists(root))) return files;
  const info = await stat(root);
  if (info.isFile()) return [root];
  await visit(root);
  return files;
}

async function readJsonFile(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

async function collectRevision(checkout) {
  const head = gitOutput(checkout, ['rev-parse', 'HEAD']).trim();
  const branch = gitOutput(checkout, ['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  const statusShort = gitOutput(checkout, ['status', '--short']);
  const trackedDiff = gitOutput(checkout, ['diff', '--binary']);
  const stagedDiff = gitOutput(checkout, ['diff', '--cached', '--binary']);
  const statusLines = statusShort.split('\n').filter((line) => line.length > 0);
  return {
    head,
    branch,
    statusShort: statusLines,
    trackedDiffSha256: sha256Hex(`${trackedDiff}\n${stagedDiff}`),
    trackedDirty: statusLines.some((line) => !line.startsWith('??')),
    untrackedPaths: statusLines
      .filter((line) => line.startsWith('?? '))
      .map((line) => line.slice(3)),
  };
}

function packageVersionFromManifest(path) {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    return typeof parsed.version === 'string' ? parsed.version : null;
  } catch {
    return null;
  }
}

function currentPnpmVersion() {
  try {
    return execFileSync('pnpm', ['--version'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 10_000,
    }).trim();
  } catch {
    return null;
  }
}

async function collectBuildProfile(checkout) {
  const rootManifest = await readJsonFile(join(checkout, 'package.json'));
  const lockfileSha256 = await sha256File(join(checkout, 'pnpm-lock.yaml'));
  const telemetryPresent = TELEMETRY_ENV_KEYS.filter((key) => process.env[key] !== undefined);
  const envFiles = [];
  for (const baseDir of [checkout, join(checkout, 'apps/landing')]) {
    for (const name of ENV_FILES_REFUSED) {
      const fullPath = join(baseDir, name);
      if (await pathExists(fullPath)) envFiles.push(relative(checkout, fullPath));
    }
  }
  const wranglerBin = join(checkout, 'apps/landing/node_modules/.bin/wrangler');
  let wranglerVersion = packageVersionFromManifest(
    join(checkout, 'apps/landing/node_modules/wrangler/package.json')
  );
  if (!wranglerVersion && (await pathExists(wranglerBin))) {
    try {
      wranglerVersion = execFileSync(wranglerBin, ['--version'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 20_000,
      }).trim();
    } catch {
      wranglerVersion = null;
    }
  }
  return {
    node: process.version,
    pnpm: currentPnpmVersion(),
    packageManager: rootManifest.packageManager ?? null,
    platform: process.platform,
    arch: process.arch,
    lockfile: { path: 'pnpm-lock.yaml', sha256: lockfileSha256 },
    envFilesPresent: envFiles,
    optionalTelemetryEnvUnset: telemetryPresent.length === 0,
    optionalTelemetryEnvPresent: telemetryPresent,
    wrangler: {
      binary: 'apps/landing/node_modules/.bin/wrangler',
      exists: await pathExists(wranglerBin),
      version: wranglerVersion,
    },
    playwright: packageVersionFromManifest(
      join(checkout, 'node_modules/@playwright/test/package.json')
    ),
    vite: packageVersionFromManifest(join(checkout, 'apps/landing/node_modules/vite/package.json')),
  };
}

const BUILD_INPUT_PATHS = [
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'apps/landing/package.json',
  'apps/landing/vite.config.ts',
  'apps/landing/wrangler.jsonc',
  'apps/landing/tsconfig.json',
  'apps/landing/tsr.config.json',
  'apps/landing/src',
  'apps/landing/public',
  'packages/types/package.json',
  'packages/types/src',
  'packages/types/dist',
  'packages/ui/package.json',
  'packages/ui/src',
  'packages/ui/dist',
  'packages/api-client/package.json',
  'packages/api-client/src',
  'packages/api-client/dist',
  'packages/config/package.json',
  'packages/config/src',
  'packages/config/dist',
];

async function collectFreshBuild(checkout, buildProfile) {
  const landingDir = join(checkout, 'apps/landing');
  const distDir = join(landingDir, 'dist');
  const serverDir = join(distDir, 'server');
  const configPath = join(serverDir, 'wrangler.json');
  const clientDir = join(distDir, 'client');
  const clientAssetsDir = join(clientDir, 'assets');

  for (const required of [configPath, join(serverDir, 'index.js'), clientAssetsDir]) {
    if (!(await pathExists(required))) {
      throw new Error(
        `fresh build missing ${relative(checkout, required)}; run the production build first`
      );
    }
  }
  const config = await readJsonFile(configPath);
  if (typeof config.main !== 'string' || config.main.length === 0) {
    throw new Error('built wrangler config has no main entry');
  }
  if (!config.assets || typeof config.assets.directory !== 'string') {
    throw new Error('built wrangler config has no assets directory');
  }
  const entryPath = resolve(serverDir, config.main);
  const assetsPath = resolve(serverDir, config.assets.directory);
  if (!entryPath.startsWith(`${serverDir}${sep}`) || !(await pathExists(entryPath))) {
    throw new Error(
      `built wrangler config entry is missing or escapes dist/server: ${config.main}`
    );
  }
  if (
    assetsPath !== clientDir ||
    !assetsPath.startsWith(`${distDir}${sep}`) ||
    !(await pathExists(assetsPath))
  ) {
    throw new Error(
      `built wrangler config assets directory is not dist/client: ${config.assets.directory}`
    );
  }

  const clientFiles = await listFilesRecursive(clientDir);
  const assetFiles = clientFiles.filter((file) => file.startsWith(`${clientAssetsDir}${sep}`));
  const hasJsAsset = assetFiles.some((file) => file.endsWith('.js'));
  const hasCssAsset = assetFiles.some((file) => file.endsWith('.css'));
  if (!hasJsAsset || !hasCssAsset) {
    throw new Error('built client assets are missing JS or CSS bundles');
  }
  const entryBytes = await stat(entryPath);
  const configBytes = await stat(configPath);

  const inputFiles = [];
  for (const relativePath of BUILD_INPUT_PATHS) {
    const fullPath = join(checkout, relativePath);
    if (!(await pathExists(fullPath))) continue;
    inputFiles.push(...(await listFilesRecursive(fullPath)));
  }
  if (inputFiles.length === 0) throw new Error('fresh build check found no input files');
  let newestInput = { path: null, mtimeMs: -Infinity };
  for (const file of inputFiles) {
    const info = await stat(file);
    if (info.mtimeMs > newestInput.mtimeMs) {
      newestInput = { path: relative(checkout, file), mtimeMs: info.mtimeMs };
    }
  }
  const generatedOutputs = [configPath, entryPath, ...assetFiles];
  let oldestOutput = { path: null, mtimeMs: Infinity };
  for (const file of generatedOutputs) {
    const info = await stat(file);
    if (info.mtimeMs < oldestOutput.mtimeMs) {
      oldestOutput = { path: relative(checkout, file), mtimeMs: info.mtimeMs };
    }
  }
  if (newestInput.mtimeMs > oldestOutput.mtimeMs) {
    throw new Error(
      `stale dist: newest input ${newestInput.path} is newer than oldest generated output ${oldestOutput.path}; rebuild before measuring`
    );
  }

  const assetEntries = [];
  for (const file of [...assetFiles].sort()) {
    assetEntries.push(`${relative(clientAssetsDir, file)}:${(await stat(file)).size}`);
  }
  const assetDigest = sha256Hex(assetEntries.join('\n'));

  return {
    fresh: true,
    checkedAt: new Date().toISOString(),
    distDirectory: 'apps/landing/dist',
    configPath: 'apps/landing/dist/server/wrangler.json',
    originalConfig: {
      main: config.main,
      assetsDirectory: config.assets.directory,
      varsKeys: Object.keys(config.vars ?? {}),
      services: Array.isArray(config.services) ? config.services : [],
      configPathRecorded: typeof config.configPath === 'string' ? config.configPath : null,
      userConfigPathRecorded:
        typeof config.userConfigPath === 'string' ? config.userConfigPath : null,
    },
    resolvedEntry: relative(checkout, entryPath),
    resolvedClientAssets: relative(checkout, assetsPath),
    clientAssetFiles: assetFiles.length,
    clientAssetDigestSha256: assetDigest,
    hashes: {
      serverEntrySha256: await sha256File(entryPath),
      wranglerConfigSha256: await sha256File(configPath),
    },
    mtimes: {
      newestInput: { path: newestInput.path, at: new Date(newestInput.mtimeMs).toISOString() },
      oldestGeneratedOutput: {
        path: oldestOutput.path,
        at: new Date(oldestOutput.mtimeMs).toISOString(),
      },
      slackMs: Math.round(oldestOutput.mtimeMs - newestInput.mtimeMs),
      entryFile: {
        path: relative(checkout, entryPath),
        at: new Date(entryBytes.mtimeMs).toISOString(),
        bytes: entryBytes.size,
      },
      configFile: {
        path: relative(checkout, configPath),
        at: new Date(configBytes.mtimeMs).toISOString(),
        bytes: configBytes.size,
      },
    },
    buildProfileRef: {
      lockfileSha256: buildProfile.lockfile.sha256,
      optionalTelemetryEnvUnset: buildProfile.optionalTelemetryEnvUnset,
    },
  };
}

const BINDING_LIST_KEYS = [
  'kv_namespaces',
  'r2_buckets',
  'd1_databases',
  'vectorize',
  'ai_search_namespaces',
  'services',
  'analytics_engine_datasets',
  'dispatch_namespaces',
  'mtls_certificates',
  'pipelines',
  'secrets_store_secrets',
  'artifacts',
  'unsafe_hello_world',
  'flagship',
  'worker_loaders',
  'ratelimits',
  'vpc_services',
  'vpc_networks',
  'hyperdrive',
  'send_email',
  'workflows',
];

function bindingSections(config) {
  const sections = [];
  for (const key of BINDING_LIST_KEYS) {
    const value = config[key];
    if (Array.isArray(value) && value.length > 0) sections.push({ key, count: value.length });
    else if (
      value &&
      !Array.isArray(value) &&
      typeof value === 'object' &&
      Object.keys(value).length > 0
    ) {
      sections.push({ key, count: Object.keys(value).length });
    }
  }
  for (const [parent, key] of [
    ['durable_objects', 'bindings'],
    ['queues', 'producers'],
    ['queues', 'consumers'],
  ]) {
    const list = config[parent]?.[key];
    if (Array.isArray(list) && list.length > 0) {
      sections.push({ key: `${parent}.${key}`, count: list.length });
    }
  }
  if (config.cloudchamber && typeof config.cloudchamber === 'object') {
    const count = Object.keys(config.cloudchamber).length;
    if (count > 0) sections.push({ key: 'cloudchamber', count });
  }
  return sections;
}

async function verifyOriginalBindings(config) {
  const nonServiceBindings = bindingSections({ ...config, services: [] });
  if (nonServiceBindings.length > 0) {
    throw new Error(
      `built wrangler config carries unexpected bindings: ${nonServiceBindings
        .map((section) => section.key)
        .join(', ')}`
    );
  }
  const services = Array.isArray(config.services) ? config.services : [];
  const otherServices = services.filter((service) => service.binding !== 'API');
  if (otherServices.length > 0) {
    throw new Error('built wrangler config carries unexpected service bindings');
  }
  const varKeys = Object.keys(config.vars ?? {});
  if (varKeys.length > 0) {
    throw new Error(`built wrangler config carries unexpected vars: ${varKeys.join(', ')}`);
  }
  if (Array.isArray(config.definedEnvironments) && config.definedEnvironments.length > 0) {
    throw new Error('built wrangler config carries defined environments');
  }
}

async function stageBuiltWorker(checkout, freshBuild, stubOrigin) {
  const baseTemp = join('/tmp', 'opencode');
  await mkdir(baseTemp, { recursive: true });
  const stagingDir = await mkdtemp(join(baseTemp, 'probe-landing-entry-'));
  const checkoutReal = resolve(checkout);
  const stagingReal = resolve(stagingDir);
  if (stagingReal === checkoutReal || stagingReal.startsWith(`${checkoutReal}${sep}`)) {
    throw new Error('staging directory must be outside the checkout');
  }

  try {
    const sourceDist = join(checkout, 'apps/landing/dist');
    const stagedDist = join(stagingDir, 'dist');
    await cp(sourceDist, stagedDist, { recursive: true, errorOnExist: true, force: false });

    const configPath = join(stagedDist, 'server/wrangler.json');
    const config = await readJsonFile(configPath);
    await verifyOriginalBindings(config);

    const removedConfigPaths = [];
    for (const key of ['configPath', 'userConfigPath']) {
      if (key in config) {
        removedConfigPaths.push(key);
        delete config[key];
      }
    }
    const serviceBindingsRemoved = (Array.isArray(config.services) ? config.services : []).map(
      (service) => service.binding ?? null
    );
    config.services = [];
    config.vars = { API_URL: stubOrigin };
    await writeFile(configPath, `${JSON.stringify(config)}\n`);

    const stagedConfig = await readJsonFile(configPath);
    if ('configPath' in stagedConfig || 'userConfigPath' in stagedConfig) {
      throw new Error('staged wrangler config still carries a project redirect');
    }
    const remainingBindings = bindingSections(stagedConfig);
    if (remainingBindings.length > 0) {
      throw new Error(
        `staged worker still carries bindings: ${remainingBindings
          .map((section) => section.key)
          .join(', ')}`
      );
    }
    const stagedVars = stagedConfig.vars ?? {};
    if (Object.keys(stagedVars).length !== 1 || stagedVars.API_URL !== stubOrigin) {
      throw new Error('staged worker vars must contain only the loopback API_URL');
    }

    const serverDir = join(stagingDir, 'dist/server');
    const entryPath = resolve(serverDir, stagedConfig.main);
    const assetsPath = resolve(serverDir, stagedConfig.assets?.directory ?? '');
    const entryRelative = relative(stagingDir, entryPath);
    const assetsRelative = relative(stagingDir, assetsPath);
    if (entryRelative !== 'dist/server/index.js') {
      throw new Error(`staged entry path changed: ${entryRelative}`);
    }
    if (assetsRelative !== 'dist/client') {
      throw new Error(`staged assets path changed: ${assetsRelative}`);
    }
    if (!(await pathExists(entryPath)) || !(await pathExists(assetsPath))) {
      throw new Error('staged entry or assets directory missing');
    }
    if ((await sha256File(entryPath)) !== freshBuild.hashes.serverEntrySha256) {
      throw new Error('staged server entry differs from the fresh build entry');
    }
    const stagedClientFiles = await listFilesRecursive(join(stagingDir, 'dist/client'));
    const stagedAssetFiles = stagedClientFiles.filter((file) =>
      file.startsWith(`${join(stagingDir, 'dist/client/assets')}${sep}`)
    );
    if (stagedAssetFiles.length !== freshBuild.clientAssetFiles) {
      throw new Error('staged client assets differ from the fresh build');
    }

    const stagedSpecialFiles = (await listFilesRecursive(stagingDir)).filter((file) => {
      const name = basename(file);
      return name === '.dev.vars' || name.startsWith('.dev.vars.') || /^\.env(?:\.|$)/.test(name);
    });
    if (stagedSpecialFiles.length > 0) {
      throw new Error('staged output unexpectedly contains env or dev vars files');
    }

    return {
      directory: stagingDir,
      outsideCheckout: true,
      configRelative: 'dist/server/wrangler.json',
      configSha256: await sha256File(configPath),
      resolvedEntryRelative: entryRelative,
      resolvedAssetsRelative: assetsRelative,
      removedRedirectFields: removedConfigPaths,
      serviceBindingsRemoved,
      vars: { API_URL: stubOrigin },
      stagedClientAssetFiles: stagedAssetFiles.length,
      stagedEnvOrDevVarsFiles: [],
      configBindingsRemaining: remainingBindings,
      config: stagedConfig,
    };
  } catch (error) {
    await rm(stagingDir, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}

function cleanChildEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (
      key === 'API_URL' ||
      key.startsWith('VITE_') ||
      key.startsWith('POSTHOG_') ||
      key.startsWith('SENTRY_') ||
      key.startsWith('CLOUDFLARE_') ||
      key.startsWith('CF_') ||
      key.startsWith('DATABASE_') ||
      key.startsWith('BETTER_AUTH_') ||
      key.startsWith('RESEND_') ||
      /(?:SECRET|TOKEN|PASSWORD)/i.test(key)
    ) {
      delete env[key];
    }
  }
  env.WRANGLER_SEND_METRICS = 'false';
  env.CI = '1';
  env.NO_COLOR = '1';
  env.FORCE_COLOR = '0';
  return env;
}

function browserEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('VITE_') || key.startsWith('POSTHOG_') || key.startsWith('SENTRY_')) {
      delete env[key];
    }
  }
  return env;
}

function signalProcessGroup(child, signal) {
  if (!child) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      // Group and child already gone.
    }
  }
}

function processGroupAlive(child) {
  if (!child) return false;
  try {
    process.kill(-child.pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function assertPortFree(port, host = '127.0.0.1') {
  await new Promise((resolvePort, rejectPort) => {
    const probe = createNetServer();
    probe.once('error', (error) => {
      rejectPort(
        new Error(`port ${port} on ${host} is not free: ${error.code ?? errorMessage(error)}`)
      );
    });
    probe.listen({ port, host, exclusive: true }, () => {
      probe.close(() => resolvePort());
    });
  });
}

async function waitForBuiltWorker(child, origin, stagingDir, getLog, getSpawnError) {
  const expectedFavicon = await readFile(join(stagingDir, 'dist/client/favicon.svg'));
  const deadline = Date.now() + WORKER_START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const spawnError = getSpawnError();
    if (spawnError) throw new Error(`wrangler dev failed to start: ${spawnError}`);
    if (child.exitCode !== null) {
      throw new Error(`wrangler dev exited early (${child.exitCode}): ${tailLog(getLog(), 1200)}`);
    }
    try {
      const response = await fetch(`${origin}/favicon.svg`, {
        signal: AbortSignal.timeout(3000),
      });
      if (response.status === 200) {
        const body = Buffer.from(await response.arrayBuffer());
        if (child.exitCode !== null) {
          throw new Error(
            `wrangler dev exited while starting (${child.exitCode}): ${tailLog(getLog(), 1200)}`
          );
        }
        if (body.equals(expectedFavicon)) {
          return { faviconBytes: body.length };
        }
        throw new Error('staged worker served favicon bytes that differ from dist/client');
      }
    } catch (error) {
      if (errorMessage(error).includes('staged worker served favicon')) throw error;
      // Server not ready yet.
    }
    await sleep(500);
  }
  throw new Error(
    `wrangler dev did not serve built assets within 120 s: ${tailLog(getLog(), 1200)}`
  );
}

function tailLog(log, limit) {
  return String(log ?? '')
    .slice(-limit)
    .replace(/\s+/g, ' ')
    .trim();
}

function isDevResourceUrl(url) {
  if (url.protocol === 'ws:' || url.protocol === 'wss:') return true;
  const path = url.pathname;
  if (
    path.startsWith('/@vite/') ||
    path.startsWith('/@fs/') ||
    path.startsWith('/@id/') ||
    path.startsWith('/@react-refresh') ||
    path.startsWith('/src/') ||
    path.startsWith('/.vite/') ||
    path.startsWith('/node_modules/') ||
    path.includes('/node_modules/') ||
    path.includes('/@vite/') ||
    path.includes('/__vite')
  ) {
    return true;
  }
  for (const key of ['t', 'import', 'raw', 'url', 'worker', 'html-proxy', 'direct']) {
    if (url.searchParams.has(key)) return true;
  }
  return false;
}

function parseUrlSafe(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function pushUnique(list, value) {
  if (!list.includes(value)) list.push(value);
}

function isTimeoutError(error) {
  if (!error) return false;
  if (error.name === 'TimeoutError') return true;
  return /timeout|timed out/i.test(errorMessage(error));
}

async function measureColdRun({ browser, origin, stubOrigin, fixture, index }) {
  const run = {
    index,
    startedAt: new Date().toISOString(),
    viewport: { ...VIEWPORT, dpr: 1 },
    serviceWorkers: 'block',
    interactions: 'none',
    timedOut: false,
    timeoutMs: NETWORK_IDLE_TIMEOUT_MS,
    ok: false,
    failures: [],
    nonLoopbackRequests: [],
    devResources: [],
    browserWrites: [],
    fixtures: null,
    fixtureMarkerPresent: false,
    fixtureMarkerHeaderSeen: false,
    fixtureHeaderResponseCount: 0,
    ssrMarkers: {},
    ssrHtmlBytes: null,
    hydration: null,
    hero: null,
    heroDecoded: false,
    userAgent: null,
    consoleErrors: [],
    pageErrors: [],
    requestFailures: [],
    failedResponses: [],
    observedResponses: 0,
    responses: [],
    jsBytes: null,
    cssBytes: null,
    durationMs: null,
  };
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
    serviceWorkers: 'block',
  });
  const started = Date.now();
  let observationOpen = true;
  const captured = [];
  const requestIds = new WeakMap();
  let nextRequestId = 0;
  let navigationResponse = null;
  let page = null;
  let html = null;
  const decodedByRequestId = new Map();
  let rawRows = [];

  try {
    await context.route(NON_LOOPBACK_ROUTE, (route) => {
      const url = route.request().url();
      pushUnique(run.nonLoopbackRequests, url);
      route.abort().catch(() => {});
    });

    const before = fixture.snapshot();
    page = await context.newPage();
    page.setDefaultTimeout(POST_NAVIGATION_TIMEOUT_MS);

    page.on('console', (message) => {
      if (message.type() === 'error') {
        run.consoleErrors.push(message.text().slice(0, 500));
      }
    });
    page.on('pageerror', (error) => {
      run.pageErrors.push(errorMessage(error).slice(0, 500));
    });
    page.on('websocket', (socket) => {
      pushUnique(run.devResources, socket.url());
    });
    page.on('request', (request) => {
      const rawUrl = request.url();
      const url = parseUrlSafe(rawUrl);
      const method = request.method();
      if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
        run.browserWrites.push({ method, url: rawUrl });
      }
      if (!url) return;
      if (
        url.protocol === 'http:' ||
        url.protocol === 'https:' ||
        url.protocol === 'ws:' ||
        url.protocol === 'wss:'
      ) {
        if (!isLoopbackHostname(url.hostname)) pushUnique(run.nonLoopbackRequests, rawUrl);
      }
      if (isDevResourceUrl(url)) pushUnique(run.devResources, rawUrl);
    });
    page.on('requestfailed', (request) => {
      run.requestFailures.push({
        url: request.url(),
        method: request.method(),
        failure: request.failure()?.errorText ?? 'unknown',
      });
    });
    page.on('response', (response) => {
      if (!observationOpen) return;
      const request = response.request();
      let requestId = requestIds.get(request);
      if (!requestId) {
        nextRequestId += 1;
        requestId = `r${nextRequestId}`;
        requestIds.set(request, requestId);
      }
      const headers = response.headers();
      captured.push({
        response,
        requestId,
        url: response.url(),
        resourceType: request.resourceType(),
        mimeType: normalizeMime(headers['content-type']),
        status: response.status(),
        fixtureMarker: headers['x-fixture-marker'] ?? null,
      });
    });

    const deadline = started + NETWORK_IDLE_TIMEOUT_MS;
    try {
      const remainingForGoto = Math.max(1, deadline - Date.now());
      navigationResponse = await page.goto(`${origin}/`, {
        waitUntil: 'domcontentloaded',
        timeout: remainingForGoto,
      });
      const remainingForIdle = deadline - Date.now();
      if (remainingForIdle <= 0) {
        throw new Error('network idle timed out: 60 s budget exhausted after navigation');
      }
      await page.waitForLoadState('networkidle', { timeout: remainingForIdle });
    } catch (error) {
      if (isTimeoutError(error)) run.timedOut = true;
      throw error;
    } finally {
      observationOpen = false;
    }

    // Drain captured response bodies after network idle: decoded lengths only
    // are retained; no response body contents enter the report.
    for (const entry of captured) {
      if (decodedByRequestId.has(entry.requestId)) continue;
      try {
        const body = await entry.response.body();
        decodedByRequestId.set(entry.requestId, body.length);
      } catch {
        decodedByRequestId.set(entry.requestId, null);
      }
    }
    if (navigationResponse) {
      try {
        const htmlBuffer = await navigationResponse.body();
        html = htmlBuffer.toString('utf8');
        run.ssrHtmlBytes = htmlBuffer.length;
      } catch {
        html = null;
      }
    }

    rawRows = captured.map((entry) => ({
      requestId: entry.requestId,
      url: entry.url,
      resourceType: entry.resourceType,
      mimeType: entry.mimeType,
      status: entry.status,
      decodedBytes: decodedByRequestId.get(entry.requestId) ?? null,
    }));
    run.observedResponses = captured.length;

    const fixtureAfter = fixture.delta(before);
    run.fixtures = fixtureAfter;
    run.fixtureMarkerHeaderSeen = captured.some((entry) => entry.fixtureMarker === FIXTURE_MARKER);
    run.fixtureHeaderResponseCount = captured.filter(
      (entry) => entry.fixtureMarker === FIXTURE_MARKER
    ).length;

    for (const entry of captured) {
      if (entry.status < 200 || entry.status >= 400) {
        pushUnique(run.failedResponses, `${entry.status} ${entry.resourceType} ${entry.url}`);
      }
    }
    for (const entry of run.requestFailures) {
      run.failures.push(`request failed: ${entry.method} ${entry.url} (${entry.failure})`);
    }
    for (const response of run.failedResponses) {
      run.failures.push(`non-success response: ${response}`);
    }

    if (html === null) {
      run.failures.push('missing main document body for SSR marker checks');
    } else {
      const markers = {
        ...SSR_MARKERS,
        reelLead: `${stubOrigin}/images/frame1.png`,
      };
      for (const [name, marker] of Object.entries(markers)) {
        run.ssrMarkers[name] = html.includes(marker);
      }
    }
    const missingMarkers = Object.entries(run.ssrMarkers)
      .filter(([, present]) => !present)
      .map(([name]) => name);
    if (!run.fixtureMarkerHeaderSeen) {
      run.failures.push('missing fixture marker response header');
    }
    if (html !== null && missingMarkers.length > 0) {
      run.failures.push(`missing fixture marker(s) in SSR: ${missingMarkers.join(', ')}`);
    }
    for (const path of fixture.apiPaths) {
      if ((fixtureAfter.api[path] ?? 0) < 1) {
        run.failures.push(`missing expected fixture home read: ${path}`);
      }
    }
    if (fixture.unexpectedRequests.length > 0) {
      run.failures.push(
        `fixture received ${fixture.unexpectedRequests.length} unexpected request(s)`
      );
    }
    if (fixtureAfter.writeAttempts > 0) {
      run.failures.push(`fixture received ${fixtureAfter.writeAttempts} write attempt(s)`);
    }
    for (const [name, items] of [
      ['non-loopback', run.nonLoopbackRequests],
      ['dev/HMR', run.devResources],
      ['browser write', run.browserWrites.map((write) => `${write.method} ${write.url}`)],
    ]) {
      for (const item of items) run.failures.push(`${name} request: ${item}`);
    }
    for (const error of run.consoleErrors) run.failures.push(`console error: ${error}`);
    for (const error of run.pageErrors) run.failures.push(`page error: ${error}`);
  } catch (error) {
    run.failures.push(errorMessage(error));
  }

  if (page && !run.timedOut) {
    try {
      await page.waitForFunction(
        (selector) => {
          const img = document.querySelector(selector);
          if (!img) return false;
          const hasFiber = Object.keys(img).some((key) => key.startsWith('__reactFiber$'));
          const router = window.__TSR_ROUTER__;
          return hasFiber && Boolean(router) && router.state?.status === 'idle';
        },
        HERO_SELECTOR,
        { timeout: POST_NAVIGATION_TIMEOUT_MS }
      );
    } catch {
      // Facts below record the hydration state for a clear failure.
    }
    try {
      const facts = await page.evaluate(async (selector) => {
        const img = document.querySelector(selector);
        let decoded = false;
        let decodeError = null;
        if (img) {
          try {
            await img.decode();
            decoded = img.complete && img.naturalWidth > 0 && img.naturalHeight > 0;
          } catch (error) {
            decodeError = error instanceof Error ? error.message : String(error);
          }
        }
        const fiber = img
          ? (Object.keys(img).find((key) => key.startsWith('__reactFiber$')) ?? null)
          : null;
        const router = window.__TSR_ROUTER__;
        return {
          hero: img
            ? {
                src: img.currentSrc || img.src,
                alt: img.alt,
                complete: img.complete,
                naturalWidth: img.naturalWidth,
                naturalHeight: img.naturalHeight,
                loading: img.loading,
                fetchPriority: img.getAttribute('fetchpriority'),
              }
            : null,
          decoded,
          decodeError,
          hydrated: Boolean(fiber),
          routerPresent: Boolean(router),
          routerStatus: typeof router?.state?.status === 'string' ? router.state.status : null,
          scrollY: window.scrollY,
          activeElement: document.activeElement?.tagName ?? null,
          serviceWorkerControlled: Boolean(navigator.serviceWorker?.controller),
          userAgent: navigator.userAgent,
        };
      }, HERO_SELECTOR);
      run.hero = facts.hero;
      run.heroDecoded = facts.decoded;
      run.userAgent = facts.userAgent;
      run.hydration = {
        reactFiberAttached: facts.hydrated,
        routerPresent: facts.routerPresent,
        routerStatus: facts.routerStatus,
        routerIdle: facts.routerStatus === 'idle',
        scrollY: facts.scrollY,
        activeElement: facts.activeElement,
        serviceWorkerControlled: facts.serviceWorkerControlled,
      };
      if (!facts.decoded) {
        run.failures.push(
          `hero image did not decode${facts.decodeError ? `: ${facts.decodeError}` : ''}`
        );
      }
      if (!facts.hero?.src) {
        run.failures.push('missing hero image');
      } else {
        const heroUrl = parseUrlSafe(facts.hero.src);
        if (!heroUrl || heroUrl.origin !== stubOrigin || !heroUrl.pathname.startsWith('/images/')) {
          run.failures.push(`hero image is not a deterministic fixture image: ${facts.hero.src}`);
        } else if ((run.fixtures?.images?.[heroUrl.pathname] ?? 0) < 1) {
          run.failures.push(`hero fixture image was not served by the stub: ${heroUrl.pathname}`);
        }
      }
      if (!facts.hydrated || !facts.routerPresent || facts.routerStatus !== 'idle') {
        run.failures.push(
          `hydration incomplete: reactFiber=${facts.hydrated} router=${facts.routerPresent} status=${facts.routerStatus}`
        );
      }
      if (facts.scrollY !== 0) {
        run.failures.push(`unexpected scroll position ${facts.scrollY}`);
      }
      if (facts.serviceWorkerControlled) {
        run.failures.push('service worker controlled the page despite serviceWorkers="block"');
      }
    } catch (error) {
      run.failures.push(`failed to inspect hydration/hero: ${errorMessage(error)}`);
    }
  }

  const ssrMarkersPresent =
    html !== null &&
    Object.keys(SSR_MARKERS).every((name) => run.ssrMarkers[name] === true) &&
    run.ssrMarkers.reelLead === true;
  run.fixtureMarkerPresent = run.fixtureMarkerHeaderSeen && ssrMarkersPresent;
  try {
    const totals = assertCompleteColdLoad({
      origin,
      timedOut: run.timedOut,
      fixtureMarkerPresent: run.fixtureMarkerPresent,
      responses: rawRows,
    });
    run.jsBytes = totals.jsBytes;
    run.cssBytes = totals.cssBytes;
    run.responses = accountEntryTransfers(origin, rawRows).requests;
  } catch (error) {
    if (!run.failures.includes(errorMessage(error))) run.failures.push(errorMessage(error));
  }

  await context.close().catch((error) => {
    run.failures.push(`context close failed: ${errorMessage(error)}`);
  });
  run.durationMs = Date.now() - started;
  run.ok = run.failures.length === 0;
  return run;
}
function summarizeStability(runs) {
  const differences = [];
  if (runs.length !== SAMPLE_COUNT) {
    return {
      assetSetStable: false,
      totalsStable: false,
      differences: [`expected ${SAMPLE_COUNT} samples, got ${runs.length}`],
    };
  }
  const complete = runs.filter((run) => run.ok && run.jsBytes !== null && run.cssBytes !== null);
  if (complete.length !== SAMPLE_COUNT) {
    return {
      assetSetStable: false,
      totalsStable: false,
      differences: [`only ${complete.length} of ${SAMPLE_COUNT} samples completed`],
    };
  }
  const signature = (run) =>
    JSON.stringify(
      [...run.responses]
        .map((row) => ({
          url: row.url,
          resourceType: row.resourceType,
          mimeType: row.mimeType,
          status: row.status,
          decodedBytes: row.decodedBytes,
        }))
        .sort(
          (left, right) =>
            left.url.localeCompare(right.url) ||
            left.decodedBytes - right.decodedBytes ||
            left.resourceType.localeCompare(right.resourceType)
        )
    );
  const base = complete[0];
  const baseSignature = signature(base);
  let totalsStable = true;
  let assetSetStable = true;
  for (let i = 1; i < complete.length; i += 1) {
    const candidate = complete[i];
    if (candidate.jsBytes !== base.jsBytes || candidate.cssBytes !== base.cssBytes) {
      totalsStable = false;
      differences.push(
        `sample ${candidate.index} totals ${candidate.jsBytes}/${candidate.cssBytes} differ from sample ${base.index} ${base.jsBytes}/${base.cssBytes}`
      );
    }
    if (signature(candidate) !== baseSignature) {
      assetSetStable = false;
      const summarize = (run) =>
        new Map(
          run.responses.map((row) => [
            `${row.url}|${row.resourceType}|${row.mimeType}|${row.status}`,
            row.decodedBytes,
          ])
        );
      const baseMap = summarize(base);
      const candidateMap = summarize(candidate);
      for (const [key, bytes] of candidateMap) {
        if (!baseMap.has(key))
          differences.push(`sample ${candidate.index} added ${key} (${bytes})`);
        else if (baseMap.get(key) !== bytes) {
          differences.push(
            `sample ${candidate.index} changed bytes for ${key}: ${baseMap.get(key)} -> ${bytes}`
          );
        }
      }
      for (const key of baseMap.keys()) {
        if (!candidateMap.has(key)) differences.push(`sample ${candidate.index} removed ${key}`);
      }
    }
  }
  return { assetSetStable, totalsStable, differences };
}

async function teardownOwned(owned) {
  const result = {
    workerStopped: false,
    browserClosed: false,
    fixtureClosed: false,
    stagingRemoved: false,
    errors: [],
  };
  if (owned.wrangler) {
    try {
      const child = owned.wrangler;
      const finished = () => !child.pid || (child.exitCode !== null && !processGroupAlive(child));
      if (!finished()) {
        signalProcessGroup(child, 'SIGTERM');
        for (let attempt = 0; attempt < 20; attempt += 1) {
          if (finished()) break;
          await sleep(250);
        }
        for (let attempt = 0; attempt < 6; attempt += 1) {
          if (finished()) break;
          signalProcessGroup(child, 'SIGKILL');
          await sleep(500);
        }
      }
      result.workerStopped = finished();
      if (!result.workerStopped) result.errors.push('wrangler process group still alive');
      owned.wrangler = null;
    } catch (error) {
      result.errors.push(`worker cleanup failed: ${errorMessage(error)}`);
    }
  } else {
    result.workerStopped = true;
  }

  if (owned.browser) {
    try {
      const closing = owned.browser.close();
      closing.catch(() => {});
      await Promise.race([closing, sleep(5000)]);
      result.browserClosed = !owned.browser.isConnected();
      if (!result.browserClosed) result.errors.push('browser still connected after close');
      owned.browser = null;
    } catch (error) {
      result.errors.push(`browser cleanup failed: ${errorMessage(error)}`);
    }
  } else {
    result.browserClosed = true;
  }

  if (owned.fixture) {
    try {
      result.fixtureClosed = await owned.fixture.close();
      if (!result.fixtureClosed) result.errors.push('fixture server still listening');
      owned.fixture = null;
    } catch (error) {
      result.errors.push(`fixture cleanup failed: ${errorMessage(error)}`);
    }
  } else {
    result.fixtureClosed = true;
  }

  if (owned.stagingDir) {
    try {
      await rm(owned.stagingDir, { recursive: true, force: true });
      result.stagingRemoved = !(await pathExists(owned.stagingDir));
      if (!result.stagingRemoved) result.errors.push('staging directory still exists');
      owned.stagingDir = null;
    } catch (error) {
      result.errors.push(`staging cleanup failed: ${errorMessage(error)}`);
    }
  } else {
    result.stagingRemoved = true;
  }

  result.ok = result.errors.length === 0;
  return result;
}

function installSignalHandlers(owned, teardown) {
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      const code = signal === 'SIGINT' ? 130 : 143;
      try {
        if (owned.wrangler) signalProcessGroup(owned.wrangler, 'SIGKILL');
      } catch {}
      try {
        if (owned.stagingDir) rmSync(owned.stagingDir, { recursive: true, force: true });
      } catch {}
      setTimeout(() => process.exit(code), 20_000).unref?.();
      void teardown()
        .catch(() => {})
        .finally(() => process.exit(code));
    });
  }
}

class UsageError extends Error {}

function parseArgs(argv) {
  let checkout = null;
  let port = null;
  let out = null;
  let viewer = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--viewer') {
      viewer = true;
      continue;
    }
    const value = argv[i + 1];
    if (arg !== '--checkout' && arg !== '--port' && arg !== '--out') {
      throw new UsageError(`unknown argument: ${arg}`);
    }
    if (!value || value.startsWith('--')) throw new UsageError(`${arg} requires a value`);
    if (arg === '--checkout') checkout = value;
    else if (arg === '--port') port = value;
    else out = value;
    i += 1;
  }
  if (!checkout) throw new UsageError('--checkout is required');
  if (!port) throw new UsageError('--port is required');
  if (!out) throw new UsageError('--out is required');
  if (!/^\d+$/.test(port)) throw new UsageError('--port must be an integer');
  const portNumber = Number(port);
  if (portNumber < 1 || portNumber + WORKER_PORT_OFFSET > 65535) {
    throw new UsageError('--port must be between 1 and 55535');
  }
  return {
    checkout: resolve(checkout),
    port: portNumber,
    out: resolve(out),
    viewer,
  };
}

function createEmptyViewerReport(options) {
  const origin = `http://127.0.0.1:${options.port}`;
  const stubPort = options.port + WORKER_PORT_OFFSET;
  return {
    schema: 'sevendays/landing-entry-viewer@1',
    ticket: '#415',
    task: 3,
    measuredAt: new Date().toISOString(),
    origin,
    stubPort,
    stubOrigin: `http://127.0.0.1:${stubPort}`,
    workerPortPreflight: null,
    checkout: options.checkout,
    method: {
      contexts: 'fresh context per viewer case, separate from the cold measurement',
      viewport: { ...VIEWPORT, dpr: 1 },
      serviceWorkers: 'block',
      activation: 'home gallery trigger (Graduation 3, original index 3 of 6)',
      accounting:
        'same-origin JS/CSS decoded response body bytes, deduplicated by requestId; deferred set observed after intent',
      faults:
        'production output only: emitted viewer JS/CSS mapped from client build manifest source IDs',
    },
    revision: null,
    buildProfile: null,
    freshBuild: null,
    staging: null,
    isolation: null,
    fixture: {
      marker: FIXTURE_MARKER,
      identity: null,
      expectedApiPaths: [...EXPECTED_API_PATHS],
      expectedImagePaths: [],
      expectedImageCount: 0,
      unexpectedRequests: [],
      writes: [],
      writeAttempts: null,
      totalRequests: null,
    },
    browser: null,
    viewer: {
      emittedAssets: null,
      ssr: null,
      initial: null,
      deferred: null,
      firstOpenBytes: null,
      jsRefetch: null,
      stylesUrlJsRefetch: null,
      cases: [],
    },
    cleanup: null,
    failures: [],
    complete: false,
  };
}

function createEmptyReport(options) {
  if (options.viewer) return createEmptyViewerReport(options);
  const origin = `http://127.0.0.1:${options.port}`;
  const stubPort = options.port + WORKER_PORT_OFFSET;
  return {
    schema: 'sevendays/landing-entry-baseline@1',
    ticket: '#415',
    task: 1,
    measuredAt: new Date().toISOString(),
    origin,
    stubPort,
    stubOrigin: `http://127.0.0.1:${stubPort}`,
    workerPortPreflight: null,
    checkout: options.checkout,
    method: {
      samples: SAMPLE_COUNT,
      viewport: { ...VIEWPORT, dpr: 1 },
      serviceWorkers: 'block',
      navigation: '/',
      wait: 'domcontentloaded then networkidle (60 s maximum)',
      accounting:
        'same-origin JS/CSS response transfers, decoded response body bytes, deduplicated by requestId; preloads classified by response MIME and request resource type',
      interactions: 'none (no click, hover, focus or scroll)',
      refusals:
        'non-loopback traffic, dev/HMR resources, fixture writes, unexpected fixture traffic, non-2xx or unreadable entry responses, missing fixture markers, timeouts, zero JS/CSS bytes, unstable runs',
    },
    revision: null,
    buildProfile: null,
    freshBuild: null,
    staging: null,
    isolation: null,
    fixture: {
      marker: FIXTURE_MARKER,
      identity: null,
      expectedApiPaths: [...EXPECTED_API_PATHS],
      expectedImagePaths: [],
      expectedImageCount: 0,
      unexpectedRequests: [],
      writes: [],
      writeAttempts: null,
      totalRequests: null,
    },
    runs: [],
    stability: null,
    summary: null,
    baseline: null,
    cleanup: null,
    failures: [],
    complete: false,
  };
}

const VIEWER_TRIGGER_LABEL = 'Graduation 3';
const VIEWER_SLIDE_SRC = 'frame43.png';
const VIEWER_SLIDE_COUNTER = '3 / 6';
const VIEWER_STATUS_SELECTOR = '[data-photo-viewer-status]';

function pathnameOf(value) {
  return parseUrlSafe(value)?.pathname ?? '';
}

function sumEntryRows(rows) {
  let jsBytes = 0;
  let cssBytes = 0;
  for (const row of rows) {
    if (row.status < 200 || row.status >= 300 || typeof row.decodedBytes !== 'number') continue;
    if (row.entryClass === 'js') jsBytes += row.decodedBytes;
    else if (row.entryClass === 'css') cssBytes += row.decodedBytes;
  }
  return { jsBytes, cssBytes };
}

const VIEWER_SOURCE_IDS = {
  content: 'src/components/PhotoViewerContent.tsx',
  stylesUrl: 'src/lib/viewer-styles-url.ts',
  css: 'src/photo-viewer.css',
};

function manifestSourceMatches(value, sourceId) {
  if (typeof value !== 'string' || value.length === 0) return false;
  const normalized = value.replace(/\\/g, '/');
  return normalized === sourceId || normalized.endsWith(`/${sourceId}`);
}

export function resolveViewerAssetsFromManifest(manifest) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new Error('client build manifest is missing or not an object');
  }
  const resolveSource = (label, sourceId) => {
    const matches = Object.entries(manifest).filter(([key, entry]) => {
      if (!entry || typeof entry !== 'object') return false;
      return manifestSourceMatches(key, sourceId) || manifestSourceMatches(entry.src, sourceId);
    });
    if (matches.length === 0) {
      throw new Error(`client build manifest is missing ${label} source ${sourceId}`);
    }
    if (matches.length > 1) {
      throw new Error(
        `client build manifest is ambiguous for ${label} source ${sourceId}: ${matches
          .map(([key]) => key)
          .join(', ')}`
      );
    }
    const [key, entry] = matches[0];
    if (typeof entry.file !== 'string' || entry.file.length === 0) {
      throw new Error(`client build manifest entry ${key} for ${sourceId} has no emitted file`);
    }
    return { key, entry };
  };
  const content = resolveSource('viewer content', VIEWER_SOURCE_IDS.content);
  const stylesUrl = resolveSource('viewer styles URL', VIEWER_SOURCE_IDS.stylesUrl);
  const css = resolveSource('viewer stylesheet', VIEWER_SOURCE_IDS.css);
  const assets = Array.isArray(stylesUrl.entry.assets)
    ? stylesUrl.entry.assets.filter((file) => typeof file === 'string')
    : [];
  const cssAssets = assets.filter((file) => file.toLowerCase().endsWith('.css'));
  if (cssAssets.length !== 1 || cssAssets[0] !== css.entry.file) {
    throw new Error(
      `client build manifest styles URL entry ${stylesUrl.key} does not link unambiguously to ${css.entry.file}: ${JSON.stringify(assets)}`
    );
  }
  const files = [content.entry.file, stylesUrl.entry.file, css.entry.file];
  if (new Set(files).size !== files.length) {
    throw new Error(
      `client build manifest maps viewer sources to colliding files: ${files.join(', ')}`
    );
  }
  return {
    content: content.entry.file,
    stylesUrl: stylesUrl.entry.file,
    css: css.entry.file,
  };
}

async function emittedClientFileRow(clientDir, sourceId, file) {
  const normalizedFile = file.replace(/\\/g, '/');
  const fullPath = resolve(clientDir, normalizedFile);
  const relativePath = relative(clientDir, fullPath).replace(/\\/g, '/');
  if (
    relativePath.length === 0 ||
    relativePath.startsWith('..') ||
    relativePath.startsWith('/') ||
    /^[A-Za-z]:\//.test(relativePath)
  ) {
    throw new Error(`client build manifest emitted path escapes dist/client: ${file}`);
  }
  let info;
  try {
    info = await stat(fullPath);
  } catch (error) {
    throw new Error(
      `client build manifest emitted file is missing for ${sourceId}: ${file} (${errorMessage(error)})`
    );
  }
  if (!info.isFile() || info.size <= 0) {
    throw new Error(`client build manifest emitted file is invalid for ${sourceId}: ${file}`);
  }
  return {
    sourceId,
    file: normalizedFile,
    urlPath: `/${normalizedFile}`,
    bytes: info.size,
  };
}

async function collectViewerAssets(checkout) {
  const clientDir = join(checkout, 'apps/landing/dist/client');
  const metadataPath = 'apps/landing/dist/client/.vite/manifest.json';
  let manifest;
  try {
    manifest = await readJsonFile(join(checkout, metadataPath));
  } catch (error) {
    throw new Error(
      `client build manifest is unreadable at ${metadataPath}: ${errorMessage(error)}`
    );
  }
  const resolvedAssets = resolveViewerAssetsFromManifest(manifest);
  const js = [
    await emittedClientFileRow(clientDir, VIEWER_SOURCE_IDS.content, resolvedAssets.content),
    await emittedClientFileRow(clientDir, VIEWER_SOURCE_IDS.stylesUrl, resolvedAssets.stylesUrl),
  ];
  const css = [await emittedClientFileRow(clientDir, VIEWER_SOURCE_IDS.css, resolvedAssets.css)];
  return {
    js,
    css,
    metadataPath,
    manifestSources: {
      [VIEWER_SOURCE_IDS.content]: resolvedAssets.content,
      [VIEWER_SOURCE_IDS.stylesUrl]: resolvedAssets.stylesUrl,
      [VIEWER_SOURCE_IDS.css]: resolvedAssets.css,
    },
    correlated: js.length === 2 && css.length === 1,
  };
}

function createEntryRecorder(page, origin) {
  const entries = [];
  const requestIds = new WeakMap();
  let nextRequestId = 0;
  page.on('response', (response) => {
    const request = response.request();
    const url = parseUrlSafe(response.url());
    if (!url || url.origin !== origin) return;
    const resourceType = request.resourceType();
    const mimeType = normalizeMime(response.headers()['content-type']);
    const entryClass = entryClassFor(resourceType, mimeType);
    if (entryClass === null) return;
    let requestId = requestIds.get(request);
    if (!requestId) {
      nextRequestId += 1;
      requestId = `r${nextRequestId}`;
      requestIds.set(request, requestId);
    }
    entries.push({
      response,
      requestId,
      url: response.url(),
      resourceType,
      mimeType,
      entryClass,
      status: response.status(),
    });
  });
  return {
    mark() {
      return entries.length;
    },
    async drain(from = 0) {
      const rows = [];
      for (const entry of entries.slice(from)) {
        let decodedBytes = null;
        try {
          decodedBytes = (await entry.response.body()).length;
        } catch {
          decodedBytes = null;
        }
        rows.push({
          requestId: entry.requestId,
          url: entry.url,
          resourceType: entry.resourceType,
          mimeType: entry.mimeType,
          entryClass: entry.entryClass,
          status: entry.status,
          decodedBytes,
        });
      }
      return rows;
    },
  };
}

function createAssetTracker(page, assetPaths) {
  const records = [];
  page.on('request', (request) => {
    const url = parseUrlSafe(request.url());
    if (!url || !assetPaths.has(url.pathname)) return;
    records.push({
      phase: 'request',
      path: url.pathname,
      url: request.url(),
      resourceType: request.resourceType(),
    });
  });
  page.on('response', (response) => {
    const url = parseUrlSafe(response.url());
    if (!url || !assetPaths.has(url.pathname)) return;
    records.push({
      phase: 'response',
      path: url.pathname,
      url: response.url(),
      status: response.status(),
    });
  });
  page.on('requestfailed', (request) => {
    const url = parseUrlSafe(request.url());
    if (!url || !assetPaths.has(url.pathname)) return;
    records.push({
      phase: 'failed',
      path: url.pathname,
      url: request.url(),
      failure: request.failure()?.errorText ?? 'unknown',
    });
  });
  return {
    records,
    requests(path) {
      return records.filter((row) => row.phase === 'request' && (!path || row.path === path));
    },
    responses(path) {
      return records.filter((row) => row.phase === 'response' && (!path || row.path === path));
    },
    failures(path) {
      return records.filter((row) => row.phase === 'failed' && (!path || row.path === path));
    },
  };
}

async function newViewerContext(browser, origin, contextOptions = {}) {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
    serviceWorkers: 'block',
    ...contextOptions,
  });
  const info = {
    nonLoopbackRequests: [],
    browserWrites: [],
    consoleErrors: [],
    pageErrors: [],
    navCount: 0,
  };
  await context.route(NON_LOOPBACK_ROUTE, (route) => {
    pushUnique(info.nonLoopbackRequests, route.request().url());
    route.abort().catch(() => {});
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('request', (request) => {
    const method = request.method();
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      info.browserWrites.push({ method, url: request.url() });
    }
    const url = parseUrlSafe(request.url());
    if (
      url &&
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      !isLoopbackHostname(url.hostname)
    ) {
      pushUnique(info.nonLoopbackRequests, request.url());
    }
  });
  page.on('console', (message) => {
    if (message.type() === 'error') info.consoleErrors.push(message.text().slice(0, 300));
  });
  page.on('pageerror', (error) => {
    info.pageErrors.push(errorMessage(error).slice(0, 300));
  });
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) info.navCount += 1;
  });
  const recorder = createEntryRecorder(page, origin);
  return { context, page, info, recorder };
}

async function installViewerRoute(page, info, handler) {
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = parseUrlSafe(request.url());
    if (
      url &&
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      !isLoopbackHostname(url.hostname)
    ) {
      pushUnique(info.nonLoopbackRequests, request.url());
      await route.abort().catch(() => {});
      return;
    }
    await handler(route, url);
  });
}

async function gotoForViewer(page, origin, info, path, readySelector) {
  const response = await page.goto(`${origin}${path}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60_000,
  });
  if (!response) throw new Error(`missing navigation response for ${path}`);
  const status = response.status();
  // Capture the original HTTP response before waiting for hydration; the
  // live DOM (page.content()) is not the SSR response.
  const html = await response.text();
  await page.waitForLoadState('networkidle', { timeout: 60_000 });
  await page.waitForFunction(
    (selector) => {
      const img = document.querySelector(selector);
      const hasFiber = img && Object.keys(img).some((key) => key.startsWith('__reactFiber$'));
      const router = window.__TSR_ROUTER__;
      return Boolean(hasFiber && router && router.state?.status === 'idle');
    },
    readySelector,
    { timeout: 15_000 }
  );
  // Count navigations after the initial document settles as 1 (non-reload);
  // a visitor-initiated reload makes it 2.
  info.navCount = 1;
  return { status, html };
}

async function gotoHomeForViewer(page, origin, info) {
  return gotoForViewer(
    page,
    origin,
    info,
    '/',
    '[data-home-composition="darkroom-atelier"] section img'
  );
}

async function gotoAboutForViewer(page, origin, info) {
  return gotoForViewer(page, origin, info, '/about', '[data-portfolio-grid] img');
}

function viewerTrigger(page) {
  return page.locator('[data-strip="gallery"]').getByLabel(VIEWER_TRIGGER_LABEL, { exact: true });
}

async function waitForViewerReady(
  page,
  { srcSuffix = VIEWER_SLIDE_SRC, counter = VIEWER_SLIDE_COUNTER } = {}
) {
  await page.waitForSelector('.yarl__portal', { timeout: 10_000 });
  await page.waitForFunction(
    ({ expectedSrc, expectedCounter }) => {
      const portal = document.querySelector('.yarl__portal');
      const current = document.querySelector('.yarl__slide_current');
      const img = current?.querySelector('img.yarl__slide_image');
      const text = (portal?.querySelector('.yarl__counter')?.textContent ?? '')
        .replace(/\s+/g, ' ')
        .trim();
      return Boolean(
        img &&
          (img.getAttribute('src') ?? '').endsWith(expectedSrc) &&
          img.complete &&
          img.naturalWidth > 0 &&
          text === expectedCounter
      );
    },
    { expectedSrc: srcSuffix, expectedCounter: counter },
    { timeout: 10_000 }
  );
}

async function viewerReadyState(page) {
  return page.evaluate(() => {
    const portal = document.querySelector('.yarl__portal');
    const container = document.querySelector('.yarl__container');
    const current = document.querySelector('.yarl__slide_current');
    const img = current?.querySelector('img.yarl__slide_image');
    const portalStyle = portal ? getComputedStyle(portal) : null;
    const containerStyle = container ? getComputedStyle(container) : null;
    const imgStyle = img ? getComputedStyle(img) : null;
    return {
      portalPresent: Boolean(portal),
      portalPosition: portalStyle?.position ?? null,
      containerBackground: containerStyle?.backgroundColor ?? null,
      imageObjectFit: imgStyle?.objectFit ?? null,
      src: img?.getAttribute('src') ?? null,
      alt: img?.getAttribute('alt') ?? null,
      complete: Boolean(img?.complete),
      naturalWidth: img?.naturalWidth ?? 0,
      counter: (portal?.querySelector('.yarl__counter')?.textContent ?? '')
        .replace(/\s+/g, ' ')
        .trim(),
      readyFocusInsidePortal: Boolean(
        portal && document.activeElement && portal.contains(document.activeElement)
      ),
      activeElementClass: document.activeElement?.className ?? null,
      viewerStyleLinks: document.querySelectorAll('link[data-photo-viewer-styles]').length,
    };
  });
}

function viewerStyledOk(state) {
  return (
    state.portalPresent === true &&
    state.portalPosition === 'fixed' &&
    state.imageObjectFit === 'contain' &&
    state.containerBackground !== 'rgba(0, 0, 0, 0)' &&
    state.containerBackground !== 'transparent' &&
    state.containerBackground !== ''
  );
}

async function viewerStatusState(page) {
  return page.evaluate((selector) => {
    const el = document.querySelector(selector);
    if (!el) return null;
    const style = getComputedStyle(el);
    return {
      phase: el.getAttribute('data-photo-viewer-status'),
      text: (el.textContent ?? '').replace(/\s+/g, ' ').trim(),
      position: style.position,
      display: style.display,
      visibility: style.visibility,
      buttons: [...el.querySelectorAll('button')].map((button) => {
        const buttonStyle = getComputedStyle(button);
        return {
          text: (button.textContent ?? '').trim(),
          visible:
            button.getClientRects().length > 0 &&
            buttonStyle.display !== 'none' &&
            buttonStyle.visibility !== 'hidden',
          disabled: button.disabled,
        };
      }),
    };
  }, VIEWER_STATUS_SELECTOR);
}

function hasStatusButton(status, name) {
  return Boolean(
    status?.buttons.some((button) => button.text === name && button.visible && !button.disabled)
  );
}

async function waitForViewerErrorOrPortal(page, timeout = 10_000) {
  await page.waitForFunction(
    () =>
      Boolean(
        document.querySelector('.yarl__portal') ||
          document.querySelector('[data-photo-viewer-status="error"]')
      ),
    null,
    { timeout }
  );
  return page.evaluate(() => ({
    portal: Boolean(document.querySelector('.yarl__portal')),
    error: Boolean(document.querySelector('[data-photo-viewer-status="error"]')),
  }));
}

async function waitForViewerOutcome(page, timeout = 10_000) {
  await page.waitForFunction(
    () =>
      Boolean(
        document.querySelector('.yarl__portal') ||
          document.querySelector('[data-photo-viewer-status="loading"]') ||
          document.querySelector('[data-photo-viewer-status="error"]')
      ),
    null,
    { timeout }
  );
  return page.evaluate(() => ({
    portal: Boolean(document.querySelector('.yarl__portal')),
    loading: Boolean(document.querySelector('[data-photo-viewer-status="loading"]')),
    error: Boolean(document.querySelector('[data-photo-viewer-status="error"]')),
  }));
}

async function waitForErrorWithReload(page, timeout = 10_000) {
  await page.waitForFunction(
    () => {
      if (document.querySelector('.yarl__portal')) return true;
      const status = document.querySelector('[data-photo-viewer-status="error"]');
      if (!status) return false;
      return [...status.querySelectorAll('button')].some(
        (button) => (button.textContent ?? '').trim() === 'Reload page'
      );
    },
    null,
    { timeout }
  );
  return page.evaluate(() => ({
    portal: Boolean(document.querySelector('.yarl__portal')),
    error: Boolean(document.querySelector('[data-photo-viewer-status="error"]')),
  }));
}

async function recordDocumentMarker(page, value = 'unchanged') {
  await page.evaluate((marker) => {
    window.__viewerDocMarker = marker;
  }, value);
}

async function readDocumentMarker(page) {
  return page.evaluate(() => window.__viewerDocMarker ?? null);
}

function focusIsTrigger(page, label = VIEWER_TRIGGER_LABEL) {
  return page.evaluate((expectedLabel) => {
    const el = document.activeElement;
    return (
      el?.tagName === 'BUTTON' &&
      el.getAttribute('aria-label') === expectedLabel &&
      el.isConnected === true
    );
  }, label);
}

function focusIsStatusAction(page, action) {
  return page.evaluate((expectedAction) => {
    const el = document.activeElement;
    return Boolean(
      el?.tagName === 'BUTTON' &&
        el.getAttribute('data-photo-viewer-action') === expectedAction &&
        el.closest('[data-photo-viewer-status]')
    );
  }, action);
}

async function waitForStatusFocus(page, action, timeout = 2000) {
  return waitUntil(() => focusIsStatusAction(page, action), timeout);
}

function finalizeViewerReport(report) {
  const failures = [...report.failures];
  for (const row of report.viewer.cases) {
    if (!row.ok) failures.push(`viewer case ${row.name}: ${row.detail}`);
  }
  if (report.viewer.cases.length === 0) failures.push('no viewer cases were observed');
  if (report.fixture.writeAttempts !== 0) failures.push('zero-write check failed');
  if (report.fixture.unexpectedRequests.length > 0) {
    failures.push(
      `fixture received ${report.fixture.unexpectedRequests.length} unexpected request(s)`
    );
  }
  if (report.buildProfile && !report.buildProfile.optionalTelemetryEnvUnset) {
    failures.push('optional telemetry variables were set in the probe environment');
  }
  if (report.buildProfile && report.buildProfile.envFilesPresent?.length > 0) {
    failures.push('build env files were present; a clean check requires none');
  }
  if (!report.freshBuild?.fresh) failures.push('fresh build was not verified');
  if (!report.cleanup?.ok) {
    if (Array.isArray(report.cleanup?.errors) && report.cleanup.errors.length > 0) {
      for (const cleanupError of report.cleanup.errors) {
        failures.push(`cleanup: ${cleanupError}`);
      }
    } else {
      failures.push('cleanup did not complete cleanly');
    }
  }
  const passed = report.viewer.cases.filter((row) => row.ok).length;
  report.summary = {
    cases: report.viewer.cases.length,
    passed,
    failed: report.viewer.cases.length - passed,
    firstOpenBytes: report.viewer.firstOpenBytes,
    jsRefetch: report.viewer.jsRefetch,
    stylesUrlJsRefetch: report.viewer.stylesUrlJsRefetch,
    zeroWrites: report.fixture.writeAttempts === 0,
    unexpectedFixtureRequests: report.fixture.unexpectedRequests.length,
  };
  report.failures = [...new Set(failures)];
  report.complete = report.failures.length === 0;
}

function finalizeReport(report) {
  const failures = [...report.failures];
  for (const run of report.runs) {
    for (const failure of run.failures) failures.push(`run ${run.index}: ${failure}`);
  }
  const runs = report.runs;
  const completeRuns = runs.filter((run) => run.ok);
  if (runs.length !== SAMPLE_COUNT) {
    failures.push(`expected ${SAMPLE_COUNT} cold samples, got ${runs.length}`);
  }
  if (completeRuns.length !== SAMPLE_COUNT) {
    failures.push(`expected ${SAMPLE_COUNT} complete cold samples, got ${completeRuns.length}`);
  }
  const stability = report.stability ?? {
    assetSetStable: false,
    totalsStable: false,
    differences: ['stability not evaluated'],
  };
  if (!stability.assetSetStable) failures.push('asset set is not stable across samples');
  if (!stability.totalsStable) failures.push('total JS/CSS bytes are not stable across samples');
  for (const difference of stability.differences ?? []) {
    failures.push(`stability: ${difference}`);
  }
  const zeroWrites =
    report.fixture.writeAttempts === 0 && runs.every((run) => run.browserWrites.length === 0);
  if (!zeroWrites) failures.push('zero-write check failed');
  const fixtureMarkersOk =
    runs.length === SAMPLE_COUNT && runs.every((run) => run.fixtureMarkerPresent === true);
  if (!fixtureMarkersOk) failures.push('fixture marker check failed');
  const hydrationOk =
    runs.length === SAMPLE_COUNT &&
    runs.every(
      (run) =>
        run.hydration?.reactFiberAttached === true &&
        run.hydration?.routerPresent === true &&
        run.hydration?.routerStatus === 'idle'
    );
  if (!hydrationOk) failures.push('hydration check failed');
  const heroDecodedOk =
    runs.length === SAMPLE_COUNT && runs.every((run) => run.heroDecoded === true);
  if (!heroDecodedOk) failures.push('decoded hero check failed');
  const jsPositive = runs.length === SAMPLE_COUNT && runs.every((run) => (run.jsBytes ?? 0) > 0);
  const cssPositive = runs.length === SAMPLE_COUNT && runs.every((run) => (run.cssBytes ?? 0) > 0);
  if (!jsPositive) failures.push('JS bytes are not positive in every sample');
  if (!cssPositive) failures.push('CSS bytes are not positive in every sample');
  if (report.buildProfile && !report.buildProfile.optionalTelemetryEnvUnset) {
    failures.push('optional telemetry variables were set in the probe environment');
  }
  if (report.buildProfile && report.buildProfile.envFilesPresent?.length > 0) {
    failures.push('build env files were present; a clean baseline requires none');
  }
  if (!report.freshBuild?.fresh) failures.push('fresh build was not verified');
  if (!report.cleanup?.ok) {
    if (Array.isArray(report.cleanup?.errors) && report.cleanup.errors.length > 0) {
      for (const cleanupError of report.cleanup.errors) {
        failures.push(`cleanup: ${cleanupError}`);
      }
    } else {
      failures.push('cleanup did not complete cleanly');
    }
  }

  const assetSetStable = stability.assetSetStable;
  const totalsStable = stability.totalsStable;
  const summary = {
    samples: runs.length,
    completeSamples: completeRuns.length,
    jsBytes: totalsStable && completeRuns.length === SAMPLE_COUNT ? runs[0].jsBytes : null,
    cssBytes: totalsStable && completeRuns.length === SAMPLE_COUNT ? runs[0].cssBytes : null,
    jsBytesPerRun: runs.map((run) => run.jsBytes),
    cssBytesPerRun: runs.map((run) => run.cssBytes),
    assetSetStable,
    totalsStable,
    fixtureMarkersOk,
    hydrationOk,
    heroDecodedOk,
    zeroWrites,
    unexpectedFixtureRequests: report.fixture.unexpectedRequests.length,
    writeAttempts: report.fixture.writeAttempts,
    nonLoopbackRequests: runs.reduce((sum, run) => sum + run.nonLoopbackRequests.length, 0),
    devResources: runs.reduce((sum, run) => sum + run.devResources.length, 0),
  };
  report.stability = stability;
  report.summary = summary;
  report.failures = [...new Set(failures)];
  report.complete = report.failures.length === 0;
  report.baseline = report.complete
    ? {
        jsBytes: summary.jsBytes,
        cssBytes: summary.cssBytes,
        metric: 'decoded same-origin response body bytes through network idle',
        profile: { ...VIEWPORT, dpr: 1 },
        samples: summary.completeSamples,
        source: 'fresh local production build over isolated loopback fixture',
      }
    : null;
}

async function waitUntil(predicate, timeout = 8000, interval = 50) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await predicate()) return true;
    await sleep(interval);
  }
  return false;
}

async function runViewerWalk({ browser, report, origin, checkout }) {
  const viewerAssets = await collectViewerAssets(checkout);
  const jsPaths = new Set(viewerAssets.js.map((asset) => asset.urlPath));
  const cssPaths = new Set(viewerAssets.css.map((asset) => asset.urlPath));
  const allViewerPaths = new Set([...jsPaths, ...cssPaths]);
  const contentJsPath =
    viewerAssets.js.find((asset) => asset.sourceId === VIEWER_SOURCE_IDS.content)?.urlPath ?? null;
  const stylesUrlJsPath =
    viewerAssets.js.find((asset) => asset.sourceId === VIEWER_SOURCE_IDS.stylesUrl)?.urlPath ??
    null;
  const requestsFor = (tracker, path) => tracker.requests().filter((row) => row.path === path);
  const responsesFor = (tracker, path) => tracker.responses().filter((row) => row.path === path);
  const failuresFor = (tracker, path) => tracker.failures().filter((row) => row.path === path);
  const onceEach = (rows, paths) => {
    if (paths.size === 0 || rows.length !== paths.size) return false;
    const counts = new Map();
    for (const row of rows) {
      const rowPath = row.path ?? pathnameOf(row.url);
      counts.set(rowPath, (counts.get(rowPath) ?? 0) + 1);
    }
    return [...paths].every((path) => counts.get(path) === 1);
  };
  const record = (name, ok, detail) => {
    const row = {
      name,
      ok: Boolean(ok),
      detail: typeof detail === 'string' ? detail : JSON.stringify(detail),
    };
    report.viewer.cases.push(row);
    console.log(`${row.ok ? 'PASS' : 'FAIL'} ${name}: ${row.detail}`);
    return row;
  };
  const runCase = async (scenario, fn) => {
    try {
      await fn();
    } catch (error) {
      record(scenario, false, `error: ${errorMessage(error)}`);
    }
  };

  await runCase('viewer/initial-deferred-boundary', async () => {
    const { context, page, info, recorder } = await newViewerContext(browser, origin);
    try {
      const navigation = await gotoHomeForViewer(page, origin, info);
      const initialRows = await recorder.drain(0);
      const initialTotals = sumEntryRows(initialRows);
      const initial = {
        transfers: initialRows.length,
        jsBytes: initialTotals.jsBytes,
        cssBytes: initialTotals.cssBytes,
        requests: initialRows,
      };
      const initialHtml = navigation.html;
      const mappedPaths = new Set([...jsPaths, ...cssPaths]);
      const pathnameFromAttr = (value) => {
        if (typeof value !== 'string' || value.length === 0) return '';
        try {
          return new URL(value, origin).pathname;
        } catch {
          return '';
        }
      };
      const attrValue = (tag, name) => {
        const match = tag.match(
          new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')
        );
        return match?.slice(1).find((value) => value !== undefined) ?? '';
      };
      const linkTags = [...initialHtml.matchAll(/<link\b[^>]*>/gi)].map((match) => match[0]);
      const scriptTags = [...initialHtml.matchAll(/<script\b[^>]*>/gi)].map((match) => match[0]);
      const htmlViewerLinks = linkTags.filter((tag) =>
        mappedPaths.has(pathnameFromAttr(attrValue(tag, 'href')))
      );
      const htmlViewerPreloads = htmlViewerLinks.filter((tag) =>
        attrValue(tag, 'rel')
          .split(/\s+/)
          .some((token) => token.toLowerCase().includes('preload'))
      );
      const htmlViewerScripts = scriptTags.filter((tag) =>
        mappedPaths.has(pathnameFromAttr(attrValue(tag, 'src')))
      );
      const inlineStyles = [...initialHtml.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(
        (match) => match[1]
      );
      const inlineViewerCssInSsrHtml =
        /data:text\/css/i.test(initialHtml) ||
        inlineStyles.some((style) => style.includes('yarl__'));
      const initialAssetContents = [];
      for (const row of initialRows) {
        const assetPath = pathnameOf(row.url);
        if (!assetPath.startsWith('/assets/')) continue;
        try {
          initialAssetContents.push({
            file: basename(assetPath),
            entryClass: row.entryClass,
            content: await readFile(
              join(checkout, 'apps/landing/dist/client', assetPath.slice(1)),
              'utf8'
            ),
          });
        } catch {
          // Unreadable local asset is reported by the boundary check below.
        }
      }
      const inlineCssInInitialJs = initialAssetContents.filter(
        (asset) =>
          asset.entryClass === 'js' &&
          (asset.content.includes('data:text/css') ||
            asset.content.includes('.yarl__') ||
            asset.content.includes('yarl__'))
      );
      report.viewer.ssr = {
        navigationStatus: navigation.status,
        capturedFrom: 'original navigation response before hydration',
        initialViewerLinks: htmlViewerLinks,
        initialViewerPreloads: htmlViewerPreloads,
        initialViewerScripts: htmlViewerScripts,
        inlineViewerCssInSsrHtml,
        inlineViewerCssInInitialJs: inlineCssInInitialJs.map((asset) => asset.file),
      };
      const deferredStart = recorder.mark();
      const trigger = viewerTrigger(page);
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      await waitForViewerReady(page);
      const deferredRows = await recorder.drain(deferredStart);
      const deferredTotals = sumEntryRows(deferredRows);
      const deferred = {
        transfers: deferredRows.length,
        jsBytes: deferredTotals.jsBytes,
        cssBytes: deferredTotals.cssBytes,
        requests: deferredRows,
      };
      const initialUrls = new Set(initialRows.map((row) => row.url));
      const initialViewer = initialRows.filter((row) => allViewerPaths.has(pathnameOf(row.url)));
      const deferredNew = deferredRows.filter((row) => !initialUrls.has(row.url));
      const deferredViewerJs = deferredNew.filter(
        (row) =>
          jsPaths.has(pathnameOf(row.url)) &&
          row.status >= 200 &&
          row.status < 300 &&
          typeof row.decodedBytes === 'number' &&
          row.decodedBytes > 0
      );
      const deferredViewerCss = deferredNew.filter(
        (row) =>
          cssPaths.has(pathnameOf(row.url)) &&
          row.status >= 200 &&
          row.status < 300 &&
          typeof row.decodedBytes === 'number' &&
          row.decodedBytes > 0
      );
      const firstOpen = sumEntryRows(deferredNew);
      const deferredViewerJsPaths = new Set(deferredViewerJs.map((row) => pathnameOf(row.url)));
      const deferredViewerCssPaths = new Set(deferredViewerCss.map((row) => pathnameOf(row.url)));
      const deferredJsComplete =
        deferredViewerJsPaths.size === jsPaths.size &&
        [...jsPaths].every((path) => deferredViewerJsPaths.has(path)) &&
        deferredViewerCssPaths.size === cssPaths.size &&
        [...cssPaths].every((path) => deferredViewerCssPaths.has(path)) &&
        onceEach(deferredViewerJs, jsPaths) &&
        onceEach(deferredViewerCss, cssPaths);
      report.viewer.emittedAssets = viewerAssets;
      report.viewer.initial = initial;
      report.viewer.deferred = deferred;
      report.viewer.firstOpenBytes = {
        jsBytes: firstOpen.jsBytes,
        cssBytes: firstOpen.cssBytes,
        totalBytes: firstOpen.jsBytes + firstOpen.cssBytes,
        transfers: deferredNew.length,
      };
      const boundaryOk =
        navigation.status === 200 &&
        viewerAssets.js.length === 2 &&
        viewerAssets.css.length === 1 &&
        viewerAssets.correlated &&
        initialViewer.length === 0 &&
        deferredNew.length > 0 &&
        deferredViewerJs.length > 0 &&
        deferredViewerCss.length > 0 &&
        deferredJsComplete;
      record(
        'viewer/deferred-boundary',
        boundaryOk,
        `metadata=${viewerAssets.metadataPath} manifestSources=${JSON.stringify(viewerAssets.manifestSources)} emittedJs=${JSON.stringify(viewerAssets.js)} emittedCss=${JSON.stringify(viewerAssets.css)} correlated=${viewerAssets.correlated} navigationStatus=${navigation.status} initialViewer=${JSON.stringify(initialViewer.map((row) => row.url))} deferredJs=${JSON.stringify(deferredViewerJs.map((row) => row.url))} deferredJsSources=${JSON.stringify([...deferredViewerJsPaths])} deferredCss=${JSON.stringify(deferredViewerCss.map((row) => row.url))} initialJs=${initial.jsBytes} initialCss=${initial.cssBytes}`
      );
      record(
        'viewer/initial-no-viewer-stylesheet',
        navigation.status === 200 &&
          htmlViewerLinks.length === 0 &&
          htmlViewerPreloads.length === 0 &&
          htmlViewerScripts.length === 0 &&
          !inlineViewerCssInSsrHtml &&
          inlineCssInInitialJs.length === 0,
        JSON.stringify({
          navigationStatus: navigation.status,
          initialViewerLinks: htmlViewerLinks,
          initialViewerPreloads: htmlViewerPreloads,
          initialViewerScripts: htmlViewerScripts,
          inlineViewerCssInSsrHtml,
          inlineViewerCssInInitialJs: inlineCssInInitialJs.map((asset) => asset.file),
        })
      );
      const state = await viewerReadyState(page);
      record(
        'viewer/first-open-selected-slide-styled',
        (state.src ?? '').endsWith(VIEWER_SLIDE_SRC) &&
          state.counter === VIEWER_SLIDE_COUNTER &&
          viewerStyledOk(state),
        JSON.stringify(state)
      );
      record(
        'viewer/first-open-ready-focus',
        state.readyFocusInsidePortal === true,
        JSON.stringify({
          readyFocusInsidePortal: state.readyFocusInsidePortal,
          activeElementClass: state.activeElementClass,
        })
      );
      record(
        'viewer/first-open-no-unexpected-network',
        info.nonLoopbackRequests.length === 0 &&
          info.browserWrites.length === 0 &&
          info.pageErrors.length === 0 &&
          info.navCount === 1,
        JSON.stringify({
          nonLoopback: info.nonLoopbackRequests,
          writes: info.browserWrites,
          pageErrors: info.pageErrors,
          consoleErrors: info.consoleErrors,
          navCount: info.navCount,
        })
      );
    } finally {
      await context.close();
    }
  });

  await runCase('viewer/cold-tap-delayed', async () => {
    const { context, page, info } = await newViewerContext(browser, origin, {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const gate = Promise.withResolvers();
    try {
      await gotoHomeForViewer(page, origin, info);
      const tracker = createAssetTracker(page, allViewerPaths);
      let held = 0;
      await installViewerRoute(page, info, async (route, url) => {
        const path = url?.pathname ?? '';
        if (path === contentJsPath && held === 0) {
          held += 1;
          await gate.promise;
          await route.continue().catch(() => {});
          return;
        }
        await route.continue().catch(() => {});
      });
      const trigger = viewerTrigger(page);
      await trigger.scrollIntoViewIfNeeded();
      await trigger.tap();
      await waitForViewerOutcome(page, 8000);
      const pending = await viewerStatusState(page);
      const pendingFocus = await waitForStatusFocus(page, 'cancel');
      const portalWhileHeld = await page.locator('.yarl__portal').count();
      const pendingOk =
        pending?.phase === 'loading' &&
        pending.text.includes('Loading photo…') &&
        hasStatusButton(pending, 'Cancel') &&
        pendingFocus &&
        portalWhileHeld === 0;
      record(
        'viewer/cold-tap-pending-status',
        pendingOk,
        JSON.stringify({ status: pending, pendingFocus, portalWhileHeld, held })
      );
      gate.resolve();
      await waitForViewerReady(page);
      const state = await viewerReadyState(page);
      const jsRequests = tracker.requests().filter((row) => jsPaths.has(row.path));
      const cssRequests = tracker.requests().filter((row) => cssPaths.has(row.path));
      const ok =
        pendingOk &&
        onceEach(jsRequests, jsPaths) &&
        onceEach(cssRequests, cssPaths) &&
        (state.src ?? '').endsWith(VIEWER_SLIDE_SRC) &&
        state.counter === VIEWER_SLIDE_COUNTER &&
        viewerStyledOk(state) &&
        info.navCount === 1 &&
        info.pageErrors.length === 0;
      record(
        'viewer/cold-tap-single-activation',
        ok,
        JSON.stringify({
          pendingOk,
          jsRequests: jsRequests.length,
          cssRequests: cssRequests.length,
          state,
          navCount: info.navCount,
          pageErrors: info.pageErrors,
          consoleErrors: info.consoleErrors,
        })
      );
    } finally {
      gate.resolve();
      await context.close();
    }
  });

  await runCase('viewer/hover-warmup-race', async () => {
    const { context, page, info } = await newViewerContext(browser, origin);
    const gate = Promise.withResolvers();
    try {
      await gotoHomeForViewer(page, origin, info);
      const tracker = createAssetTracker(page, allViewerPaths);
      let held = 0;
      await installViewerRoute(page, info, async (route, url) => {
        const path = url?.pathname ?? '';
        if (path === contentJsPath && held === 0) {
          held += 1;
          await gate.promise;
          await route.continue().catch(() => {});
          return;
        }
        await route.continue().catch(() => {});
      });
      const trigger = viewerTrigger(page);
      await trigger.scrollIntoViewIfNeeded();
      const requestPromise = page.waitForRequest(
        (request) => jsPaths.has(pathnameOf(request.url())),
        { timeout: 4000 }
      );
      await trigger.hover();
      let requestSeen = true;
      try {
        await requestPromise;
      } catch {
        requestSeen = false;
      }
      if (!requestSeen) {
        record(
          'viewer/hover-warmup-no-premature-dialog',
          false,
          'no deferred viewer JS request on pointer hover'
        );
        record('viewer/hover-warmup-no-duplicate-fetch', false, 'warmup request missing');
        record('viewer/hover-warmup-opens-once', false, 'warmup request missing');
        return;
      }
      await page.waitForTimeout(150);
      const premature = await page.evaluate(() => ({
        portal: Boolean(document.querySelector('.yarl__portal')),
        status: Boolean(document.querySelector('[data-photo-viewer-status]')),
      }));
      record(
        'viewer/hover-warmup-no-premature-dialog',
        !premature.portal && !premature.status,
        JSON.stringify(premature)
      );
      await trigger.click();
      await waitForViewerOutcome(page, 5000);
      await page.waitForTimeout(200);
      const jsBeforeRows = tracker.requests().filter((row) => jsPaths.has(row.path));
      const cssBeforeRows = tracker.requests().filter((row) => cssPaths.has(row.path));
      const jsBefore = jsBeforeRows.length;
      const cssBefore = cssBeforeRows.length;
      const statusBefore = await viewerStatusState(page);
      const portalBefore = await page.locator('.yarl__portal').count();
      record(
        'viewer/hover-warmup-no-duplicate-fetch',
        onceEach(jsBeforeRows, jsPaths) &&
          onceEach(cssBeforeRows, cssPaths) &&
          statusBefore?.phase === 'loading' &&
          portalBefore === 0,
        JSON.stringify({ jsBefore, cssBefore, statusBefore, portalBefore, held })
      );
      gate.resolve();
      await waitForViewerReady(page);
      const state = await viewerReadyState(page);
      const jsAllRows = tracker.requests().filter((row) => jsPaths.has(row.path));
      const cssAllRows = tracker.requests().filter((row) => cssPaths.has(row.path));
      const jsAll = jsAllRows.length;
      const cssAll = cssAllRows.length;
      record(
        'viewer/hover-warmup-opens-once',
        onceEach(jsAllRows, jsPaths) &&
          onceEach(cssAllRows, cssPaths) &&
          (state.src ?? '').endsWith(VIEWER_SLIDE_SRC) &&
          state.counter === VIEWER_SLIDE_COUNTER &&
          viewerStyledOk(state) &&
          info.navCount === 1,
        JSON.stringify({ jsAll, cssAll, state, navCount: info.navCount })
      );
    } finally {
      gate.resolve();
      await context.close();
    }
  });

  await runCase('viewer/keyboard-focus-warmup-race', async () => {
    const { context, page, info } = await newViewerContext(browser, origin);
    const gate = Promise.withResolvers();
    try {
      await gotoHomeForViewer(page, origin, info);
      const tracker = createAssetTracker(page, allViewerPaths);
      let held = 0;
      await installViewerRoute(page, info, async (route, url) => {
        const path = url?.pathname ?? '';
        if (path === contentJsPath && held === 0) {
          held += 1;
          await gate.promise;
          await route.continue().catch(() => {});
          return;
        }
        await route.continue().catch(() => {});
      });
      const requestPromise = page.waitForRequest(
        (request) => jsPaths.has(pathnameOf(request.url())),
        { timeout: 6000 }
      );
      let focused = false;
      for (let index = 0; index < 120; index += 1) {
        await page.keyboard.press('Tab');
        if (await focusIsTrigger(page)) {
          focused = true;
          break;
        }
      }
      let requestSeen = focused;
      if (focused) {
        try {
          await requestPromise;
        } catch {
          requestSeen = false;
        }
      } else {
        requestPromise.catch(() => {});
      }
      if (!requestSeen) {
        record(
          'viewer/keyboard-focus-no-premature-dialog',
          false,
          focused
            ? 'no deferred viewer JS request on keyboard focus'
            : 'keyboard focus never reached the gallery trigger'
        );
        record('viewer/keyboard-focus-no-duplicate-fetch', false, 'warmup request missing');
        record('viewer/keyboard-focus-opens-once', false, 'warmup request missing');
        return;
      }
      await page.waitForTimeout(150);
      const premature = await page.evaluate(() => ({
        portal: Boolean(document.querySelector('.yarl__portal')),
        status: Boolean(document.querySelector('[data-photo-viewer-status]')),
      }));
      record(
        'viewer/keyboard-focus-no-premature-dialog',
        !premature.portal && !premature.status,
        JSON.stringify(premature)
      );
      await page.keyboard.press('Enter');
      await waitForViewerOutcome(page, 5000);
      await page.waitForTimeout(200);
      const jsBeforeRows = tracker.requests().filter((row) => jsPaths.has(row.path));
      const cssBeforeRows = tracker.requests().filter((row) => cssPaths.has(row.path));
      const jsBefore = jsBeforeRows.length;
      const cssBefore = cssBeforeRows.length;
      const statusBefore = await viewerStatusState(page);
      const portalBefore = await page.locator('.yarl__portal').count();
      record(
        'viewer/keyboard-focus-no-duplicate-fetch',
        onceEach(jsBeforeRows, jsPaths) &&
          onceEach(cssBeforeRows, cssPaths) &&
          statusBefore?.phase === 'loading' &&
          portalBefore === 0,
        JSON.stringify({ jsBefore, cssBefore, statusBefore, portalBefore, held })
      );
      gate.resolve();
      await waitForViewerReady(page);
      const state = await viewerReadyState(page);
      const jsAllRows = tracker.requests().filter((row) => jsPaths.has(row.path));
      const cssAllRows = tracker.requests().filter((row) => cssPaths.has(row.path));
      const jsAll = jsAllRows.length;
      const cssAll = cssAllRows.length;
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('.yarl__portal'), null, {
        timeout: 5000,
      });
      const focusRestored = await focusIsTrigger(page);
      record(
        'viewer/keyboard-focus-opens-once',
        onceEach(jsAllRows, jsPaths) &&
          onceEach(cssAllRows, cssPaths) &&
          (state.src ?? '').endsWith(VIEWER_SLIDE_SRC) &&
          state.counter === VIEWER_SLIDE_COUNTER &&
          viewerStyledOk(state) &&
          focusRestored &&
          info.navCount === 1,
        JSON.stringify({ jsAll, cssAll, state, focusRestored, navCount: info.navCount })
      );
    } finally {
      gate.resolve();
      await context.close();
    }
  });

  await runCase('viewer/css-recovery', async () => {
    const { context, page, info } = await newViewerContext(browser, origin);
    try {
      await gotoHomeForViewer(page, origin, info);
      const tracker = createAssetTracker(page, allViewerPaths);
      let aborted = false;
      await installViewerRoute(page, info, async (route, url) => {
        const path = url?.pathname ?? '';
        if (cssPaths.has(path) && !aborted) {
          aborted = true;
          await route.abort('failed').catch(() => {});
          return;
        }
        await route.continue().catch(() => {});
      });
      const trigger = viewerTrigger(page);
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      const outcome = await waitForViewerErrorOrPortal(page, 8000);
      const status = await viewerStatusState(page);
      const retryFocus = await waitForStatusFocus(page, 'retry');
      const cssFailures = tracker.failures().filter((row) => cssPaths.has(row.path));
      const failedLinkCount = await page.locator('link[data-photo-viewer-styles]').count();
      const errorUiOk =
        !outcome.portal &&
        outcome.error &&
        status?.phase === 'error' &&
        status.text.includes('Couldn’t load the photo viewer.') &&
        hasStatusButton(status, 'Retry') &&
        hasStatusButton(status, 'Cancel') &&
        !hasStatusButton(status, 'Reload page') &&
        retryFocus &&
        status.position === 'fixed';
      record(
        'viewer/css-failure-error-ui',
        errorUiOk && aborted && cssFailures.length >= 1 && failedLinkCount === 0,
        JSON.stringify({ outcome, status, retryFocus, aborted, cssFailures, failedLinkCount })
      );
      if (!errorUiOk) {
        record(
          'viewer/css-failure-retry-recovers',
          false,
          'error UI absent (no deferred stylesheet boundary)'
        );
        return;
      }
      await recordDocumentMarker(page);
      await page
        .locator(VIEWER_STATUS_SELECTOR)
        .getByRole('button', { name: 'Retry', exact: true })
        .click();
      await waitForViewerReady(page);
      const state = await viewerReadyState(page);
      const marker = await readDocumentMarker(page);
      const cssRequests = tracker.requests().filter((row) => cssPaths.has(row.path));
      const cssSuccess = tracker
        .responses()
        .filter((row) => cssPaths.has(row.path) && row.status >= 200 && row.status < 300);
      const ok =
        cssRequests.length >= 2 &&
        cssSuccess.length >= 1 &&
        cssFailures.length >= 1 &&
        state.viewerStyleLinks === 1 &&
        (state.src ?? '').endsWith(VIEWER_SLIDE_SRC) &&
        state.counter === VIEWER_SLIDE_COUNTER &&
        viewerStyledOk(state) &&
        marker === 'unchanged' &&
        info.navCount === 1;
      record(
        'viewer/css-failure-retry-recovers',
        ok,
        JSON.stringify({
          cssRequests: cssRequests.length,
          cssSuccess: cssSuccess.length,
          cssFailures: cssFailures.length,
          state,
          marker,
          navCount: info.navCount,
        })
      );
    } finally {
      await context.close();
    }
  });

  await runCase('viewer/css-repeated-failure', async () => {
    const { context, page, info } = await newViewerContext(browser, origin);
    try {
      await gotoHomeForViewer(page, origin, info);
      const tracker = createAssetTracker(page, allViewerPaths);
      let abortedCount = 0;
      await installViewerRoute(page, info, async (route, url) => {
        const path = url?.pathname ?? '';
        if (cssPaths.has(path)) {
          abortedCount += 1;
          await route.abort('failed').catch(() => {});
          return;
        }
        await route.continue().catch(() => {});
      });
      const trigger = viewerTrigger(page);
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      const first = await waitForViewerErrorOrPortal(page, 8000);
      const status1 = await viewerStatusState(page);
      const firstOk =
        !first.portal &&
        first.error &&
        hasStatusButton(status1, 'Retry') &&
        hasStatusButton(status1, 'Cancel') &&
        !hasStatusButton(status1, 'Reload page');
      if (!firstOk) {
        record(
          'viewer/css-repeated-failure-no-reload',
          false,
          `first error UI absent: ${JSON.stringify({ first, status1 })}`
        );
        return;
      }
      await page
        .locator(VIEWER_STATUS_SELECTOR)
        .getByRole('button', { name: 'Retry', exact: true })
        .click();
      const secondError = await waitUntil(async () => {
        const failures = tracker.failures().filter((row) => cssPaths.has(row.path)).length;
        const errorCount = await page
          .locator(`${VIEWER_STATUS_SELECTOR}[data-photo-viewer-status="error"]`)
          .count();
        return failures >= 2 && errorCount > 0;
      }, 8000);
      const status2 = await viewerStatusState(page);
      const portalCount = await page.locator('.yarl__portal').count();
      const failedLinkCount = await page.locator('link[data-photo-viewer-styles]').count();
      const secondOk =
        secondError &&
        status2?.phase === 'error' &&
        hasStatusButton(status2, 'Retry') &&
        hasStatusButton(status2, 'Cancel') &&
        !hasStatusButton(status2, 'Reload page') &&
        portalCount === 0 &&
        failedLinkCount === 0;
      await recordDocumentMarker(page);
      await page
        .locator(VIEWER_STATUS_SELECTOR)
        .getByRole('button', { name: 'Cancel', exact: true })
        .click();
      await page.waitForFunction(
        () =>
          !document.querySelector('[data-photo-viewer-status]') &&
          !document.querySelector('.yarl__portal'),
        null,
        { timeout: 5000 }
      );
      const focused = await focusIsTrigger(page);
      const marker = await readDocumentMarker(page);
      const ok =
        firstOk &&
        secondOk &&
        abortedCount >= 2 &&
        focused &&
        marker === 'unchanged' &&
        info.navCount === 1;
      record(
        'viewer/css-repeated-failure-no-reload',
        ok,
        JSON.stringify({
          firstOk,
          secondOk,
          abortedCount,
          cssFailures: tracker.failures().filter((row) => cssPaths.has(row.path)).length,
          status2,
          portalCount,
          focused,
          marker,
          navCount: info.navCount,
        })
      );
    } finally {
      await context.close();
    }
  });

  await runCase('viewer/js-recovery', async () => {
    const { context, page, info } = await newViewerContext(browser, origin);
    try {
      await gotoHomeForViewer(page, origin, info);
      if (!contentJsPath) {
        record('viewer/js-failure-error-ui', false, 'viewer content JS asset missing');
        record('viewer/js-recovery-outcome', false, 'viewer content JS asset missing');
        return;
      }
      const tracker = createAssetTracker(page, allViewerPaths);
      let aborted = false;
      await installViewerRoute(page, info, async (route, url) => {
        const path = url?.pathname ?? '';
        if (path === contentJsPath && !aborted) {
          aborted = true;
          await route.abort('failed').catch(() => {});
          return;
        }
        await route.continue().catch(() => {});
      });
      const trigger = viewerTrigger(page);
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      const outcome = await waitForViewerErrorOrPortal(page, 8000);
      const status = await viewerStatusState(page);
      const retryFocus = await waitForStatusFocus(page, 'retry');
      const jsFailures = failuresFor(tracker, contentJsPath);
      const errorUiOk =
        !outcome.portal &&
        outcome.error &&
        status?.phase === 'error' &&
        status.text.includes('Couldn’t load the photo viewer.') &&
        hasStatusButton(status, 'Retry') &&
        hasStatusButton(status, 'Cancel') &&
        !hasStatusButton(status, 'Reload page') &&
        retryFocus &&
        status.position === 'fixed';
      record(
        'viewer/js-failure-error-ui',
        errorUiOk && aborted && jsFailures.length >= 1,
        JSON.stringify({
          targetPath: contentJsPath,
          outcome,
          status,
          retryFocus,
          aborted,
          jsFailures,
        })
      );
      if (!errorUiOk) {
        record('viewer/js-recovery-outcome', false, 'error UI absent (no deferred JS boundary)');
        return;
      }
      await recordDocumentMarker(page);
      await page.evaluate(() => {
        window.__viewerPhases = [];
        window.__viewerLastPhase =
          document
            .querySelector('[data-photo-viewer-status]')
            ?.getAttribute('data-photo-viewer-status') ?? null;
        window.__viewerPhaseObserver = new MutationObserver(() => {
          const phase =
            document
              .querySelector('[data-photo-viewer-status]')
              ?.getAttribute('data-photo-viewer-status') ?? null;
          if (phase !== window.__viewerLastPhase) {
            window.__viewerLastPhase = phase;
            window.__viewerPhases.push(phase);
          }
        });
        window.__viewerPhaseObserver.observe(document.body, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ['data-photo-viewer-status'],
        });
      });
      await page
        .locator(VIEWER_STATUS_SELECTOR)
        .getByRole('button', { name: 'Retry', exact: true })
        .click();
      const settled = await waitForErrorWithReload(page, 10_000);
      if (settled.portal) {
        await waitForViewerReady(page);
      }
      const jsRequests = requestsFor(tracker, contentJsPath);
      const jsSuccess = responsesFor(tracker, contentJsPath).filter(
        (row) => row.status >= 200 && row.status < 300
      );
      const otherJsSuccess = stylesUrlJsPath
        ? responsesFor(tracker, stylesUrlJsPath).filter(
            (row) => row.status >= 200 && row.status < 300
          ).length
        : 0;
      const marker = await readDocumentMarker(page);
      const phases = await page.evaluate(() => window.__viewerPhases ?? []);
      if (settled.portal) {
        const state = await viewerReadyState(page);
        const ok =
          jsRequests.length >= 2 &&
          jsSuccess.length >= 1 &&
          otherJsSuccess >= 1 &&
          (state.src ?? '').endsWith(VIEWER_SLIDE_SRC) &&
          state.counter === VIEWER_SLIDE_COUNTER &&
          viewerStyledOk(state) &&
          marker === 'unchanged' &&
          info.navCount === 1;
        report.viewer.jsRefetch = {
          status: 'refetched',
          browser: report.browser?.version ?? null,
          targetPath: contentJsPath,
          jsRequests: jsRequests.length,
          jsSuccessResponses: jsSuccess.length,
          phases,
          navigations: info.navCount,
          successfulRefetch: { status: 'verified' },
        };
        record(
          'viewer/js-recovery-outcome',
          ok,
          JSON.stringify({
            branch: 'refetch',
            jsRequests: jsRequests.length,
            jsSuccess: jsSuccess.length,
            otherJsSuccess,
            state,
            marker,
            navCount: info.navCount,
            phases,
          })
        );
      } else {
        const status2 = await viewerStatusState(page);
        const reloadAvailable =
          status2?.phase === 'error' &&
          hasStatusButton(status2, 'Retry') &&
          hasStatusButton(status2, 'Cancel') &&
          hasStatusButton(status2, 'Reload page');
        const stayedClosed =
          settled.portal === false && (await page.locator('.yarl__portal').count()) === 0;
        const cachedRejection =
          jsRequests.length === 1 && jsSuccess.length === 0 && otherJsSuccess >= 1;
        const retryAttemptObserved = phases.some(
          (phase) => phase === 'loading' || phase === 'error'
        );
        const ok =
          reloadAvailable &&
          stayedClosed &&
          cachedRejection &&
          retryAttemptObserved &&
          marker === 'unchanged' &&
          info.navCount === 1;
        report.viewer.jsRefetch = {
          status: 'cached-rejection',
          browser: report.browser?.version ?? null,
          targetPath: contentJsPath,
          jsRequests: jsRequests.length,
          jsSuccessResponses: jsSuccess.length,
          phases,
          navigations: info.navCount,
          cachedRejectionProven: cachedRejection,
          retryAttemptObserved,
          reloadOffered: reloadAvailable,
          successfulRefetch: {
            status: 'pending',
            reason:
              'browser cached the rejected module (no second network transfer); retriable module loading needs a capable browser',
          },
        };
        record(
          'viewer/js-recovery-outcome',
          ok,
          JSON.stringify({
            branch: 'cached-rejection',
            status: status2,
            jsRequests: jsRequests.length,
            jsSuccess: jsSuccess.length,
            otherJsSuccess,
            phases,
            marker,
            navCount: info.navCount,
            cachedRejection,
          })
        );
      }
      await page.evaluate(() => window.__viewerPhaseObserver?.disconnect());
    } finally {
      await context.close();
    }
  });

  await runCase('viewer/styles-url-js-recovery', async () => {
    const { context, page, info } = await newViewerContext(browser, origin);
    try {
      await gotoHomeForViewer(page, origin, info);
      if (!stylesUrlJsPath || !contentJsPath) {
        record(
          'viewer/styles-url-js-failure-ui',
          false,
          'viewer styles URL module not found in emitted assets'
        );
        record(
          'viewer/styles-url-js-recovery',
          false,
          'viewer styles URL module not found in emitted assets'
        );
        return;
      }
      const tracker = createAssetTracker(page, allViewerPaths);
      let aborted = false;
      await installViewerRoute(page, info, async (route, url) => {
        const path = url?.pathname ?? '';
        if (path === stylesUrlJsPath && !aborted) {
          aborted = true;
          await route.abort('failed').catch(() => {});
          return;
        }
        await route.continue().catch(() => {});
      });
      const trigger = viewerTrigger(page);
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      const outcome = await waitForViewerErrorOrPortal(page, 8000);
      const status = await viewerStatusState(page);
      const urlFailures = failuresFor(tracker, stylesUrlJsPath);
      const contentSuccess = responsesFor(tracker, contentJsPath).filter(
        (row) => row.status >= 200 && row.status < 300
      );
      const cssRequestsBeforeRetry = [...cssPaths].reduce(
        (total, path) => total + requestsFor(tracker, path).length,
        0
      );
      const errorUiOk =
        !outcome.portal &&
        outcome.error &&
        status?.phase === 'error' &&
        status.text.includes('Couldn’t load the photo viewer.') &&
        hasStatusButton(status, 'Retry') &&
        hasStatusButton(status, 'Cancel') &&
        !hasStatusButton(status, 'Reload page') &&
        status.position === 'fixed';
      record(
        'viewer/styles-url-js-failure-ui',
        errorUiOk &&
          aborted &&
          urlFailures.length >= 1 &&
          contentSuccess.length >= 1 &&
          cssRequestsBeforeRetry === 0,
        JSON.stringify({
          outcome,
          status,
          aborted,
          urlFailures,
          contentSuccess: contentSuccess.length,
          cssRequestsBeforeRetry,
        })
      );
      if (!errorUiOk) {
        record(
          'viewer/styles-url-js-recovery',
          false,
          'error UI absent (styles URL failure not surfaced)'
        );
        return;
      }
      await recordDocumentMarker(page);
      await page.evaluate(() => {
        window.__viewerPhases = [];
        window.__viewerLastPhase =
          document
            .querySelector('[data-photo-viewer-status]')
            ?.getAttribute('data-photo-viewer-status') ?? null;
        window.__viewerPhaseObserver = new MutationObserver(() => {
          const phase =
            document
              .querySelector('[data-photo-viewer-status]')
              ?.getAttribute('data-photo-viewer-status') ?? null;
          if (phase !== window.__viewerLastPhase) {
            window.__viewerLastPhase = phase;
            window.__viewerPhases.push(phase);
          }
        });
        window.__viewerPhaseObserver.observe(document.body, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ['data-photo-viewer-status'],
        });
      });
      await page
        .locator(VIEWER_STATUS_SELECTOR)
        .getByRole('button', { name: 'Retry', exact: true })
        .click();
      const settled = await waitUntil(async () => {
        if ((await page.locator('.yarl__portal').count()) > 0) return true;
        const current = await viewerStatusState(page);
        return current?.phase === 'error' && hasStatusButton(current, 'Reload page');
      }, 8000);
      const statusAfter = await viewerStatusState(page);
      const portalAfter = await page.locator('.yarl__portal').count();
      const marker = await readDocumentMarker(page);
      const phases = await page.evaluate(() => window.__viewerPhases ?? []);
      const urlRequests = requestsFor(tracker, stylesUrlJsPath);
      const urlSuccess = responsesFor(tracker, stylesUrlJsPath).filter(
        (row) => row.status >= 200 && row.status < 300
      );
      if (portalAfter > 0) {
        await waitForViewerReady(page);
        const state = await viewerReadyState(page);
        const ok =
          settled &&
          urlRequests.length >= 2 &&
          urlSuccess.length >= 1 &&
          (state.src ?? '').endsWith(VIEWER_SLIDE_SRC) &&
          state.counter === VIEWER_SLIDE_COUNTER &&
          viewerStyledOk(state) &&
          marker === 'unchanged' &&
          info.navCount === 1;
        report.viewer.stylesUrlJsRefetch = {
          status: 'refetched',
          browser: report.browser?.version ?? null,
          targetPath: stylesUrlJsPath,
          requests: urlRequests.length,
          successResponses: urlSuccess.length,
          phases,
          navigations: info.navCount,
          successfulRefetch: { status: 'verified' },
        };
        record(
          'viewer/styles-url-js-recovery',
          ok,
          JSON.stringify({
            branch: 'refetch',
            urlRequests: urlRequests.length,
            urlSuccess: urlSuccess.length,
            state,
            marker,
            navCount: info.navCount,
            phases,
          })
        );
      } else {
        const retryAttemptObserved = phases.some(
          (phase) => phase === 'loading' || phase === 'error'
        );
        const reloadAvailable =
          statusAfter?.phase === 'error' &&
          hasStatusButton(statusAfter, 'Retry') &&
          hasStatusButton(statusAfter, 'Cancel') &&
          hasStatusButton(statusAfter, 'Reload page');
        const cachedRejection = urlRequests.length === 1 && urlSuccess.length === 0;
        const ok =
          settled &&
          reloadAvailable &&
          cachedRejection &&
          retryAttemptObserved &&
          portalAfter === 0 &&
          marker === 'unchanged' &&
          info.navCount === 1;
        report.viewer.stylesUrlJsRefetch = {
          status: 'cached-rejection',
          browser: report.browser?.version ?? null,
          targetPath: stylesUrlJsPath,
          requests: urlRequests.length,
          successResponses: urlSuccess.length,
          phases,
          navigations: info.navCount,
          cachedRejectionProven: cachedRejection,
          retryAttemptObserved,
          reloadOffered: reloadAvailable,
          successfulRefetch: {
            status: 'pending',
            reason:
              'browser cached the rejected module (no second network transfer); retriable module loading needs a capable browser',
          },
        };
        record(
          'viewer/styles-url-js-recovery',
          ok,
          JSON.stringify({
            branch: 'cached-rejection',
            settled,
            statusAfter,
            urlRequests: urlRequests.length,
            urlSuccess: urlSuccess.length,
            phases,
            marker,
            navCount: info.navCount,
            cachedRejection,
            retryAttemptObserved,
            reloadAvailable,
          })
        );
      }
      if (
        (await page
          .locator(`${VIEWER_STATUS_SELECTOR}[data-photo-viewer-status="error"]`)
          .count()) > 0
      ) {
        await page
          .locator(VIEWER_STATUS_SELECTOR)
          .getByRole('button', { name: 'Cancel', exact: true })
          .click();
        await page.waitForFunction(
          () =>
            !document.querySelector('[data-photo-viewer-status]') &&
            !document.querySelector('.yarl__portal'),
          null,
          { timeout: 5000 }
        );
        const focused = await focusIsTrigger(page);
        const markerAfterCancel = await readDocumentMarker(page);
        record(
          'viewer/styles-url-js-cancel',
          focused && markerAfterCancel === 'unchanged' && info.navCount === 1,
          JSON.stringify({ focused, marker: markerAfterCancel, navCount: info.navCount })
        );
      }
      await page.evaluate(() => window.__viewerPhaseObserver?.disconnect());
    } finally {
      await context.close();
    }
  });

  await runCase('viewer/styles-url-last-resort-reload', async () => {
    const { context, page, info } = await newViewerContext(browser, origin);
    try {
      await gotoHomeForViewer(page, origin, info);
      if (!stylesUrlJsPath || !contentJsPath) {
        record(
          'viewer/styles-url-last-resort-reload',
          false,
          'viewer styles URL module not found in emitted assets'
        );
        return;
      }
      let abortedCount = 0;
      await installViewerRoute(page, info, async (route, url) => {
        const path = url?.pathname ?? '';
        if (path === stylesUrlJsPath) {
          abortedCount += 1;
          await route.abort('failed').catch(() => {});
          return;
        }
        await route.continue().catch(() => {});
      });
      const trigger = viewerTrigger(page);
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      const first = await waitForViewerErrorOrPortal(page, 8000);
      const status1 = await viewerStatusState(page);
      const initialOk =
        !first.portal &&
        first.error &&
        hasStatusButton(status1, 'Retry') &&
        hasStatusButton(status1, 'Cancel') &&
        !hasStatusButton(status1, 'Reload page');
      if (!initialOk) {
        record(
          'viewer/styles-url-last-resort-reload',
          false,
          `initial error UI absent: ${JSON.stringify({ first, status1 })}`
        );
        return;
      }
      await page
        .locator(VIEWER_STATUS_SELECTOR)
        .getByRole('button', { name: 'Retry', exact: true })
        .click();
      const ready = await waitUntil(async () => {
        const current = await viewerStatusState(page);
        return (
          current?.phase === 'error' &&
          hasStatusButton(current, 'Retry') &&
          hasStatusButton(current, 'Cancel') &&
          hasStatusButton(current, 'Reload page')
        );
      }, 8000);
      if (!ready) {
        record(
          'viewer/styles-url-last-resort-reload',
          false,
          `Reload page never appeared after explicit JS retry: ${JSON.stringify(await viewerStatusState(page))}`
        );
        return;
      }
      const noNavBefore = info.navCount === 1;
      await recordDocumentMarker(page);
      const reloadButton = page
        .locator(VIEWER_STATUS_SELECTOR)
        .getByRole('button', { name: 'Reload page', exact: true });
      const navPromise = page.waitForEvent('framenavigated', {
        predicate: (frame) => frame === page.mainFrame(),
        timeout: 10_000,
      });
      await reloadButton.click();
      await navPromise;
      await page.waitForLoadState('domcontentloaded', { timeout: 15_000 }).catch(() => {});
      await page.waitForTimeout(1200);
      const marker = await readDocumentMarker(page);
      const portalAfter = await page.locator('.yarl__portal').count();
      const statusAfter = await page.locator(VIEWER_STATUS_SELECTOR).count();
      const ok =
        ready &&
        noNavBefore &&
        abortedCount >= 1 &&
        info.navCount === 2 &&
        marker === null &&
        portalAfter === 0 &&
        statusAfter === 0;
      record(
        'viewer/styles-url-last-resort-reload',
        ok,
        JSON.stringify({
          ready,
          noNavBefore,
          abortedCount,
          navCount: info.navCount,
          marker,
          portalAfter,
          statusAfter,
        })
      );
    } finally {
      await context.close();
    }
  });

  await runCase('viewer/selection-race-during-load', async () => {
    const { context, page, info } = await newViewerContext(browser, origin);
    const gate = Promise.withResolvers();
    try {
      await gotoHomeForViewer(page, origin, info);
      let held = 0;
      await installViewerRoute(page, info, async (route, url) => {
        const path = url?.pathname ?? '';
        if (path === contentJsPath && held === 0) {
          held += 1;
          await gate.promise;
          await route.continue().catch(() => {});
          return;
        }
        await route.continue().catch(() => {});
      });
      const trigger = viewerTrigger(page);
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      await waitForViewerOutcome(page, 5000);
      const loading = await viewerStatusState(page);
      const pendingOk =
        loading?.phase === 'loading' &&
        held === 1 &&
        (await page.locator('.yarl__portal').count()) === 0;
      if (!pendingOk) {
        record(
          'viewer/selection-race-during-load',
          false,
          `pending state absent: ${JSON.stringify({ loading, held })}`
        );
        return;
      }
      await page.evaluate(() => {
        const buttons = [...document.querySelectorAll('[data-strip="gallery"] button')];
        const target = buttons.find(
          (button) => button.getAttribute('aria-label') === 'Graduation 5'
        );
        target?.click();
      });
      gate.resolve();
      await waitForViewerReady(page, { srcSuffix: 'frame45.png', counter: '5 / 6' });
      const state = await viewerReadyState(page);
      await page.keyboard.press('Escape');
      await page.waitForFunction(
        () =>
          !document.querySelector('.yarl__portal') &&
          !document.querySelector('[data-photo-viewer-status]'),
        null,
        { timeout: 5000 }
      );
      const secondFocusRestored = await waitUntil(() => focusIsTrigger(page, 'Graduation 5'), 2000);
      const ok =
        (state.src ?? '').endsWith('frame45.png') &&
        state.counter === '5 / 6' &&
        viewerStyledOk(state) &&
        secondFocusRestored &&
        info.navCount === 1;
      record(
        'viewer/selection-race-during-load',
        ok,
        JSON.stringify({ state, secondFocusRestored, navCount: info.navCount })
      );
    } finally {
      gate.resolve();
      await context.close();
    }
  });

  await runCase('viewer/about-filter-change-during-load', async () => {
    const { context, page, info } = await newViewerContext(browser, origin);
    const gate = Promise.withResolvers();
    try {
      await gotoAboutForViewer(page, origin, info);
      let held = 0;
      await installViewerRoute(page, info, async (route, url) => {
        const path = url?.pathname ?? '';
        if (path === contentJsPath && held === 0) {
          held += 1;
          await gate.promise;
          await route.continue().catch(() => {});
          return;
        }
        await route.continue().catch(() => {});
      });
      const allTabPressed = await page
        .locator('[data-gallery-tabs] button')
        .first()
        .getAttribute('aria-pressed');
      const trigger = page
        .locator('[data-portfolio-grid]')
        .getByRole('button', { name: 'Graduation 2', exact: true });
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      await waitForViewerOutcome(page, 5000);
      const loading = await viewerStatusState(page);
      const pendingOk =
        loading?.phase === 'loading' &&
        held === 1 &&
        allTabPressed === 'true' &&
        (await page.locator('.yarl__portal').count()) === 0;
      if (!pendingOk) {
        record(
          'viewer/about-filter-change-during-load',
          false,
          `pending state absent: ${JSON.stringify({ loading, held, allTabPressed })}`
        );
        return;
      }
      await page
        .locator('[data-gallery-tabs]')
        .getByRole('button', { name: 'Family', exact: true })
        .click();
      const filtered = await waitUntil(() => {
        return page.evaluate(() => {
          const tabs = [...document.querySelectorAll('[data-gallery-tabs] button')];
          const pressed = tabs
            .filter((button) => button.getAttribute('aria-pressed') === 'true')
            .map((button) => (button.textContent ?? '').trim());
          const buttons = [...document.querySelectorAll('[data-portfolio-grid] button')];
          const labels = buttons.map(
            (button) => button.querySelector('img')?.getAttribute('alt') ?? ''
          );
          return (
            pressed.length === 1 &&
            pressed[0] === 'Family' &&
            labels.length === 3 &&
            labels[0] === 'Graduation 4' &&
            labels[2] === 'Graduation 6'
          );
        });
      }, 5000);
      gate.resolve();
      await page.waitForSelector('.yarl__portal', { timeout: 10_000 });
      await page.waitForFunction(
        () => {
          const img = document.querySelector('.yarl__slide_current img.yarl__slide_image');
          return Boolean(img?.complete && img.naturalWidth > 0);
        },
        null,
        { timeout: 10_000 }
      );
      const state = await viewerReadyState(page);
      const correctPhoto =
        (state.src ?? '').endsWith('frame42.png') &&
        state.counter === '2 / 6' &&
        viewerStyledOk(state);
      await page.keyboard.press('Escape');
      await page.waitForFunction(
        () =>
          !document.querySelector('.yarl__portal') &&
          !document.querySelector('[data-photo-viewer-status]'),
        null,
        { timeout: 5000 }
      );
      const ok = pendingOk && filtered && correctPhoto && info.navCount === 1;
      record(
        'viewer/about-filter-change-during-load',
        ok,
        JSON.stringify({ pendingOk, filtered, state, correctPhoto, navCount: info.navCount })
      );
    } finally {
      gate.resolve();
      await context.close();
    }
  });

  await runCase('viewer/warmup-failure-silent', async () => {
    const { context, page, info } = await newViewerContext(browser, origin);
    try {
      await gotoHomeForViewer(page, origin, info);
      const tracker = createAssetTracker(page, allViewerPaths);
      let abortedCount = 0;
      await installViewerRoute(page, info, async (route, url) => {
        const path = url?.pathname ?? '';
        if (jsPaths.has(path)) {
          abortedCount += 1;
          await route.abort('failed').catch(() => {});
          return;
        }
        await route.continue().catch(() => {});
      });
      const trigger = viewerTrigger(page);
      await trigger.scrollIntoViewIfNeeded();
      await trigger.hover();
      await trigger.focus();
      await page.waitForTimeout(700);
      const ui = await page.evaluate(() => ({
        portal: Boolean(document.querySelector('.yarl__portal')),
        status: Boolean(document.querySelector('[data-photo-viewer-status]')),
        reload: [...document.querySelectorAll('button')].some(
          (button) => (button.textContent ?? '').trim() === 'Reload page'
        ),
      }));
      const failedJsPaths = new Set(
        tracker
          .failures()
          .filter((row) => jsPaths.has(row.path))
          .map((row) => row.path)
      );
      const allJsFailed = [...jsPaths].every((path) => failedJsPaths.has(path));
      const ok =
        allJsFailed &&
        abortedCount >= jsPaths.size &&
        !ui.portal &&
        !ui.status &&
        !ui.reload &&
        info.navCount === 1 &&
        info.pageErrors.length === 0;
      record(
        'viewer/warmup-failure-silent',
        ok,
        JSON.stringify({
          abortedCount,
          failedJsPaths: [...failedJsPaths],
          ...ui,
          navCount: info.navCount,
          pageErrors: info.pageErrors,
        })
      );
    } finally {
      await context.close();
    }
  });

  await runCase('viewer/last-resort-cancel', async () => {
    const { context, page, info } = await newViewerContext(browser, origin);
    try {
      await gotoHomeForViewer(page, origin, info);
      let abortedCount = 0;
      await installViewerRoute(page, info, async (route, url) => {
        const path = url?.pathname ?? '';
        if (jsPaths.has(path)) {
          abortedCount += 1;
          await route.abort('failed').catch(() => {});
          return;
        }
        await route.continue().catch(() => {});
      });
      const trigger = viewerTrigger(page);
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      const first = await waitForViewerErrorOrPortal(page, 8000);
      const status1 = await viewerStatusState(page);
      const initialOk =
        !first.portal &&
        first.error &&
        hasStatusButton(status1, 'Retry') &&
        hasStatusButton(status1, 'Cancel') &&
        !hasStatusButton(status1, 'Reload page');
      if (!initialOk) {
        record(
          'viewer/last-resort-cancel',
          false,
          `initial error UI absent: ${JSON.stringify({ first, status1 })}`
        );
        return;
      }
      await page
        .locator(VIEWER_STATUS_SELECTOR)
        .getByRole('button', { name: 'Retry', exact: true })
        .click();
      await waitForErrorWithReload(page, 10_000);
      const ready = await waitUntil(async () => {
        const status = await viewerStatusState(page);
        return (
          status?.phase === 'error' &&
          hasStatusButton(status, 'Retry') &&
          hasStatusButton(status, 'Cancel') &&
          hasStatusButton(status, 'Reload page')
        );
      }, 10_000);
      const status2 = await viewerStatusState(page);
      const noNavBefore = info.navCount === 1;
      await recordDocumentMarker(page);
      await page
        .locator(VIEWER_STATUS_SELECTOR)
        .getByRole('button', { name: 'Cancel', exact: true })
        .click();
      await page.waitForFunction(
        () =>
          !document.querySelector('[data-photo-viewer-status]') &&
          !document.querySelector('.yarl__portal'),
        null,
        { timeout: 5000 }
      );
      const marker = await readDocumentMarker(page);
      const focused = await focusIsTrigger(page);
      // Dismissal resets retry state for the next opening: the reopened
      // failure shows Retry/Cancel again and never a stale Reload page.
      await trigger.click();
      const reopened = await waitForViewerErrorOrPortal(page, 8000);
      const status3 = await viewerStatusState(page);
      const resetOk =
        !reopened.portal &&
        reopened.error &&
        hasStatusButton(status3, 'Retry') &&
        hasStatusButton(status3, 'Cancel') &&
        !hasStatusButton(status3, 'Reload page');
      if (resetOk) {
        await page
          .locator(VIEWER_STATUS_SELECTOR)
          .getByRole('button', { name: 'Cancel', exact: true })
          .click();
        await page.waitForFunction(
          () =>
            !document.querySelector('[data-photo-viewer-status]') &&
            !document.querySelector('.yarl__portal'),
          null,
          { timeout: 5000 }
        );
      }
      const focusedAgain = resetOk ? await focusIsTrigger(page) : false;
      const ok =
        ready &&
        noNavBefore &&
        abortedCount >= 1 &&
        marker === 'unchanged' &&
        focused &&
        resetOk &&
        focusedAgain &&
        info.navCount === 1;
      record(
        'viewer/last-resort-cancel',
        ok,
        JSON.stringify({
          ready,
          noNavBefore,
          abortedCount,
          marker,
          focused,
          resetOk,
          focusedAgain,
          navCount: info.navCount,
          status2,
          status3,
        })
      );
    } finally {
      await context.close();
    }
  });

  await runCase('viewer/last-resort-reload', async () => {
    const { context, page, info } = await newViewerContext(browser, origin);
    try {
      await gotoHomeForViewer(page, origin, info);
      let abortedCount = 0;
      await installViewerRoute(page, info, async (route, url) => {
        const path = url?.pathname ?? '';
        if (jsPaths.has(path)) {
          abortedCount += 1;
          await route.abort('failed').catch(() => {});
          return;
        }
        await route.continue().catch(() => {});
      });
      const trigger = viewerTrigger(page);
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      const first = await waitForViewerErrorOrPortal(page, 8000);
      const status1 = await viewerStatusState(page);
      const initialOk =
        !first.portal &&
        first.error &&
        hasStatusButton(status1, 'Retry') &&
        hasStatusButton(status1, 'Cancel') &&
        !hasStatusButton(status1, 'Reload page');
      if (!initialOk) {
        record(
          'viewer/last-resort-reload',
          false,
          `initial error UI absent: ${JSON.stringify({ first, status1 })}`
        );
        return;
      }
      await page
        .locator(VIEWER_STATUS_SELECTOR)
        .getByRole('button', { name: 'Retry', exact: true })
        .click();
      await waitForErrorWithReload(page, 10_000);
      const ready = await waitUntil(async () => {
        const status = await viewerStatusState(page);
        return (
          status?.phase === 'error' &&
          hasStatusButton(status, 'Retry') &&
          hasStatusButton(status, 'Cancel') &&
          hasStatusButton(status, 'Reload page')
        );
      }, 10_000);
      const noNavBefore = info.navCount === 1;
      if (!ready) {
        record('viewer/last-resort-reload', false, 'Reload page action never became available');
        return;
      }
      await recordDocumentMarker(page);
      const reloadButton = page
        .locator(VIEWER_STATUS_SELECTOR)
        .getByRole('button', { name: 'Reload page', exact: true });
      const navPromise = page.waitForEvent('framenavigated', {
        predicate: (frame) => frame === page.mainFrame(),
        timeout: 10_000,
      });
      await reloadButton.click();
      await navPromise;
      await page.waitForLoadState('domcontentloaded', { timeout: 15_000 }).catch(() => {});
      await page.waitForTimeout(1200);
      const marker = await readDocumentMarker(page);
      const portalAfter = await page.locator('.yarl__portal').count();
      const statusAfter = await page.locator(VIEWER_STATUS_SELECTOR).count();
      const ok =
        noNavBefore &&
        abortedCount >= 1 &&
        info.navCount === 2 &&
        marker === null &&
        portalAfter === 0 &&
        statusAfter === 0;
      record(
        'viewer/last-resort-reload',
        ok,
        JSON.stringify({
          ready,
          noNavBefore,
          abortedCount,
          navCount: info.navCount,
          marker,
          portalAfter,
          statusAfter,
        })
      );
    } finally {
      await context.close();
    }
  });

  await runCase('viewer/hold-escape-no-late-portal', async () => {
    const { context, page, info } = await newViewerContext(browser, origin);
    const gate = Promise.withResolvers();
    try {
      await gotoHomeForViewer(page, origin, info);
      const tracker = createAssetTracker(page, allViewerPaths);
      let held = 0;
      await installViewerRoute(page, info, async (route, url) => {
        const path = url?.pathname ?? '';
        if (path === contentJsPath && held === 0) {
          held += 1;
          await gate.promise;
          await route.continue().catch(() => {});
          return;
        }
        await route.continue().catch(() => {});
      });
      const trigger = viewerTrigger(page);
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      await waitForViewerOutcome(page, 5000);
      const loading = await viewerStatusState(page);
      const loadingShown =
        loading?.phase === 'loading' &&
        hasStatusButton(loading, 'Cancel') &&
        (await page.locator('.yarl__portal').count()) === 0;
      if (!loadingShown) {
        record(
          'viewer/hold-escape-no-late-portal',
          false,
          `loading state not shown: ${JSON.stringify(loading)}`
        );
        return;
      }
      await page.keyboard.press('Escape');
      await page.waitForFunction(
        () =>
          !document.querySelector('[data-photo-viewer-status]') &&
          !document.querySelector('.yarl__portal'),
        null,
        { timeout: 5000 }
      );
      const focusRestored = await focusIsTrigger(page);
      gate.resolve();
      await page.waitForTimeout(900);
      const after = await page.evaluate(() => ({
        portal: Boolean(document.querySelector('.yarl__portal')),
        status: Boolean(document.querySelector('[data-photo-viewer-status]')),
        activeLabel: document.activeElement?.getAttribute('aria-label') ?? null,
      }));
      const ok =
        loadingShown &&
        focusRestored &&
        !after.portal &&
        !after.status &&
        after.activeLabel === VIEWER_TRIGGER_LABEL &&
        info.navCount === 1 &&
        held === 1;
      record(
        'viewer/hold-escape-no-late-portal',
        ok,
        JSON.stringify({
          loadingShown,
          focusRestored,
          after,
          navCount: info.navCount,
          held,
          jsRequests: tracker.requests().filter((row) => jsPaths.has(row.path)).length,
        })
      );
    } finally {
      gate.resolve();
      await context.close();
    }
  });

  await runCase('viewer/hold-cancel-no-late-portal', async () => {
    const { context, page, info } = await newViewerContext(browser, origin);
    const gate = Promise.withResolvers();
    try {
      await gotoHomeForViewer(page, origin, info);
      let held = 0;
      await installViewerRoute(page, info, async (route, url) => {
        const path = url?.pathname ?? '';
        if (path === contentJsPath && held === 0) {
          held += 1;
          await gate.promise;
          await route.continue().catch(() => {});
          return;
        }
        await route.continue().catch(() => {});
      });
      const trigger = viewerTrigger(page);
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      await waitForViewerOutcome(page, 5000);
      const loading = await viewerStatusState(page);
      const loadingShown =
        loading?.phase === 'loading' &&
        hasStatusButton(loading, 'Cancel') &&
        (await page.locator('.yarl__portal').count()) === 0;
      if (!loadingShown) {
        record(
          'viewer/hold-cancel-no-late-portal',
          false,
          `loading state not shown: ${JSON.stringify(loading)}`
        );
        return;
      }
      await page
        .locator(VIEWER_STATUS_SELECTOR)
        .getByRole('button', { name: 'Cancel', exact: true })
        .click();
      await page.waitForFunction(
        () =>
          !document.querySelector('[data-photo-viewer-status]') &&
          !document.querySelector('.yarl__portal'),
        null,
        { timeout: 5000 }
      );
      const focusRestored = await focusIsTrigger(page);
      gate.resolve();
      await page.waitForTimeout(900);
      const after = await page.evaluate(() => ({
        portal: Boolean(document.querySelector('.yarl__portal')),
        status: Boolean(document.querySelector('[data-photo-viewer-status]')),
        activeLabel: document.activeElement?.getAttribute('aria-label') ?? null,
      }));
      const ok =
        loadingShown &&
        focusRestored &&
        !after.portal &&
        !after.status &&
        after.activeLabel === VIEWER_TRIGGER_LABEL &&
        info.navCount === 1 &&
        held === 1;
      record(
        'viewer/hold-cancel-no-late-portal',
        ok,
        JSON.stringify({ loadingShown, focusRestored, after, navCount: info.navCount, held })
      );
    } finally {
      gate.resolve();
      await context.close();
    }
  });

  await runCase('viewer/hold-navigation-no-late-portal', async () => {
    const { context, page, info } = await newViewerContext(browser, origin);
    const gate = Promise.withResolvers();
    try {
      await gotoHomeForViewer(page, origin, info);
      let held = 0;
      await installViewerRoute(page, info, async (route, url) => {
        const path = url?.pathname ?? '';
        if (path === contentJsPath && held === 0) {
          held += 1;
          await gate.promise;
          await route.continue().catch(() => {});
          return;
        }
        await route.continue().catch(() => {});
      });
      const trigger = viewerTrigger(page);
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      await waitForViewerOutcome(page, 5000);
      const loading = await viewerStatusState(page);
      const loadingShown =
        loading?.phase === 'loading' &&
        hasStatusButton(loading, 'Cancel') &&
        (await page.locator('.yarl__portal').count()) === 0;
      if (!loadingShown) {
        record(
          'viewer/hold-navigation-no-late-portal',
          false,
          `loading state not shown: ${JSON.stringify(loading)}`
        );
        return;
      }
      await page.evaluate(() => {
        window.__viewerAwayMarker = 'same-document';
      });
      await page.locator('header a[href="/about"]:visible').first().click();
      await page.waitForFunction(
        () =>
          location.pathname === '/about' &&
          !document.querySelector('[data-photo-viewer-status]') &&
          !document.querySelector('.yarl__portal'),
        null,
        { timeout: 10_000 }
      );
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
      const statusGone =
        (await page.locator(VIEWER_STATUS_SELECTOR).count()) === 0 &&
        (await page.locator('.yarl__portal').count()) === 0;
      gate.resolve();
      await page.waitForTimeout(900);
      const after = await page.evaluate(() => ({
        portal: Boolean(document.querySelector('.yarl__portal')),
        status: Boolean(document.querySelector('[data-photo-viewer-status]')),
        path: location.pathname,
        activeLabel: document.activeElement?.getAttribute('aria-label') ?? null,
        homeGalleryConnected: Boolean(document.querySelector('[data-strip="gallery"]')),
        sameDocument: window.__viewerAwayMarker === 'same-document',
      }));
      const ok =
        loadingShown &&
        statusGone &&
        !after.portal &&
        !after.status &&
        after.path === '/about' &&
        after.homeGalleryConnected === false &&
        after.sameDocument === true &&
        held === 1;
      record(
        'viewer/hold-navigation-no-late-portal',
        ok,
        JSON.stringify({ loadingShown, statusGone, after, navCount: info.navCount, held })
      );
    } finally {
      gate.resolve();
      await context.close();
    }
  });
}

async function runProbe(options) {
  const report = createEmptyReport(options);
  const owned = { wrangler: null, browser: null, fixture: null, stagingDir: null };
  const teardown = () => teardownOwned(owned);
  installSignalHandlers(owned, teardown);
  let fixture = null;

  try {
    report.revision = await collectRevision(options.checkout);
    report.buildProfile = await collectBuildProfile(options.checkout);
    if (!report.buildProfile.optionalTelemetryEnvUnset) {
      throw new Error(
        `optional telemetry variables must be unset: ${report.buildProfile.optionalTelemetryEnvPresent.join(', ')}`
      );
    }
    if (report.buildProfile.envFilesPresent.length > 0) {
      throw new Error(
        `build env files present (refusing dirty baseline): ${report.buildProfile.envFilesPresent.join(', ')}`
      );
    }
    const wranglerBin = join(options.checkout, 'apps/landing/node_modules/.bin/wrangler');
    if (!(await pathExists(wranglerBin))) {
      throw new Error('landing workspace wrangler binary is missing');
    }
    report.freshBuild = await collectFreshBuild(options.checkout, report.buildProfile);

    const stubOrigin = report.stubOrigin;
    await assertPortFree(options.port);
    report.workerPortPreflight = 'free before wrangler launch';
    fixture = createFixture(stubOrigin, { aboutCategories: options.viewer });
    owned.fixture = fixture;
    const expectedFixturePaths = [...EXPECTED_API_PATHS].sort();
    if (JSON.stringify(fixture.apiPaths) !== JSON.stringify(expectedFixturePaths)) {
      throw new Error(
        `fixture home reads changed: expected ${expectedFixturePaths.join(', ')}; got ${fixture.apiPaths.join(', ')}`
      );
    }
    report.fixture.identity = fixture.identity;
    report.fixture.expectedApiPaths = [...fixture.apiPaths];
    report.fixture.expectedImagePaths = [...fixture.imagePaths];
    report.fixture.expectedImageCount = fixture.imagePaths.length;
    await fixture.listen(report.stubPort);

    const staging = await stageBuiltWorker(options.checkout, report.freshBuild, stubOrigin);
    owned.stagingDir = staging.directory;
    report.staging = {
      directoryKind: 'disposable temp outside checkout',
      outsideCheckout: staging.outsideCheckout,
      configRelative: staging.configRelative,
      configSha256: staging.configSha256,
      resolvedEntryRelative: staging.resolvedEntryRelative,
      resolvedAssetsRelative: staging.resolvedAssetsRelative,
      removedRedirectFields: staging.removedRedirectFields,
      serviceBindingsRemoved: staging.serviceBindingsRemoved,
      vars: staging.vars,
      stagedClientAssetFiles: staging.stagedClientAssetFiles,
      stagedEnvOrDevVarsFiles: staging.stagedEnvOrDevVarsFiles,
      configBindingsRemaining: staging.configBindingsRemaining,
    };
    report.isolation = {
      fixtureLoopbackOnly: true,
      workerLoopbackOnly: true,
      stagingOutsideCheckout: staging.outsideCheckout,
      wranglerConfigRedirectRemoved: staging.removedRedirectFields,
      serviceBindingsRemoved: staging.serviceBindingsRemoved,
      remoteBindingsRemaining: staging.configBindingsRemaining,
      onlyLoopbackApiUrl:
        Object.keys(staging.vars).length === 1 && staging.vars.API_URL === stubOrigin,
      stagedEnvOrDevVarsFiles: staging.stagedEnvOrDevVarsFiles,
      devVarsWritten: false,
      childEnvSecretsStripped: true,
      childEnvTelemetryStripped: true,
      wranglerSendMetrics: false,
    };

    const wranglerArgs = [
      'dev',
      '--local',
      '--config',
      'dist/server/wrangler.json',
      '--ip',
      '127.0.0.1',
      '--port',
      String(options.port),
    ];
    let wranglerLog = '';
    let wranglerSpawnError = null;
    const child = spawn(wranglerBin, wranglerArgs, {
      cwd: staging.directory,
      detached: true,
      env: cleanChildEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    owned.wrangler = child;
    child.once('error', (error) => {
      wranglerSpawnError = errorMessage(error);
    });
    child.stdout.on('data', (chunk) => {
      wranglerLog += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      wranglerLog += chunk.toString();
    });
    await waitForBuiltWorker(
      child,
      report.origin,
      staging.directory,
      () => wranglerLog,
      () => wranglerSpawnError
    );
    report.staging.wrangler = {
      binary: 'apps/landing/node_modules/.bin/wrangler',
      args: wranglerArgs,
      version: report.buildProfile.wrangler.version,
      startedOn: report.origin,
      cwdKind: 'staging directory',
      pid: child.pid ?? null,
      portPreflight: report.workerPortPreflight,
    };

    const browser = await chromium.launch({ env: browserEnv() });
    owned.browser = browser;
    report.browser = {
      version: browser.version(),
      product: 'chromium',
      playwright: report.buildProfile.playwright,
    };

    if (options.viewer) {
      await runViewerWalk({
        browser,
        report,
        origin: report.origin,
        checkout: options.checkout,
      });
    } else {
      for (let index = 1; index <= SAMPLE_COUNT; index += 1) {
        const run = await measureColdRun({
          browser,
          origin: report.origin,
          stubOrigin,
          fixture,
          index,
        });
        report.runs.push(run);
      }
    }
    if (owned.wrangler && owned.wrangler.exitCode !== null) {
      throw new Error(
        `wrangler dev exited during measurement (${owned.wrangler.exitCode}): ${tailLog(wranglerLog, 1200)}`
      );
    }

    if (!options.viewer) report.stability = summarizeStability(report.runs);
  } catch (error) {
    report.failures.push(errorMessage(error));
  } finally {
    report.fixture.writeAttempts = fixture?.writeAttempts ?? 0;
    report.fixture.writes = fixture ? [...fixture.writes] : [];
    report.fixture.unexpectedRequests = fixture ? [...fixture.unexpectedRequests] : [];
    report.fixture.totalRequests = fixture?.totalRequests ?? 0;
    report.cleanup = await teardown();
  }

  if (options.viewer) finalizeViewerReport(report);
  else finalizeReport(report);
  return { report, exitCode: report.complete ? 0 : EXIT_INCOMPLETE };
}

async function writeReport(outPath, report) {
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`);
}

async function main(argv = process.argv.slice(2)) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error(`${errorMessage(error)}\n${USAGE}`);
    return EXIT_USAGE;
  }

  const { report, exitCode } = await runProbe(options);
  try {
    await writeReport(options.out, report);
  } catch (error) {
    console.error(`failed to write report ${options.out}: ${errorMessage(error)}`);
    return EXIT_INCOMPLETE;
  }
  const summary = report.summary;
  if (report.complete) {
    if (options.viewer) {
      const firstOpen = summary.firstOpenBytes;
      console.log(
        `landing viewer walk: ${summary.cases} cases passed, first open pays JS ${firstOpen?.jsBytes ?? 0} decoded bytes and CSS ${firstOpen?.cssBytes ?? 0} decoded bytes, zero writes`
      );
    } else {
      console.log(
        `landing entry baseline: ${summary.completeSamples} complete cold samples, JS ${summary.jsBytes} decoded bytes, CSS ${summary.cssBytes} decoded bytes, stable, zero writes`
      );
    }
    console.log(`report: ${options.out}`);
  } else {
    console.error(
      `landing entry probe failed (${report.failures.length} failure(s)); report: ${options.out}`
    );
    for (const failure of report.failures.slice(0, 20)) console.error(`  - ${failure}`);
  }
  return exitCode;
}

const isMain =
  Boolean(process.argv[1]) &&
  pathToFileURL(resolve(process.argv[1])).href ===
    pathToFileURL(fileURLToPath(import.meta.url)).href;

if (isMain) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(errorMessage(error));
      process.exitCode = EXIT_INCOMPLETE;
    }
  );
}
