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
  'Usage: node scripts/probe-landing-entry.mjs --checkout <path> --port <port> --out <path>';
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

function createFixture(stubOrigin) {
  const responses = loadingResponses('home', 'long', EMPTY_SITE_SETTINGS, fixtureFrame(stubOrigin));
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
    loadingResponses: 'home/long/EMPTY_SITE_SETTINGS/probe-frame',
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
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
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
  };
}

function createEmptyReport(options) {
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
    fixture = createFixture(stubOrigin);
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
    if (owned.wrangler && owned.wrangler.exitCode !== null) {
      throw new Error(
        `wrangler dev exited during measurement (${owned.wrangler.exitCode}): ${tailLog(wranglerLog, 1200)}`
      );
    }

    report.stability = summarizeStability(report.runs);
  } catch (error) {
    report.failures.push(errorMessage(error));
  } finally {
    report.fixture.writeAttempts = fixture?.writeAttempts ?? 0;
    report.fixture.writes = fixture ? [...fixture.writes] : [];
    report.fixture.unexpectedRequests = fixture ? [...fixture.unexpectedRequests] : [];
    report.fixture.totalRequests = fixture?.totalRequests ?? 0;
    report.cleanup = await teardown();
  }

  finalizeReport(report);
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
    console.log(
      `landing entry baseline: ${summary.completeSamples} complete cold samples, JS ${summary.jsBytes} decoded bytes, CSS ${summary.cssBytes} decoded bytes, stable, zero writes`
    );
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
