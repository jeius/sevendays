// #382, the local Home Reel upload browser probe. Drives the REAL admin
// dev server (started by the caller against an isolated auth DB; real
// staff sign-in) with a recording `node:http` fixture API behind the
// admin server's API_URL. The fixture stands in for media/persistence
// ONLY in this probe (Task 2's suites pin the real Save service):
// Site/Gallery reads, staff reel GET/PUT, presign, and a loopback
// signed-PUT substitute (browser PUT + CORS OPTIONS). It rejects writes
// outside the named set and refuses any non-loopback target. Main-side
// tooling only: never part of pnpm check or the deployed suites
// (ADR-0022). Every owned process (browser + fixture) shuts down in
// `finally`; the admin dev server belongs to the caller.
//
// Usage:
//   node scripts/probe-home-reel-upload.mjs --base-url http://localhost:3000 --fixture-port 13000
// ADMIN_EMAIL / ADMIN_PASSWORD name the disposable local staff user.
// Credentials and auth headers are never printed.

import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const argOf = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const baseUrlArg = argOf('--base-url');
const fixturePortArg = argOf('--fixture-port');
// Optional: write owner-review screenshots of the framing dialog here.
const evidenceDirArg = argOf('--evidence-dir');
if (evidenceDirArg) mkdirSync(evidenceDirArg, { recursive: true });
const capture = async (page, name) => {
  if (evidenceDirArg) await page.screenshot({ path: join(evidenceDirArg, name) });
};
const usage =
  'Usage: ADMIN_EMAIL=... ADMIN_PASSWORD=... node scripts/probe-home-reel-upload.mjs --base-url http://localhost:3000 --fixture-port 13000';
function failUsage(msg) {
  console.error(`${msg}\n${usage}`);
  process.exit(1);
}
if (!baseUrlArg || !fixturePortArg || !/^\d+$/.test(fixturePortArg))
  failUsage('missing/invalid args');
const fixturePort = Number(fixturePortArg);
if (fixturePort < 1 || fixturePort > 65535) failUsage('fixture port out of range');
let baseUrl;
try {
  baseUrl = new URL(baseUrlArg);
} catch {
  failUsage('base-url is not a URL');
}
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
if (!LOOPBACK_HOSTS.has(baseUrl.hostname)) failUsage('base-url must be loopback');
const base = baseUrl.origin;
const fixtureOrigin = `http://127.0.0.1:${fixturePort}`;
// The disallowed redirect/websocket recorder gets an OS-assigned loopback
// port (targeted correction Minor): an occupied port adjacent to the
// fixture must never matter, and the recorder must not reserve one.
let redirectRecorderPort = 0;
const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) failUsage('ADMIN_EMAIL and ADMIN_PASSWORD are required');

// Match EMPTY_SITE_SETTINGS (packages/types/src/site-settings.ts), same as probe-home-reel.mjs.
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

// A small canvas-generated JPEG that actually decodes in Chromium
// (the browser-side upload fixture; the blob-preview assertion needs a
// loadable image) and the 1x1 PNG (image reads).
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdC' +
    'IFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAA' +
    'AADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlk' +
    'ZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAA' +
    'ABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAA' +
    'AAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAA' +
    'AABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEA' +
    'AAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAA' +
    'ACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDAAMCAgMCAgMDAwMEAwME' +
    'BQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQME' +
    'BAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQU' +
    'FBQUFBT/wAARCAADAAQDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAA' +
    'AAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABv/EABQRAQAAAAAAAAAAAAAAAAAAAAD/' +
    '2gAMAwEAAhEDEQA/AJQAHM3/2Q==',
  'base64'
);
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

const CATEGORY_ID = '00000000-0000-4000-8000-0000000000c1';
const GALLERY_PHOTO_ID = '00000000-0000-4000-8000-0000000000a1';
const GALLERY_CATEGORY = {
  id: CATEGORY_ID,
  name: 'Portraits',
  position: 1,
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const GALLERY_PHOTO = {
  id: GALLERY_PHOTO_ID,
  title: 'Gallery portrait',
  caption: null,
  categoryId: CATEGORY_ID,
  position: 1,
  isActive: true,
  photoUrl: `${fixtureOrigin}/images/gallery.jpg`,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const GALLERY_PHOTO_2_ID = '00000000-0000-4000-8000-0000000000a2';
const GALLERY_PHOTO_2 = {
  ...GALLERY_PHOTO,
  id: GALLERY_PHOTO_2_ID,
  title: 'Gallery portrait two',
  position: 2,
  photoUrl: `${fixtureOrigin}/images/gallery-2.jpg`,
};

// #394: deterministic paged Gallery fixtures (25+ eligible rows, long titles
// and stable positions) for the six-thumbnail picker and resumable dialog.
const makeGalleryPhoto = (n, overrides = {}) => ({
  id: `00000000-0000-4000-8000-${String(0x394000 + n).padStart(12, '0')}`,
  title: `Gallery photo ${n}`,
  caption: null,
  categoryId: CATEGORY_ID,
  position: n,
  isActive: true,
  photoUrl: `${fixtureOrigin}/images/gallery-${n}.jpg`,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});
const makeGallerySet = (count, start = 1) =>
  Array.from({ length: count }, (_, index) => makeGalleryPhoto(start + index));

const CLEANUP_WARNING = 'The reel was updated, but photo cleanup couldn’t be confirmed.';
const REMOVAL_WARNING =
  'If you save this removal, you’ll need to upload this photo again to add it back to the reel.';

// #394: a releasable hold for one browser-direct media PUT, so a target
// case can confirm Discard while the upload is still in flight and release
// the completion only afterwards.
function mediaPutGate() {
  let release;
  const promise = new Promise((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

// Mutable fixture state. `saveMode`: 'complete' | 'unconfirmed' publish;
// 'fail' answers a pre-commit 400 and publishes nothing.
const state = {
  staffReel: { rotationEnabled: false, frames: [] },
  saveMode: 'complete',
  // #394 Site fixture write/read state and independent counters. Site reads
  // are public; Site saves are the one additional allowed admin write.
  siteSettings: { ...EMPTY_SITE_SETTINGS },
  siteSaveMode: 'complete',
  siteReadMode: 'ok',
  siteReadDelayMs: 0,
  siteSaveDelayMs: 0,
  siteSettingsReads: 0,
  siteSettingsPuts: [],
  siteSettingsSaves: [],
  siteSettingsWrites: 0,
  reelReads: 0,
  reelPuts: 0,
  mediaPutGate: null,
  // #383 framing phase controls: the asymmetric JPEG, the mutable Gallery
  // read (hidden retained picks), and short delays that make "pending" and
  // "saving" states observable instead of racy.
  asymmetricJpeg: null,
  galleryPhotos: [GALLERY_PHOTO],
  // #394 paged Gallery reads: recorded separately from the full Gallery
  // list/global search, with targeted failure/delay controls.
  galleryPageRequests: [],
  galleryByIdRequests: [],
  galleryByIdResponses: [],
  galleryPageLog: [],
  galleryByIdLog: [],
  galleryByIdResponseLog: [],
  galleryListReads: 0,
  galleryPageFailInitial: false,
  galleryPageFailOnce: new Set(),
  galleryPageDelayMs: 0,
  galleryByIdDelayMs: 0,
  galleryByIdFailIds: new Set(),
  galleryByIdGate: null,
  presignDelayMs: 0,
  saveDelayMs: 0,
  reelReadDelayMs: 0,
  // #394 Task 4: force a signed PUT failure status; reset to 200 in the
  // fixture reset so retry can succeed.
  mediaPutStatus: 200,
  // #383 final-review controls: delayed/broken image sources and a failing
  // background reel read, so loading, error and retry states are observable.
  imageDelayMs: 0,
  brokenImages: new Set(),
  reelReadMode: 'ok',
  presigns: [],
  mediaPuts: [],
  saves: [],
  staffReadAuth: [],
  snapshotReads: 0,
  galleryWrites: 0,
  unexpectedWrites: [],
  unexpectedGets: [],
  externalRequests: [],
  blockedRedirects: [],
  unexpectedSocketOrigins: [],
  redirectTargetHits: 0,
  routeErrors: [],
  fixtureErrors: [],
  requestCounts: {},
  mintedFrameSeq: 0,
};

function publishFrames(body) {
  // #383: the fixture persists framing exactly like the real service:
  // omitted retains the current row's value, an object sets it, null resets.
  const framingOf = (frame, existing) => {
    const framing =
      frame.framing === undefined
        ? existing?.framing
        : frame.framing === null
          ? undefined
          : frame.framing;
    return framing ? { framing } : {};
  };
  const frames = body.frames.map((frame) => {
    if (frame.source === 'gallery') {
      const photo =
        state.galleryPhotos.find((candidate) => candidate.id === frame.galleryPhotoId) ??
        GALLERY_PHOTO;
      const existing = state.staffReel.frames.find((f) => f.galleryPhotoId === photo.id);
      return {
        id: photo.id,
        photoUrl: photo.photoUrl,
        title: photo.title,
        galleryPhotoId: photo.id,
        isPublic: true,
        source: 'gallery',
        ...framingOf(frame, existing),
      };
    }
    if (frame.source === 'reel-only') {
      const existing = state.staffReel.frames.find((f) => f.id === frame.frameId);
      return {
        id: frame.frameId,
        photoUrl: existing?.photoUrl ?? `${fixtureOrigin}/images/reel-${frame.frameId}.jpg`,
        title: frame.alt,
        isPublic: true,
        source: 'reel-only',
        ...framingOf(frame, existing),
      };
    }
    state.mintedFrameSeq += 1;
    const id = `00000000-0000-4000-8000-${String(0xf000 + state.mintedFrameSeq).padStart(12, '0')}`;
    return {
      id,
      photoUrl: `${fixtureOrigin}/images/reel-${id}.jpg`,
      title: frame.alt,
      isPublic: true,
      source: 'reel-only',
      ...framingOf(frame, undefined),
    };
  });
  state.staffReel = { rotationEnabled: body.rotationEnabled, frames };
}

function publicReel() {
  return {
    rotationEnabled: state.staffReel.rotationEnabled,
    frames: state.staffReel.frames.map((f) => ({ id: f.id, photoUrl: f.photoUrl, title: f.title })),
  };
}

const fixture = createServer((req, res) => {
  const originHeader = req.headers.origin;
  const cors = {
    'access-control-allow-origin': originHeader ?? '*',
    'access-control-allow-methods': 'GET,POST,PUT,OPTIONS',
    'access-control-allow-headers': 'content-type,authorization',
    vary: 'Origin',
  };
  const json = (status, body) => {
    res.writeHead(status, { ...cors, 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    try {
      // URL parsing inside the catch (wave 2 Minor 3): a parse failure
      // lands in fixtureErrors + the normal 500 path, not an uncaught throw.
      const url = new URL(req.url ?? '/', fixtureOrigin);
      const bodyBuf = Buffer.concat(chunks);
      const text = bodyBuf.toString('utf8');
      let parsed = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = null;
      }
      const hasAuth =
        typeof req.headers.authorization === 'string' && req.headers.authorization.length > 0;
      // The probe's own direct snapshot fetches (tagged) are not staff
      // reads: they must not pollute the staff-bearer record below.
      const recordStaffRead = () => {
        if (req.headers['x-probe-snapshot']) state.snapshotReads += 1;
        else state.staffReadAuth.push(hasAuth);
      };
      const path = url.pathname;
      const countKey = `${req.method} ${path}`;
      state.requestCounts[countKey] = (state.requestCounts[countKey] ?? 0) + 1;

      if (req.method === 'OPTIONS') {
        res.writeHead(204, cors);
        res.end();
        return;
      }
      // Browser-direct signed-PUT substitute (loopback only by construction).
      if (path.startsWith('/media-upload/')) {
        if (req.method !== 'PUT') {
          state.unexpectedWrites.push(`${req.method} ${path}`);
          return json(405, { error: 'probe fixture rejects writes' });
        }
        state.mediaPuts.push({
          key: decodeURIComponent(path.slice('/media-upload/'.length)),
          contentType: req.headers['content-type'] ?? null,
          bytes: bodyBuf,
        });
        if (state.mediaPutGate) {
          await state.mediaPutGate.promise;
        }
        if (!res.destroyed) {
          res.writeHead(state.mediaPutStatus, cors);
          res.end();
        }
        return;
      }
      if (path.startsWith('/images/')) {
        if (req.method !== 'GET') {
          state.unexpectedWrites.push(`${req.method} ${path}`);
          return json(405, { error: 'probe fixture rejects writes' });
        }
        if (state.brokenImages.has(path)) {
          res.writeHead(404, { ...cors, 'content-type': 'text/plain' });
          res.end('missing image');
          return;
        }
        if (state.imageDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, state.imageDelayMs));
        }
        const isPng = path.endsWith('.png');
        res.writeHead(200, { ...cors, 'content-type': isPng ? 'image/png' : 'image/jpeg' });
        res.end(isPng ? PNG : (state.asymmetricJpeg ?? JPEG));
        return;
      }
      if (path === '/api/v1/admin/media/presign' && req.method === 'POST') {
        state.presigns.push({ body: parsed, hasAuth });
        if (state.presignDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, state.presignDelayMs));
        }
        const key = `tmp/${randomUUID()}.jpg`;
        return json(200, { key, uploadUrl: `${fixtureOrigin}/media-upload/${key}` });
      }
      // Redirect fixture (wave 2 fixer): 302 to a DISALLOWED loopback
      // origin (the recorder port below). Only the probe's own redirect
      // case requests this; nothing follows it unless prevention fails.
      if (path === '/probe-redirect' && req.method === 'GET') {
        res.writeHead(302, {
          ...cors,
          location: `http://127.0.0.1:${redirectRecorderPort}/never-hit`,
        });
        res.end();
        return;
      }
      // Chain fixture (wave 2 final retry): relative 302 to
      // /probe-redirect, itself 302ing to the recorder. Prevention must
      // abort the FIRST hop; the second fixture hop must never be hit.
      if (path === '/probe-redirect-chain' && req.method === 'GET') {
        res.writeHead(302, { ...cors, location: '/probe-redirect' });
        res.end();
        return;
      }
      if (path === '/api/v1/admin/home-reel' && req.method === 'GET') {
        state.reelReads += 1;
        recordStaffRead();
        if (state.reelReadDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, state.reelReadDelayMs));
        }
        if (state.reelReadMode === 'fail') {
          return json(500, { error: 'Fixture forced background read failure.' });
        }
        return json(200, state.staffReel);
      }
      if (path === '/api/v1/admin/site-settings' && req.method === 'PUT') {
        state.siteSettingsWrites += 1;
        state.siteSettingsPuts.push({ body: parsed, hasAuth });
        if (state.siteSaveDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, state.siteSaveDelayMs));
        }
        if (state.siteSaveMode === 'fail') {
          const failure = {
            error: 'Fixture forced Site save failure.',
            details: [{ path: ['brandName'], message: 'Fixture rejected brand name.' }],
          };
          state.siteSettingsSaves.push({
            body: parsed,
            hasAuth,
            responseBody: null,
            mode: 'fail',
          });
          return json(400, failure);
        }
        const { logoImageKey, ...siteFields } = parsed ?? {};
        const next = { ...state.siteSettings, ...siteFields };
        if (logoImageKey === null) {
          next.logoImageUrl = null;
        } else if (typeof logoImageKey === 'string') {
          next.logoImageUrl = `${fixtureOrigin}/images/site-logo-${encodeURIComponent(logoImageKey)}.jpg`;
        }
        state.siteSettings = next;
        const responseBody = { ...state.siteSettings };
        state.siteSettingsSaves.push({
          body: parsed,
          hasAuth,
          responseBody,
          mode: 'complete',
        });
        return json(200, responseBody);
      }
      if (path === '/api/v1/admin/home-reel' && req.method === 'PUT') {
        state.reelPuts += 1;
        if (state.saveDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, state.saveDelayMs));
        }
        if (state.saveMode === 'fail') {
          state.saves.push({ body: parsed, hasAuth, responseBody: null, mode: 'fail' });
          return json(400, {
            error: 'Fixture forced pre-commit failure.',
            details: [{ path: ['frames', '0', 'stagingKey'] }],
          });
        }
        // Stale-omission contract (wave 2 fixer): a PUT that omits a
        // currently published reel-only frame without acknowledging it
        // is rejected exactly like the real service, publishing nothing.
        const currentReelOnlyIds = state.staffReel.frames
          .filter((f) => f.source === 'reel-only')
          .map((f) => f.id);
        const retainedIds = (parsed.frames ?? [])
          .filter((f) => f.source === 'reel-only')
          .map((f) => f.frameId);
        const acknowledgedIds = parsed.removedReelOnlyFrameIds ?? [];
        const staleOmission = currentReelOnlyIds.some(
          (id) => !retainedIds.includes(id) && !acknowledgedIds.includes(id)
        );
        if (staleOmission) {
          state.saves.push({ body: parsed, hasAuth, responseBody: null, mode: 'stale' });
          return json(400, {
            error: 'A reel-only photo was added in another session. Refresh before saving.',
            details: [
              {
                path: ['removedReelOnlyFrameIds'],
                message: 'A reel-only photo was added in another session. Refresh before saving.',
              },
            ],
          });
        }
        publishFrames(parsed);
        const responseBody = { ...state.staffReel, photoCleanup: state.saveMode };
        state.saves.push({ body: parsed, hasAuth, responseBody, mode: state.saveMode });
        return json(200, responseBody);
      }
      // The admin thumb proxy's binary read (gallery strip thumbnails).
      if (req.method === 'GET' && /^\/api\/v1\/admin\/gallery-photos\/[^/]+\/thumb$/.test(path)) {
        recordStaffRead();
        res.writeHead(200, { ...cors, 'content-type': 'image/jpeg' });
        res.end(JPEG);
        return;
      }
      // #394: static /eligible is matched before /:id, mirroring the API
      // route order. Page requests are logged separately from the full list.
      if (req.method === 'GET' && path === '/api/v1/admin/gallery-photos/eligible') {
        recordStaffRead();
        const rawPage = url.searchParams.get('page');
        const page = rawPage == null ? 1 : Number(rawPage);
        const pageRecord = {
          page: Number.isFinite(page) ? page : rawPage,
          hasAuth,
          snapshot: Boolean(req.headers['x-probe-snapshot']),
        };
        state.galleryPageRequests.push(pageRecord);
        state.galleryPageLog.push(pageRecord);
        if (state.galleryPageDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, state.galleryPageDelayMs));
        }
        if (state.galleryPageFailInitial && page === 1) {
          return json(500, { error: 'Fixture forced Gallery initial read failure.' });
        }
        if (state.galleryPageFailOnce.has(page)) {
          state.galleryPageFailOnce.delete(page);
          return json(500, { error: `Fixture forced Gallery page ${page} failure.` });
        }
        const eligible = state.galleryPhotos
          .filter((photo) => photo.isActive && photo.categoryId !== null)
          .slice()
          .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
        const start = (page - 1) * 12;
        const items = eligible.slice(start, start + 12);
        pageRecord.itemIds = items.map((item) => item.id);
        pageRecord.total = eligible.length;
        return json(200, {
          items,
          page,
          pageSize: 12,
          total: eligible.length,
        });
      }
      if (req.method === 'GET' && /^\/api\/v1\/admin\/gallery-photos\/[0-9a-f-]+$/.test(path)) {
        const id = path.slice('/api/v1/admin/gallery-photos/'.length);
        recordStaffRead();
        const byIdRecord = { id, hasAuth };
        state.galleryByIdRequests.push(byIdRecord);
        state.galleryByIdLog.push(byIdRecord);
        if (state.galleryByIdDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, state.galleryByIdDelayMs));
        }
        if (state.galleryByIdGate) {
          await state.galleryByIdGate.promise;
        }
        if (state.galleryByIdFailIds.has(id)) {
          state.galleryByIdResponses.push({ id, status: 500 });
          state.galleryByIdResponseLog.push({ id, status: 500 });
          return json(500, { error: 'Fixture forced photo read failure.' });
        }
        const found = state.galleryPhotos.find((photo) => photo.id === id);
        if (!found) {
          state.galleryByIdResponses.push({ id, status: 404 });
          state.galleryByIdResponseLog.push({ id, status: 404 });
          return json(404, { error: 'Photo not found.' });
        }
        state.galleryByIdResponses.push({ id, status: 200 });
        state.galleryByIdResponseLog.push({ id, status: 200 });
        return json(200, found);
      }
      if (req.method === 'GET') {
        switch (path) {
          case '/api/v1/site-settings': {
            state.siteSettingsReads += 1;
            if (state.siteReadDelayMs > 0) {
              await new Promise((resolve) => setTimeout(resolve, state.siteReadDelayMs));
            }
            if (state.siteReadMode === 'fail') {
              return json(500, { error: 'Fixture forced Site read failure.' });
            }
            return json(200, state.siteSettings);
          }
          case '/api/v1/home-reel':
            return json(200, publicReel());
          case '/api/v1/admin/gallery-categories':
            recordStaffRead();
            return json(200, [GALLERY_CATEGORY]);
          case '/api/v1/admin/gallery-photos':
            if (!req.headers['x-probe-snapshot']) state.galleryListReads += 1;
            recordStaffRead();
            return json(200, state.galleryPhotos);
          case '/api/v1/admin/service-packages':
          case '/api/v1/admin/branches':
          case '/api/v1/admin/testimonials':
          case '/api/v1/admin/testimonial-submissions':
          case '/api/v1/admin/studio-services':
          case '/api/v1/admin/addon-services':
          case '/api/v1/admin/print-sizes':
          case '/api/v1/admin/attires':
            return json(200, []);
          default:
            state.unexpectedGets.push(`GET ${path}`);
            return json(404, { error: 'not found' });
        }
      }
      // Any other write is unexpected; Gallery writes get their own counter.
      if (path.startsWith('/api/v1/admin/gallery')) state.galleryWrites += 1;
      state.unexpectedWrites.push(`${req.method} ${path}`);
      return json(405, { error: 'probe fixture rejects writes' });
    } catch (err) {
      state.fixtureErrors.push(err instanceof Error ? err.message : String(err));
      if (!res.headersSent) {
        res.writeHead(500, { ...cors, 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'probe fixture handler error' }));
      }
    }
  });
});

const results = [];
function check(caseName, ok, detail) {
  results.push({ caseName, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${caseName}: ${detail}`);
}
const deepEq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function fixtureJson(path) {
  const res = await fetch(`${fixtureOrigin}${path}`);
  if (!res.ok) throw new Error(`fixture GET ${path} → ${res.status}`);
  return res.json();
}
async function gallerySnapshot() {
  const tagged = { headers: { 'x-probe-snapshot': '1' } };
  const categoriesRes = await fetch(`${fixtureOrigin}/api/v1/admin/gallery-categories`, tagged);
  const photosRes = await fetch(`${fixtureOrigin}/api/v1/admin/gallery-photos`, tagged);
  if (!categoriesRes.ok || !photosRes.ok) throw new Error('fixture Gallery read failed');
  const categories = await categoriesRes.json();
  const photos = await photosRes.json();
  // Thumbnail readback per photo: the admin's derived thumb URL
  // (thumbUrl(), apps/admin/src/lib/gallery-thumbs.ts: `/api/admin/
  // gallery-photos/<id>/thumb?v=<updatedAt ms>`) plus the actual thumb
  // bytes the fixture handler serves. The snapshot therefore covers
  // original URL, derived thumbnail URL, and thumbnail bytes.
  const thumbs = [];
  let thumbOk = true;
  for (const photo of photos) {
    const derivedThumbUrl = `/api/admin/gallery-photos/${photo.id}/thumb?v=${new Date(photo.updatedAt).getTime()}`;
    const thumbRes = await fetch(
      `${fixtureOrigin}/api/v1/admin/gallery-photos/${photo.id}/thumb`,
      tagged
    );
    if (!thumbRes.ok) throw new Error('fixture thumb read failed');
    const bytes = Buffer.from(await thumbRes.arrayBuffer());
    const servesBytes = bytes.equals(JPEG);
    thumbOk = thumbOk && servesBytes;
    thumbs.push({
      derivedThumbUrl,
      thumbSha256: createHash('sha256').update(bytes).digest('hex'),
      servesBytes,
    });
  }
  return { text: JSON.stringify({ categories, photos, thumbs }), thumbOk };
}
async function waitForSavedCount(n, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (state.saves.length >= n) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return state.saves.length >= n;
}
async function waitForBodyText(page, text, timeoutMs = 15000) {
  try {
    await page.waitForFunction((t) => document.body?.innerText.includes(t) ?? false, text, {
      timeout: timeoutMs,
    });
    return true;
  } catch {
    return false;
  }
}
async function clickReelSave(page) {
  const buttons = page.getByRole('button', { name: 'Save', exact: true });
  const count = await buttons.count();
  for (let i = 0; i < count; i += 1) {
    if (await buttons.nth(i).isEnabled()) {
      await buttons.nth(i).click();
      return true;
    }
  }
  return false;
}

async function selectSiteTab(page) {
  const siteTab = page.getByRole('radio', { name: 'Site', exact: true });
  if ((await siteTab.count()) > 0) {
    await siteTab.first().click();
  } else {
    await page.getByText('Site', { exact: true }).first().click();
  }
}

// --- #383 framing helpers -------------------------------------------------
const FRAMING_SOURCE = { width: 1200, height: 800 };
const DEFAULT_ALIGNMENT = {
  static: { x: 1, y: 0.5 },
  rotating: { x: 0.5, y: 0.2 },
  inactive: { x: 0.5, y: 0.2 },
};

// The spec's projection, re-implemented independently of the app code.
function projectFraming(source, box, framing, alignment) {
  const scale =
    Math.max(box.width / source.width, box.height / source.height) * (framing?.zoom ?? 1);
  const size = { width: source.width * scale, height: source.height * scale };
  const axis = (rendered, boxLength, focus, align) => {
    const half = (rendered - boxLength) / 2;
    return focus === undefined
      ? (0.5 - align) * 2 * half
      : Math.min(half, Math.max(-half, (0.5 - focus) * rendered));
  };
  return {
    size,
    offset: {
      x: axis(size.width, box.width, framing?.x, alignment.x),
      y: axis(size.height, box.height, framing?.y, alignment.y),
    },
  };
}

async function openFraming(page, title) {
  const trigger = page.getByRole('button', { name: `Adjust framing for ${title}` });
  await trigger.focus();
  await page.keyboard.press('Enter');
  await page.getByTestId('reel-framing-dialog').waitFor({ timeout: 10_000 });
  await page.locator('#reel-framing-cropper').waitFor({ timeout: 10_000 });
  return trigger;
}

// Open without waiting for the cropper's crop area: it only renders after the
// image loads, and the loading/unavailable states must be observed before that.
async function openFramingPending(page, title) {
  const trigger = page.getByRole('button', { name: `Adjust framing for ${title}` });
  await trigger.focus();
  await page.keyboard.press('Enter');
  await page.getByTestId('reel-framing-dialog').waitFor({ timeout: 10_000 });
  return trigger;
}

// React Query's focus manager listens on window 'visibilitychange' in v5;
// dispatching it forces the card's 'always' refetch without a page reload.
async function forceWindowRefetch(page, settleMs = 800) {
  await page.evaluate(() => {
    window.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(settleMs);
}

const readCanonical = (page) =>
  page.getByTestId('reel-framing-canonical').evaluate((el) => ({
    x: el.dataset.x === '' ? null : Number(el.dataset.x),
    y: el.dataset.y === '' ? null : Number(el.dataset.y),
    zoom: Number(el.dataset.zoom),
    mode: el.dataset.mode,
    shape: el.dataset.shape,
  }));

const sameCanonical = (a, b) => a.x === b.x && a.y === b.y && a.zoom === b.zoom;
const framingOf = (canonical) =>
  canonical.x === null ? null : { x: canonical.x, y: canonical.y, zoom: canonical.zoom };

async function readPlacement(page) {
  return page.evaluate(() => {
    const boxEl = document.querySelector('[data-testid="reel-framing-box"]');
    const img = boxEl?.querySelector('img');
    const canonical = document.querySelector('[data-testid="reel-framing-canonical"]');
    if (!boxEl || !img || !canonical) return null;
    const b = boxEl.getBoundingClientRect();
    const r = img.getBoundingClientRect();
    return {
      box: { width: b.width, height: b.height },
      rect: { left: r.left - b.left, top: r.top - b.top, width: r.width, height: r.height },
      x: canonical.dataset.x === '' ? null : Number(canonical.dataset.x),
      y: canonical.dataset.y === '' ? null : Number(canonical.dataset.y),
      zoom: Number(canonical.dataset.zoom),
      mode: canonical.dataset.mode,
      shape: canonical.dataset.shape,
    };
  });
}

// The image under the guides must match the projection of the SAME canonical
// value into the measured box: this is Task 4's marker expectation expressed
// geometrically (marker at source 300,200), never a screenshot comparison of
// differently sized layouts.
function placementMatches(data) {
  if (!data) return { ok: false, detail: 'no placement' };
  const alignment = DEFAULT_ALIGNMENT[data.mode] ?? DEFAULT_ALIGNMENT.static;
  const framing = data.x === null ? null : { x: data.x, y: data.y, zoom: data.zoom };
  const projected = projectFraming(FRAMING_SOURCE, data.box, framing, alignment);
  const expected = {
    left: (data.box.width - projected.size.width) / 2 + projected.offset.x,
    top: (data.box.height - projected.size.height) / 2 + projected.offset.y,
    width: projected.size.width,
    height: projected.size.height,
  };
  const delta = {
    left: data.rect.left - expected.left,
    top: data.rect.top - expected.top,
    width: data.rect.width - expected.width,
    height: data.rect.height - expected.height,
  };
  const markerExpected = {
    x: expected.left + (300 / FRAMING_SOURCE.width) * expected.width,
    y: expected.top + (200 / FRAMING_SOURCE.height) * expected.height,
  };
  const markerActual = {
    x: data.rect.left + (300 / FRAMING_SOURCE.width) * data.rect.width,
    y: data.rect.top + (200 / FRAMING_SOURCE.height) * data.rect.height,
  };
  const ok = Object.values(delta).every((value) => Math.abs(value) <= 1);
  return {
    ok,
    detail: `shape=${data.shape} mode=${data.mode} delta=${JSON.stringify(
      Object.fromEntries(Object.entries(delta).map(([k, v]) => [k, Number(v.toFixed(2))]))
    )} marker=${JSON.stringify(markerActual)} expectedMarker=${JSON.stringify(markerExpected)}`,
  };
}

async function setZoom(page, value) {
  await page.getByTestId('reel-framing-zoom').evaluate((el, v) => {
    // Bypass React's value tracker: a plain assignment is recorded by the
    // patched setter and the following input event is then ignored.
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(el, String(v));
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
  await page.waitForTimeout(150);
}

const rowOrder = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-reel-row]')].map((el) => el.getAttribute('data-reel-row'))
  );

// --- #394 section actions / independent drafts ---------------------------
async function waitUntil(predicate, timeoutMs = 10_000) {
  const evaluate = () =>
    Promise.resolve()
      .then(predicate)
      .catch(() => false);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await evaluate()) return true;
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  return Boolean(await evaluate());
}

const section = (page, key) => page.locator(`section[data-settings-section="${key}"]`);
const sectionButton = (page, key, name) =>
  section(page, key).getByRole('button', { name, exact: true });

async function clickSectionButton(page, key, name) {
  const button = sectionButton(page, key, name);
  if ((await button.count()) === 0) return false;
  if (!(await button.first().isEnabled())) return false;
  await button.first().click();
  return true;
}

async function reloadSettings(page) {
  // Let an in-flight request from the previous fixture state settle before
  // navigating, so the dev server does not reset an aborted fetch.
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(250);
  let rendered = false;
  for (let attempt = 0; attempt < 2 && !rendered; attempt += 1) {
    await page.reload({ waitUntil: 'networkidle', timeout: 60_000 });
    await selectSiteTab(page);
    rendered = await page
      .getByRole('heading', { name: 'Upload to Reel' })
      .waitFor({ timeout: 12_000 })
      .then(() => true)
      .catch(() => false);
  }
  if (!rendered) {
    throw new Error('settings screen did not render after reload');
  }
  // #394: the picker owns its eligible read independently of the reel
  // card, so let it settle before callers inspect thumbnails/labels.
  await page
    .waitForFunction(
      () => {
        const picker = document.querySelector('[data-testid="reel-gallery-picker"]');
        if (!picker) return false;
        return !(picker.textContent ?? '').includes('Loading Gallery photos…');
      },
      undefined,
      { timeout: 12_000 }
    )
    .catch(() => undefined);
  await page.waitForLoadState('networkidle').catch(() => undefined);
}

function reset394Fixture() {
  state.mediaPutGate?.release?.();
  state.mediaPutGate = null;
  state.galleryByIdGate?.release?.();
  state.galleryByIdGate = null;
  state.galleryPageFailInitial = false;
  state.galleryPageFailOnce = new Set();
  state.galleryPageDelayMs = 0;
  state.galleryByIdDelayMs = 0;
  state.galleryByIdFailIds = new Set();
  state.galleryPageRequests = [];
  state.galleryByIdRequests = [];
  state.galleryByIdResponses = [];
  state.staffReel = { rotationEnabled: false, frames: [] };
  state.siteSettings = {
    ...EMPTY_SITE_SETTINGS,
    brandName: 'Sevendays Studio',
    homeTitle: 'Baseline headline',
    contactPhone: '+63 917 000 0000',
  };
  state.siteSaveMode = 'complete';
  state.siteReadMode = 'ok';
  state.siteReadDelayMs = 0;
  state.siteSaveDelayMs = 0;
  state.reelReadDelayMs = 0;
  state.saveMode = 'complete';
  state.saveDelayMs = 0;
  state.presignDelayMs = 0;
  state.mediaPutStatus = 200;
  state.reelReadMode = 'ok';
  state.galleryPhotos = [GALLERY_PHOTO, GALLERY_PHOTO_2];
}

async function dirtySite(page, value = 'Task 2 Site edit') {
  const input = section(page, 'site').getByLabel('Brand name', { exact: true });
  if ((await input.count()) !== 1 || !(await input.isEnabled())) return false;
  await input.fill(value);
  return true;
}

async function addGalleryPhotoTwo(page) {
  const add = page.getByRole('button', {
    name: 'Gallery portrait two, Portraits, Add to reel',
    exact: true,
  });
  await waitUntil(async () => (await add.count()) > 0 && (await add.first().isEnabled()), 6000);
  if ((await add.count()) === 0 || !(await add.first().isEnabled())) return false;
  await add.first().click();
  return true;
}

// #394 Task 4: the upload preview/Add flow helpers. The hidden file input
// keeps its accessible name across phases, so the same chooser path drives
// both initial selection and replacement.
const reelUpload = (page) => page.locator('[data-testid="reel-upload"]');
const reelUploadInput = (page) =>
  page.locator('input[type="file"][aria-label="Choose a photo to upload to the reel"]');
async function chooseReelFile(
  page,
  file = { name: 'studio-portrait.jpg', mimeType: 'image/jpeg', buffer: JPEG }
) {
  await reelUploadInput(page).setInputFiles(file);
}
async function waitReelPreview(page) {
  return waitUntil(
    () =>
      reelUpload(page)
        .locator('img[src^="blob:"]')
        .evaluate((img) => img.complete && img.naturalWidth > 0)
        .catch(() => false),
    6000
  );
}
async function fillReelAlt(page, alt) {
  const input = page.locator('#reelUploadAlt');
  if ((await input.count()) !== 1) return false;
  await input.fill(alt);
  return true;
}
async function clickReelAdd(page) {
  const add = reelUpload(page).getByRole('button', { name: 'Add to reel', exact: true });
  if ((await add.count()) === 0 || !(await add.first().isEnabled())) return false;
  await add.first().click();
  return true;
}
async function clickReelRetry(page) {
  const retry = reelUpload(page).getByRole('button', { name: 'Retry', exact: true });
  if ((await retry.count()) === 0 || !(await retry.first().isEnabled())) return false;
  await retry.first().click();
  return true;
}
async function cancelReelUpload(page) {
  const cancel = reelUpload(page).getByRole('button', { name: 'Cancel', exact: true });
  if ((await cancel.count()) === 0 || !(await cancel.first().isEnabled())) return false;
  await cancel.first().click();
  return true;
}
async function stageReelPhoto(page, { name = 'studio-portrait.jpg', buffer = JPEG, alt }) {
  await chooseReelFile(page, { name, mimeType: 'image/jpeg', buffer });
  if (!(await waitReelPreview(page))) return false;
  if (alt !== undefined && !(await fillReelAlt(page, alt))) return false;
  return clickReelAdd(page);
}
async function blobTracking(page) {
  return page
    .evaluate(() => ({
      created: [...(window.__probeBlobUrls?.created ?? [])],
      revoked: [...(window.__probeBlobUrls?.revoked ?? [])],
    }))
    .catch(() => ({ created: [], revoked: [] }));
}
const blobOutstanding = (tracking) =>
  tracking.created.filter((url) => !tracking.revoked.includes(url));

async function openDiscardDialog(page, key) {
  if (!(await clickSectionButton(page, key, 'Discard'))) return false;
  return page
    .getByRole('alertdialog')
    .waitFor({ timeout: 5_000 })
    .then(() => true)
    .catch(() => false);
}

async function discardWithConfirm(page, key) {
  if (!(await openDiscardDialog(page, key))) return false;
  const confirm = page.getByRole('button', { name: 'Discard changes', exact: true });
  if ((await confirm.count()) === 0) return false;
  await confirm.first().click();
  return page
    .getByRole('alertdialog')
    .waitFor({ state: 'detached', timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
}

// #394 final review: destructive-confirmation controls must be inside the
// viewport, enabled and unobstructed by any visible sonner toast.
async function alertDialogAudit(page) {
  return page.evaluate(() => {
    const dialog = [...document.querySelectorAll('[role="alertdialog"]')].find(
      (candidate) => candidate.getBoundingClientRect().width > 0
    );
    if (!dialog) return null;
    const r = dialog.getBoundingClientRect();
    const rectOf = (el) => {
      const b = el.getBoundingClientRect();
      return {
        left: b.left,
        top: b.top,
        right: b.right,
        bottom: b.bottom,
        width: b.width,
        height: b.height,
      };
    };
    const buttons = [...dialog.querySelectorAll('button')]
      .filter((button) => button.getBoundingClientRect().width > 0)
      .map((button) => ({
        label: (button.textContent ?? '').trim(),
        disabled: Boolean(button.disabled),
        rect: rectOf(button),
      }));
    const toasts = [...document.querySelectorAll('[data-sonner-toast]')]
      .filter((toast) => {
        const tr = toast.getBoundingClientRect();
        return tr.width > 0 && tr.height > 0;
      })
      .map((toast) => ({
        text: (toast.textContent ?? '').trim().slice(0, 120),
        rect: rectOf(toast),
      }));
    const overlaps = (a, b) =>
      a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
    const buttonBoxes = buttons.map((button) => ({
      ...button,
      obstructedBy: toasts
        .filter((toast) => overlaps(button.rect, toast.rect))
        .map((toast) => toast.text),
    }));
    return {
      inViewport:
        r.left >= -1 &&
        r.top >= -1 &&
        r.right <= window.innerWidth + 1 &&
        r.bottom <= window.innerHeight + 1,
      buttons: buttons.map((button) => button.label),
      buttonBoxes,
      toasts,
      unobstructed: buttonBoxes.every((button) => button.obstructedBy.length === 0),
    };
  });
}

const sectionStatus = async (page, key) => {
  const status = section(page, key).getByRole('status');
  return (await status.count()) > 0 ? ((await status.first().textContent()) ?? '').trim() : null;
};

async function stickySnapshot(page) {
  return page.evaluate(() => {
    const topbar = document.querySelector('header.sticky.top-0');
    const headers = [...document.querySelectorAll('[data-section-actions]')].map((header) => {
      const box = header.getBoundingClientRect();
      const owner = header.closest('section');
      const ownerBox = owner?.getBoundingClientRect();
      return {
        title: header.getAttribute('data-section-title'),
        top: Math.round(box.top),
        bottom: Math.round(box.bottom),
        ownerTop: ownerBox ? Math.round(ownerBox.top) : null,
        ownerBottom: ownerBox ? Math.round(ownerBox.bottom) : null,
      };
    });
    return {
      topbarBottom: topbar ? Math.round(topbar.getBoundingClientRect().bottom) : null,
      headers,
      scrollY: Math.round(window.scrollY),
    };
  });
}

async function dragCropper(page, dx, dy) {
  const box = await page.getByTestId('reel-framing-box').boundingBox();
  if (!box) return false;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + dx, cy + dy, { steps: 6 });
  await page.mouse.up();
  return true;
}

// A fast flick: one move then release, so a pending rAF drag update can land
// after interaction end (the stale-callback race I5 names).
async function dragCropperRapid(page, dx, dy) {
  const box = await page.getByTestId('reel-framing-box').boundingBox();
  if (!box) return false;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + dx, cy + dy, { steps: 1 });
  await page.mouse.up();
  return true;
}

let browser;
let redirectRecorder;
let exitCode = 0;
async function shutdown() {
  try {
    if (browser) await browser.close();
  } catch {}
  try {
    fixture.closeAllConnections?.();
    await new Promise((r) => fixture.close(() => r()));
  } catch {}
  try {
    redirectRecorder?.closeAllConnections?.();
    if (redirectRecorder) await new Promise((r) => redirectRecorder.close(() => r()));
  } catch {}
}
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    const code = signal === 'SIGINT' ? 130 : 143;
    void shutdown().finally(() => process.exit(code));
  });
}

try {
  await new Promise((resolveListen, rejectListen) => {
    fixture.once('error', rejectListen);
    fixture.listen(fixturePort, '127.0.0.1', () => {
      fixture.removeListener('error', rejectListen);
      resolveListen();
    });
  });
  fixture.on('error', (err) => {
    state.fixtureErrors.push(err instanceof Error ? err.message : String(err));
  });
  // Redirect-target recorder (wave 2 fixer): a disallowed LOOPBACK origin
  // that must never be hit. Loopback-only, owned by this probe.
  redirectRecorder = createServer((_req, res) => {
    state.redirectTargetHits += 1;
    res.writeHead(200, { 'access-control-allow-origin': '*' });
    res.end('redirect recorder');
  });
  await new Promise((resolveListen, rejectListen) => {
    redirectRecorder.once('error', rejectListen);
    // Port 0 lets the OS assign an unused loopback port.
    redirectRecorder.listen(0, '127.0.0.1', () => {
      redirectRecorder.removeListener('error', rejectListen);
      const address = redirectRecorder.address();
      if (!address || typeof address === 'string' || address.port < 1) {
        rejectListen(new Error('redirect recorder never received a loopback port'));
        return;
      }
      redirectRecorderPort = address.port;
      resolveListen();
    });
  });

  const galleryBefore = await gallerySnapshot();
  const publicBefore = await fixtureJson('/api/v1/home-reel');

  browser = await chromium.launch();
  const context = await browser.newContext({ serviceWorkers: 'block' });
  // #394 Task 4: observe local object-URL creation/revocation without
  // changing behavior, so preview/cancel/discard/Save cleanup is asserted
  // on actual URL lifetimes rather than DOM presence alone.
  await context.addInitScript(() => {
    const created = [];
    const revoked = [];
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    window.__probeBlobUrls = { created, revoked };
    URL.createObjectURL = (blob) => {
      const url = create(blob);
      created.push(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      revoked.push(String(url));
      return revoke(url);
    };
  });
  const allowedOrigins = new Set([base, fixtureOrigin]);
  // WebSocket upgrades are separate from HTTP routing: mock every
  // socket locally (never connect upstream; HMR becomes a no-op) and
  // record any socket whose origin is off-allowlist (final gate).
  const allowedHosts = new Set([...allowedOrigins].map((origin) => new URL(origin).host));
  await context.routeWebSocket(/.*/, (ws) => {
    try {
      const socketUrl = new URL(ws.url());
      // ws:// origins never string-equal the http(s) allowlist; compare hosts.
      if (!allowedHosts.has(socketUrl.host)) {
        state.unexpectedSocketOrigins.push(`WS ${socketUrl.origin}${socketUrl.pathname}`);
      }
    } catch {
      state.unexpectedSocketOrigins.push('WS unparseable');
    }
  });
  const page = await context.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(`  [console.error] ${m.text().slice(0, 200)}`);
  });
  // Context-wide interception (wave 2 Important 5 + final retry RCA):
  // covers every page in the context. Playwright does NOT re-invoke
  // this handler for later redirect hops, and returning an allowed
  // 3xx response lets Chromium follow the chain unfetched, so every
  // HTTP(S) request is fetched upstream with maxRedirects: 0 and ANY
  // redirect response is recorded and aborted at the first hop, never
  // fulfilled. The one local exception is the optional devtools
  // console pipe, fulfilled locally with 204 (route.fetch would
  // buffer that stream until EOF). Service workers are blocked at
  // context creation; WebSockets are mocked above.
  await context.route('**/*', async (route) => {
    try {
      const request = route.request();
      const parsed = new URL(request.url());
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return route.continue();
      }
      if (!allowedOrigins.has(parsed.origin)) {
        state.externalRequests.push(`${request.method()} ${parsed.origin}${parsed.pathname}`);
        return route.abort();
      }
      if (
        parsed.origin === base &&
        parsed.pathname === '/__tsd/console-pipe/sse' &&
        request.method() === 'GET'
      ) {
        return route.fulfill({ status: 204, body: '' });
      }
      const response = await route.fetch({ maxRedirects: 0 });
      const status = response.status();
      if ([301, 302, 303, 307, 308].includes(status)) {
        const location = response.headers()['location'];
        const destination = location ? new URL(location, parsed) : null;
        state.blockedRedirects.push(
          `${request.method()} ${parsed.origin}${parsed.pathname} -> ${
            destination ? `${destination.origin}${destination.pathname}` : '(no location)'
          }`
        );
        return route.abort();
      }
      return route.fulfill({ response });
    } catch (err) {
      let routeLabel = route.request().url();
      try {
        const parsed = new URL(routeLabel);
        routeLabel = `${route.request().method()} ${parsed.origin}${parsed.pathname}`;
      } catch {}
      state.routeErrors.push(
        `${routeLabel}: ${(err instanceof Error ? err.message : String(err)).split('\n')[0]}`
      );
      return route.abort();
    }
  });
  context.on('request', (r) => {
    try {
      const u = new URL(r.url());
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        state.requestCounts[`BROWSER ${r.method()} ${u.origin}${u.pathname}`] =
          (state.requestCounts[`BROWSER ${r.method()} ${u.origin}${u.pathname}`] ?? 0) + 1;
        if (!allowedOrigins.has(u.origin)) {
          const entry = `${r.method()} ${u.origin}${u.pathname}`;
          if (!state.externalRequests.includes(entry)) state.externalRequests.push(entry);
        }
      }
    } catch {}
  });
  context.on('response', (r) => {
    try {
      if (r.status() >= 400) {
        const u = new URL(r.url());
        console.log(`  [http ${r.status()}] ${r.request().method()} ${u.pathname}`);
      }
    } catch (err) {
      state.routeErrors.push((err instanceof Error ? err.message : String(err)).split('\n')[0]);
    }
  });

  // Case: real staff sign-in against the isolated auth DB.
  await page.goto(`${base}/login`, { waitUntil: 'networkidle', timeout: 60_000 });
  await page.getByLabel('Email', { exact: true }).fill(ADMIN_EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  let signedIn = false;
  try {
    await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 });
    signedIn = true;
  } catch {}
  if (signedIn) {
    await page.goto(`${base}/settings`, { waitUntil: 'networkidle', timeout: 60_000 });
    // Settings opens on the Account tab; the Site tab (SiteTab + the
    // Home Reel card sibling) mounts only when selected.
    const siteTab = page.getByRole('radio', { name: 'Site', exact: true });
    if ((await siteTab.count()) > 0) {
      await siteTab.first().click();
    } else {
      await page.getByText('Site', { exact: true }).first().click();
    }
  }
  const cardUp = signedIn
    ? await page
        .getByRole('heading', { name: 'Upload to Reel' })
        .waitFor({ timeout: 30_000 })
        .then(() => true)
        .catch(() => false)
    : false;
  const loginFailureShown = await page
    .getByText('Invalid email or password.')
    .isVisible()
    .catch(() => false);
  console.log(
    `  [settings status] url=${page.url()} cardRendered=${cardUp} loginFailureShown=${loginFailureShown}`
  );
  check(
    'sign-in',
    signedIn && cardUp,
    `staff sign-in reached settings, Home Reel card rendered=${cardUp} url=${page.url()} loginFailureShown=${loginFailureShown}`
  );
  if (!cardUp) throw new Error('admin Home Reel card never rendered; aborting browser cases');

  // Case: preview + alt + staging (#394 Task 4 flow). Choosing a JPG shows
  // a local preview without presigning; blank alt blocks Add; adding rides
  // home-reel-photo/image/jpeg with a forwarded staff bearer, the fixture
  // receives the JPEG PUT, a staged preview row appears, and neither the
  // public fixture nor the Save count moves before Save.
  await chooseReelFile(page, {
    name: 'studio-portrait.jpg',
    mimeType: 'image/jpeg',
    buffer: JPEG,
  });
  const previewBeforeAlt = await waitReelPreview(page);
  const addButton = reelUpload(page).getByRole('button', { name: 'Add to reel', exact: true });
  const blankAltBlocks = await addButton.isDisabled();
  const presignsBeforeAdd = state.presigns.length;
  await page.locator('#reelUploadAlt').fill('Studio portrait');
  const altEnables = await addButton.isEnabled();
  const noPresignOnPreview = state.presigns.length === presignsBeforeAdd;
  await addButton.click();
  const stagedRowSeen = await waitForBodyText(page, 'New upload: not published until Save');
  // The staged preview is a loaded blob image, not just row text.
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
  const blobPreviewOk = await page
    .waitForFunction(
      () => {
        const imgs = [...document.querySelectorAll('img')].filter((i) => i.src.startsWith('blob:'));
        return imgs.some((i) => i.complete && i.naturalWidth > 0);
      },
      undefined,
      { timeout: 10_000 }
    )
    .then(() => true)
    .catch(() => false);
  const blobDiagnostics = await page
    .evaluate(() =>
      [...document.querySelectorAll('img')].map((i) => ({
        blob: i.src.startsWith('blob:'),
        complete: i.complete,
        naturalWidth: i.naturalWidth,
      }))
    )
    .catch(() => []);
  const galleryAfterStaging = await gallerySnapshot();
  const publicAfterStaging = await fixtureJson('/api/v1/home-reel');
  const presign = state.presigns[0];
  const presignOk =
    state.presigns.length === 1 &&
    deepEq(presign?.body, { purpose: 'home-reel-photo', contentType: 'image/jpeg' }) &&
    presign?.hasAuth === true;
  // The browser PUT landed on the fixture's own loopback upload URL:
  // its key is a staging key, and it is the key Save later sends.
  const putOk =
    state.mediaPuts.length === 1 &&
    LOOPBACK_HOSTS.has(new URL(fixtureOrigin).hostname) &&
    state.mediaPuts[0].contentType === 'image/jpeg' &&
    state.mediaPuts[0].bytes.equals(JPEG) &&
    /^tmp\/[0-9a-f-]{36}\.jpg$/.test(state.mediaPuts[0].key);
  check(
    'alt-and-staging',
    previewBeforeAlt &&
      blankAltBlocks &&
      altEnables &&
      noPresignOnPreview &&
      presignOk &&
      putOk &&
      blobPreviewOk &&
      stagedRowSeen &&
      deepEq(publicAfterStaging, publicBefore) &&
      state.saves.length === 0,
    `preview=${previewBeforeAlt} blankAltBlocks=${blankAltBlocks} altEnables=${altEnables} noPresignOnPreview=${noPresignOnPreview} presign=${presignOk} put=${putOk} blobPreview=${blobPreviewOk} blobImgs=${JSON.stringify(blobDiagnostics.filter((d) => d.blob))} stagedRow=${stagedRowSeen} publicUnchanged=${deepEq(publicAfterStaging, publicBefore)} saves=${state.saves.length}`
  );
  const stagingKey = state.mediaPuts[0]?.key;

  // Case: Save + identity. Exactly one staged frame rides Save; the
  // persisted response reseeds the row, carries only a resolved photo
  // URL (no raw-key field), and the public fixture returns exactly the
  // strict public body the landing probe consumes.
  const clicked1 = await clickReelSave(page);
  const saved1 = clicked1 && (await waitForSavedCount(1));
  const savedToast = saved1 && (await waitForBodyText(page, 'Saved.'));
  const save1 = state.saves[0];
  const resp1 = save1?.responseBody;
  const publishedFrameId = resp1?.frames?.[0]?.id ?? null;
  const bodyOk =
    saved1 &&
    deepEq(save1.body, {
      rotationEnabled: false,
      frames: [{ source: 'reel-upload', stagingKey, alt: 'Studio portrait' }],
      removedReelOnlyFrameIds: [],
    }) &&
    save1.hasAuth === true;
  const respStr = JSON.stringify(resp1 ?? {});
  const identityOk =
    resp1?.photoCleanup === 'complete' &&
    resp1?.frames?.length === 1 &&
    resp1.frames[0].source === 'reel-only' &&
    resp1.frames[0].title === 'Studio portrait' &&
    typeof resp1.frames[0].photoUrl === 'string' &&
    resp1.frames[0].photoUrl.startsWith(`${fixtureOrigin}/images/reel-`) &&
    !/stagingKey|reelPhotoKey|photoKey|r2Key|"key"/.test(respStr);
  const rowAltValue = await page
    .locator('#reelAlt-0')
    .inputValue()
    .catch(() => null);
  const publicAfterSave = await fixtureJson('/api/v1/home-reel');
  const expectedPublic = resp1
    ? {
        rotationEnabled: false,
        frames: [
          { id: resp1.frames[0].id, photoUrl: resp1.frames[0].photoUrl, title: 'Studio portrait' },
        ],
      }
    : null;
  const publicOk =
    deepEq(publicAfterSave, expectedPublic) &&
    Object.keys(publicAfterSave.frames[0] ?? {})
      .sort()
      .join(',') === 'id,photoUrl,title';
  const galleryAfterSave = await gallerySnapshot();
  check(
    'save-and-identity',
    Boolean(bodyOk && savedToast && identityOk && publicOk && rowAltValue === 'Studio portrait'),
    `saveBody=${bodyOk} savedToast=${savedToast} identity=${identityOk} publicExact=${publicOk} reseededAlt="${rowAltValue}"`
  );

  // Case: removal is draft-only until Save proves otherwise. Remove →
  // approved warning → Undo restores, clears the warning, no Save.
  const removeButton = page.getByRole('button', { name: 'Remove Studio portrait from the reel' });
  await removeButton.click();
  const warningSeen = await waitForBodyText(page, REMOVAL_WARNING);
  await page.getByRole('button', { name: 'Undo removal' }).click();
  const warningCleared = await page
    .waitForFunction((t) => !(document.body?.innerText.includes(t) ?? false), REMOVAL_WARNING, {
      timeout: 10_000,
    })
    .then(() => true)
    .catch(() => false);
  const rowRestored = (await removeButton.count()) === 1;
  check(
    'removal-undo',
    warningSeen && warningCleared && rowRestored && state.saves.length === 1,
    `warning=${warningSeen} clearedOnUndo=${warningCleared} rowRestored=${rowRestored} saves=${state.saves.length}`
  );

  // Case: remove again, forced pre-commit failure. Public fixture and
  // draft stay intact (the removal is still pending in the draft).
  await removeButton.click();
  const warningSeen2 = await waitForBodyText(page, REMOVAL_WARNING);
  state.saveMode = 'fail';
  const clicked2 = await clickReelSave(page);
  const saved2 = clicked2 && (await waitForSavedCount(2));
  const errorSeen = saved2 && (await waitForBodyText(page, 'Fixture forced pre-commit failure.'));
  const publicAfterFail = await fixtureJson('/api/v1/home-reel');
  const draftIntact =
    (await page.getByText(REMOVAL_WARNING).count()) > 0 && (await removeButton.count()) === 0;
  // Wave 2 New Important: the removal Save must carry the EXACT published
  // frame id in removedReelOnlyFrameIds, an editor always sending []
  // must fail here (the fixture would otherwise publish the empty list).
  const ackFailOk = deepEq(state.saves[1]?.body?.removedReelOnlyFrameIds, [publishedFrameId]);
  check(
    'removal-failure',
    Boolean(
      warningSeen2 &&
        errorSeen &&
        deepEq(publicAfterFail, publicAfterSave) &&
        draftIntact &&
        ackFailOk
    ),
    `errorToast=${errorSeen} publicUnchanged=${deepEq(publicAfterFail, publicAfterSave)} draftIntact=${draftIntact} ackFrameId=${ackFailOk}`
  );

  // Case: unconfirmed cleanup after commit. The SAME removal now saves
  // with photoCleanup unconfirmed: the published fixture updates, the
  // editor reseeds, the approved cleanup warning shows, and there is
  // no normal "Saved." confirmation and no repeat media PUT.
  // Sonner toasts do not reliably expire during a headless run, and
  // imperatively removing their DOM nodes corrupts React reconciliation
  // for the next render (observed insertBefore NotFoundError), so the
  // baseline is established React-safely: reload (fresh toaster, draft
  // reseeded from the still-published fixture) and redo the removal.
  const toastTextsNow = async () =>
    page
      .locator('[data-sonner-toast]')
      .evaluateAll((els) => els.map((e) => e.textContent ?? ''))
      .catch(() => []);
  await page.reload({ waitUntil: 'networkidle', timeout: 60_000 });
  const siteTabAfterReload = page.getByRole('radio', { name: 'Site', exact: true });
  if ((await siteTabAfterReload.count()) > 0) {
    await siteTabAfterReload.first().click();
  } else {
    await page.getByText('Site', { exact: true }).first().click();
  }
  await page.getByRole('heading', { name: 'Upload to Reel' }).waitFor({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Remove Studio portrait from the reel' }).click();
  await waitForBodyText(page, REMOVAL_WARNING);
  const savedBefore = (await toastTextsNow()).filter((t) => t.includes('Saved.')).length;
  state.saveMode = 'unconfirmed';
  const clicked3 = await clickReelSave(page);
  const saved3 = clicked3 && (await waitForSavedCount(3));
  const cleanupSeen = saved3 && (await waitForBodyText(page, CLEANUP_WARNING));
  await page.waitForTimeout(800);
  const toastTexts = await toastTextsNow();
  const savedAfter = toastTexts.filter((t) => t.includes('Saved.')).length;
  const noSavedToast = savedAfter === 0 && savedBefore === 0;
  const exactlyCleanupToast = toastTexts.length === 1 && toastTexts[0].trim() === CLEANUP_WARNING;
  const publicAfterUnconfirmed = await fixtureJson('/api/v1/home-reel');
  const editorReseeded =
    (await page.getByText(REMOVAL_WARNING).count()) === 0 && (await removeButton.count()) === 0;
  check(
    'removal-unconfirmed',
    Boolean(
      cleanupSeen &&
        toastTexts.some((t) => t.trim() === CLEANUP_WARNING) &&
        deepEq(state.saves[2]?.body?.removedReelOnlyFrameIds, [publishedFrameId]) &&
        noSavedToast &&
        exactlyCleanupToast &&
        deepEq(publicAfterUnconfirmed, { rotationEnabled: false, frames: [] }) &&
        editorReseeded &&
        state.mediaPuts.length === 1 &&
        state.saves[2]?.responseBody?.photoCleanup === 'unconfirmed'
    ),
    `cleanupWarning=${cleanupSeen} noSavedToast=${noSavedToast} exactlyCleanupToast=${exactlyCleanupToast} ackFrameId=${deepEq(state.saves[2]?.body?.removedReelOnlyFrameIds, [publishedFrameId])} (savedToasts ${savedBefore}->${savedAfter}, toasts=${toastTexts.length}) publicEmptied=${deepEq(publicAfterUnconfirmed, { rotationEnabled: false, frames: [] })} reseeded=${editorReseeded} mediaPuts=${state.mediaPuts.length} saves=${state.saves.length}`
  );

  // Case: stale upload preserved (wave 2 fixer). Tab B publishes a
  // reel-only frame directly in the fixture; this editor (which never
  // saw it) uploads a new photo and Saves its stale draft. The fixture
  // answers the real stale-omission 400; the staged row, its alt, and
  // the published fixture must all survive untouched.
  const TAB_B_FRAME_ID = '00000000-0000-4000-8000-00000000bb01';
  state.staffReel = {
    rotationEnabled: false,
    frames: [
      {
        id: TAB_B_FRAME_ID,
        photoUrl: `${fixtureOrigin}/images/reel-second-tab.jpg`,
        title: 'Second tab photo',
        isPublic: true,
        source: 'reel-only',
      },
    ],
  };
  state.saveMode = 'complete';
  await chooseReelFile(page, {
    name: 'second-portrait.jpg',
    mimeType: 'image/jpeg',
    buffer: JPEG,
  });
  await waitReelPreview(page);
  await page.locator('#reelUploadAlt').fill('Second portrait');
  await clickReelAdd(page);
  const stagedRow2Seen = await waitForBodyText(page, 'New upload: not published until Save');
  const clickedStale = await clickReelSave(page);
  const savedStale = clickedStale && (await waitForSavedCount(4));
  const staleMsgSeen =
    savedStale &&
    (await waitForBodyText(
      page,
      'A reel-only photo was added in another session. Refresh before saving.'
    ));
  const publicAfterStale = await fixtureJson('/api/v1/home-reel');
  const stagedAltStill = await page
    .locator('#reelAlt-0')
    .inputValue()
    .catch(() => null);
  check(
    'stale-upload-preserved',
    Boolean(
      stagedRow2Seen &&
        staleMsgSeen &&
        stagedAltStill === 'Second portrait' &&
        deepEq(publicAfterStale, {
          rotationEnabled: false,
          frames: [
            {
              id: TAB_B_FRAME_ID,
              photoUrl: `${fixtureOrigin}/images/reel-second-tab.jpg`,
              title: 'Second tab photo',
            },
          ],
        }) &&
        state.saves[3]?.mode === 'stale' &&
        state.mediaPuts.length === 2
    ),
    `stagedRow=${stagedRow2Seen} staleError=${staleMsgSeen} stagedAltKept="${stagedAltStill}" publicUnchanged=${deepEq(publicAfterStale, { rotationEnabled: false, frames: [{ id: TAB_B_FRAME_ID, photoUrl: `${fixtureOrigin}/images/reel-second-tab.jpg`, title: 'Second tab photo' }] })} saves=${state.saves.length} mediaPuts=${state.mediaPuts.length}`
  );

  // Case: removal acknowledgement, named (wave 2 fixer). The initial
  // upload Save carries []; BOTH removal Saves carry exactly the
  // published frame id. An editor always sending [] fails here.
  check(
    'removal-acknowledgement',
    deepEq(state.saves[0]?.body?.removedReelOnlyFrameIds, []) &&
      deepEq(state.saves[1]?.body?.removedReelOnlyFrameIds, [publishedFrameId]) &&
      deepEq(state.saves[2]?.body?.removedReelOnlyFrameIds, [publishedFrameId]),
    `initialUpload=[] removalFailure=${deepEq(state.saves[1]?.body?.removedReelOnlyFrameIds, [publishedFrameId])} removalUnconfirmed=${deepEq(state.saves[2]?.body?.removedReelOnlyFrameIds, [publishedFrameId])} frameId=${publishedFrameId}`
  );

  // Case: redirects prevented on every hop/type (wave 2 final retry).
  // Direct off-origin, allowed-to-allowed-to-off-origin chain, and an
  // SSE-spoofed Accept header must EACH abort at the first response:
  // browser fetch rejects (evaluation itself succeeds), the recorder
  // is never hit, and the chained second fixture hop is never fetched
  // upstream (fixture count for /probe-redirect stays at direct+SSE).
  const fetchFollowingRedirect = (url, headers) =>
    page
      .evaluate(
        async ({ url: u, headers: h }) => {
          try {
            const r = await fetch(u, { redirect: 'follow', headers: h });
            return { rejected: false, status: r.status };
          } catch {
            return { rejected: true };
          }
        },
        { url, headers }
      )
      .catch(() => ({ rejected: true, evalFailed: true }));
  const directRedirect = await fetchFollowingRedirect(`${fixtureOrigin}/probe-redirect`, {});
  const chainedRedirect = await fetchFollowingRedirect(`${fixtureOrigin}/probe-redirect-chain`, {});
  const sseRedirect = await fetchFollowingRedirect(`${fixtureOrigin}/probe-redirect`, {
    accept: 'text/event-stream',
  });
  await page.waitForTimeout(500);
  const probeRedirectHits = state.requestCounts['GET /probe-redirect'] ?? 0;
  const probeChainHits = state.requestCounts['GET /probe-redirect-chain'] ?? 0;
  check(
    'redirect-blocked',
    directRedirect.rejected === true &&
      chainedRedirect.rejected === true &&
      sseRedirect.rejected === true &&
      !directRedirect.evalFailed &&
      !chainedRedirect.evalFailed &&
      !sseRedirect.evalFailed &&
      state.redirectTargetHits === 0 &&
      probeRedirectHits === 2 &&
      probeChainHits === 1 &&
      state.blockedRedirects.length === 3 &&
      state.routeErrors.length === 0,
    `directRejected=${directRedirect.rejected} chainRejected=${chainedRedirect.rejected} sseRejected=${sseRedirect.rejected} targetHits=${state.redirectTargetHits} probeRedirectHits=${probeRedirectHits} chainHits=${probeChainHits} routeErrors=${state.routeErrors.length} blocked=[${state.blockedRedirects.join('; ')}]`
  );

  // Case: websocket upgrade mocked, never connected upstream (wave 2
  // final retry). The socket to the disallowed loopback recorder must
  // open against the mock, record its origin as unexpected, and never
  // reach the recorder.
  const socketResult = await page
    .evaluate(async (url) => {
      return await new Promise((resolve) => {
        const socket = new WebSocket(url);
        const timer = setTimeout(() => resolve({ open: false, timeout: true }), 3000);
        socket.onopen = () => {
          clearTimeout(timer);
          socket.close();
          resolve({ open: true });
        };
        socket.onerror = () => {
          clearTimeout(timer);
          resolve({ open: false, error: true });
        };
      });
    }, `ws://127.0.0.1:${redirectRecorderPort}/ws`)
    .catch(() => ({ open: false, evalFailed: true }));
  await page.waitForTimeout(300);
  check(
    'websocket-mocked',
    socketResult.open === true &&
      state.redirectTargetHits === 0 &&
      state.unexpectedSocketOrigins.length === 1 &&
      state.unexpectedSocketOrigins[0].includes(String(redirectRecorderPort)),
    `socketOpen=${socketResult.open} targetHits=${state.redirectTargetHits} unexpectedSockets=[${state.unexpectedSocketOrigins.join('; ')}]`
  );

  // Case: Gallery originals never moved. Readback (incl. original URL,
  // derived thumbnail URL, and thumbnail bytes) is byte-identical
  // before/after staging, Save, and removal; the thumb handler serves
  // the expected bytes at every stage; no write reached any Gallery route.
  const galleryAfterRemoval = await gallerySnapshot();
  const thumbServedEverywhere =
    galleryBefore.thumbOk &&
    galleryAfterStaging.thumbOk &&
    galleryAfterSave.thumbOk &&
    galleryAfterRemoval.thumbOk;
  check(
    'gallery-originals',
    deepEq(galleryAfterStaging.text, galleryBefore.text) &&
      deepEq(galleryAfterSave.text, galleryBefore.text) &&
      deepEq(galleryAfterRemoval.text, galleryBefore.text) &&
      thumbServedEverywhere &&
      state.galleryWrites === 0,
    `staging=${deepEq(galleryAfterStaging.text, galleryBefore.text)} save=${deepEq(galleryAfterSave.text, galleryBefore.text)} removal=${deepEq(galleryAfterRemoval.text, galleryBefore.text)} thumbBytesServed=${thumbServedEverywhere} galleryWrites=${state.galleryWrites}`
  );

  const staffAuthOk = state.staffReadAuth.length > 0 && state.staffReadAuth.every(Boolean);
  check(
    'no-unexpected-writes',
    state.unexpectedWrites.length === 0 &&
      state.galleryWrites === 0 &&
      state.externalRequests.length === 0 &&
      state.routeErrors.length === 0 &&
      state.unexpectedGets.length === 0 &&
      state.fixtureErrors.length === 0 &&
      state.saves.length === 4 &&
      state.redirectTargetHits === 0 &&
      state.blockedRedirects.length === 3 &&
      state.unexpectedSocketOrigins.length === 1 &&
      staffAuthOk,
    `unexpectedWrites=[${state.unexpectedWrites.join('; ')}] galleryWrites=${state.galleryWrites} externalRequests=[${state.externalRequests.join('; ')}] routeErrors=[${state.routeErrors.join('; ')}] unexpectedGets=[${state.unexpectedGets.join('; ')}] fixtureErrors=[${state.fixtureErrors.join('; ')}] saves=${state.saves.length} authForwarded=${staffAuthOk} (staffReads=${state.staffReadAuth.length}, snapshotReads=${state.snapshotReads}, presignAuth=${state.presigns.every((p) => p.hasAuth)})`
  );

  // ================= #383 framing phase =================
  // Same context, fixture, sign-in and request recorder: no new harness.
  // The fixture is reset to a known framed-able reel, the Gallery read gains
  // a second public photo, and every image is the asymmetric marked JPEG.
  const asymmetricDataUrl = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 800;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const gradient = ctx.createLinearGradient(0, 0, 1200, 800);
    gradient.addColorStop(0, '#102030');
    gradient.addColorStop(1, '#f0d0a0');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 1200, 800);
    // The marked subject: magenta at (300,200), white at the centre,
    // yellow lower right, so any drift or wrong projection is visible.
    ctx.fillStyle = '#ff00aa';
    ctx.beginPath();
    ctx.arc(300, 200, 70, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(560, 360, 80, 80);
    ctx.fillStyle = '#ffd400';
    ctx.beginPath();
    ctx.moveTo(850, 650);
    ctx.lineTo(950, 650);
    ctx.lineTo(900, 550);
    ctx.closePath();
    ctx.fill();
    return canvas.toDataURL('image/jpeg', 0.9);
  });
  if (!asymmetricDataUrl) throw new Error('asymmetric fixture generation failed');
  state.asymmetricJpeg = Buffer.from(asymmetricDataUrl.split(',')[1], 'base64');
  state.galleryPhotos = [GALLERY_PHOTO, GALLERY_PHOTO_2];
  const setGalleryActive = (active) => {
    state.galleryPhotos = state.galleryPhotos.map((photo) =>
      photo.id === GALLERY_PHOTO_ID ? { ...photo, isActive: active } : photo
    );
  };
  setGalleryActive(true);
  const GALLERY_FRAME_ID = '00000000-0000-4000-8000-0000000f1001';
  const REEL_ONLY_FRAME_ID = '00000000-0000-4000-8000-0000000f1002';
  state.staffReel = {
    rotationEnabled: false,
    frames: [
      {
        id: GALLERY_FRAME_ID,
        photoUrl: `${fixtureOrigin}/images/gallery.jpg`,
        title: 'Gallery portrait',
        galleryPhotoId: GALLERY_PHOTO_ID,
        isPublic: true,
        source: 'gallery',
      },
      {
        id: REEL_ONLY_FRAME_ID,
        photoUrl: `${fixtureOrigin}/images/reel-framing.jpg`,
        title: 'Reel framing photo',
        isPublic: true,
        source: 'reel-only',
      },
    ],
  };
  state.saveMode = 'complete';
  state.presignDelayMs = 0;
  state.saveDelayMs = 0;
  const galleryBeforeFraming = await gallerySnapshot();
  const mediaPutsBeforeFraming = state.mediaPuts.length;
  await page.reload({ waitUntil: 'networkidle', timeout: 60_000 });
  await selectSiteTab(page);
  await page.getByRole('heading', { name: 'Upload to Reel' }).waitFor({ timeout: 30_000 });

  // ---- rotation-off lead vs inactive (I4) -------------------------------
  // Rotation is Off: the Gallery row leads, so the second eligible row
  // (reel-only) must preview at the rotating default and be explained as not
  // currently shown, never as "not public".
  await openFraming(page, 'Reel framing photo');
  const secondEligibleCanonical = await readCanonical(page);
  const notShownExplained = await waitForBodyText(page, 'currently shown on the homepage');
  const calledNotPublic = (await page.getByText('This photo is not public.').count()) > 0;
  const secondEligiblePlacement = placementMatches(await readPlacement(page));
  await page.getByRole('button', { name: 'Cancel' }).click();

  // ---- image readiness (I3) --------------------------------------------
  const retainedPhoto = state.staffReel.frames[1];
  const retainedUrl = retainedPhoto.photoUrl;
  const retainedFraming = retainedPhoto.framing;
  retainedPhoto.photoUrl = `${fixtureOrigin}/images/slow-framing.jpg`;
  retainedPhoto.framing = { x: 0.4, y: 0.6, zoom: 1.3 };
  state.imageDelayMs = 2000;
  await forceWindowRefetch(page);
  await openFramingPending(page, 'Reel framing photo');
  const loadingSeen = await page.getByTestId('reel-framing-loading').isVisible();
  const applyDisabledLoading = await page
    .getByRole('button', { name: 'Apply framing' })
    .isDisabled();
  const zoomDisabledLoading = await page.getByTestId('reel-framing-zoom').isDisabled();
  await page
    .getByTestId('reel-framing-loading')
    .waitFor({ state: 'detached', timeout: 15_000 })
    .catch(() => {});
  const applyEnabledAfterLoad = await page
    .getByRole('button', { name: 'Apply framing' })
    .isEnabled();
  await page.getByRole('button', { name: 'Cancel' }).click();
  state.imageDelayMs = 0;

  state.brokenImages.add('/images/broken-framing.jpg');
  retainedPhoto.photoUrl = `${fixtureOrigin}/images/broken-framing.jpg`;
  await forceWindowRefetch(page);
  await openFramingPending(page, 'Reel framing photo');
  const unavailableSeen = await page
    .getByTestId('reel-framing-unavailable')
    .waitFor({ timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  const applyDisabledBroken = await page
    .getByRole('button', { name: 'Apply framing' })
    .isDisabled();
  const retainedCanonical = await readCanonical(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await openFramingPending(page, 'Reel framing photo');
  const retainedAfterFailure = await readCanonical(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  retainedPhoto.photoUrl = retainedUrl;
  retainedPhoto.framing = retainedFraming;
  state.brokenImages.delete('/images/broken-framing.jpg');
  await forceWindowRefetch(page);
  check(
    'framing-readiness-and-rotation-off',
    secondEligibleCanonical.mode === 'inactive' &&
      notShownExplained &&
      !calledNotPublic &&
      secondEligiblePlacement.ok &&
      loadingSeen &&
      applyDisabledLoading &&
      zoomDisabledLoading &&
      applyEnabledAfterLoad &&
      unavailableSeen &&
      applyDisabledBroken &&
      retainedCanonical.x === 0.4 &&
      retainedCanonical.y === 0.6 &&
      retainedCanonical.zoom === 1.3 &&
      deepEq(retainedAfterFailure, retainedCanonical),
    `secondMode=${secondEligibleCanonical.mode} notShown=${notShownExplained} calledNotPublic=${calledNotPublic} placement=${secondEligiblePlacement.detail} loading=${loadingSeen} applyOffLoading=${applyDisabledLoading} zoomOffLoading=${zoomDisabledLoading} applyOnLoaded=${applyEnabledAfterLoad} unavailable=${unavailableSeen} applyOffBroken=${applyDisabledBroken} retained=${JSON.stringify(retainedCanonical)} afterFailure=${JSON.stringify(retainedAfterFailure)}`
  );

  const savesBeforeTry = state.saves.length;
  const orderBeforeArrow = await rowOrder(page);
  const trigger = await openFraming(page, 'Gallery portrait');
  let trapped = true;
  const focusTrail = [];
  for (let i = 0; i < 20; i += 1) {
    await page.keyboard.press('Tab');
    const where = await page.evaluate(() => {
      const active = document.activeElement;
      const dialog = document.querySelector('[data-testid="reel-framing-dialog"]');
      const isGuard =
        active === document.body ||
        active?.hasAttribute('data-base-ui-focus-guard') ||
        Boolean(active?.closest('[data-base-ui-focus-guard]'));
      return {
        inside: (dialog?.contains(active) ?? false) || isGuard,
        tag: active?.tagName ?? null,
        label:
          active?.getAttribute('aria-label') ?? active?.textContent?.trim().slice(0, 20) ?? null,
      };
    });
    focusTrail.push(where.tag === 'BODY' ? 'BODY' : `${where.tag}:${where.label}`);
    trapped = trapped && where.inside;
  }
  await page.locator('#reel-framing-cropper').waitFor({ timeout: 10_000 });
  await page.locator('#reel-framing-cropper').focus();
  const beforeArrow = await readCanonical(page);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(150);
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(150);
  const afterArrow = await readCanonical(page);
  const orderAfterArrow = await rowOrder(page);
  const beforeDrag = await readCanonical(page);
  const dragged = await dragCropper(page, 40, 24);
  const afterDrag = await readCanonical(page);
  const zoomAttrs = await page
    .getByTestId('reel-framing-zoom')
    .evaluate((el) => ({ min: el.min, max: el.max, step: el.step }));
  await setZoom(page, 1.5);
  const zoom15 = await readCanonical(page);
  const multiplier15 = await page.getByTestId('reel-framing-zoom-value').innerText();
  await setZoom(page, 3);
  const zoom3 = await readCanonical(page);
  await setZoom(page, 5);
  const zoomClamped = await readCanonical(page);
  await page.getByRole('button', { name: 'Reset' }).click();
  const afterReset = await readCanonical(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByTestId('reel-framing-dialog').waitFor({ state: 'detached', timeout: 10_000 });
  const cancelledNoDirty = (await page.getByText('Unsaved changes').count()) === 0;
  await openFraming(page, 'Gallery portrait');
  const reopenedAfterCancel = await readCanonical(page);
  await page.keyboard.press('Escape');
  await page.getByTestId('reel-framing-dialog').waitFor({ state: 'detached', timeout: 10_000 });
  const focusReturned = await trigger.evaluate((el) => document.activeElement === el);
  check(
    'framing-try-without-publishing',
    trapped &&
      (beforeArrow.x !== afterArrow.x || beforeArrow.y !== afterArrow.y) &&
      deepEq(orderBeforeArrow, orderAfterArrow) &&
      dragged &&
      !sameCanonical(beforeDrag, afterDrag) &&
      zoomAttrs.min === '1' &&
      zoomAttrs.max === '3' &&
      zoomAttrs.step === '0.05' &&
      zoom15.zoom === 1.5 &&
      multiplier15.includes('1.50') &&
      zoom3.zoom === 3 &&
      zoomClamped.zoom === 3 &&
      afterReset.x === null &&
      afterReset.zoom === 1 &&
      reopenedAfterCancel.x === null &&
      reopenedAfterCancel.zoom === 1 &&
      cancelledNoDirty &&
      focusReturned &&
      state.saves.length === savesBeforeTry,
    `trapped=${trapped} trail=${focusTrail.join('>')} arrow=${JSON.stringify(beforeArrow)}->${JSON.stringify(afterArrow)} orderStable=${deepEq(orderBeforeArrow, orderAfterArrow)} dragChanged=${!sameCanonical(beforeDrag, afterDrag)} zoom=${JSON.stringify(zoomAttrs)} z1.5=${zoom15.zoom}/${multiplier15} z3=${zoom3.zoom} clamp=${zoomClamped.zoom} reset=${JSON.stringify(afterReset)} reopen=${JSON.stringify(reopenedAfterCancel)} noDirty=${cancelledNoDirty} focusReturned=${focusReturned} saves=${state.saves.length - savesBeforeTry}`
  );

  // ---- preview-parity ----------------------------------------------------
  await openFraming(page, 'Gallery portrait');
  await dragCropper(page, 50, 30);
  const parityPhone = await readCanonical(page);
  const parityPhonePlacement = placementMatches(await readPlacement(page));
  await capture(page, '01-framing-phone-390x844.png');
  await page.getByTestId('reel-framing-shape-desktop').click();
  await page.waitForTimeout(350);
  const parityDesktop = await readCanonical(page);
  const parityDesktopPlacement = placementMatches(await readPlacement(page));
  await capture(page, '02-framing-desktop-1280x720.png');
  await dragCropper(page, -30, 20);
  const parityEditedDesktop = await readCanonical(page);
  await page.getByTestId('reel-framing-shape-phone').click();
  await page.waitForTimeout(350);
  const parityBackPhone = await readCanonical(page);
  const parityBackPhonePlacement = placementMatches(await readPlacement(page));
  let switchesStable = true;
  const savesBeforeSwitches = state.saves.length;
  const dirtyBeforeSwitches = (await page.getByText('Unsaved changes').count()) > 0;
  for (let i = 0; i < 4; i += 1) {
    await page.getByTestId(`reel-framing-shape-${i % 2 === 0 ? 'desktop' : 'phone'}`).click();
    await page.waitForTimeout(200);
    switchesStable = switchesStable && sameCanonical(await readCanonical(page), parityBackPhone);
  }
  await page.getByTestId('reel-framing-shape-phone').click();
  await page.waitForTimeout(250);
  // Switch-only must never write or dirty the draft (minor 22).
  const switchesNoPut = state.saves.length === savesBeforeSwitches;
  const switchesNoDirty =
    (await page.getByText('Unsaved changes').count()) > 0 === dirtyBeforeSwitches;
  // Two-finger pinch must not move the canonical value at all: the stepped
  // slider is the only zoom authority (the cropper refuses two-finger
  // touches) and a pinch is suppressed for the whole gesture.
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const pinchBox = await page.getByTestId('reel-framing-box').boundingBox();
  const beforePinch = await readCanonical(page);
  if (pinchBox) {
    const cx = pinchBox.x + pinchBox.width / 2;
    const cy = pinchBox.y + pinchBox.height / 2;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { x: cx - 40, y: cy },
        { x: cx + 40, y: cy },
      ],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        { x: cx - 90, y: cy + 30 },
        { x: cx + 90, y: cy - 10 },
      ],
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await page.waitForTimeout(300);
  const afterPinch = await readCanonical(page);
  const pinchPlacement = placementMatches(await readPlacement(page));
  // Both focus coordinates AND zoom are unchanged by the pinch.
  const pinchStable =
    sameCanonical(beforePinch, afterPinch) && afterPinch.zoom === beforePinch.zoom;
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  // Rapid drag/release: the final accepted drag must be reconciled with the
  // canonical value (displayed placement == what Apply would save).
  await setZoom(page, 1.5);
  const beforeRapid = await readCanonical(page);
  const rapidDragged = await dragCropperRapid(page, 36, -24);
  await page.waitForTimeout(300);
  const afterRapid = await readCanonical(page);
  const rapidPlacement = placementMatches(await readPlacement(page));
  const rapidBothAxes = afterRapid.x !== beforeRapid.x && afterRapid.y !== beforeRapid.y;
  const rapidZoomKept = afterRapid.zoom === beforeRapid.zoom;
  const rapidReconciled =
    rapidPlacement.ok &&
    (await readPlacement(page).then(
      (placement) =>
        placement?.x === afterRapid.x &&
        placement?.y === afterRapid.y &&
        placement?.zoom === afterRapid.zoom
    ));
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.waitForTimeout(350);
  const parityResized = await readCanonical(page);
  const parityResizedPlacement = placementMatches(await readPlacement(page));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.waitForTimeout(350);
  await setZoom(page, 2);
  const parityZoomed = await readCanonical(page);
  await page.getByTestId('reel-framing-shape-desktop').click();
  await page.waitForTimeout(300);
  const parityZoomedDesktop = await readCanonical(page);
  const parityZoomedPlacement = placementMatches(await readPlacement(page));
  await page.waitForTimeout(250);
  const motion = await page.getByTestId('reel-framing-dialog').evaluate((el) => {
    const style = getComputedStyle(el);
    return { transform: style.transform, animationName: style.animationName };
  });
  const noScale =
    (motion.transform === 'none' || motion.transform === 'matrix(1, 0, 0, 1, 0, 0)') &&
    !motion.animationName.includes('zoom');
  await page.getByRole('button', { name: 'Apply framing' }).click();
  await page.getByTestId('reel-framing-dialog').waitFor({ state: 'detached', timeout: 10_000 });
  await openFraming(page, 'Gallery portrait');
  const parityReopened = await readCanonical(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openFraming(page, 'Gallery portrait');
  const reducedMotion = await page.getByTestId('reel-framing-dialog').evaluate((el) => {
    const style = getComputedStyle(el);
    return { animationName: style.animationName, animationDuration: style.animationDuration };
  });
  await page.keyboard.press('Escape');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 480, height: 800 });
  await openFraming(page, 'Gallery portrait');
  const narrow = await page.evaluate(() => {
    const dialog = document.querySelector('[data-testid="reel-framing-dialog"]');
    const apply = [...document.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Apply framing')
    );
    if (!dialog || !apply) return null;
    const d = dialog.getBoundingClientRect();
    const a = apply.getBoundingClientRect();
    return {
      dialogInView: d.left >= 0 && d.right <= window.innerWidth && d.top >= 0,
      applyInView: a.top >= 0 && a.bottom <= window.innerHeight,
      noHorizontalOverflow: document.documentElement.scrollWidth <= window.innerWidth,
    };
  });
  await capture(page, '03-framing-narrow-480x800.png');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.setViewportSize({ width: 1280, height: 900 });

  // Inactive: a retained hidden Gallery row stays frameable but never leads.
  setGalleryActive(false);
  await page.reload({ waitUntil: 'networkidle', timeout: 60_000 });
  await selectSiteTab(page);
  await page.getByRole('heading', { name: 'Upload to Reel' }).waitFor({ timeout: 30_000 });
  await waitUntil(async () => (await page.getByText('Not public').count()) > 0, 8000);
  const framingButtonHidden = page.getByRole('button', {
    name: 'Adjust framing for Gallery portrait',
  });
  const hiddenEnabled = await framingButtonHidden.isEnabled();
  const hiddenNotPublic = (await page.getByText('Not public').count()) > 0;
  const leadIsNotHidden =
    (await page
      .locator(`[data-reel-row="gallery:${GALLERY_PHOTO_ID}"]`)
      .getByText('Lead', { exact: true })
      .count()) === 0;
  await openFraming(page, 'Gallery portrait');
  const inactiveCanonical = await readCanonical(page);
  const inactiveExplained = await waitForBodyText(page, 'not public');
  await capture(page, '04-framing-inactive-hidden.png');
  await page.getByRole('button', { name: 'Cancel' }).click();
  setGalleryActive(true);
  await page.reload({ waitUntil: 'networkidle', timeout: 60_000 });
  await selectSiteTab(page);
  await page.getByRole('heading', { name: 'Upload to Reel' }).waitFor({ timeout: 30_000 });
  check(
    'framing-preview-parity',
    parityPhonePlacement.ok &&
      sameCanonical(parityPhone, parityDesktop) &&
      parityDesktopPlacement.ok &&
      sameCanonical(parityEditedDesktop, parityBackPhone) &&
      parityBackPhonePlacement.ok &&
      switchesStable &&
      switchesNoPut &&
      switchesNoDirty &&
      pinchStable &&
      pinchPlacement.ok &&
      rapidDragged &&
      rapidBothAxes &&
      rapidZoomKept &&
      rapidReconciled &&
      sameCanonical(afterRapid, parityResized) &&
      parityResizedPlacement.ok &&
      parityZoomed.x === parityResized.x &&
      parityZoomed.y === parityResized.y &&
      parityZoomed.zoom === 2 &&
      sameCanonical(parityZoomed, parityZoomedDesktop) &&
      parityZoomedPlacement.ok &&
      noScale &&
      sameCanonical(parityReopened, parityZoomed) &&
      reducedMotion.animationName === 'none' &&
      Boolean(narrow?.dialogInView && narrow?.applyInView && narrow?.noHorizontalOverflow) &&
      hiddenEnabled &&
      hiddenNotPublic &&
      leadIsNotHidden &&
      inactiveCanonical.mode === 'inactive' &&
      inactiveExplained,
    `phone=${parityPhonePlacement.detail} desktop=${parityDesktopPlacement.detail} back=${parityBackPhonePlacement.detail} switchesStable=${switchesStable} switchesNoPut=${switchesNoPut} switchesNoDirty=${switchesNoDirty} pinchStable=${pinchStable}(${JSON.stringify(beforePinch)}->${JSON.stringify(afterPinch)}) pinchPlacement=${pinchPlacement.detail} rapid=${rapidDragged}/${rapidBothAxes}/${rapidZoomKept}/${rapidReconciled}(${JSON.stringify(beforeRapid)}->${JSON.stringify(afterRapid)}) rapidPlacement=${rapidPlacement.detail} resized=${parityResizedPlacement.detail} zoom=${JSON.stringify(parityZoomed)} zoomDesktop=${parityZoomedPlacement.detail} noScale=${noScale}(${JSON.stringify(motion)}) reopen=${JSON.stringify(parityReopened)} reduced=${JSON.stringify(reducedMotion)} narrow=${JSON.stringify(narrow)} hiddenEnabled=${hiddenEnabled} hiddenNotPublic=${hiddenNotPublic} leadNotHidden=${leadIsNotHidden} inactiveMode=${inactiveCanonical.mode} inactiveExplained=${inactiveExplained}`
  );

  // ---- apply-reorder-and-reset ------------------------------------------
  const savesBeforeApply = state.saves.length;
  await openFraming(page, 'Gallery portrait');
  await dragCropper(page, 44, 18);
  await setZoom(page, 1.25);
  const galleryApplied = await readCanonical(page);
  await page.getByRole('button', { name: 'Apply framing' }).click();
  const dirtyAfterApply = (await page.getByText('Unsaved changes').count()) > 0;
  const noPutAfterApply = state.saves.length === savesBeforeApply;
  await page.getByRole('button', { name: 'Move Gallery portrait down' }).click();
  await openFraming(page, 'Gallery portrait');
  const afterReorder = await readCanonical(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Remove Gallery portrait from the reel' }).click();
  await page.getByRole('button', { name: /^Gallery portrait, .*Add to reel/ }).click();
  await openFraming(page, 'Gallery portrait');
  const afterRepick = await readCanonical(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await openFraming(page, 'Reel framing photo');
  // Give the crop slack on both axes first: as the lead it opens clamped to
  // the static right-center edge, where a left/down drag is legitimately
  // blocked and would stage nothing.
  await setZoom(page, 1.5);
  await dragCropper(page, -36, 26);
  await page.waitForTimeout(120);
  const reelOnlyApplied = await readCanonical(page);
  await page.getByRole('button', { name: 'Apply framing' }).click();
  await page.getByRole('button', { name: 'Remove Reel framing photo from the reel' }).click();
  await page.getByRole('button', { name: 'Undo removal' }).click();
  await openFraming(page, 'Reel framing photo');
  const afterUndo = await readCanonical(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  const savedOnce = await clickReelSave(page);
  const savedOnceDone = savedOnce && (await waitForSavedCount(savesBeforeApply + 1));
  const applySaveBody = state.saves[savesBeforeApply]?.body;
  const gallerySaveFrame = applySaveBody?.frames.find((f) => f.source === 'gallery');
  const reelOnlySaveFrame = applySaveBody?.frames.find((f) => f.source === 'reel-only');
  const customAfterSave = (await page.getByText('Custom framing').count()) >= 2;
  const savedBadge = (await page.getByText('Unsaved changes').count()) === 0;
  const savesBeforeReset = state.saves.length;
  await openFraming(page, 'Gallery portrait');
  await page.getByRole('button', { name: 'Reset' }).click();
  const resetImmediate = await readCanonical(page);
  const resetPlacement = placementMatches(await readPlacement(page));
  await page.getByRole('button', { name: 'Apply framing' }).click();
  const resetSaved = await clickReelSave(page);
  const resetSavedDone = resetSaved && (await waitForSavedCount(savesBeforeReset + 1));
  const resetSaveFrame = state.saves[savesBeforeReset]?.body.frames.find(
    (f) => f.source === 'gallery'
  );
  await openFraming(page, 'Reel framing photo');
  const priorReelOnly = await readCanonical(page);
  await page.getByRole('button', { name: 'Reset' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await openFraming(page, 'Reel framing photo');
  const afterResetCancel = await readCanonical(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  check(
    'framing-apply-reorder-reset',
    dirtyAfterApply &&
      noPutAfterApply &&
      sameCanonical(afterReorder, galleryApplied) &&
      sameCanonical(afterRepick, galleryApplied) &&
      sameCanonical(afterUndo, reelOnlyApplied) &&
      savedOnceDone &&
      deepEq(gallerySaveFrame?.framing, framingOf(galleryApplied)) &&
      deepEq(reelOnlySaveFrame?.framing, framingOf(reelOnlyApplied)) &&
      customAfterSave &&
      savedBadge &&
      resetImmediate.x === null &&
      resetImmediate.zoom === 1 &&
      resetPlacement.ok &&
      resetSavedDone &&
      deepEq(resetSaveFrame?.framing, null) &&
      sameCanonical(priorReelOnly, afterResetCancel),
    `dirty=${dirtyAfterApply} noPut=${noPutAfterApply} reorder=${JSON.stringify(afterReorder)} repick=${JSON.stringify(afterRepick)} undo=${JSON.stringify(afterUndo)} savedOnce=${savedOnceDone} gallerySave=${JSON.stringify(gallerySaveFrame?.framing)} reelOnlySave=${JSON.stringify(reelOnlySaveFrame?.framing)} customAfterSave=${customAfterSave} badgeSaved=${savedBadge} resetImmediate=${JSON.stringify(resetImmediate)} resetPlacement=${resetPlacement.detail} resetSaved=${resetSavedDone} resetFrame=${JSON.stringify(resetSaveFrame?.framing)} priorReelOnly=${JSON.stringify(priorReelOnly)} afterResetCancel=${JSON.stringify(afterResetCancel)}`
  );

  // ---- availability-and-retry -------------------------------------------
  const staffReelSnapshot = async () => {
    const res = await fetch(`${fixtureOrigin}/api/v1/admin/home-reel`, {
      headers: { 'x-probe-snapshot': '1' },
    });
    return res.json();
  };
  // Pending upload disables editing; the bound staged row is editable.
  state.presignDelayMs = 1000;
  await chooseReelFile(page, {
    name: 'framing-upload.jpg',
    mimeType: 'image/jpeg',
    buffer: state.asymmetricJpeg,
  });
  await waitReelPreview(page);
  await page.locator('#reelUploadAlt').fill('Framing upload');
  await clickReelAdd(page);
  await reelUpload(page)
    .getByRole('button', { name: 'Cancel', exact: true })
    .waitFor({ timeout: 5000 })
    .catch(() => undefined);
  const disabledWhilePending = await page
    .getByRole('button', { name: /^Adjust framing for/ })
    .first()
    .isDisabled();
  const stagedSeen = await waitForBodyText(page, 'New upload: not published until Save');
  const boundEditable = await page
    .getByRole('button', { name: 'Adjust framing for Framing upload' })
    .isEnabled();
  state.presignDelayMs = 0;
  // Active Save disables editing.
  await openFraming(page, 'Framing upload');
  await dragCropper(page, 24, 12);
  await page.getByRole('button', { name: 'Apply framing' }).click();
  state.saveDelayMs = 1000;
  const savesBeforeActive = state.saves.length;
  const saveStarted = await clickReelSave(page);
  await page.waitForTimeout(150);
  const disabledWhileSaving = await page
    .getByRole('button', { name: /^Adjust framing for/ })
    .first()
    .isDisabled();
  await waitForSavedCount(savesBeforeActive + 1, 20000);
  state.saveDelayMs = 0;
  await waitForBodyText(page, 'Saved.');
  // Forced failure: live fixture unchanged, draft retained; retry commits once.
  const liveBeforeFail = await staffReelSnapshot();
  state.saveMode = 'fail';
  const savesBeforeFail = state.saves.length;
  await openFraming(page, 'Reel framing photo');
  await dragCropper(page, 30, -20);
  const retryFraming = await readCanonical(page);
  await page.getByRole('button', { name: 'Apply framing' }).click();
  const failClicked = await clickReelSave(page);
  const failAnswered = failClicked && (await waitForSavedCount(savesBeforeFail + 1));
  const failErrorSeen =
    failAnswered && (await waitForBodyText(page, 'Fixture forced pre-commit failure.'));
  const liveAfterFail = await staffReelSnapshot();
  const draftRetained =
    (await page.getByText('Unsaved changes').count()) > 0 &&
    (await page.getByText('Custom framing').count()) > 0;
  state.saveMode = 'complete';
  const retryClicked = await clickReelSave(page);
  const retryDone = retryClicked && (await waitForSavedCount(savesBeforeFail + 2));
  await waitForBodyText(page, 'Saved.');
  const retryReseeded = (await page.getByText('Unsaved changes').count()) === 0;
  const liveAfterRetry = await staffReelSnapshot();
  const retriedFrame = liveAfterRetry.frames.find((f) => f.id === REEL_ONLY_FRAME_ID);
  const galleryAfterFraming = await gallerySnapshot();
  check(
    'framing-availability-and-retry',
    disabledWhilePending &&
      stagedSeen &&
      boundEditable &&
      saveStarted &&
      disabledWhileSaving &&
      failErrorSeen &&
      deepEq(liveAfterFail, liveBeforeFail) &&
      draftRetained &&
      retryDone &&
      retryReseeded &&
      deepEq(retriedFrame?.framing, framingOf(retryFraming)) &&
      deepEq(galleryAfterFraming.text, galleryBeforeFraming.text) &&
      state.mediaPuts.length === mediaPutsBeforeFraming + 1,
    `disabledPending=${disabledWhilePending} staged=${stagedSeen} boundEditable=${boundEditable} saveStarted=${saveStarted} disabledSaving=${disabledWhileSaving} failError=${failErrorSeen} liveUnchangedOnFail=${deepEq(liveAfterFail, liveBeforeFail)} draftRetained=${draftRetained} retryDone=${retryDone} reseeded=${retryReseeded} retriedFraming=${JSON.stringify(retriedFrame?.framing)} applied=${JSON.stringify(retryFraming)} galleryUnchanged=${deepEq(galleryAfterFraming.text, galleryBeforeFraming.text)} mediaPuts=${state.mediaPuts.length - mediaPutsBeforeFraming}`
  );

  // ---- open-session protection + seeded Save baseline (I2, C1) ----------
  const C1_RETAINED_ID = '00000000-0000-4000-8000-0000000f2002';
  const SEED_GALLERY = { x: 0.2, y: 0.3, zoom: 1.2 };
  const SEED_RETAINED = { x: 0.7, y: 0.8, zoom: 1.6 };
  const SERVER_GALLERY = { x: 0.9, y: 0.1, zoom: 2 };
  const SERVER_RETAINED = { x: 0.1, y: 0.9, zoom: 1.4 };
  const seedRefetchReel = async () => {
    state.staffReel = {
      rotationEnabled: false,
      frames: [
        {
          id: GALLERY_PHOTO_ID,
          photoUrl: `${fixtureOrigin}/images/gallery.jpg`,
          title: 'Gallery portrait',
          galleryPhotoId: GALLERY_PHOTO_ID,
          isPublic: true,
          source: 'gallery',
          framing: { ...SEED_GALLERY },
        },
        {
          id: C1_RETAINED_ID,
          photoUrl: `${fixtureOrigin}/images/reel-framing.jpg`,
          title: 'Reel framing photo',
          isPublic: true,
          source: 'reel-only',
          framing: { ...SEED_RETAINED },
        },
      ],
    };
    state.galleryPhotos = [GALLERY_PHOTO, GALLERY_PHOTO_2];
    state.saveMode = 'complete';
    await page.reload({ waitUntil: 'networkidle', timeout: 60_000 });
    await selectSiteTab(page);
    await page.getByRole('heading', { name: 'Upload to Reel' }).waitFor({ timeout: 30_000 });
  };
  const triggerFocusRefetch = async () => {
    const before = state.requestCounts['GET /api/v1/admin/home-reel'] ?? 0;
    // React Query's focus manager listens on window 'visibilitychange' in
    // v5 (and treats the document as visible); dispatching it forces an
    // 'always' refetch without touching the page.
    await page.evaluate(() => {
      window.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(800);
    return (state.requestCounts['GET /api/v1/admin/home-reel'] ?? 0) > before;
  };

  // I2: an untouched Apply while a refetch landed under the open dialog must
  // stage nothing; closure then adopts the newer server value.
  await seedRefetchReel();
  const savesBeforeSession = state.saves.length;
  await openFraming(page, 'Gallery portrait');
  const sessionOpening = await readCanonical(page);
  state.staffReel.frames[0].framing = { ...SERVER_GALLERY };
  const sessionRefetched = await triggerFocusRefetch();
  const sessionDialogHeld = (await page.getByTestId('reel-framing-dialog').count()) === 1;
  const sessionValueHeld = sameCanonical(await readCanonical(page), sessionOpening);
  await page.getByRole('button', { name: 'Apply framing' }).click();
  await page.getByTestId('reel-framing-dialog').waitFor({ state: 'detached', timeout: 10_000 });
  const unchangedApplyClean = (await page.getByText('Unsaved changes').count()) === 0;
  await openFraming(page, 'Gallery portrait');
  const afterClosureReseed = await readCanonical(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  check(
    'framing-open-session-unchanged-apply',
    sessionRefetched &&
      sessionDialogHeld &&
      sessionValueHeld &&
      unchangedApplyClean &&
      deepEq(framingOf(afterClosureReseed), SERVER_GALLERY) &&
      state.saves.length === savesBeforeSession,
    `refetched=${sessionRefetched} dialogHeld=${sessionDialogHeld} valueHeld=${sessionValueHeld} cleanAfterApply=${unchangedApplyClean} reopened=${JSON.stringify(afterClosureReseed)} saves=${state.saves.length - savesBeforeSession}`
  );

  // I2: a background read error/retry must keep the dialog and its
  // unapplied work, not unmount it.
  await openFraming(page, 'Gallery portrait');
  await dragCropper(page, 30, 20);
  const stagedBeforeError = await readCanonical(page);
  state.reelReadMode = 'fail';
  await page.evaluate(() => {
    window.dispatchEvent(new Event('visibilitychange'));
  });
  const errorBannerSeen = await waitForBodyText(
    page,
    'The framing dialog keeps your unsaved work.',
    25_000
  );
  const dialogSurvivesError = (await page.getByTestId('reel-framing-dialog').count()) === 1;
  const stagedSurvivesError =
    dialogSurvivesError && sameCanonical(await readCanonical(page), stagedBeforeError);
  state.reelReadMode = 'ok';
  // The open modal legitimately intercepts pointer events for the card
  // behind it; invoke the retry control directly to exercise its handler.
  // A card that unmounted its error state is recorded by the next
  // assertions instead of aborting the probe.
  try {
    await page.getByRole('button', { name: 'Retry' }).evaluate((el) => el.click());
  } catch {}
  await page.waitForTimeout(1000);
  const dialogSurvivesRetry = (await page.getByTestId('reel-framing-dialog').count()) === 1;
  const stagedSurvivesRetry =
    dialogSurvivesRetry && sameCanonical(await readCanonical(page), stagedBeforeError);
  let stagedApplied = false;
  try {
    await page.getByRole('button', { name: 'Apply framing' }).click({ timeout: 10_000 });
    stagedApplied = (await page.getByText('Custom framing').count()) > 0;
  } catch {
    // A card that unmounts the dialog on a background error is exactly the
    // regression this case names: record it instead of aborting the probe.
  }
  check(
    'framing-session-survives-error-retry',
    errorBannerSeen &&
      dialogSurvivesError &&
      stagedSurvivesError &&
      dialogSurvivesRetry &&
      stagedSurvivesRetry &&
      stagedApplied,
    `banner=${errorBannerSeen} dialogError=${dialogSurvivesError} stagedError=${stagedSurvivesError} dialogRetry=${dialogSurvivesRetry} stagedRetry=${stagedSurvivesRetry} applied=${stagedApplied} staged=${JSON.stringify(stagedBeforeError)}`
  );

  // C1: with a dirty draft and a deferred refetch, Save compares framing
  // against the SEEDED baseline, not the latest query result: an older tab's
  // unchanged framing is omitted and the newer server crop survives, for a
  // Gallery pick and a retained upload alike.
  await seedRefetchReel();
  await page.getByRole('button', { name: 'Move Gallery portrait down' }).click();
  state.staffReel.frames[0].framing = { ...SERVER_GALLERY };
  state.staffReel.frames[1].framing = { ...SERVER_RETAINED };
  const c1Refetched = await triggerFocusRefetch();
  const savesBeforeC1 = state.saves.length;
  const c1Clicked = await clickReelSave(page);
  const c1Saved = c1Clicked && (await waitForSavedCount(savesBeforeC1 + 1));
  const c1Body = state.saves[savesBeforeC1]?.body;
  const c1GalleryFrame = c1Body?.frames.find((f) => f.source === 'gallery');
  const c1RetainedFrame = c1Body?.frames.find((f) => f.source === 'reel-only');
  const c1OmitsGallery = Boolean(c1GalleryFrame) && !('framing' in c1GalleryFrame);
  const c1OmitsRetained = Boolean(c1RetainedFrame) && !('framing' in c1RetainedFrame);
  const c1Live = await staffReelSnapshot();
  const c1LiveGallery = c1Live.frames.find((f) => f.galleryPhotoId === GALLERY_PHOTO_ID);
  const c1LiveRetained = c1Live.frames.find((f) => f.id === C1_RETAINED_ID);
  const c1ServerSurvived =
    deepEq(c1LiveGallery?.framing, SERVER_GALLERY) &&
    deepEq(c1LiveRetained?.framing, SERVER_RETAINED);
  await openFraming(page, 'Gallery portrait');
  const c1ReopenedGallery = await readCanonical(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await openFraming(page, 'Reel framing photo');
  const c1ReopenedRetained = await readCanonical(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  check(
    'framing-seeded-save-baseline',
    c1Refetched &&
      c1Saved &&
      c1OmitsGallery &&
      c1OmitsRetained &&
      c1ServerSurvived &&
      deepEq(framingOf(c1ReopenedGallery), SERVER_GALLERY) &&
      deepEq(framingOf(c1ReopenedRetained), SERVER_RETAINED),
    `refetched=${c1Refetched} saved=${c1Saved} omitGallery=${c1OmitsGallery} omitRetained=${c1OmitsRetained} serverSurvived=${c1ServerSurvived} reopenedGallery=${JSON.stringify(c1ReopenedGallery)} reopenedRetained=${JSON.stringify(c1ReopenedRetained)} body=${JSON.stringify(c1Body?.frames)}`
  );

  const runGalleryCase = async (caseName, fn) => {
    try {
      const { ok, detail } = await fn();
      check(caseName, Boolean(ok), detail);
    } catch (error) {
      const message =
        error instanceof Error ? error.message.replace(/\s+/g, ' ').slice(0, 500) : String(error);
      const stack =
        error instanceof Error ? (error.stack ?? '').split('\n').slice(1, 4).join(' | ') : '';
      check(caseName, false, `error: ${message} [${stack}]`);
    }
  };
  // ================= #394 independent section actions and drafts =================
  // Same context, fixture and sign-in. Fresh state per case; independent
  // Site/Reel read and write counters make a cross-form write visible.
  reset394Fixture();
  await reloadSettings(page);

  // Case: the compact sticky action headers hand off at the section
  // boundary, one active at a time, in both scroll directions.
  const sectionGeometry = await page
    .evaluate(() => {
      const site = document.querySelector('section[data-settings-section="site"]');
      const reel = document.querySelector('section[data-settings-section="homepage-reel"]');
      if (!site || !reel) return null;
      return {
        siteTop: site.getBoundingClientRect().top + window.scrollY,
        reelTop: reel.getBoundingClientRect().top + window.scrollY,
      };
    })
    .catch(() => null);
  const stickyAt = async (scrollY) => {
    await page.evaluate((y) => window.scrollTo(0, y), scrollY);
    await page.waitForTimeout(250);
    return stickySnapshot(page);
  };
  const activeTitle = (snapshot) => {
    if (!snapshot || snapshot.topbarBottom === null) return null;
    const active = snapshot.headers.filter(
      (header) => Math.abs(header.top - snapshot.topbarBottom) <= 1
    );
    return active.length === 1 ? active[0].title : null;
  };
  let stickySite = null;
  let stickyReel = null;
  let stickyBack = null;
  if (sectionGeometry) {
    stickySite = await stickyAt(sectionGeometry.siteTop + 160);
    stickyReel = await stickyAt(sectionGeometry.reelTop + 160);
    stickyBack = await stickyAt(sectionGeometry.siteTop + 160);
  }
  check(
    'section-actions-sticky-handoff',
    activeTitle(stickySite) === 'Site' &&
      activeTitle(stickyReel) === 'Homepage Reel' &&
      activeTitle(stickyBack) === 'Site' &&
      stickySite?.headers.length === 2 &&
      stickyReel?.headers.length === 2,
    `siteActive=${activeTitle(stickySite)} reelActive=${activeTitle(stickyReel)} backActive=${activeTitle(stickyBack)} headers=${JSON.stringify((stickySite?.headers ?? []).map((h) => `${h.title}@${h.top}`))}`
  );
  await page.evaluate(() => window.scrollTo(0, 0));

  // Case: both sections dirty, Site Save writes exactly one Site PUT and
  // no Reel PUT; the Reel draft and dirty status stay untouched.
  const sitePutsBeforeA = state.siteSettingsPuts.length;
  const reelPutsBeforeA = state.reelPuts;
  const siteDirtyA = await dirtySite(page, 'Task 2 Site save');
  const reelDirtyA = await addGalleryPhotoTwo(page);
  await page.waitForTimeout(200);
  const reelOrderA = await rowOrder(page);
  const bothDirtyA =
    (await sectionStatus(page, 'site')) === 'Unsaved changes' &&
    (await sectionStatus(page, 'homepage-reel')) === 'Unsaved changes';
  const siteSaveClickedA = await clickSectionButton(page, 'site', 'Save');
  const sitePutA = await waitUntil(() => state.siteSettingsPuts.length === sitePutsBeforeA + 1);
  await page.waitForTimeout(400);
  const siteSaveBodyA = state.siteSettingsPuts[sitePutsBeforeA];
  check(
    'section-actions-site-save-isolated',
    siteDirtyA &&
      reelDirtyA &&
      bothDirtyA &&
      siteSaveClickedA &&
      sitePutA &&
      state.reelPuts === reelPutsBeforeA &&
      siteSaveBodyA?.hasAuth === true &&
      siteSaveBodyA?.body?.brandName === 'Task 2 Site save' &&
      (await sectionStatus(page, 'site')) === 'Saved' &&
      (await sectionStatus(page, 'homepage-reel')) === 'Unsaved changes' &&
      deepEq(await rowOrder(page), reelOrderA),
    `siteDirty=${siteDirtyA} reelDirty=${reelDirtyA} bothDirty=${bothDirtyA} sitePut=${sitePutA} sitePuts=${state.siteSettingsPuts.length - sitePutsBeforeA} reelPuts=${state.reelPuts - reelPutsBeforeA} auth=${siteSaveBodyA?.hasAuth} brand=${siteSaveBodyA?.body?.brandName} siteStatus=${await sectionStatus(page, 'site')} reelStatus=${await sectionStatus(page, 'homepage-reel')} reelOrder=${JSON.stringify(await rowOrder(page))}`
  );

  // Case: the reverse from a fresh fixture. Reel Save writes exactly one
  // Reel PUT and no Site PUT; the Site draft and dirty status stay.
  reset394Fixture();
  await reloadSettings(page);
  const sitePutsBeforeB = state.siteSettingsPuts.length;
  const reelPutsBeforeB = state.reelPuts;
  const siteDirtyB = await dirtySite(page, 'Task 2 reverse Site');
  const reelDirtyB = await addGalleryPhotoTwo(page);
  await page.waitForTimeout(200);
  const siteValueB = await section(page, 'site')
    .getByLabel('Brand name', { exact: true })
    .inputValue()
    .catch(() => null);
  const reelSaveClickedB = await clickSectionButton(page, 'homepage-reel', 'Save');
  const reelPutB = await waitUntil(() => state.reelPuts === reelPutsBeforeB + 1);
  await page.waitForTimeout(400);
  const reelSaveB = state.saves[state.saves.length - 1];
  check(
    'section-actions-reel-save-isolated',
    siteDirtyB &&
      reelDirtyB &&
      reelSaveClickedB &&
      reelPutB &&
      state.siteSettingsPuts.length === sitePutsBeforeB &&
      deepEq(reelSaveB?.body?.frames, [
        { source: 'gallery', galleryPhotoId: GALLERY_PHOTO_2_ID },
      ]) &&
      reelSaveB?.hasAuth === true &&
      (await sectionStatus(page, 'homepage-reel')) === 'Saved' &&
      (await sectionStatus(page, 'site')) === 'Unsaved changes' &&
      (await section(page, 'site')
        .getByLabel('Brand name', { exact: true })
        .inputValue()
        .catch(() => null)) === siteValueB,
    `siteDirty=${siteDirtyB} reelDirty=${reelDirtyB} reelPut=${reelPutB} sitePuts=${state.siteSettingsPuts.length - sitePutsBeforeB} reelPuts=${state.reelPuts - reelPutsBeforeB} siteStatus=${await sectionStatus(page, 'site')} reelStatus=${await sectionStatus(page, 'homepage-reel')} siteValue="${siteValueB}" frames=${JSON.stringify(reelSaveB?.body?.frames)}`
  );

  // Case: Keep editing and Escape close the confirmation without writing,
  // clearing or publishing either draft.
  reset394Fixture();
  await reloadSettings(page);
  const sitePutsBeforeC = state.siteSettingsPuts.length;
  const reelPutsBeforeC = state.reelPuts;
  const siteDirtyC = await dirtySite(page, 'Task 2 cancel edit');
  const reelDirtyC = await addGalleryPhotoTwo(page);
  await page.waitForTimeout(200);
  const reelOrderC = await rowOrder(page);
  const siteDialogC = await openDiscardDialog(page, 'site');
  const siteDialogTitleC =
    (await page
      .getByRole('alertdialog')
      .getByRole('heading')
      .textContent()
      .catch(() => '')) ?? '';
  const keepEditingC = await page
    .getByRole('button', { name: 'Keep editing', exact: true })
    .click()
    .then(() => true)
    .catch(() => false);
  await page
    .getByRole('alertdialog')
    .waitFor({ state: 'detached', timeout: 10_000 })
    .catch(() => undefined);
  const reelDialogC = await openDiscardDialog(page, 'homepage-reel');
  await page.keyboard.press('Escape');
  await page
    .getByRole('alertdialog')
    .waitFor({ state: 'detached', timeout: 10_000 })
    .catch(() => undefined);
  const draftsHeldC =
    (await section(page, 'site')
      .getByLabel('Brand name', { exact: true })
      .inputValue()
      .catch(() => null)) === 'Task 2 cancel edit' &&
    deepEq(await rowOrder(page), reelOrderC) &&
    (await sectionStatus(page, 'site')) === 'Unsaved changes' &&
    (await sectionStatus(page, 'homepage-reel')) === 'Unsaved changes';
  const focusAfterCancelC = await waitUntil(
    () =>
      sectionButton(page, 'homepage-reel', 'Discard').evaluate(
        (el) => el === document.activeElement
      ),
    3_000
  );
  check(
    'section-actions-keep-editing-and-escape',
    siteDirtyC &&
      reelDirtyC &&
      siteDialogC &&
      siteDialogTitleC.includes('Discard Site changes?') &&
      keepEditingC &&
      reelDialogC &&
      draftsHeldC &&
      focusAfterCancelC &&
      state.siteSettingsPuts.length === sitePutsBeforeC &&
      state.reelPuts === reelPutsBeforeC,
    `siteDirty=${siteDirtyC} reelDirty=${reelDirtyC} siteDialog=${siteDialogC} title="${siteDialogTitleC}" keepEditing=${keepEditingC} reelDialog=${reelDialogC} held=${draftsHeldC} focusBack=${focusAfterCancelC} sitePuts=${state.siteSettingsPuts.length - sitePutsBeforeC} reelPuts=${state.reelPuts - reelPutsBeforeC}`
  );

  // Case: confirmed Discard restores only Site from the latest saved read,
  // then a double-clicked Reel Save still writes exactly once.
  const sitePutsBeforeD = state.siteSettingsPuts.length;
  const reelPutsBeforeD = state.reelPuts;
  const siteDiscardD = await discardWithConfirm(page, 'site');
  await page.waitForTimeout(400);
  const siteDiscardIsolated =
    (await sectionStatus(page, 'site')) === 'Saved' &&
    (await section(page, 'site')
      .getByLabel('Brand name', { exact: true })
      .inputValue()
      .catch(() => null)) === 'Sevendays Studio' &&
    (await sectionStatus(page, 'homepage-reel')) === 'Unsaved changes' &&
    deepEq(await rowOrder(page), reelOrderC) &&
    state.siteSettingsPuts.length === sitePutsBeforeD &&
    state.reelPuts === reelPutsBeforeD;
  const focusAfterDiscardD = await waitUntil(
    () => page.evaluate(() => document.activeElement?.id === 'site-section-heading'),
    3_000
  );
  state.saveDelayMs = 500;
  const reelSaveD = section(page, 'homepage-reel').getByRole('button', {
    name: 'Save',
    exact: true,
  });
  const doubleClickedD =
    (await reelSaveD.count()) === 1
      ? await reelSaveD
          .evaluate((el) => {
            el.click();
            el.click();
          })
          .then(() => true)
          .catch(() => false)
      : false;
  const reelPutD = await waitUntil(() => state.reelPuts === reelPutsBeforeD + 1);
  await page.waitForTimeout(900);
  state.saveDelayMs = 0;
  check(
    'section-actions-discard-isolated-and-double-click',
    siteDiscardD &&
      siteDiscardIsolated &&
      focusAfterDiscardD &&
      doubleClickedD &&
      reelPutD &&
      state.siteSettingsPuts.length === sitePutsBeforeD &&
      state.reelPuts === reelPutsBeforeD + 1 &&
      (await sectionStatus(page, 'homepage-reel')) === 'Saved',
    `siteDiscard=${siteDiscardD} isolated=${siteDiscardIsolated} focusHeading=${focusAfterDiscardD} doubleClicked=${doubleClickedD} reelPut=${reelPutD} sitePuts=${state.siteSettingsPuts.length - sitePutsBeforeD} reelPuts=${state.reelPuts - reelPutsBeforeD} siteStatus=${await sectionStatus(page, 'site')} reelStatus=${await sectionStatus(page, 'homepage-reel')}`
  );

  // Case: a rejected Site Save keeps both drafts and emits one PUT even on
  // a double click; a rejected Reel Save keeps both drafts too.
  reset394Fixture();
  await reloadSettings(page);
  const sitePutsBeforeE = state.siteSettingsPuts.length;
  const reelPutsBeforeE = state.reelPuts;
  await dirtySite(page, 'Task 2 rejected Site');
  await addGalleryPhotoTwo(page);
  await page.waitForTimeout(200);
  const reelOrderE = await rowOrder(page);
  state.siteSaveMode = 'fail';
  state.siteSaveDelayMs = 150;
  const siteSaveE = section(page, 'site').getByRole('button', { name: 'Save', exact: true });
  const siteDoubleClickedE =
    (await siteSaveE.count()) === 1
      ? await siteSaveE
          .evaluate((el) => {
            el.click();
            el.click();
          })
          .then(() => true)
          .catch(() => false)
      : false;
  const sitePutE = await waitUntil(() => state.siteSettingsPuts.length === sitePutsBeforeE + 1);
  const siteFailureE = await waitForBodyText(page, 'Fixture rejected brand name.');
  await page.waitForTimeout(300);
  state.siteSaveMode = 'complete';
  state.siteSaveDelayMs = 0;
  const siteKeptE =
    (await section(page, 'site')
      .getByLabel('Brand name', { exact: true })
      .inputValue()
      .catch(() => null)) === 'Task 2 rejected Site' &&
    (await sectionStatus(page, 'site')) === 'Unsaved changes' &&
    (await sectionStatus(page, 'homepage-reel')) === 'Unsaved changes' &&
    deepEq(await rowOrder(page), reelOrderE);
  const staleCountsAfterSiteFail =
    state.siteSettingsPuts.length === sitePutsBeforeE + 1 && state.reelPuts === reelPutsBeforeE;
  const reelOrderE2 = await rowOrder(page);
  state.saveMode = 'fail';
  const reelSaveClickedE = await clickSectionButton(page, 'homepage-reel', 'Save');
  const reelPutE = await waitUntil(() => state.reelPuts === reelPutsBeforeE + 1);
  const reelFailureE = await waitForBodyText(page, 'Fixture forced pre-commit failure.');
  state.saveMode = 'complete';
  await page.waitForTimeout(300);
  const reelKeptE =
    deepEq(await rowOrder(page), reelOrderE2) &&
    (await sectionStatus(page, 'homepage-reel')) === 'Unsaved changes' &&
    (await section(page, 'site')
      .getByLabel('Brand name', { exact: true })
      .inputValue()
      .catch(() => null)) === 'Task 2 rejected Site';
  check(
    'section-actions-failed-save-preserves',
    siteDoubleClickedE &&
      sitePutE &&
      siteFailureE &&
      staleCountsAfterSiteFail &&
      siteKeptE &&
      reelSaveClickedE &&
      reelPutE &&
      reelFailureE &&
      state.reelPuts === reelPutsBeforeE + 1 &&
      state.siteSettingsPuts.length === sitePutsBeforeE + 1 &&
      reelKeptE,
    `siteDoubleClicked=${siteDoubleClickedE} sitePut=${sitePutE} siteFailure=${siteFailureE} sitePuts=${state.siteSettingsPuts.length - sitePutsBeforeE} siteKept=${siteKeptE} reelSave=${reelSaveClickedE} reelPut=${reelPutE} reelFailure=${reelFailureE} reelPuts=${state.reelPuts - reelPutsBeforeE} reelKept=${reelKeptE}`
  );

  // Case: a newer read while both drafts are dirty changes neither field
  // nor order; confirmed Discard restores each from the newest read,
  // including saved framing and a hidden retained row. An unrelated Reel
  // Save after that discard emits no phantom framing.
  reset394Fixture();
  await reloadSettings(page);
  const sitePutsBeforeF = state.siteSettingsPuts.length;
  const reelPutsBeforeF = state.reelPuts;
  await dirtySite(page, 'Task 2 local Site');
  await addGalleryPhotoTwo(page);
  await page.waitForTimeout(200);
  const localOrderF = await rowOrder(page);
  state.siteSettings = {
    ...state.siteSettings,
    brandName: 'Externally updated Site',
    homeTitle: 'Externally updated headline',
  };
  state.galleryPhotos = [{ ...GALLERY_PHOTO, isActive: false }, GALLERY_PHOTO_2];
  state.staffReel = {
    rotationEnabled: true,
    frames: [
      {
        id: GALLERY_PHOTO_2_ID,
        photoUrl: GALLERY_PHOTO_2.photoUrl,
        title: GALLERY_PHOTO_2.title,
        galleryPhotoId: GALLERY_PHOTO_2_ID,
        isPublic: true,
        source: 'gallery',
        framing: { x: 0.25, y: 0.4, zoom: 1.5 },
      },
      {
        id: GALLERY_PHOTO_ID,
        photoUrl: GALLERY_PHOTO.photoUrl,
        title: GALLERY_PHOTO.title,
        galleryPhotoId: GALLERY_PHOTO_ID,
        isPublic: false,
        source: 'gallery',
        framing: { x: 0.8, y: 0.2, zoom: 2 },
      },
    ],
  };
  const siteReadsBeforeF = state.siteSettingsReads;
  const reelReadsBeforeF = state.reelReads;
  state.siteReadDelayMs = 250;
  state.reelReadDelayMs = 250;
  // Site's refetchOnWindowFocus refreshes only a stale query (the shared
  // 5-minute staleness window). Shift the browser clock past that window
  // for the focus event, then restore it once both delayed reads land.
  await page.evaluate(() => {
    const realNow = Date.now.bind(Date);
    globalThis.__probeRealNow = realNow;
    Date.now = () => realNow() + 6 * 60 * 1000;
    window.dispatchEvent(new Event('visibilitychange'));
  });
  const refetchedF = await waitUntil(
    () => state.siteSettingsReads > siteReadsBeforeF && state.reelReads > reelReadsBeforeF,
    15_000
  );
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    if (globalThis.__probeRealNow) {
      Date.now = globalThis.__probeRealNow;
      delete globalThis.__probeRealNow;
    }
  });
  state.siteReadDelayMs = 0;
  state.reelReadDelayMs = 0;
  const newerReadHeldF =
    (await section(page, 'site')
      .getByLabel('Brand name', { exact: true })
      .inputValue()
      .catch(() => null)) === 'Task 2 local Site' &&
    deepEq(await rowOrder(page), localOrderF) &&
    (await sectionStatus(page, 'site')) === 'Unsaved changes' &&
    (await sectionStatus(page, 'homepage-reel')) === 'Unsaved changes';
  const siteDiscardF = await discardWithConfirm(page, 'site');
  await page.waitForTimeout(400);
  const siteRestoredF =
    (await section(page, 'site')
      .getByLabel('Brand name', { exact: true })
      .inputValue()
      .catch(() => null)) === 'Externally updated Site' &&
    (await sectionStatus(page, 'site')) === 'Saved' &&
    (await sectionStatus(page, 'homepage-reel')) === 'Unsaved changes' &&
    deepEq(await rowOrder(page), localOrderF);
  const reelDiscardF = await discardWithConfirm(page, 'homepage-reel');
  await page.waitForTimeout(500);
  const restoredOrderF = await rowOrder(page);
  const reelRestoredF =
    (await sectionStatus(page, 'homepage-reel')) === 'Saved' &&
    deepEq(restoredOrderF, [`gallery:${GALLERY_PHOTO_2_ID}`, `gallery:${GALLERY_PHOTO_ID}`]) &&
    (await section(page, 'homepage-reel').getByText('Not public', { exact: true }).count()) === 1 &&
    state.siteSettingsPuts.length === sitePutsBeforeF &&
    state.reelPuts === reelPutsBeforeF;
  let restoredFramingF = false;
  try {
    await openFraming(page, 'Gallery portrait two');
    restoredFramingF = deepEq(framingOf(await readCanonical(page)), {
      x: 0.25,
      y: 0.4,
      zoom: 1.5,
    });
    await page.getByRole('button', { name: 'Cancel' }).click();
  } catch {
    restoredFramingF = false;
  }
  // Unrelated edit + Save after Discard: no phantom framing for unchanged
  // rows, and the hidden retained row keeps its slot.
  await page.locator('label[for="homeReelRotation-input"]').click();
  const reelSaveF = await clickSectionButton(page, 'homepage-reel', 'Save');
  const reelPutF = await waitUntil(() => state.reelPuts === reelPutsBeforeF + 1);
  await page.waitForTimeout(400);
  const saveBodyF = state.saves[state.saves.length - 1]?.body;
  const phantomFreeF =
    reelSaveF &&
    reelPutF &&
    deepEq(saveBodyF?.frames, [
      { source: 'gallery', galleryPhotoId: GALLERY_PHOTO_2_ID },
      { source: 'gallery', galleryPhotoId: GALLERY_PHOTO_ID },
    ]) &&
    saveBodyF?.frames.every((frame) => !('framing' in frame));
  check(
    'section-actions-newer-read-holds-until-discard',
    refetchedF &&
      newerReadHeldF &&
      siteDiscardF &&
      siteRestoredF &&
      reelDiscardF &&
      reelRestoredF &&
      restoredFramingF &&
      phantomFreeF,
    `refetched=${refetchedF} reads=${state.siteSettingsReads - siteReadsBeforeF}/${state.reelReads - reelReadsBeforeF} held=${newerReadHeldF} siteDiscard=${siteDiscardF} siteRestored=${siteRestoredF} siteValue="${await section(
      page,
      'site'
    )
      .getByLabel('Brand name', { exact: true })
      .inputValue()
      .catch(
        () => null
      )}" siteStatus=${await sectionStatus(page, 'site')} reelDiscard=${reelDiscardF} reelRestored=${reelRestoredF} framing=${restoredFramingF} phantomFree=${phantomFreeF} order=${JSON.stringify(restoredOrderF)} body=${JSON.stringify(saveBodyF?.frames)}`
  );

  // Case: confirmed Discard aborts a Reel upload, and its late completion
  // cannot resurrect the discarded row; the Site form is untouched.
  reset394Fixture();
  await reloadSettings(page);
  const sitePutsBeforeG = state.siteSettingsPuts.length;
  const reelPutsBeforeG = state.reelPuts;
  await addGalleryPhotoTwo(page);
  await chooseReelFile(page, {
    name: 'late-reel.jpg',
    mimeType: 'image/jpeg',
    buffer: JPEG,
  });
  await waitReelPreview(page);
  await page.locator('#reelUploadAlt').fill('Late reel upload');
  state.mediaPutGate = mediaPutGate();
  const mediaPutsBeforeG = state.mediaPuts.length;
  await clickReelAdd(page);
  const latePutStartedG = await waitUntil(() => state.mediaPuts.length > mediaPutsBeforeG);
  const reelDiscardG = await discardWithConfirm(page, 'homepage-reel');
  const discardedG = await waitUntil(
    async () => (await sectionStatus(page, 'homepage-reel')) === 'Saved'
  );
  const orderAfterDiscardG = await rowOrder(page);
  const clearedAfterDiscardG =
    (await reelUpload(page).locator('img[src^="blob:"]').count()) === 0 &&
    (await page.locator('#reelUploadAlt').count()) === 0 &&
    ((await reelUpload(page).innerText()) ?? '').includes('Choose file');
  state.mediaPutGate.release();
  state.mediaPutGate = null;
  await page.waitForTimeout(900);
  check(
    'section-actions-discard-aborts-reel-upload',
    latePutStartedG &&
      reelDiscardG &&
      discardedG &&
      clearedAfterDiscardG &&
      deepEq(orderAfterDiscardG, []) &&
      (await page.getByText('Late reel upload').count()) === 0 &&
      (await sectionStatus(page, 'homepage-reel')) === 'Saved' &&
      state.reelPuts === reelPutsBeforeG &&
      state.siteSettingsPuts.length === sitePutsBeforeG,
    `putStarted=${latePutStartedG} discard=${reelDiscardG} clean=${discardedG} cleared=${clearedAfterDiscardG} order=${JSON.stringify(orderAfterDiscardG)} lateRows=${await page.getByText('Late reel upload').count()} status=${await sectionStatus(page, 'homepage-reel')} reelPuts=${state.reelPuts - reelPutsBeforeG} sitePuts=${state.siteSettingsPuts.length - sitePutsBeforeG}`
  );

  // Case: a logo upload is unfinished work (Discard enabled, Save not),
  // and confirmed Discard cancels it; the late completion cannot resurrect
  // or dirty the Site editor.
  reset394Fixture();
  await reloadSettings(page);
  const sitePutsBeforeH = state.siteSettingsPuts.length;
  const reelPutsBeforeH = state.reelPuts;
  state.mediaPutGate = mediaPutGate();
  const mediaPutsBeforeH = state.mediaPuts.length;
  await page
    .locator('input[type="file"][accept="image/jpeg,image/png"]')
    .setInputFiles({ name: 'late-logo.jpg', mimeType: 'image/jpeg', buffer: JPEG });
  const logoPutStartedH = await waitUntil(() => state.mediaPuts.length > mediaPutsBeforeH);
  await page.waitForTimeout(300);
  const unfinishedH =
    (await sectionStatus(page, 'site')) === 'Unsaved changes' &&
    (await sectionButton(page, 'site', 'Discard')
      .isEnabled()
      .catch(() => false)) &&
    !(await sectionButton(page, 'site', 'Save')
      .isEnabled()
      .catch(() => false));
  const siteDiscardH = await discardWithConfirm(page, 'site');
  const logoDiscardedH = await waitUntil(
    async () =>
      (await sectionStatus(page, 'site')) === 'Saved' &&
      (await page.getByText('Logo ready: save to bind it.').count()) === 0
  );
  state.mediaPutGate.release();
  state.mediaPutGate = null;
  await page.waitForTimeout(900);
  check(
    'section-actions-discard-cancels-site-logo',
    logoPutStartedH &&
      unfinishedH &&
      siteDiscardH &&
      logoDiscardedH &&
      (await page.getByText('Logo ready: save to bind it.').count()) === 0 &&
      (await page.getByText('Upload failed:').count()) === 0 &&
      (await section(page, 'site')
        .getByLabel('Brand name', { exact: true })
        .inputValue()
        .catch(() => null)) === 'Sevendays Studio' &&
      (await sectionStatus(page, 'site')) === 'Saved' &&
      state.siteSettingsPuts.length === sitePutsBeforeH &&
      state.reelPuts === reelPutsBeforeH,
    `putStarted=${logoPutStartedH} unfinished=${unfinishedH} discard=${siteDiscardH} clean=${logoDiscardedH} bound=${await page.getByText('Logo ready: save to bind it.').count()} failed=${await page.getByText('Upload failed:').count()} sitePuts=${state.siteSettingsPuts.length - sitePutsBeforeH} reelPuts=${state.reelPuts - reelPutsBeforeH}`
  );

  // Case (#394 final review C1/I2): while a delayed successful Site Save is
  // pending every Site editing control is disabled, Reel stays editable, and
  // the late response cannot overwrite an edit made during the request. A
  // failed Site Save's toast is dismissed when Discard opens so the mobile
  // confirmation controls are unobstructed and immediately operable.
  await runGalleryCase('section-actions-site-save-races-and-toast', async () => {
    reset394Fixture();
    await reloadSettings(page);
    await page.setViewportSize({ width: 390, height: 844 });
    const siteEditingControls = () =>
      section(page, 'site').evaluate((el) => {
        const fields = [
          ...el.querySelectorAll('input:not([type="file"]):not([type="hidden"]), textarea'),
        ];
        const fileInput = el.querySelector('input[type="file"]');
        const checkbox = el.querySelector('#bannerIsActive-input');
        const logoButtons = [...el.querySelectorAll('button')].filter((button) =>
          ['Upload', 'Remove'].includes((button.textContent ?? '').trim())
        );
        return {
          fieldCount: fields.length,
          allFieldsDisabled: fields.length >= 20 && fields.every((field) => field.disabled),
          checkboxDisabled: Boolean(
            checkbox &&
              (checkbox.disabled ||
                checkbox.getAttribute('aria-disabled') === 'true' ||
                checkbox.hasAttribute('data-disabled'))
          ),
          logoButtonsDisabled:
            logoButtons.length === 2 &&
            logoButtons.every((button) => button.disabled || button.hasAttribute('data-disabled')),
          fileInputDisabled: Boolean(fileInput?.disabled),
        };
      });
    const sitePutsBefore = state.siteSettingsPuts.length;
    const reelPutsBefore = state.reelPuts;
    const reelDirty = await addGalleryPhotoTwo(page);
    const siteDirty = await dirtySite(page, 'Task 2 delayed Site');
    state.siteSaveDelayMs = 1200;
    const saveClicked = await clickSectionButton(page, 'site', 'Save');
    const putStarted = await waitUntil(
      () => state.siteSettingsPuts.length === sitePutsBefore + 1,
      4000
    );
    await page.waitForTimeout(80);
    const controlsWhilePending = await siteEditingControls();
    const brandInput = section(page, 'site').getByLabel('Brand name', { exact: true });
    const brandDisabled = await brandInput.isDisabled();
    // Reel is independent and must remain editable while Site is saving.
    const reelRotation = page.locator('#homeReelRotation-input');
    const reelEditable =
      (await reelRotation.isEnabled().catch(() => false)) &&
      (await page
        .locator('label[for="homeReelRotation-input"]')
        .click({ timeout: 2000 })
        .then(() => true)
        .catch(() => false)) &&
      (await reelRotation.isChecked().catch(() => false));
    const siteSavedAfterDelay = await waitUntil(
      async () =>
        (await sectionStatus(page, 'site')) === 'Saved' &&
        state.siteSettingsSaves.some(
          (save) =>
            save.mode === 'complete' && save.responseBody?.brandName === 'Task 2 delayed Site'
        ),
      6000
    );
    state.siteSaveDelayMs = 0;
    const savedValue =
      (await section(page, 'site')
        .getByLabel('Brand name', { exact: true })
        .inputValue()
        .catch(() => null)) ?? '';
    const savedIsSubmitted = savedValue === 'Task 2 delayed Site';
    const reelHeldWhileSiteSaved =
      (await sectionStatus(page, 'homepage-reel')) === 'Unsaved changes' &&
      (await reelRotation.isChecked().catch(() => false));
    // Failed Site Save + mobile Discard confirmation: the error toast must not
    // cover the confirmation buttons and Keep editing must work at once.
    await page.setViewportSize({ width: 320, height: 720 });
    state.siteSaveMode = 'fail';
    const failedDirty = await dirtySite(page, 'Task 2 toast Site');
    const failPutsBefore = state.siteSettingsPuts.length;
    const failSaveClicked = await clickSectionButton(page, 'site', 'Save');
    const failPut = await waitUntil(
      () => state.siteSettingsPuts.length === failPutsBefore + 1,
      5000
    );
    const failureShown = await waitUntil(
      async () =>
        (await toastTextsNow()).some((text) => text.includes('Fixture forced Site save failure.')),
      5000
    );
    const dialogOpen = await openDiscardDialog(page, 'site');
    await page.waitForTimeout(450);
    const dialogAudit = await alertDialogAudit(page);
    const keepPressed = await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Keep editing', exact: true })
      .click()
      .then(() => true)
      .catch(() => false);
    const dialogClosed = await page
      .getByRole('alertdialog')
      .waitFor({ state: 'detached', timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
    const toastDismissed = await waitUntil(
      async () =>
        !(await toastTextsNow()).some((text) => text.includes('Fixture forced Site save failure.')),
      3000
    );
    const draftKept =
      (await section(page, 'site')
        .getByLabel('Brand name', { exact: true })
        .inputValue()
        .catch(() => null)) === 'Task 2 toast Site' &&
      (await sectionStatus(page, 'site')) === 'Unsaved changes';
    state.siteSaveMode = 'complete';
    const ok =
      reelDirty &&
      siteDirty &&
      saveClicked &&
      putStarted &&
      controlsWhilePending.fieldCount >= 20 &&
      controlsWhilePending.allFieldsDisabled &&
      controlsWhilePending.checkboxDisabled &&
      controlsWhilePending.logoButtonsDisabled &&
      controlsWhilePending.fileInputDisabled &&
      brandDisabled &&
      reelEditable &&
      siteSavedAfterDelay &&
      savedIsSubmitted &&
      reelHeldWhileSiteSaved &&
      failedDirty &&
      failSaveClicked &&
      failPut &&
      failureShown &&
      dialogOpen &&
      Boolean(dialogAudit?.inViewport) &&
      Boolean(dialogAudit?.unobstructed) &&
      Array.isArray(dialogAudit?.buttons) &&
      dialogAudit.buttons.includes('Keep editing') &&
      dialogAudit.buttons.includes('Discard changes') &&
      keepPressed &&
      dialogClosed &&
      toastDismissed &&
      draftKept &&
      state.reelPuts === reelPutsBefore;
    return {
      ok,
      detail: `dirty=${reelDirty}/${siteDirty} save=${saveClicked}/${putStarted} pending=${JSON.stringify(controlsWhilePending)} brandDisabled=${brandDisabled} reelEditable=${reelEditable} saved=${siteSavedAfterDelay}/${savedIsSubmitted}/${reelHeldWhileSiteSaved} fail=${failedDirty}/${failSaveClicked}/${failPut}/${failureShown} dialog=${dialogOpen}/${JSON.stringify(dialogAudit)} keep=${keepPressed}/${dialogClosed} toastGone=${toastDismissed} draftKept=${draftKept} reelPuts=${state.reelPuts - reelPutsBefore}`,
    };
  });

  // Case (#394 final review I4): a failed background Site read keeps the
  // seeded editor, its unsaved draft and Discard/Save mounted with an inline
  // retry warning instead of replacing the section with a full error screen.
  await runGalleryCase('section-actions-site-background-read-error-keeps-editor', async () => {
    reset394Fixture();
    await reloadSettings(page);
    const siteField = section(page, 'site').getByLabel('Brand name', { exact: true });
    await siteField.fill('Task 2 local Site');
    const sitePutsBefore = state.siteSettingsPuts.length;
    const siteReadsBefore = state.siteSettingsReads;
    state.siteReadMode = 'fail';
    await page.evaluate(() => {
      const realNow = Date.now.bind(Date);
      globalThis.__probeRealNow = realNow;
      Date.now = () => realNow() + 6 * 60 * 1000;
      window.dispatchEvent(new Event('visibilitychange'));
    });
    const readAttempted = await waitUntil(() => state.siteSettingsReads > siteReadsBefore, 12_000);
    const warningShown = await waitUntil(
      async () =>
        (await section(page, 'site')
          .getByRole('alert')
          .filter({ hasText: 'Couldn’t load this page.' })
          .count()) > 0,
      20_000
    );
    await page.evaluate(() => {
      if (globalThis.__probeRealNow) {
        Date.now = globalThis.__probeRealNow;
        delete globalThis.__probeRealNow;
      }
    });
    const editorStillMounted =
      (await siteField.count()) === 1 &&
      (await siteField.isVisible()) &&
      (await siteField.inputValue()) === 'Task 2 local Site' &&
      (await sectionStatus(page, 'site')) === 'Unsaved changes' &&
      (await sectionButton(page, 'site', 'Discard').isVisible()) &&
      (await sectionButton(page, 'site', 'Save').isVisible()) &&
      (await page.getByRole('heading', { name: 'Upload to Reel' }).count()) === 1;
    const retry = section(page, 'site').getByRole('button', { name: 'Retry', exact: true });
    const retryShown = (await retry.count()) === 1;
    const readsBeforeRetry = state.siteSettingsReads;
    state.siteReadMode = 'ok';
    if (retryShown) await retry.click();
    const retried = await waitUntil(() => state.siteSettingsReads > readsBeforeRetry, 8000);
    const warningCleared = await waitUntil(
      async () =>
        (await section(page, 'site')
          .getByRole('alert')
          .filter({ hasText: 'Couldn’t load this page.' })
          .count()) === 0,
      5000
    );
    const draftHeld =
      (await siteField.count()) === 1 &&
      (await siteField.inputValue()) === 'Task 2 local Site' &&
      (await sectionStatus(page, 'site')) === 'Unsaved changes' &&
      state.siteSettingsPuts.length === sitePutsBefore;
    const ok =
      readAttempted &&
      editorStillMounted &&
      warningShown &&
      retryShown &&
      retried &&
      warningCleared &&
      draftHeld;
    return {
      ok,
      detail: `attempted=${readAttempted} mounted=${editorStillMounted} warning=${warningShown} retry=${retryShown}/${retried} cleared=${warningCleared} draft=${draftHeld} puts=${state.siteSettingsPuts.length - sitePutsBefore}`,
    };
  });

  // ================= #394 Gallery picker: six inline, browse all =================
  // Same context, fixture, sign-in and request recorder. Every case starts
  // from a fresh fixture/reload; request records keep page reads separate
  // from the full Gallery list/global search.
  const galleryTrigger = () =>
    section(page, 'homepage-reel').getByRole('button', { name: 'See more', exact: true });
  const galleryPicker = () =>
    section(page, 'homepage-reel').locator('[data-testid="reel-gallery-picker"]');
  const galleryInlineTiles = () =>
    galleryPicker().locator('[data-testid="reel-gallery-inline"] [data-gallery-photo-id]');
  const galleryInlineTile = (id) =>
    galleryPicker().locator(`[data-testid="reel-gallery-inline"] [data-gallery-photo-id="${id}"]`);
  const galleryDialog = () => page.getByTestId('reel-gallery-dialog');
  const galleryDialogTiles = () => galleryDialog().locator('[data-gallery-photo-id]');
  const galleryProgress = async () => {
    const el = galleryDialog().getByTestId('reel-gallery-progress');
    if ((await el.count()) === 0) return null;
    return (
      (await el
        .first()
        .textContent({ timeout: 800 })
        .catch(() => '')) ?? ''
    )
      .replace(/\s+/g, ' ')
      .trim();
  };
  const galleryDialogText = async () =>
    (
      (await galleryDialog()
        .textContent({ timeout: 800 })
        .catch(() => '')) ?? ''
    ).replace(/\s+/g, ' ');
  const gallerySectionText = async () =>
    (
      (await section(page, 'homepage-reel')
        .textContent({ timeout: 800 })
        .catch(() => '')) ?? ''
    ).replace(/\s+/g, ' ');
  const galleryGridScrollTop = () =>
    page.evaluate(
      () => document.querySelector('[data-testid="reel-gallery-grid"]')?.scrollTop ?? -1
    );
  const galleryGridScrollBottom = () =>
    page.evaluate(() => {
      const grid = document.querySelector('[data-testid="reel-gallery-grid"]');
      if (grid) grid.scrollTop = grid.scrollHeight;
    });
  const galleryGridScrollTo = (top) =>
    page.evaluate((value) => {
      const grid = document.querySelector('[data-testid="reel-gallery-grid"]');
      if (grid)
        grid.scrollTop = Math.min(value, Math.max(0, grid.scrollHeight - grid.clientHeight));
    }, top);
  const galleryTriggerFocused = async () => {
    if ((await galleryTrigger().count()) === 0) return false;
    return galleryTrigger()
      .evaluate((el) => el === document.activeElement)
      .catch(() => false);
  };
  const galleryLocatorEnabled = async (locator) => {
    if ((await locator.count()) === 0) return false;
    const enabled = await locator
      .first()
      .isEnabled({ timeout: 1000 })
      .catch(() => false);
    if (!enabled) return false;
    const ariaDisabled = await locator
      .first()
      .getAttribute('aria-disabled')
      .catch(() => null);
    return ariaDisabled !== 'true';
  };
  const galleryPageRequests = (pageNumber) =>
    state.galleryPageRequests.filter((request) => !request.snapshot && request.page === pageNumber)
      .length;
  const galleryByIdRequestsFor = (id) =>
    state.galleryByIdRequests.filter((request) => request.id === id).length;
  const openGalleryDialog = async () => {
    const trigger = galleryTrigger();
    if ((await trigger.count()) === 0) return false;
    await trigger.first().focus();
    await page.keyboard.press('Enter');
    return page
      .getByTestId('reel-gallery-dialog')
      .waitFor({ timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
  };
  const closeGalleryDialog = async () => {
    await page.keyboard.press('Escape');
    return page
      .getByTestId('reel-gallery-dialog')
      .waitFor({ state: 'detached', timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
  };
  const loadGalleryPagesUntil = async (targetCount) => {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      if ((await galleryDialog().count()) === 0) return false;
      const count = await galleryDialogTiles().count();
      if (count >= targetCount) return true;
      await galleryGridScrollBottom();
      await page.waitForTimeout(250);
      const load = galleryDialog().getByRole('button', { name: 'Load more', exact: true });
      if ((await load.count()) > 0 && (await galleryLocatorEnabled(load))) {
        await load
          .first()
          .click({ timeout: 2000 })
          .catch(() => undefined);
      }
      await page.waitForTimeout(450);
    }
    return (await galleryDialogTiles().count()) >= targetCount;
  };
  const reelPutsBeforeTask3 = state.reelPuts;
  const sitePutsBeforeTask3 = state.siteSettingsPuts.length;
  // Roomy tiles make both the 12- and 24-photo grids scroll at this size.
  await page.setViewportSize({ width: 1280, height: 600 });

  // Case: 0/6/7 collections render min(6,total) inline and See more only
  // when total > 6; opening the 7-photo dialog reuses page 1.
  await runGalleryCase('gallery-inline-counts-and-see-more', async () => {
    const observed = {};
    for (const count of [0, 6, 7]) {
      reset394Fixture();
      state.galleryPhotos = count === 0 ? [] : makeGallerySet(count);
      await reloadSettings(page);
      if (count === 0) {
        await waitForBodyText(page, 'No public Gallery photos to choose from yet.');
      } else {
        await waitUntil(
          async () => (await galleryInlineTiles().count()) === Math.min(6, count),
          8000
        );
      }
      observed[count] = {
        inline: await galleryInlineTiles().count(),
        seeMore: await galleryTrigger().count(),
        empty: (await page.getByText('No public Gallery photos to choose from yet.').count()) > 0,
      };
    }
    // Give the 7-photo fixture one more fresh visit for the dialog reuse check.
    reset394Fixture();
    state.galleryPhotos = makeGallerySet(7);
    await reloadSettings(page);
    await waitUntil(async () => (await galleryInlineTiles().count()) === 6, 8000);
    const pagesBeforeOpen = state.galleryPageRequests.length;
    const dialogOpened = await openGalleryDialog();
    if (!dialogOpened) {
      return {
        ok: false,
        detail: `missing See more dialog; inline=${observed[0].inline}/${observed[6].inline}/${observed[7].inline} seeMore=${observed[0].seeMore}/${observed[6].seeMore}/${observed[7].seeMore}`,
      };
    }
    const dialogTiles7 = await waitUntil(
      async () => (await galleryDialogTiles().count()) === 7,
      5000
    );
    const progress7 = await galleryProgress();
    const loadMore7 = await galleryDialog()
      .getByRole('button', { name: 'Load more', exact: true })
      .count();
    const pagesDeltaOnOpen = state.galleryPageRequests.length - pagesBeforeOpen;
    await closeGalleryDialog();
    const ok =
      observed[0].inline === 0 &&
      observed[0].seeMore === 0 &&
      observed[0].empty &&
      observed[6].inline === 6 &&
      observed[6].seeMore === 0 &&
      observed[7].inline === 6 &&
      observed[7].seeMore === 1 &&
      dialogOpened &&
      dialogTiles7 &&
      progress7 === '7 of 7 photos loaded' &&
      loadMore7 === 0 &&
      pagesDeltaOnOpen === 0;
    return {
      ok,
      detail: `inline=${observed[0].inline}/${observed[6].inline}/${observed[7].inline} seeMore=${observed[0].seeMore}/${observed[6].seeMore}/${observed[7].seeMore} empty0=${observed[0].empty} dialog7=${dialogOpened} tiles7=${dialogTiles7} progress7=${progress7} loadMore7=${loadMore7} pagesOnOpen=${pagesDeltaOnOpen}`,
    };
  });

  // Case: a refresh that drops the collection to six removes See more;
  // focus stays on the section heading (closed and while closing the dialog).
  await runGalleryCase('gallery-see-more-refresh-heading-focus', async () => {
    reset394Fixture();
    state.galleryPhotos = makeGallerySet(7);
    await reloadSettings(page);
    await waitUntil(async () => (await galleryTrigger().count()) === 1, 8000);
    const trigger = galleryTrigger();
    await trigger.first().focus();
    const focusedBefore = await galleryTriggerFocused();
    state.galleryPhotos = makeGallerySet(6);
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    const removed = await waitUntil(async () => (await galleryTrigger().count()) === 0, 6000);
    const headingFocused = await waitUntil(
      () =>
        page.evaluate(() => document.activeElement?.textContent?.trim() === 'Choose from Gallery'),
      3000
    );
    // Same fallback when the dialog closes after the trigger disappeared.
    reset394Fixture();
    state.galleryPhotos = makeGallerySet(7);
    await reloadSettings(page);
    await waitUntil(async () => (await galleryTrigger().count()) === 1, 8000);
    const opened = await openGalleryDialog();
    if (!opened) {
      return { ok: false, detail: 'missing See more dialog (refresh focus case)' };
    }
    state.galleryPhotos = makeGallerySet(6);
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    const removedWhileOpen = await waitUntil(
      async () => (await galleryTrigger().count()) === 0,
      6000
    );
    const escaped = await closeGalleryDialog();
    const headingFocusedOnClose = await waitUntil(
      () =>
        page.evaluate(() => document.activeElement?.textContent?.trim() === 'Choose from Gallery'),
      3000
    );
    return {
      ok:
        focusedBefore &&
        removed &&
        headingFocused &&
        opened &&
        removedWhileOpen &&
        escaped &&
        headingFocusedOnClose,
      detail: `focusedBefore=${focusedBefore} removed=${removed} headingFocused=${headingFocused} opened=${opened} removedWhileOpen=${removedWhileOpen} escaped=${escaped} headingOnClose=${headingFocusedOnClose}`,
    };
  });

  // Case: page 2 fails once, keeps page 1 + Retry, succeeds to 24/25, then
  // observer + button share one page-3 request, stop at 25, never page 4.
  // Also exercises an initial-load failure and recovery without replacing
  // the whole card.
  await runGalleryCase('gallery-dialog-paging-failure-retry', async () => {
    reset394Fixture();
    state.galleryPhotos = makeGallerySet(25);
    state.galleryPageFailOnce.add(2);
    await reloadSettings(page);
    await waitUntil(async () => (await galleryInlineTiles().count()) === 6, 8000);
    const page1BeforeOpen = galleryPageRequests(1);
    const dialogOpened = await openGalleryDialog();
    if (!dialogOpened) {
      return { ok: false, detail: 'missing See more dialog (paging failure case)' };
    }
    const page1AtOpen = galleryPageRequests(1);
    await waitUntil(async () => (await galleryDialogTiles().count()) === 12, 5000);
    await galleryGridScrollBottom();
    const failedShown = await waitUntil(async () => {
      const text = await galleryDialogText();
      return text.includes('Couldn’t load more photos.');
    }, 8000);
    const page2AfterFail = galleryPageRequests(2);
    const progressAtFailure = await galleryProgress();
    const tilesAtFailure = await galleryDialogTiles().count();
    const retry = galleryDialog().getByRole('button', { name: 'Retry', exact: true });
    const retryShown = (await retry.count()) === 1;
    await page.waitForTimeout(700);
    const noAutoRetry = galleryPageRequests(2) === page2AfterFail;
    if (retryShown) {
      await retry.first().focus();
      await page.keyboard.press('Enter');
    }
    const loaded24 = await waitUntil(
      async () => (await galleryProgress()) === '24 of 25 photos loaded',
      8000
    );
    const page2AfterRetry = galleryPageRequests(2);
    await page.waitForTimeout(400);
    const page3BeforeRace = galleryPageRequests(3);
    state.galleryPageDelayMs = 500;
    await page.evaluate(() => {
      const grid = document.querySelector('[data-testid="reel-gallery-grid"]');
      if (!grid) return;
      grid.scrollTop = grid.scrollHeight;
      const root = document.querySelector('[data-testid="reel-gallery-dialog"]');
      const button = [...(root?.querySelectorAll('button') ?? [])].find(
        (candidate) => candidate.textContent?.trim() === 'Load more'
      );
      button?.click();
      grid.dispatchEvent(new Event('scroll'));
    });
    const page3Started = await waitUntil(
      () => galleryPageRequests(3) === page3BeforeRace + 1,
      5000
    );
    const loaded25 = await waitUntil(
      async () => (await galleryProgress()) === '25 of 25 photos loaded',
      8000
    );
    state.galleryPageDelayMs = 0;
    await page.waitForTimeout(500);
    const tiles25 = await galleryDialogTiles().count();
    const page3Requests = galleryPageRequests(3) - page3BeforeRace;
    const page4Requests = galleryPageRequests(4);
    const loadMoreGone =
      (await galleryDialog().getByRole('button', { name: 'Load more', exact: true }).count()) === 0;
    await closeGalleryDialog();

    // Failed initial load: the picker explains and retries; the reel card
    // stays mounted and usable.
    reset394Fixture();
    state.galleryPhotos = makeGallerySet(25);
    state.galleryPageFailInitial = true;
    await reloadSettings(page);
    const initialErrorShown = await waitUntil(
      async () => (await galleryPicker().getByText('Couldn’t load Gallery photos.').count()) > 0,
      8000
    );
    const cardStillRendered =
      (await page.getByRole('heading', { name: 'Upload to Reel' }).count()) === 1;
    const tilesOnInitialFailure = await galleryInlineTiles().count();
    state.galleryPageFailInitial = false;
    const initialRetry = galleryPicker().getByRole('button', { name: 'Retry', exact: true });
    const initialRetryShown = (await initialRetry.count()) === 1;
    if (initialRetryShown) await initialRetry.first().click();
    const recoveredFromInitial = await waitUntil(
      async () => (await galleryInlineTiles().count()) === 6,
      8000
    );
    const ok =
      dialogOpened &&
      page1BeforeOpen === 1 &&
      page1AtOpen === page1BeforeOpen &&
      failedShown &&
      page2AfterFail === 1 &&
      progressAtFailure === '12 of 25 photos loaded' &&
      tilesAtFailure === 12 &&
      retryShown &&
      noAutoRetry &&
      loaded24 &&
      page2AfterRetry === 2 &&
      page3Started &&
      page3Requests === 1 &&
      loaded25 &&
      tiles25 === 25 &&
      page4Requests === 0 &&
      loadMoreGone &&
      initialErrorShown &&
      cardStillRendered &&
      tilesOnInitialFailure === 0 &&
      initialRetryShown &&
      recoveredFromInitial;
    return {
      ok,
      detail: `opened=${dialogOpened} page1OnMount=${page1BeforeOpen} page1AtOpen=${page1AtOpen} failed=${failedShown} page2Fail=${page2AfterFail} progressFail=${progressAtFailure} tilesFail=${tilesAtFailure} retry=${retryShown} noAutoRetry=${noAutoRetry} loaded24=${loaded24} page2Retry=${page2AfterRetry} page3Started=${page3Started} page3Requests=${page3Requests} loaded25=${loaded25} tiles25=${tiles25} page4=${page4Requests} loadMoreGone=${loadMoreGone} initialError=${initialErrorShown} card=${cardStillRendered} initialTiles=${tilesOnInitialFailure} initialRetry=${initialRetryShown} recovered=${recoveredFromInitial}`,
    };
  });

  // Case: a new pick from page two survives page eviction and a delayed
  // by-ID read: retained metadata renders it and Save is never blocked
  // without a confirmed removal. Then a confirmed inactive/missing pick
  // blocks Save while retaining its selected image.
  await runGalleryCase('gallery-off-page-selection-blocks-and-retains', async () => {
    const id13 = makeGalleryPhoto(13).id;
    const row13 = page.locator(`[data-reel-row="gallery:${id13}"]`);
    const pickPhoto13FromDialog = async (gate) => {
      const opened = await openGalleryDialog();
      const loaded = await loadGalleryPagesUntil(24);
      if (gate) state.galleryByIdGate = gate;
      const tile = galleryDialog().locator(`[data-gallery-photo-id="${id13}"]`);
      if ((await tile.count()) !== 1) return { opened, loaded, clicked: false };
      await tile.scrollIntoViewIfNeeded().catch(() => undefined);
      await tile.click();
      const byIdStarted = await waitUntil(() => galleryByIdRequestsFor(id13) > 0, 5000);
      return { opened, loaded, clicked: true, byIdStarted };
    };
    const selectedImageLoaded = async () => {
      if ((await row13.count()) === 0) return false;
      return row13
        .locator('img')
        .first()
        .evaluate((img) => img.complete && img.naturalWidth > 0)
        .catch(() => false);
    };
    const blockerAlertCount = () =>
      page
        .getByText('A newly added pick is no longer public. Remove it before saving.', {
          exact: true,
        })
        .count();
    const saveEnabled = () => sectionButton(page, 'homepage-reel', 'Save').isEnabled();

    // 1) Pending by-ID + page-2 eviction (fixture inserts 12 photos ahead,
    // so photo 13 moves off the loaded pages while staying public by ID).
    reset394Fixture();
    state.galleryPhotos = makeGallerySet(25);
    // Keep the initial dialog to exactly page 1 and page 2 (24 tiles): a
    // third-page auto-load would put selected photo 13 back into the loaded
    // pages after the positive-position fixture shifts it beyond row 24.
    state.galleryPageFailOnce.add(3);
    await reloadSettings(page);
    await waitUntil(async () => (await galleryInlineTiles().count()) === 6, 8000);
    const gate = mediaPutGate();
    const firstPick = await pickPhoto13FromDialog(gate);
    if (!firstPick.opened || !firstPick.clicked) {
      return {
        ok: false,
        detail: `missing See more dialog/dialog pick; opened=${firstPick.opened} loaded=${firstPick.loaded} clicked=${firstPick.clicked}`,
      };
    }
    const closedFirst = await closeGalleryDialog();
    const renderedBefore = (await row13.count()) === 1;
    const imageBefore = await waitUntil(selectedImageLoaded, 5000);
    const titleBefore = (
      (await row13.textContent({ timeout: 800 }).catch(() => '')) ?? ''
    ).includes('Gallery photo 13');
    // Pin a non-default crop before eviction so the retained framing is
    // provable, not merely the row metadata.
    await openFraming(page, 'Gallery photo 13');
    await dragCropper(page, 30, 20);
    await setZoom(page, 1.5);
    const appliedCanonical = await readCanonical(page);
    await page.getByRole('button', { name: 'Apply framing' }).click();
    await page.getByTestId('reel-framing-dialog').waitFor({ state: 'detached', timeout: 10_000 });
    const customFramingBefore = ((await row13.textContent({ timeout: 800 }).catch(() => '')) ?? '')
      .replace(/\s+/g, ' ')
      .includes('Custom framing');
    const saveBefore = await saveEnabled();
    const blockerBefore = await blockerAlertCount();
    // Insert 12 photos ahead of every original row and shift the originals
    // by 12 so every fixture position stays a valid positive integer while
    // selected photo 13 (position 25) sorts to index 24, beyond both loaded
    // 12-row pages.
    state.galleryPhotos = [
      ...makeGallerySet(12, 100).map((photo, index) => ({
        ...photo,
        position: index + 1,
      })),
      ...makeGallerySet(25).map((photo) => ({
        ...photo,
        position: photo.position + 12,
      })),
    ];
    const fixturePositionsValid = state.galleryPhotos.every(
      (photo) => Number.isInteger(photo.position) && photo.position >= 1
    );
    const sortedEligible = state.galleryPhotos
      .filter((photo) => photo.isActive && photo.categoryId !== null)
      .slice()
      .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
    const selectedIndexAfterInsert = sortedEligible.findIndex((photo) => photo.id === id13);
    const beyondPreviouslyLoadedBatches = selectedIndexAfterInsert >= 24;
    const pagesBeforeEvict = state.galleryPageLog.length;
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    const bothRefreshedPagesSeen = await waitUntil(() => {
      const refreshed = state.galleryPageLog.slice(pagesBeforeEvict);
      const page1 = [...refreshed]
        .reverse()
        .find((entry) => entry.page === 1 && Array.isArray(entry.itemIds));
      const page2 = [...refreshed]
        .reverse()
        .find((entry) => entry.page === 2 && Array.isArray(entry.itemIds));
      return (
        page1?.total === 37 &&
        page1.itemIds.length === 12 &&
        page2?.total === 37 &&
        page2.itemIds.length === 12
      );
    }, 10000);
    await page.waitForTimeout(700);
    const refreshedLog = state.galleryPageLog.slice(pagesBeforeEvict);
    const latestPageEntry = (pageNumber) =>
      [...refreshedLog]
        .reverse()
        .find((entry) => entry.page === pageNumber && Array.isArray(entry.itemIds)) ?? null;
    const page1Entry = latestPageEntry(1);
    const page2Entry = latestPageEntry(2);
    const page1BatchOk =
      page1Entry?.total === 37 &&
      page1Entry.itemIds.length === 12 &&
      !page1Entry.itemIds.includes(id13);
    const page2BatchOk =
      page2Entry?.total === 37 &&
      page2Entry.itemIds.length === 12 &&
      !page2Entry.itemIds.includes(id13);
    const selectedAbsentFromRefreshed = Boolean(page1BatchOk && page2BatchOk);
    const evicted = bothRefreshedPagesSeen && selectedAbsentFromRefreshed;
    // Prove the CLIENT accepted and displays both refreshed batches, not
    // just that the fixture served them: block page 3 so photo 13 cannot
    // appear, reopen the dialog and require its 24 tiles to be the exact two
    // refreshed batches.
    state.galleryPageFailOnce.add(3);
    const evictionDialogOpen = await openGalleryDialog();
    const accepted24Shown = await waitUntil(async () => {
      const progress = await galleryProgress();
      return progress === '24 of 37 photos loaded' && (await galleryDialogTiles().count()) === 24;
    }, 8000);
    const acceptedTileIds = await galleryDialogTiles().evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-gallery-photo-id')).filter(Boolean)
    );
    const acceptedTileSet = new Set(acceptedTileIds);
    const clientShowsBothBatches = Boolean(
      accepted24Shown &&
        page1BatchOk &&
        page2BatchOk &&
        acceptedTileIds.length === 24 &&
        page1Entry.itemIds.every((id) => acceptedTileSet.has(id)) &&
        page2Entry.itemIds.every((id) => acceptedTileSet.has(id))
    );
    const selectedAbsentFromClient = !acceptedTileSet.has(id13);
    const evictionDialogClosed = await closeGalleryDialog();
    const renderedAfterEvict = (await row13.count()) === 1;
    const imageAfterEvict = await selectedImageLoaded();
    const rowTextAfterEvict = (
      (await row13.textContent({ timeout: 800 }).catch(() => '')) ?? ''
    ).replace(/\s+/g, ' ');
    const titleAfterEvict = rowTextAfterEvict.includes('Gallery photo 13');
    const framingTextAfterEvict = rowTextAfterEvict.includes('Custom framing');
    await openFraming(page, 'Gallery photo 13');
    const retainedCanonical = await readCanonical(page);
    const framingRetained = sameCanonical(retainedCanonical, appliedCanonical);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.getByTestId('reel-framing-dialog').waitFor({ state: 'detached', timeout: 10_000 });
    const saveAfterEvict = await saveEnabled();
    const blockerAfterEvict = await blockerAlertCount();
    const pendingResponseHeld = !state.galleryByIdResponses.some(
      (response) => response.id === id13
    );
    state.galleryByIdGate.release();
    state.galleryByIdGate = null;
    const byIdResolved = await waitUntil(
      () =>
        state.galleryByIdResponses.some(
          (response) => response.id === id13 && response.status === 200
        ),
      6000
    );
    await page.waitForTimeout(500);
    const saveAfterConfirm = await saveEnabled();
    const blockerAfterConfirm = await blockerAlertCount();

    // 2) Confirmed inactive new pick blocks Save.
    reset394Fixture();
    state.galleryPhotos = makeGallerySet(25);
    await reloadSettings(page);
    await waitUntil(async () => (await galleryInlineTiles().count()) === 6, 8000);
    const inactiveGate = mediaPutGate();
    const inactivePick = await pickPhoto13FromDialog(inactiveGate);
    await closeGalleryDialog();
    state.galleryPhotos = state.galleryPhotos.map((photo) =>
      photo.id === id13 ? { ...photo, isActive: false } : photo
    );
    state.galleryByIdGate.release();
    state.galleryByIdGate = null;
    const inactiveConfirmed = await waitUntil(
      () =>
        state.galleryByIdResponses.some(
          (response) => response.id === id13 && response.status === 200
        ),
      6000
    );
    const inactiveBlocked = await waitUntil(async () => !(await saveEnabled()), 5000);
    const inactiveAlert = await waitUntil(async () => (await blockerAlertCount()) > 0, 5000);
    const inactiveImage = await selectedImageLoaded();
    const inactiveTitle = (
      (await row13.textContent({ timeout: 800 }).catch(() => '')) ?? ''
    ).includes('Gallery photo 13');

    // 3) Confirmed missing (404) new pick blocks Save while its retained
    // image still renders.
    reset394Fixture();
    state.galleryPhotos = makeGallerySet(25);
    await reloadSettings(page);
    await waitUntil(async () => (await galleryInlineTiles().count()) === 6, 8000);
    const missingGate = mediaPutGate();
    const missingPick = await pickPhoto13FromDialog(missingGate);
    await closeGalleryDialog();
    state.galleryPhotos = state.galleryPhotos.filter((photo) => photo.id !== id13);
    state.galleryByIdGate.release();
    state.galleryByIdGate = null;
    const missingConfirmed = await waitUntil(
      () =>
        state.galleryByIdResponses.some(
          (response) => response.id === id13 && response.status === 404
        ),
      6000
    );
    const missingBlocked = await waitUntil(async () => !(await saveEnabled()), 5000);
    const missingAlert = await waitUntil(async () => (await blockerAlertCount()) > 0, 5000);
    const missingImage = await selectedImageLoaded();
    const missingTitle = (
      (await row13.textContent({ timeout: 800 }).catch(() => '')) ?? ''
    ).includes('Gallery photo 13');

    const ok =
      firstPick.opened &&
      firstPick.loaded &&
      firstPick.clicked &&
      firstPick.byIdStarted &&
      closedFirst &&
      renderedBefore &&
      imageBefore &&
      titleBefore &&
      customFramingBefore &&
      saveBefore &&
      blockerBefore === 0 &&
      fixturePositionsValid &&
      beyondPreviouslyLoadedBatches &&
      bothRefreshedPagesSeen &&
      page1BatchOk &&
      page2BatchOk &&
      evicted &&
      selectedAbsentFromRefreshed &&
      evictionDialogOpen &&
      clientShowsBothBatches &&
      selectedAbsentFromClient &&
      evictionDialogClosed &&
      renderedAfterEvict &&
      imageAfterEvict &&
      titleAfterEvict &&
      framingTextAfterEvict &&
      framingRetained &&
      saveAfterEvict &&
      blockerAfterEvict === 0 &&
      pendingResponseHeld &&
      byIdResolved &&
      saveAfterConfirm &&
      blockerAfterConfirm === 0 &&
      inactivePick.clicked &&
      inactivePick.byIdStarted &&
      inactiveConfirmed &&
      inactiveBlocked &&
      inactiveAlert &&
      inactiveImage &&
      inactiveTitle &&
      missingPick.clicked &&
      missingPick.byIdStarted &&
      missingConfirmed &&
      missingBlocked &&
      missingAlert &&
      missingImage &&
      missingTitle;
    return {
      ok,
      detail: `firstPick=${JSON.stringify(firstPick)} rendered=${renderedBefore}/${renderedAfterEvict} image=${imageBefore}/${imageAfterEvict} title=${titleBefore}/${titleAfterEvict} framing=${customFramingBefore}/${framingTextAfterEvict}/${framingRetained} save=${saveBefore}/${saveAfterEvict}/${saveAfterConfirm} blockers=${blockerBefore}/${blockerAfterEvict}/${blockerAfterConfirm} positionsValid=${fixturePositionsValid} beyond=${beyondPreviouslyLoadedBatches}/${selectedIndexAfterInsert} evicted=${evicted} pages=${bothRefreshedPagesSeen}/${page1BatchOk}/${page2BatchOk} client=${evictionDialogOpen}/${clientShowsBothBatches}/${selectedAbsentFromClient}/${evictionDialogClosed} absent=${selectedAbsentFromRefreshed} log=${JSON.stringify(refreshedLog.map((entry) => ({ p: entry.page, t: entry.total ?? null, n: entry.itemIds?.length ?? null })))} acceptedTiles=${acceptedTileIds.length} held=${pendingResponseHeld} resolved=${byIdResolved} inactive=${inactivePick.clicked}/${inactivePick.byIdStarted}/${inactiveConfirmed}/${inactiveBlocked}/${inactiveAlert}/${inactiveImage}/${inactiveTitle} missing=${missingPick.clicked}/${missingPick.byIdStarted}/${missingConfirmed}/${missingBlocked}/${missingAlert}/${missingImage}/${missingTitle}`,
    };
  });

  // Case: a previously saved hidden Gallery photo keeps its numbered slot
  // and never blocks Save; the public frame after it shows position 2.
  await runGalleryCase('gallery-saved-hidden-keeps-slot', async () => {
    const hiddenPhoto = makeGalleryPhoto(31, { isActive: false });
    const visiblePhoto = makeGalleryPhoto(32);
    reset394Fixture();
    state.galleryPhotos = [hiddenPhoto, visiblePhoto];
    state.staffReel = {
      rotationEnabled: false,
      frames: [
        {
          id: hiddenPhoto.id,
          photoUrl: hiddenPhoto.photoUrl,
          title: hiddenPhoto.title,
          galleryPhotoId: hiddenPhoto.id,
          isPublic: false,
          source: 'gallery',
        },
        {
          id: visiblePhoto.id,
          photoUrl: visiblePhoto.photoUrl,
          title: visiblePhoto.title,
          galleryPhotoId: visiblePhoto.id,
          isPublic: true,
          source: 'gallery',
        },
      ],
    };
    await reloadSettings(page);
    await waitUntil(async () => (await rowOrder(page)).length === 2, 8000);
    await waitUntil(async () => {
      const tile = galleryInlineTile(visiblePhoto.id);
      if ((await tile.count()) !== 1) return false;
      return (
        (await tile.getAttribute('aria-label', { timeout: 800 }).catch(() => null)) ?? ''
      ).includes('Remove from reel');
    }, 8000);
    const order = await rowOrder(page);
    const hiddenRow = page.locator(`[data-reel-row="gallery:${hiddenPhoto.id}"]`);
    const visibleRow = page.locator(`[data-reel-row="gallery:${visiblePhoto.id}"]`);
    const hiddenText = (
      (await hiddenRow.textContent({ timeout: 800 }).catch(() => '')) ?? ''
    ).replace(/\s+/g, ' ');
    const visibleText = (
      (await visibleRow.textContent({ timeout: 800 }).catch(() => '')) ?? ''
    ).replace(/\s+/g, ' ');
    const hiddenLabel = await hiddenRow
      .locator('span')
      .first()
      .textContent({ timeout: 800 })
      .catch(() => null);
    const visibleLabel = await visibleRow
      .locator('span')
      .first()
      .textContent({ timeout: 800 })
      .catch(() => null);
    const visibleTile = galleryInlineTile(visiblePhoto.id);
    const visibleTileLabel =
      (await visibleTile.count()) === 1
        ? ((await visibleTile.getAttribute('aria-label', { timeout: 800 }).catch(() => null)) ?? '')
        : '';
    const pickerHiddenTiles = await galleryInlineTile(hiddenPhoto.id).count();
    const saveCleanDisabled = !(await sectionButton(page, 'homepage-reel', 'Save').isEnabled());
    // Make the draft dirty: the saved hidden row still cannot block Save.
    await page.locator('label[for="homeReelRotation-input"]').click();
    await page.waitForTimeout(150);
    const saveDirtyEnabled = await sectionButton(page, 'homepage-reel', 'Save').isEnabled();
    const blockerAlert = await page
      .getByText('A newly added pick is no longer public. Remove it before saving.', {
        exact: true,
      })
      .count();
    const numberingOk =
      String(hiddenLabel ?? '')
        .replace(/\s+/g, ' ')
        .trim() === '1 of 2' &&
      String(visibleLabel ?? '')
        .replace(/\s+/g, ' ')
        .trim() === '2 of 2';
    const tileOk =
      visibleTileLabel.includes('Gallery photo 32') &&
      visibleTileLabel.includes('Remove from reel') &&
      visibleTileLabel.includes('position 2');
    return {
      ok:
        deepEq(order, [`gallery:${hiddenPhoto.id}`, `gallery:${visiblePhoto.id}`]) &&
        hiddenText.includes('Not public') &&
        visibleText.includes('Gallery photo 32') &&
        numberingOk &&
        tileOk &&
        pickerHiddenTiles === 0 &&
        saveCleanDisabled &&
        saveDirtyEnabled &&
        blockerAlert === 0,
      detail: `order=${JSON.stringify(order)} hiddenNotPublic=${hiddenText.includes('Not public')} hiddenLabel="${hiddenLabel}" visibleLabel="${visibleLabel}" tileLabel="${visibleTileLabel}" hiddenTiles=${pickerHiddenTiles} saveCleanDisabled=${saveCleanDisabled} saveDirtyEnabled=${saveDirtyEnabled} blockerAlert=${blockerAlert}`,
    };
  });

  // Case: selected photo 13 survives a first-page refresh with title,
  // image, lead position, framing and dialog scroll; fresh visits start at
  // the top; Escape keeps picks and returns focus.
  await runGalleryCase('gallery-dialog-resumable-selection', async () => {
    const id1 = makeGalleryPhoto(1).id;
    const id13 = makeGalleryPhoto(13).id;
    reset394Fixture();
    state.galleryPhotos = makeGallerySet(25);
    await reloadSettings(page);
    await waitUntil(async () => (await galleryInlineTiles().count()) === 6, 8000);
    const addPhoto1 = galleryInlineTile(id1);
    if ((await addPhoto1.count()) === 1) await addPhoto1.click();
    const dialogOpened = await openGalleryDialog();
    if (!dialogOpened) {
      return { ok: false, detail: 'missing See more dialog (resumable selection case)' };
    }
    const loaded24 = await loadGalleryPagesUntil(24);
    // #394 final review I6: paging keeps focus inside the dialog on its own;
    // no probe focus repair. Exercise real Tab and Shift+Tab sequences.
    const dialogFocusReady = await page.evaluate(() =>
      Boolean(document.activeElement?.closest('[data-testid="reel-gallery-dialog"]'))
    );
    const dialogFocusName = await page.evaluate(() => {
      const active = document.activeElement;
      return active
        ? (active.getAttribute('aria-label') ?? active.textContent ?? active.tagName)
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 80)
        : null;
    });
    // Keyboard focus containment inside the dialog, both directions.
    const focusInsideDialog = () =>
      page.evaluate(() => {
        const active = document.activeElement;
        const dialog = document.querySelector('[data-testid="reel-gallery-dialog"]');
        return (
          (dialog?.contains(active) ?? false) ||
          Boolean(active?.hasAttribute('data-base-ui-focus-guard')) ||
          Boolean(active?.closest('[data-base-ui-focus-guard]'))
        );
      });
    let trapped = true;
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press('Tab');
      trapped = trapped && (await focusInsideDialog());
    }
    let shiftTrapped = true;
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press('Shift+Tab');
      shiftTrapped = shiftTrapped && (await focusInsideDialog());
    }
    const tile13 = galleryDialog().locator(`[data-gallery-photo-id="${id13}"]`);
    const tile13Found = (await tile13.count()) === 1;
    if (!tile13Found) {
      return { ok: false, detail: `photo 13 not loaded in dialog; loaded24=${loaded24}` };
    }
    await tile13.scrollIntoViewIfNeeded().catch(() => undefined);
    await tile13.click();
    await galleryGridScrollTo(260);
    await page.waitForTimeout(150);
    const scrollBeforeClose = await galleryGridScrollTop();
    const escaped = await closeGalleryDialog();
    const focusBackAfterEscape = await waitUntil(galleryTriggerFocused, 3000);
    const picksKeptAfterEscape =
      (await page.locator(`[data-reel-row="gallery:${id13}"]`).count()) === 1 &&
      (await page.locator(`[data-reel-row="gallery:${id1}"]`).count()) === 1;
    // Move photo 13 to lead (position 2 -> 1) and apply framing.
    const moveUp = page.getByRole('button', { name: 'Move Gallery photo 13 up', exact: true });
    const moveUpShown = (await moveUp.count()) === 1;
    if (moveUpShown) await moveUp.click();
    await waitUntil(async () => (await rowOrder(page))[0] === `gallery:${id13}`, 5000);
    const orderAfterMove = await rowOrder(page);
    let appliedCanonical = null;
    let applyOk = false;
    try {
      await openFraming(page, 'Gallery photo 13');
      await dragCropper(page, 30, 20);
      await setZoom(page, 1.5);
      appliedCanonical = await readCanonical(page);
      await page.getByRole('button', { name: 'Apply framing' }).click();
      await page
        .getByTestId('reel-framing-dialog')
        .waitFor({ state: 'detached', timeout: 10_000 })
        .catch(() => undefined);
      applyOk = (await page.getByText('Custom framing').count()) > 0;
    } catch {
      applyOk = false;
    }
    // Refresh the first page (infinite refetch walks loaded pages) while
    // the Gallery dialog is closed.
    const page1BeforeRefresh = galleryPageRequests(1);
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    const refreshed = await waitUntil(() => galleryPageRequests(1) > page1BeforeRefresh, 6000);
    await page.waitForTimeout(800);
    const row13 = page.locator(`[data-reel-row="gallery:${id13}"]`);
    const titleAfterRefresh = (
      (await row13.textContent({ timeout: 800 }).catch(() => '')) ?? ''
    ).includes('Gallery photo 13');
    const imageAfterRefresh =
      (await row13.count()) > 0
        ? await row13
            .locator('img')
            .first()
            .evaluate((img) => img.complete && img.naturalWidth > 0)
            .catch(() => false)
        : false;
    const orderAfterRefresh = await rowOrder(page);
    const reopened = await openGalleryDialog();
    const scrollAfterReopen = reopened ? await galleryGridScrollTop() : -1;
    await waitUntil(async () => (await galleryDialogTiles().count()) >= 24, 6000);
    const tile13AfterReopen = galleryDialog().locator(`[data-gallery-photo-id="${id13}"]`);
    const tile13Label =
      (await tile13AfterReopen.count()) === 1
        ? ((await tile13AfterReopen
            .getAttribute('aria-label', { timeout: 800 })
            .catch(() => null)) ?? '')
        : '';
    const positionSurvives =
      tile13Label.includes('Gallery photo 13') &&
      tile13Label.includes('Remove from reel') &&
      tile13Label.includes('position 1');
    const scrollSurvives =
      scrollBeforeClose > 0 && Math.abs(scrollAfterReopen - scrollBeforeClose) <= 2;
    const closeButton = page.getByRole('button', { name: 'Close Gallery', exact: true });
    const closedWithButton =
      (await closeButton.count()) > 0
        ? await closeButton
            .first()
            .click({ timeout: 2000 })
            .then(() => true)
            .catch(() => false)
        : false;
    await galleryDialog()
      .waitFor({ state: 'detached', timeout: 10_000 })
      .catch(() => undefined);
    const focusBackAfterClose = await waitUntil(galleryTriggerFocused, 3000);
    let framingSurvives = false;
    if (appliedCanonical) {
      try {
        await openFraming(page, 'Gallery photo 13');
        const now = await readCanonical(page);
        framingSurvives =
          now.x === appliedCanonical.x &&
          now.y === appliedCanonical.y &&
          now.zoom === appliedCanonical.zoom;
        await page.getByRole('button', { name: 'Cancel' }).click();
        await page
          .getByTestId('reel-framing-dialog')
          .waitFor({ state: 'detached', timeout: 10_000 })
          .catch(() => undefined);
      } catch {
        framingSurvives = false;
      }
    }
    // Fresh visit: reload resets the dialog scroll to the top.
    await reloadSettings(page);
    await waitUntil(async () => (await galleryInlineTiles().count()) === 6, 8000);
    const freshOpened = await openGalleryDialog();
    const scrollFresh = freshOpened ? await galleryGridScrollTop() : -1;
    await closeGalleryDialog();
    const ok =
      dialogOpened &&
      loaded24 &&
      dialogFocusReady &&
      trapped &&
      shiftTrapped &&
      tile13Found &&
      escaped &&
      focusBackAfterEscape &&
      picksKeptAfterEscape &&
      moveUpShown &&
      deepEq(orderAfterMove, [`gallery:${id13}`, `gallery:${id1}`]) &&
      applyOk &&
      refreshed &&
      titleAfterRefresh &&
      imageAfterRefresh &&
      deepEq(orderAfterRefresh, [`gallery:${id13}`, `gallery:${id1}`]) &&
      reopened &&
      positionSurvives &&
      scrollSurvives &&
      closedWithButton &&
      focusBackAfterClose &&
      framingSurvives &&
      freshOpened &&
      scrollFresh === 0;
    return {
      ok,
      detail: `opened=${dialogOpened} loaded24=${loaded24} focus=${dialogFocusReady}(${dialogFocusName}) trapped=${trapped}/${shiftTrapped} tile13=${tile13Found} escape=${escaped} focusEscape=${focusBackAfterEscape} kept=${picksKeptAfterEscape} moveUp=${moveUpShown} order=${JSON.stringify(orderAfterMove)} apply=${applyOk} refreshed=${refreshed} title=${titleAfterRefresh} image=${imageAfterRefresh} orderAfterRefresh=${JSON.stringify(orderAfterRefresh)} reopened=${reopened} position=${positionSurvives} scroll=${scrollBeforeClose}->${scrollAfterReopen} closeButton=${closedWithButton} focusClose=${focusBackAfterClose} framing=${framingSurvives} fresh=${freshOpened} scrollFresh=${scrollFresh}`,
    };
  });

  // Case: at 5/5 browsing, selected toggles and strip removal stay
  // available, only additions are disabled and the copy explains how to
  // free a slot; toggling off re-enables, re-picking syncs both views.
  await runGalleryCase('gallery-five-slots-toggle-repick', async () => {
    const photos = makeGallerySet(25);
    reset394Fixture();
    state.galleryPhotos = photos;
    state.staffReel = {
      rotationEnabled: false,
      frames: photos.slice(0, 5).map((photo) => ({
        id: photo.id,
        photoUrl: photo.photoUrl,
        title: photo.title,
        galleryPhotoId: photo.id,
        isPublic: true,
        source: 'gallery',
      })),
    };
    await reloadSettings(page);
    await waitUntil(async () => (await rowOrder(page)).length === 5, 8000);
    await waitUntil(async () => (await galleryInlineTiles().count()) === 6, 8000);
    const stripRemoveEnabled = await galleryLocatorEnabled(
      page.getByRole('button', { name: 'Remove Gallery photo 1 from the reel', exact: true })
    );
    const opened = await openGalleryDialog();
    if (!opened) {
      return { ok: false, detail: 'missing See more dialog (five slots case)' };
    }
    await waitUntil(async () => (await galleryDialogTiles().count()) >= 12, 8000);
    const guideText = await galleryDialogText();
    const explainsFreeSlot = guideText.includes('free a slot');
    const selectedTile2 = galleryDialog().locator(`[data-gallery-photo-id="${photos[1].id}"]`);
    const unselectedTile6 = galleryDialog().locator(`[data-gallery-photo-id="${photos[5].id}"]`);
    const selectedLabelBefore =
      (await selectedTile2.count()) === 1
        ? ((await selectedTile2.getAttribute('aria-label', { timeout: 800 }).catch(() => null)) ??
          '')
        : '';
    const unselectedLabelBefore =
      (await unselectedTile6.count()) === 1
        ? ((await unselectedTile6.getAttribute('aria-label', { timeout: 800 }).catch(() => null)) ??
          '')
        : '';
    const selectedEnabled = await galleryLocatorEnabled(selectedTile2);
    const unselectedDisabled =
      (await unselectedTile6.count()) === 1
        ? !(await galleryLocatorEnabled(unselectedTile6))
        : false;
    // Keyboard Load more at 5/5 (an auto observer page may land first).
    await waitUntil(async () => {
      if ((await galleryDialogTiles().count()) >= 24) return true;
      return (
        (await galleryDialog().getByRole('button', { name: 'Load more', exact: true }).count()) > 0
      );
    }, 6000);
    const more = galleryDialog().getByRole('button', { name: 'Load more', exact: true });
    const browsingAvailable = (await more.count()) > 0;
    let keyboardLoad = false;
    if (browsingAvailable) {
      const tilesStart = await galleryDialogTiles().count();
      await more.first().focus();
      await page.keyboard.press('Enter');
      keyboardLoad = await waitUntil(
        async () => (await galleryDialogTiles().count()) > tilesStart,
        8000
      );
    }
    // Toggle photo 2 off at 5/5 without closing the dialog.
    await selectedTile2.click();
    const slotsFreeImmediate = await waitUntil(async () => {
      const text = await gallerySectionText();
      return text.includes('4 of 5 frames');
    }, 4000);
    const unselectedNowEnabled = await waitUntil(
      () => galleryLocatorEnabled(unselectedTile6),
      3000
    );
    const tile2AfterOff =
      (await selectedTile2.count()) === 1
        ? ((await selectedTile2.getAttribute('aria-label', { timeout: 800 }).catch(() => null)) ??
          '')
        : '';
    const tile2OffState = tile2AfterOff.includes('Add to reel');
    const rowsAfterOff = await rowOrder(page);
    // Re-pick the same photo from the dialog: appends at position 5.
    await selectedTile2.click();
    const slotsRefilled = await waitUntil(async () => {
      const text = await gallerySectionText();
      return text.includes('5 of 5 frames');
    }, 4000);
    const tile2AfterRepick =
      (await selectedTile2.count()) === 1
        ? ((await selectedTile2.getAttribute('aria-label', { timeout: 800 }).catch(() => null)) ??
          '')
        : '';
    const tile2RepickState =
      tile2AfterRepick.includes('Remove from reel') && tile2AfterRepick.includes('position 5');
    const unselectedDisabledAgain =
      (await unselectedTile6.count()) === 1
        ? !(await galleryLocatorEnabled(unselectedTile6))
        : false;
    const rowsAfterRepick = await rowOrder(page);
    const expectedOrderAfterRepick = [
      photos[0].id,
      photos[2].id,
      photos[3].id,
      photos[4].id,
      photos[1].id,
    ].map((id) => `gallery:${id}`);
    // Close with Escape: draft kept, focus returns to See more.
    const escaped = await closeGalleryDialog();
    const focusBack = await waitUntil(galleryTriggerFocused, 3000);
    const orderAfterClose = await rowOrder(page);
    const ok =
      opened &&
      explainsFreeSlot &&
      selectedLabelBefore.includes('Remove from reel') &&
      selectedLabelBefore.includes('position 2') &&
      unselectedLabelBefore.includes('Add to reel') &&
      selectedEnabled &&
      unselectedDisabled &&
      browsingAvailable &&
      stripRemoveEnabled &&
      keyboardLoad &&
      slotsFreeImmediate &&
      unselectedNowEnabled &&
      tile2OffState &&
      deepEq(
        rowsAfterOff,
        [photos[0], photos[2], photos[3], photos[4]].map((p) => `gallery:${p.id}`)
      ) &&
      slotsRefilled &&
      tile2RepickState &&
      unselectedDisabledAgain &&
      deepEq(rowsAfterRepick, expectedOrderAfterRepick) &&
      escaped &&
      focusBack &&
      deepEq(orderAfterClose, expectedOrderAfterRepick);
    return {
      ok,
      detail: `opened=${opened} explainsFree=${explainsFreeSlot} selected="${selectedLabelBefore}" unselected="${unselectedLabelBefore}" selectedEnabled=${selectedEnabled} unselectedDisabled=${unselectedDisabled} browsing=${browsingAvailable} stripRemove=${stripRemoveEnabled} keyboardLoad=${keyboardLoad} slotsFree=${slotsFreeImmediate} reenabled=${unselectedNowEnabled} tile2Off=${tile2OffState} rowsOff=${JSON.stringify(rowsAfterOff)} refilled=${slotsRefilled} tile2Repick=${tile2RepickState} disabledAgain=${unselectedDisabledAgain} rowsRepick=${JSON.stringify(rowsAfterRepick)} escape=${escaped} focus=${focusBack}`,
    };
  });

  // Case: by-ID read failure is not proof of removal: draft and selected
  // image survive, Save stays unblocked, and Retry recovers the check.
  await runGalleryCase('gallery-selected-read-failure-retry', async () => {
    const id13 = makeGalleryPhoto(13).id;
    const row13 = page.locator(`[data-reel-row="gallery:${id13}"]`);
    reset394Fixture();
    state.galleryPhotos = makeGallerySet(25);
    await reloadSettings(page);
    await waitUntil(async () => (await galleryInlineTiles().count()) === 6, 8000);
    const opened = await openGalleryDialog();
    if (!opened) {
      return { ok: false, detail: 'missing See more dialog (selected read failure case)' };
    }
    const loaded = await loadGalleryPagesUntil(24);
    state.galleryByIdFailIds.add(id13);
    const tile13 = galleryDialog().locator(`[data-gallery-photo-id="${id13}"]`);
    const tileFound = (await tile13.count()) === 1;
    if (tileFound) {
      await tile13.scrollIntoViewIfNeeded().catch(() => undefined);
      await tile13.click();
    }
    const failedResponse = await waitUntil(
      () =>
        state.galleryByIdResponses.some(
          (response) => response.id === id13 && response.status === 500
        ),
      6000
    );
    await closeGalleryDialog();
    const failureShown = await waitUntil(
      async () => (await page.getByText('Couldn’t check selected photos.').count()) > 0,
      5000
    );
    const retryButton = page.getByRole('button', { name: 'Retry selected photos', exact: true });
    const retryShown = (await retryButton.count()) === 1;
    const draftKept = (await row13.count()) === 1;
    const imageKept = draftKept
      ? await row13
          .locator('img')
          .first()
          .evaluate((img) => img.complete && img.naturalWidth > 0)
          .catch(() => false)
      : false;
    const saveUnblocked = await sectionButton(page, 'homepage-reel', 'Save').isEnabled();
    const blockerAlert = await page
      .getByText('A newly added pick is no longer public. Remove it before saving.', {
        exact: true,
      })
      .count();
    state.galleryByIdFailIds.delete(id13);
    if (retryShown) await retryButton.click();
    const retrySucceeded = await waitUntil(
      () =>
        state.galleryByIdResponses.some(
          (response) => response.id === id13 && response.status === 200
        ),
      6000
    );
    const failureCleared = await waitUntil(
      async () => (await page.getByText('Couldn’t check selected photos.').count()) === 0,
      5000
    );
    const ok =
      opened &&
      loaded &&
      tileFound &&
      failedResponse &&
      failureShown &&
      retryShown &&
      draftKept &&
      imageKept &&
      saveUnblocked &&
      blockerAlert === 0 &&
      retrySucceeded &&
      failureCleared;
    return {
      ok,
      detail: `opened=${opened} loaded=${loaded} tile=${tileFound} failed=${failedResponse} shown=${failureShown} retry=${retryShown} draft=${draftKept} image=${imageKept} save=${saveUnblocked} blocker=${blockerAlert} retried=${retrySucceeded} cleared=${failureCleared}`,
    };
  });

  // Case (#394 final review I3): a confirmed inactive or 404 new pick stays
  // blocked and ineligible across a subsequent failed by-ID refresh instead
  // of regressing to the original public picker DTO.
  await runGalleryCase('gallery-confirmed-ineligible-survives-failed-refresh', async () => {
    const id13 = makeGalleryPhoto(13).id;
    const row13 = page.locator(`[data-reel-row="gallery:${id13}"]`);
    const blockerAlertCount = () =>
      page
        .getByText('A newly added pick is no longer public. Remove it before saving.', {
          exact: true,
        })
        .count();
    const rowText = async () =>
      ((await row13.textContent({ timeout: 800 }).catch(() => '')) ?? '').replace(/\s+/g, ' ');
    const imageLoaded = () =>
      row13
        .locator('img')
        .first()
        .evaluate((img) => img.complete && img.naturalWidth > 0)
        .catch(() => false);
    const outcomes = [];
    for (const kind of ['inactive', 'missing']) {
      reset394Fixture();
      state.galleryPhotos = makeGallerySet(25);
      await reloadSettings(page);
      await waitUntil(async () => (await galleryInlineTiles().count()) === 6, 8000);
      const opened = await openGalleryDialog();
      const loaded = await loadGalleryPagesUntil(24);
      const gate = mediaPutGate();
      state.galleryByIdGate = gate;
      const tile = galleryDialog().locator(`[data-gallery-photo-id="${id13}"]`);
      const tileFound = (await tile.count()) === 1;
      if (tileFound) {
        await tile.scrollIntoViewIfNeeded().catch(() => undefined);
        await tile.click();
      }
      const byIdStarted = await waitUntil(
        () => state.galleryByIdRequests.some((request) => request.id === id13),
        5000
      );
      const closed = await closeGalleryDialog();
      if (kind === 'inactive') {
        state.galleryPhotos = state.galleryPhotos.map((photo) =>
          photo.id === id13 ? { ...photo, isActive: false } : photo
        );
      } else {
        state.galleryPhotos = state.galleryPhotos.filter((photo) => photo.id !== id13);
      }
      state.galleryByIdGate.release();
      state.galleryByIdGate = null;
      const expectedStatus = kind === 'inactive' ? 200 : 404;
      const confirmedResponse = await waitUntil(
        () =>
          state.galleryByIdResponses.some(
            (response) => response.id === id13 && response.status === expectedStatus
          ),
        6000
      );
      const confirmedBlocked = await waitUntil(
        async () => !(await sectionButton(page, 'homepage-reel', 'Save').isEnabled()),
        5000
      );
      const confirmedAlert = await waitUntil(async () => (await blockerAlertCount()) > 0, 5000);
      const confirmedNotPublic = await waitUntil(
        async () => (await rowText()).includes('Not public'),
        5000
      );
      const failuresBefore = state.galleryByIdResponses.filter(
        (response) => response.id === id13 && response.status === 500
      ).length;
      state.galleryByIdFailIds.add(id13);
      await page.evaluate(() => {
        window.dispatchEvent(new Event('visibilitychange'));
      });
      const failedRefresh = await waitUntil(
        () =>
          state.galleryByIdResponses.filter(
            (response) => response.id === id13 && response.status === 500
          ).length > failuresBefore,
        8000
      );
      await page.waitForTimeout(500);
      const failedAlert = await blockerAlertCount();
      const failedBlocked = !(await sectionButton(page, 'homepage-reel', 'Save').isEnabled());
      const failedNotPublic = (await rowText()).includes('Not public');
      const failedImage = await imageLoaded();
      const retryShown =
        (await page.getByRole('button', { name: 'Retry selected photos', exact: true }).count()) >
        0;
      const leadCleared = (await row13.getByText('Lead', { exact: true }).count()) === 0;
      outcomes.push({
        kind,
        ok:
          opened &&
          loaded &&
          tileFound &&
          byIdStarted &&
          closed &&
          confirmedResponse &&
          confirmedBlocked &&
          confirmedAlert &&
          confirmedNotPublic &&
          failedRefresh &&
          failedAlert > 0 &&
          failedBlocked &&
          failedNotPublic &&
          failedImage &&
          retryShown &&
          leadCleared,
        detail: `${kind}: opened=${opened}/${loaded} tile=${tileFound}/${byIdStarted} close=${closed} confirmed=${confirmedResponse}/${confirmedBlocked}/${confirmedAlert}/${confirmedNotPublic} failedRefresh=${failedRefresh} after=${failedAlert}/${failedBlocked}/${failedNotPublic}/${failedImage}/${retryShown}/${leadCleared}`,
      });
      state.galleryByIdFailIds.delete(id13);
    }
    return {
      ok: outcomes.every((outcome) => outcome.ok),
      detail: outcomes.map((outcome) => outcome.detail).join(' | '),
    };
  });

  // Case (#394 final review I3): a newer saved hidden/missing Gallery frame
  // keeps its slot, crop and hidden display over stale cached public by-ID
  // data after Discard, in BOTH failure orderings (refresh fails before or
  // after Discard); only a fresh public confirmation returns it to normal.
  await runGalleryCase('gallery-discard-clears-retained-metadata', async () => {
    const id13 = makeGalleryPhoto(13).id;
    const id14 = makeGalleryPhoto(14).id;
    const savedFraming = { x: 0.25, y: 0.5, zoom: 1.6 };
    const outcomes = [];
    for (const ordering of ['fail-before', 'fail-after']) {
      for (const kind of ['hidden', 'missing']) {
        const row13 = page.locator(`[data-reel-row="gallery:${id13}"]`);
        const row14 = page.locator(`[data-reel-row="gallery:${id14}"]`);
        reset394Fixture();
        state.galleryPhotos = makeGallerySet(25);
        await reloadSettings(page);
        await waitUntil(async () => (await galleryInlineTiles().count()) === 6, 8000);
        const reelPutsBefore = state.reelPuts;
        const sitePutsBefore = state.siteSettingsPuts.length;
        const galleryWritesBefore = state.galleryWrites;
        const savesBefore = state.saves.length;
        const opened = await openGalleryDialog();
        const loaded = await loadGalleryPagesUntil(24);
        const tile = galleryDialog().locator(`[data-gallery-photo-id="${id13}"]`);
        const tileFound = (await tile.count()) === 1;
        if (tileFound) {
          await tile.scrollIntoViewIfNeeded().catch(() => undefined);
          await tile.click();
        }
        const initialByIdConfirmed = await waitUntil(
          () =>
            state.galleryByIdResponses.some(
              (response) => response.id === id13 && response.status === 200
            ),
          6000
        );
        const closedPick = await closeGalleryDialog();
        const rowShown = await waitUntil(async () => (await row13.count()) === 1, 5000);
        const initialImage = await waitUntil(
          () =>
            row13
              .locator('img')
              .first()
              .evaluate((img) => img.complete && img.naturalWidth > 0)
              .catch(() => false),
          5000
        );
        // Keep the draft dirty vs the newer saved snapshot so it is deferred
        // until confirmed Discard instead of auto-reseeding.
        await page.locator('label[for="homeReelRotation-input"]').click();
        const dirtyBeforeSaved = await waitUntil(
          async () => (await sectionStatus(page, 'homepage-reel')) === 'Unsaved changes',
          3000
        );
        // Newer saved read: photo 13 is a saved hidden Gallery frame with a
        // crop, followed by a public saved frame that proves the saved slot.
        const photo13 = makeGalleryPhoto(13);
        const photo14 = makeGalleryPhoto(14);
        state.staffReel = {
          rotationEnabled: false,
          frames: [
            {
              id: id13,
              photoUrl: photo13.photoUrl,
              title: photo13.title,
              galleryPhotoId: id13,
              isPublic: false,
              source: 'gallery',
              framing: { ...savedFraming },
            },
            {
              id: id14,
              photoUrl: photo14.photoUrl,
              title: photo14.title,
              galleryPhotoId: id14,
              isPublic: true,
              source: 'gallery',
            },
          ],
        };
        state.galleryPhotos =
          kind === 'hidden'
            ? state.galleryPhotos.map((photo) =>
                photo.id === id13 ? { ...photo, isActive: false } : photo
              )
            : state.galleryPhotos.filter((photo) => photo.id !== id13);
        const reelReadsBefore = state.reelReads;
        const failuresBefore = state.galleryByIdResponses.filter(
          (response) => response.id === id13 && response.status === 500
        ).length;
        let heldRequestStarted = true;
        let heldNotPublic = null;
        if (ordering === 'fail-before') {
          state.galleryByIdFailIds.add(id13);
          await page.evaluate(() => {
            window.dispatchEvent(new Event('visibilitychange'));
          });
        } else {
          const gate = mediaPutGate();
          state.galleryByIdGate = gate;
          const requestsBefore = state.galleryByIdRequests.filter(
            (request) => request.id === id13
          ).length;
          await page.evaluate(() => {
            window.dispatchEvent(new Event('visibilitychange'));
          });
          heldRequestStarted = await waitUntil(
            () =>
              state.galleryByIdRequests.filter((request) => request.id === id13).length >
              requestsBefore,
            5000
          );
          state.galleryByIdFailIds.add(id13);
        }
        const newerReadArrived = await waitUntil(() => state.reelReads > reelReadsBefore, 8000);
        const heldDirtyBeforeDiscard =
          (await sectionStatus(page, 'homepage-reel')) === 'Unsaved changes';
        let discarded;
        let failedRefreshSeen;
        if (ordering === 'fail-before') {
          failedRefreshSeen = await waitUntil(
            () =>
              state.galleryByIdResponses.filter(
                (response) => response.id === id13 && response.status === 500
              ).length > failuresBefore,
            8000
          );
          await page.waitForTimeout(300);
          discarded = await discardWithConfirm(page, 'homepage-reel');
        } else {
          await page.waitForTimeout(150);
          discarded = await discardWithConfirm(page, 'homepage-reel');
          await page.waitForTimeout(150);
          const heldText = (
            (await row13.textContent({ timeout: 800 }).catch(() => '')) ?? ''
          ).replace(/\s+/g, ' ');
          heldNotPublic = heldText.includes('Not public');
          state.galleryByIdGate.release();
          state.galleryByIdGate = null;
          failedRefreshSeen = await waitUntil(
            () =>
              state.galleryByIdResponses.filter(
                (response) => response.id === id13 && response.status === 500
              ).length > failuresBefore,
            8000
          );
        }
        await page.waitForTimeout(500);
        const restoredOrder = await rowOrder(page);
        const rowTextAfter = (
          (await row13.textContent({ timeout: 800 }).catch(() => '')) ?? ''
        ).replace(/\s+/g, ' ');
        const hiddenLabel = (
          (await row13
            .locator('span')
            .first()
            .textContent({ timeout: 800 })
            .catch(() => '')) ?? ''
        )
          .replace(/\s+/g, ' ')
          .trim();
        const notPublicShown = rowTextAfter.includes('Not public');
        const titleShown = rowTextAfter.includes('Gallery photo 13');
        const customFramingShown = rowTextAfter.includes('Custom framing');
        const blockerText = 'A newly added pick is no longer public. Remove it before saving.';
        const blockerAlert = await page.getByText(blockerText, { exact: true }).count();
        const savedClean = (await sectionStatus(page, 'homepage-reel')) === 'Saved';
        const cleanSaveDisabled = !(await sectionButton(page, 'homepage-reel', 'Save').isEnabled());
        const retryShown = await waitUntil(
          async () =>
            (await page
              .getByRole('button', { name: 'Retry selected photos', exact: true })
              .count()) > 0,
          5000
        );
        const retryAlert = await page
          .getByText('Couldn’t check selected photos.', { exact: true })
          .count();
        await page.locator('label[for="homeReelRotation-input"]').click();
        await page.waitForTimeout(200);
        const dirtySaveEnabled = await sectionButton(page, 'homepage-reel', 'Save').isEnabled();
        const dirtyBlockerAlert = await page.getByText(blockerText, { exact: true }).count();
        const imageAfter = await row13
          .locator('img')
          .first()
          .evaluate((img) => img.complete && img.naturalWidth > 0)
          .catch(() => false);
        await openFraming(page, 'Gallery photo 13');
        const canonicalAfter = await readCanonical(page);
        const framingRetained =
          Math.abs(canonicalAfter.x - savedFraming.x) < 0.001 &&
          Math.abs(canonicalAfter.y - savedFraming.y) < 0.001 &&
          Math.abs(canonicalAfter.zoom - savedFraming.zoom) < 0.001;
        await page.getByRole('button', { name: 'Cancel' }).click();
        await page
          .getByTestId('reel-framing-dialog')
          .waitFor({ state: 'detached', timeout: 10_000 });
        const responses200Before = state.galleryByIdResponses.filter(
          (response) => response.id === id13 && response.status === 200
        ).length;
        state.galleryByIdFailIds.delete(id13);
        state.galleryPhotos =
          kind === 'hidden'
            ? state.galleryPhotos.map((photo) =>
                photo.id === id13 ? { ...photo, isActive: true } : photo
              )
            : [...state.galleryPhotos.filter((photo) => photo.id !== id13), makeGalleryPhoto(13)];
        const retryButton = page.getByRole('button', {
          name: 'Retry selected photos',
          exact: true,
        });
        const retryClicked = (await retryButton.count()) === 1;
        if (retryClicked) await retryButton.first().click();
        const refreshedPublic = await waitUntil(
          () =>
            state.galleryByIdResponses.filter(
              (response) => response.id === id13 && response.status === 200
            ).length > responses200Before,
          6000
        );
        const retryCleared = await waitUntil(
          async () =>
            (await page
              .getByRole('button', { name: 'Retry selected photos', exact: true })
              .count()) === 0,
          5000
        );
        const returnedNormal = await waitUntil(async () => {
          const text = ((await row13.textContent({ timeout: 800 }).catch(() => '')) ?? '').replace(
            /\s+/g,
            ' '
          );
          return (
            !text.includes('Not public') &&
            text.includes('Gallery photo 13') &&
            (await row13.getByText('Lead', { exact: true }).count()) > 0
          );
        }, 5000);
        const imageRepublished = await row13
          .locator('img')
          .first()
          .evaluate((img) => img.complete && img.naturalWidth > 0)
          .catch(() => false);
        const noWrites =
          state.reelPuts === reelPutsBefore &&
          state.siteSettingsPuts.length === sitePutsBefore &&
          state.galleryWrites === galleryWritesBefore &&
          state.saves.length === savesBefore;
        const heldOrderingOk = ordering === 'fail-before' ? true : heldNotPublic === true;
        const ok =
          opened &&
          loaded &&
          tileFound &&
          initialByIdConfirmed &&
          closedPick &&
          rowShown &&
          initialImage &&
          dirtyBeforeSaved &&
          newerReadArrived &&
          heldRequestStarted &&
          heldDirtyBeforeDiscard &&
          failedRefreshSeen &&
          discarded &&
          heldOrderingOk &&
          deepEq(restoredOrder, [`gallery:${id13}`, `gallery:${id14}`]) &&
          hiddenLabel === '1 of 2' &&
          notPublicShown &&
          titleShown &&
          customFramingShown &&
          blockerAlert === 0 &&
          savedClean &&
          cleanSaveDisabled &&
          retryShown &&
          retryAlert > 0 &&
          dirtySaveEnabled &&
          dirtyBlockerAlert === 0 &&
          imageAfter &&
          framingRetained &&
          retryClicked &&
          refreshedPublic &&
          retryCleared &&
          returnedNormal &&
          imageRepublished &&
          noWrites;
        outcomes.push({
          ok,
          detail: `${ordering}/${kind}: opened=${opened}/${loaded}/${tileFound} initial=${initialByIdConfirmed}/${closedPick}/${rowShown}/${initialImage} dirty=${dirtyBeforeSaved}/${heldDirtyBeforeDiscard} reads=${newerReadArrived}/${failedRefreshSeen} held=${heldRequestStarted}/${heldNotPublic} discard=${discarded} order=${JSON.stringify(restoredOrder)} slot=${hiddenLabel} hidden=${notPublicShown}/${titleShown}/${customFramingShown} blocker=${blockerAlert} saved=${savedClean}/${cleanSaveDisabled} retry=${retryShown}/${retryAlert}/${retryClicked} dirtySave=${dirtySaveEnabled}/${dirtyBlockerAlert} image=${imageAfter}/${imageRepublished} framing=${framingRetained}(${JSON.stringify(canonicalAfter)}) republished=${refreshedPublic}/${retryCleared}/${returnedNormal} noWrites=${noWrites}`,
        });
        state.galleryByIdFailIds.delete(id13);
        state.galleryByIdGate?.release?.();
        state.galleryByIdGate = null;
        if ((await row14.count()) !== 1) {
          outcomes[outcomes.length - 1].ok = false;
          outcomes[outcomes.length - 1].detail += ' secondSavedFrameMissing';
        }
      }
    }
    return {
      ok: outcomes.every((outcome) => outcome.ok),
      detail: outcomes.map((outcome) => outcome.detail).join(' | '),
    };
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  check(
    'gallery-no-mutations-before-save',
    state.galleryWrites === 0 &&
      state.reelPuts === reelPutsBeforeTask3 &&
      state.siteSettingsPuts.length === sitePutsBeforeTask3 &&
      state.unexpectedWrites.length === 0,
    `galleryWrites=${state.galleryWrites} reelPuts=${state.reelPuts - reelPutsBeforeTask3} sitePuts=${state.siteSettingsPuts.length - sitePutsBeforeTask3} unexpectedWrites=[${state.unexpectedWrites.join('; ')}]`
  );

  // Case (follow-up I3 repair): a rotation-only Save must not discard valid
  // cached Gallery display metadata; category labels and versioned thumbnails
  // stay until a fresh by-ID read replaces them.
  await runGalleryCase('gallery-post-save-keeps-display-metadata', async () => {
    const photo = makeGalleryPhoto(1);
    const id = photo.id;
    const row = page.locator(`[data-reel-row="gallery:${id}"]`);
    reset394Fixture();
    state.galleryPhotos = makeGallerySet(25);
    state.staffReel = {
      rotationEnabled: false,
      frames: [
        {
          id,
          photoUrl: photo.photoUrl,
          title: photo.title,
          galleryPhotoId: id,
          isPublic: true,
          source: 'gallery',
        },
      ],
    };
    await reloadSettings(page);
    const rowShown = await waitUntil(async () => (await row.count()) === 1, 8000);
    const initialById = await waitUntil(
      () =>
        state.galleryByIdResponses.some(
          (response) => response.id === id && response.status === 200
        ),
      6000
    );
    await waitUntil(
      () =>
        row
          .locator('img')
          .first()
          .evaluate((img) => img.complete && img.naturalWidth > 0)
          .catch(() => false),
      5000
    );
    const versionedThumb = `/api/admin/gallery-photos/${id}/thumb?v=${Date.parse(photo.updatedAt)}`;
    const rowText = async () =>
      ((await row.textContent({ timeout: 800 }).catch(() => '')) ?? '').replace(/\s+/g, ' ');
    const srcBefore = await row
      .locator('img')
      .first()
      .getAttribute('src')
      .catch(() => null);
    const textBefore = await rowText();
    const categoryBefore = textBefore.includes('Portraits') && !textBefore.includes('· Gallery');
    const genericBefore = !textBefore.includes('· Gallery');
    const titleBefore = textBefore.includes('Gallery photo 1');
    const byIdBeforeSave = state.galleryByIdResponses.filter(
      (response) => response.id === id && response.status === 200
    ).length;
    const savesBefore = state.saves.length;
    await page.locator('label[for="homeReelRotation-input"]').click();
    const dirtyBeforeSave = await waitUntil(
      async () => (await sectionStatus(page, 'homepage-reel')) === 'Unsaved changes',
      3000
    );
    const saveEnabled = await sectionButton(page, 'homepage-reel', 'Save').isEnabled();
    const saveClicked = await clickReelSave(page);
    const saved = await waitForSavedCount(savesBefore + 1);
    const savedClean = await waitUntil(
      async () => (await sectionStatus(page, 'homepage-reel')) === 'Saved',
      5000
    );
    await page.waitForTimeout(300);
    const srcAfter = await row
      .locator('img')
      .first()
      .getAttribute('src')
      .catch(() => null);
    const textAfter = await rowText();
    const categoryAfter = textAfter.includes('Portraits') && !textAfter.includes('· Gallery');
    const genericAfter = !textAfter.includes('· Gallery');
    const titleAfter = textAfter.includes('Gallery photo 1');
    const imageLoadedAfter = await row
      .locator('img')
      .first()
      .evaluate((img) => img.complete && img.naturalWidth > 0)
      .catch(() => false);
    const byIdAfterSave = state.galleryByIdResponses.filter(
      (response) => response.id === id && response.status === 200
    ).length;
    const noRefetchBetween = byIdAfterSave === byIdBeforeSave;
    const lastSaveBody = state.saves[state.saves.length - 1]?.body;
    const rotationOnlySaved =
      lastSaveBody?.rotationEnabled === true &&
      Array.isArray(lastSaveBody?.frames) &&
      lastSaveBody.frames.length === 1;
    const ok =
      rowShown &&
      initialById &&
      srcBefore?.includes(versionedThumb) === true &&
      categoryBefore &&
      genericBefore &&
      titleBefore &&
      dirtyBeforeSave &&
      saveEnabled &&
      saveClicked &&
      saved &&
      savedClean &&
      srcAfter === srcBefore &&
      srcAfter?.includes(versionedThumb) === true &&
      categoryAfter &&
      genericAfter &&
      titleAfter &&
      imageLoadedAfter &&
      noRefetchBetween &&
      rotationOnlySaved;
    return {
      ok,
      detail: `row=${rowShown} byId=${initialById} before=${srcBefore}/${categoryBefore}/${genericBefore}/${titleBefore} save=${dirtyBeforeSave}/${saveEnabled}/${saveClicked}/${saved}/${savedClean} after=${srcAfter}/${categoryAfter}/${genericAfter}/${titleAfter}/${imageLoadedAfter} noRefetch=${noRefetchBetween} bodyRot=${lastSaveBody?.rotationEnabled} frames=${lastSaveBody?.frames?.length}`,
    };
  });

  // Case (follow-up I3 replacement): a cached stale display DTO must not
  // override a newer saved full-image URL for lead, framing, or row; a fresh
  // confirmation C with another URL still wins.
  await runGalleryCase('gallery-post-save-replacement-uses-saved-url', async () => {
    const photoA = makeGalleryPhoto(1);
    const id = photoA.id;
    const photoB = {
      ...photoA,
      title: 'Replacement portrait 1',
      photoUrl: `${fixtureOrigin}/images/gallery-1-replaced.jpg`,
      updatedAt: '2026-02-01T00:00:00.000Z',
    };
    const photoC = {
      ...photoA,
      title: 'Fresh portrait 1',
      photoUrl: `${fixtureOrigin}/images/gallery-1-fresh.jpg`,
      updatedAt: '2026-03-01T00:00:00.000Z',
    };
    const row = page.locator(`[data-reel-row="gallery:${id}"]`);
    const rowText = async () =>
      ((await row.textContent({ timeout: 800 }).catch(() => '')) ?? '').replace(/\s+/g, ' ');
    const leadSrc = () =>
      page
        .locator('[data-reel-lead] img')
        .first()
        .getAttribute('src')
        .catch(() => null);
    const rowSrc = () =>
      row
        .locator('img')
        .first()
        .getAttribute('src')
        .catch(() => null);
    const openRowFraming = async () => {
      const trigger = row.locator('button[aria-label^="Adjust framing for "]');
      if ((await trigger.count()) !== 1) return null;
      await trigger.first().click();
      await page.getByTestId('reel-framing-dialog').waitFor({ timeout: 10_000 });
      await page.locator('#reel-framing-cropper').waitFor({ timeout: 10_000 });
      await page
        .locator('[data-testid="reel-framing-box"] img')
        .first()
        .waitFor({ state: 'attached', timeout: 10_000 });
      const src = await page
        .locator('[data-testid="reel-framing-box"] img')
        .first()
        .getAttribute('src')
        .catch(() => null);
      await page.getByRole('button', { name: 'Cancel' }).click();
      await page.getByTestId('reel-framing-dialog').waitFor({ state: 'detached', timeout: 10_000 });
      return src;
    };
    reset394Fixture();
    state.galleryPhotos = makeGallerySet(25);
    state.staffReel = {
      rotationEnabled: false,
      frames: [
        {
          id,
          photoUrl: photoA.photoUrl,
          title: photoA.title,
          galleryPhotoId: id,
          isPublic: true,
          source: 'gallery',
        },
      ],
    };
    await reloadSettings(page);
    const rowShown = await waitUntil(async () => (await row.count()) === 1, 8000);
    const cachedA = await waitUntil(
      () =>
        state.galleryByIdResponses.some(
          (response) => response.id === id && response.status === 200
        ),
      6000
    );
    const thumbA = `/api/admin/gallery-photos/${id}/thumb?v=${Date.parse(photoA.updatedAt)}`;
    await waitUntil(
      async () =>
        (await leadSrc()) === photoA.photoUrl && (await rowSrc())?.includes(thumbA) === true,
      5000
    );
    const leadBeforeSave = await leadSrc();
    const rowBeforeSave = await rowSrc();
    const byIdBeforeSave = state.galleryByIdResponses.filter(
      (response) => response.id === id && response.status === 200
    ).length;
    const savesBefore = state.saves.length;
    // Replace the Gallery photo under the same ID with B; the by-ID cache
    // still holds A. Save rotation-only so the saved frame adopts B without
    // any by-ID refresh.
    state.galleryPhotos = state.galleryPhotos.map((photo) =>
      photo.id === id ? { ...photoB } : photo
    );
    await page.locator('label[for="homeReelRotation-input"]').click();
    const dirtyBeforeSave = await waitUntil(
      async () => (await sectionStatus(page, 'homepage-reel')) === 'Unsaved changes',
      3000
    );
    const saveClicked = await clickReelSave(page);
    const saved = await waitForSavedCount(savesBefore + 1);
    const savedClean = await waitUntil(
      async () => (await sectionStatus(page, 'homepage-reel')) === 'Saved',
      5000
    );
    await page.waitForTimeout(300);
    const byIdAfterSave = state.galleryByIdResponses.filter(
      (response) => response.id === id && response.status === 200
    ).length;
    const noRefetchAfterSave = byIdAfterSave === byIdBeforeSave;
    const leadAfterSave = await leadSrc();
    const rowAfterSave = await rowSrc();
    const titleAfterSave = (await rowText()).includes(photoB.title);
    const framingAfterSave = await openRowFraming();
    const usesAThumb = (src) => typeof src === 'string' && src.includes(thumbA);
    const replacementSaved =
      leadAfterSave === photoB.photoUrl &&
      framingAfterSave === photoB.photoUrl &&
      rowAfterSave === photoB.photoUrl &&
      !usesAThumb(rowAfterSave) &&
      titleAfterSave;
    // A fresh confirmation C arriving after the saved baseline wins even
    // though its URL also differs from B.
    state.galleryPhotos = state.galleryPhotos.map((photo) =>
      photo.id === id ? { ...photoC } : photo
    );
    state.galleryByIdDelayMs = 300;
    const responses200BeforeC = state.galleryByIdResponses.filter(
      (response) => response.id === id && response.status === 200
    ).length;
    await page.evaluate(() => {
      window.dispatchEvent(new Event('visibilitychange'));
    });
    const freshCConfirmed = await waitUntil(
      () =>
        state.galleryByIdResponses.filter(
          (response) => response.id === id && response.status === 200
        ).length > responses200BeforeC,
      6000
    );
    await page.waitForTimeout(400);
    const thumbC = `/api/admin/gallery-photos/${id}/thumb?v=${Date.parse(photoC.updatedAt)}`;
    const leadAfterC = await leadSrc();
    const rowAfterC = await rowSrc();
    const titleAfterC = (await rowText()).includes(photoC.title);
    const framingAfterC = await openRowFraming();
    const freshCWins =
      leadAfterC === photoC.photoUrl &&
      framingAfterC === photoC.photoUrl &&
      rowAfterC?.includes(thumbC) === true &&
      titleAfterC;
    state.galleryByIdDelayMs = 0;
    const lastSaveBody = state.saves[state.saves.length - 1]?.body;
    const rotationOnlySaved =
      lastSaveBody?.rotationEnabled === true && lastSaveBody?.frames?.length === 1;
    const ok =
      rowShown &&
      cachedA &&
      leadBeforeSave === photoA.photoUrl &&
      rowBeforeSave?.includes(thumbA) === true &&
      dirtyBeforeSave &&
      saveClicked &&
      saved &&
      savedClean &&
      noRefetchAfterSave &&
      replacementSaved &&
      freshCConfirmed &&
      freshCWins &&
      rotationOnlySaved;
    return {
      ok,
      detail: `row=${rowShown} cacheA=${cachedA} before=${leadBeforeSave}/${rowBeforeSave} save=${dirtyBeforeSave}/${saveClicked}/${saved}/${savedClean} noRefetch=${noRefetchAfterSave} afterB=${leadAfterSave}/${rowAfterSave}/${framingAfterSave}/${titleAfterSave} freshC=${freshCConfirmed}/${leadAfterC}/${rowAfterC}/${framingAfterC}/${titleAfterC}`,
    };
  });

  // Case (follow-up I3 repair): cached inactive/404 evidence for an unsaved
  // re-pick survives an unrelated newer saved baseline and a failed by-ID
  // verification, keeping the blocker through failure and recovering on a
  // fresh public retry.
  await runGalleryCase('gallery-unsaved-repick-stale-evidence-blocks', async () => {
    const photo = makeGalleryPhoto(1);
    const id = photo.id;
    const outcomes = [];
    for (const kind of ['inactive', 'missing']) {
      reset394Fixture();
      state.galleryPhotos = makeGallerySet(25);
      await reloadSettings(page);
      await waitUntil(async () => (await galleryInlineTiles().count()) === 6, 8000);
      const row = page.locator(`[data-reel-row="gallery:${id}"]`);
      const blockerText = 'A newly added pick is no longer public. Remove it before saving.';
      const requestCount = () =>
        state.galleryByIdRequests.filter((request) => request.id === id).length;
      const responseCount = (status) =>
        state.galleryByIdResponses.filter(
          (response) => response.id === id && response.status === status
        ).length;
      const initialGate = mediaPutGate();
      state.galleryByIdGate = initialGate;
      const tile = galleryInlineTile(id);
      const tileFound = (await tile.count()) === 1;
      const beforePickRequests = requestCount();
      if (tileFound) await tile.first().click();
      const initialByIdStarted = await waitUntil(() => requestCount() > beforePickRequests, 5000);
      state.galleryPhotos =
        kind === 'inactive'
          ? state.galleryPhotos.map((candidate) =>
              candidate.id === id ? { ...candidate, isActive: false } : candidate
            )
          : state.galleryPhotos.filter((candidate) => candidate.id !== id);
      state.galleryByIdGate.release();
      state.galleryByIdGate = null;
      const expectedInitialStatus = kind === 'inactive' ? 200 : 404;
      const initialConfirmed = await waitUntil(
        () => responseCount(expectedInitialStatus) > 0,
        6000
      );
      const initialBlocked = await waitUntil(
        async () => !(await sectionButton(page, 'homepage-reel', 'Save').isEnabled()),
        5000
      );
      const initialAlert = await waitUntil(
        async () => (await page.getByText(blockerText, { exact: true }).count()) > 0,
        5000
      );
      const rowShown = await waitUntil(async () => (await row.count()) === 1, 5000);
      const removeButton = row.locator('button[aria-label^="Remove "]');
      const removeClicked = (await removeButton.count()) === 1;
      if (removeClicked) await removeButton.first().click();
      const removed = await waitUntil(async () => (await row.count()) === 0, 5000);
      // Unrelated newer saved baseline: rotation-only Save with no Gallery rows.
      await page.locator('label[for="homeReelRotation-input"]').click();
      const dirtyForSave = await waitUntil(
        async () => (await sectionStatus(page, 'homepage-reel')) === 'Unsaved changes',
        3000
      );
      const savesBefore = state.saves.length;
      const saveClicked = await clickReelSave(page);
      const saved = await waitForSavedCount(savesBefore + 1);
      const savedClean = await waitUntil(
        async () => (await sectionStatus(page, 'homepage-reel')) === 'Saved',
        5000
      );
      const staleTile = galleryInlineTile(id);
      const staleTilePresent =
        (await staleTile.count()) === 1 && (await staleTile.first().isEnabled());
      const requestsBeforeRepick = requestCount();
      const failuresBeforeRepick = responseCount(500);
      const repickGate = mediaPutGate();
      state.galleryByIdGate = repickGate;
      if (staleTilePresent) await staleTile.first().click();
      const repickStarted = await waitUntil(() => requestCount() > requestsBeforeRepick, 5000);
      // Let the remounted observer render its cached confirmation while the
      // fresh verification request is still held.
      await page.waitForTimeout(200);
      state.galleryByIdFailIds.add(id);
      state.galleryByIdGate.release();
      state.galleryByIdGate = null;
      const failureSeen = await waitUntil(() => responseCount(500) > failuresBeforeRepick, 6000);
      await page.waitForTimeout(400);
      const rowTextAfterFailure = (
        (await row.textContent({ timeout: 800 }).catch(() => '')) ?? ''
      ).replace(/\s+/g, ' ');
      const notPublicAfterFailure = rowTextAfterFailure.includes('Not public');
      const blockedAfterFailure = await page.getByText(blockerText, { exact: true }).count();
      const saveDisabledAfterFailure = !(await sectionButton(
        page,
        'homepage-reel',
        'Save'
      ).isEnabled());
      const retryButton = page.getByRole('button', {
        name: 'Retry selected photos',
        exact: true,
      });
      const retryShown = (await retryButton.count()) === 1;
      const publicResponsesBefore = responseCount(200);
      state.galleryByIdFailIds.delete(id);
      state.galleryPhotos =
        kind === 'inactive'
          ? state.galleryPhotos.map((candidate) =>
              candidate.id === id ? { ...candidate, isActive: true } : candidate
            )
          : [...state.galleryPhotos, makeGalleryPhoto(1)];
      if (retryShown) await retryButton.first().click();
      const recoveredPublic = await waitUntil(
        () => responseCount(200) > publicResponsesBefore,
        6000
      );
      const alertCleared = await waitUntil(
        async () => (await page.getByText(blockerText, { exact: true }).count()) === 0,
        5000
      );
      const saveEnabledAfterRecovery = await waitUntil(
        async () => sectionButton(page, 'homepage-reel', 'Save').isEnabled(),
        5000
      );
      const rowRecovered = await waitUntil(async () => {
        const text = ((await row.textContent({ timeout: 800 }).catch(() => '')) ?? '').replace(
          /\s+/g,
          ' '
        );
        return !text.includes('Not public') && text.includes('Gallery photo 1');
      }, 5000);
      const ok =
        tileFound &&
        initialByIdStarted &&
        initialConfirmed &&
        initialBlocked &&
        initialAlert &&
        rowShown &&
        removeClicked &&
        removed &&
        dirtyForSave &&
        saveClicked &&
        saved &&
        savedClean &&
        staleTilePresent &&
        repickStarted &&
        failureSeen &&
        notPublicAfterFailure &&
        blockedAfterFailure > 0 &&
        saveDisabledAfterFailure &&
        retryShown &&
        recoveredPublic &&
        alertCleared &&
        saveEnabledAfterRecovery &&
        rowRecovered;
      outcomes.push({
        ok,
        detail: `${kind}: tile=${tileFound}/${initialByIdStarted} initial=${initialConfirmed}/${initialBlocked}/${initialAlert}/${rowShown} remove=${removeClicked}/${removed} save=${dirtyForSave}/${saveClicked}/${saved}/${savedClean} staleTile=${staleTilePresent}/${repickStarted}/fail=${failureSeen} afterFailure=${notPublicAfterFailure}/${blockedAfterFailure}/${saveDisabledAfterFailure}/${retryShown} recovery=${recoveredPublic}/${alertCleared}/${saveEnabledAfterRecovery}/${rowRecovered}`,
      });
      state.galleryByIdGate?.release?.();
      state.galleryByIdGate = null;
      state.galleryByIdFailIds.delete(id);
    }
    return {
      ok: outcomes.every((outcome) => outcome.ok),
      detail: outcomes.map((outcome) => outcome.detail).join(' | '),
    };
  });

  // ================= #394 Task 4 upload preview flow =================
  // Same context, fixture, sign-in and request recorder. Previews are local
  // only; only Add presigns/uploads; only Save publishes.
  const galleryReelFrame = (photo) => ({
    id: photo.id,
    photoUrl: photo.photoUrl,
    title: photo.title,
    galleryPhotoId: photo.id,
    isPublic: true,
    source: 'gallery',
  });
  const waitUploadIdle = (page) =>
    waitUntil(
      async () =>
        (await reelUpload(page)
          .getByRole('button', { name: 'Choose file', exact: true })
          .count()) === 1,
      5000
    );
  // Register the filechooser waiter before dispatching the keyboard action
  // that calls the hidden input, so the chooser event can never fire before
  // Playwright has attached its listener.
  const keyboardFileChooser = async (page, key = 'Enter') => {
    const chooser = page.waitForEvent('filechooser', { timeout: 5000 });
    await page.waitForTimeout(100);
    await page.keyboard.press(key);
    return chooser;
  };
  const uploadText = async (page) => ((await reelUpload(page).innerText()) ?? '').trim();
  const dispatchReelDrop = async (page, files) =>
    page.evaluate((payload) => {
      const drop = document.querySelector('[data-testid="reel-upload-drop"]');
      if (!drop) return false;
      const dt = new DataTransfer();
      for (const item of payload) {
        const bytes = Uint8Array.from(atob(item.base64), (ch) => ch.charCodeAt(0));
        dt.items.add(new File([bytes], item.name, { type: item.mimeType }));
      }
      drop.dispatchEvent(
        new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt })
      );
      drop.dispatchEvent(
        new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })
      );
      return true;
    }, files);

  // Case: local preview before alt text; multi-file, wrong type and
  // oversize reject whole with plain feedback; zero presigns before Add;
  // the input resets so the same file can be chosen again.
  await runGalleryCase('upload-preview-validation-zero-presign', async () => {
    reset394Fixture();
    await reloadSettings(page);
    await waitUploadIdle(page);
    const intro = await uploadText(page);
    const iconDecorative = (await reelUpload(page).locator('svg[aria-hidden="true"]').count()) > 0;
    const chooseInfo = await reelUpload(page)
      .getByRole('button', { name: 'Choose file', exact: true })
      .evaluate((el) => ({ tag: el.tagName, type: el.getAttribute('type') }));
    const presignsBefore = state.presigns.length;
    const mediaPutsBefore = state.mediaPuts.length;
    const savesBefore = state.saves.length;
    const reelPutsBefore = state.reelPuts;
    const galleryWritesBefore = state.galleryWrites;

    await dispatchReelDrop(page, [
      { name: 'one.jpg', mimeType: 'image/jpeg', base64: JPEG.toString('base64') },
      { name: 'two.jpg', mimeType: 'image/jpeg', base64: JPEG.toString('base64') },
    ]);
    const multiFeedback = await waitUntil(
      async () => (await uploadText(page)).includes('Choose just one JPG at a time.'),
      4000
    );
    const multiNoPreview =
      (await reelUpload(page).locator('img[src^="blob:"]').count()) === 0 &&
      (await page.locator('#reelUploadAlt').count()) === 0;
    await reelUploadInput(page).setInputFiles({
      name: 'photo.png',
      mimeType: 'image/png',
      buffer: PNG,
    });
    const pngFeedback = await waitUntil(
      async () => (await uploadText(page)).includes('Choose a JPG file.'),
      4000
    );
    const pngNoPreview = (await reelUpload(page).locator('img[src^="blob:"]').count()) === 0;
    await reelUploadInput(page).setInputFiles({
      name: 'too-big.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.alloc(10 * 1024 * 1024 + 1),
    });
    const sizeFeedback = await waitUntil(
      async () =>
        (await uploadText(page)).includes('This file is too large. Choose a JPG up to 10 MiB.'),
      8000
    );
    const sizeNoPreview =
      (await reelUpload(page).locator('img[src^="blob:"]').count()) === 0 &&
      (await page.locator('#reelUploadAlt').count()) === 0;
    const invalidNoNetwork =
      state.presigns.length === presignsBefore &&
      state.mediaPuts.length === mediaPutsBefore &&
      state.saves.length === savesBefore &&
      state.galleryWrites === galleryWritesBefore;

    await chooseReelFile(page, {
      name: 'evening-portrait.jpg',
      mimeType: 'image/jpeg',
      buffer: JPEG,
    });
    const previewShown = await waitReelPreview(page);
    const previewText = await uploadText(page);
    const filenameShown = previewText.includes('evening-portrait.jpg');
    const altBefore = await page
      .locator('#reelUploadAlt')
      .inputValue()
      .catch(() => null);
    const addButton = reelUpload(page).getByRole('button', { name: 'Add to reel', exact: true });
    const addDisabledBlankAlt = await addButton.isDisabled();
    const saveDisabledPreview = !(await sectionButton(page, 'homepage-reel', 'Save').isEnabled());
    const discardEnabledPreview = await sectionButton(page, 'homepage-reel', 'Discard').isEnabled();
    const previewNoNetwork =
      state.presigns.length === presignsBefore &&
      state.mediaPuts.length === mediaPutsBefore &&
      state.saves.length === savesBefore &&
      state.reelPuts === reelPutsBefore;
    await cancelReelUpload(page);
    await waitUploadIdle(page);
    const cancelClearedPreview =
      (await reelUpload(page).locator('img[src^="blob:"]').count()) === 0 &&
      (await page.locator('#reelUploadAlt').count()) === 0;
    await chooseReelFile(page, {
      name: 'evening-portrait.jpg',
      mimeType: 'image/jpeg',
      buffer: JPEG,
    });
    const sameFileReselected = await waitReelPreview(page);
    const copyOk =
      intro.includes('One JPG') &&
      intro.includes('10 MiB') &&
      intro.includes('Drop one JPG here') &&
      previewText.includes('Alt text') &&
      previewText.includes('only Save publishes');
    const ok =
      copyOk &&
      iconDecorative &&
      chooseInfo.tag === 'BUTTON' &&
      chooseInfo.type === 'button' &&
      multiFeedback &&
      multiNoPreview &&
      pngFeedback &&
      pngNoPreview &&
      sizeFeedback &&
      sizeNoPreview &&
      invalidNoNetwork &&
      previewShown &&
      filenameShown &&
      altBefore === '' &&
      addDisabledBlankAlt &&
      saveDisabledPreview &&
      discardEnabledPreview &&
      previewNoNetwork &&
      cancelClearedPreview &&
      sameFileReselected &&
      state.presigns.length === presignsBefore &&
      state.mediaPuts.length === mediaPutsBefore &&
      state.saves.length === savesBefore;
    return {
      ok,
      detail: `copy=${copyOk} icon=${iconDecorative} choose=${chooseInfo.tag}/${chooseInfo.type} multi=${multiFeedback}/${multiNoPreview} png=${pngFeedback}/${pngNoPreview} size=${sizeFeedback}/${sizeNoPreview} invalidNoNet=${invalidNoNetwork} preview=${previewShown} filename=${filenameShown} altBefore="${altBefore}" addDisabled=${addDisabledBlankAlt} saveDisabled=${saveDisabledPreview} discardEnabled=${discardEnabledPreview} previewNoNet=${previewNoNetwork} cancelClean=${cancelClearedPreview} sameFile=${sameFileReselected} presigns=${state.presigns.length - presignsBefore} puts=${state.mediaPuts.length - mediaPutsBefore} saves=${state.saves.length - savesBefore}`,
    };
  });

  // Case (#394 final review I5): an empty zero-byte file and a non-empty
  // corrupt JPEG are rejected before Add with plain feedback, idle restored,
  // no leaked transform URL and zero presigns; a decodable PNG mislabeled
  // image/jpeg is rejected by JPEG signature before preview/Add; a valid
  // JPEG still works and Add starts exactly one presign with no publishing.
  await runGalleryCase('upload-empty-and-corrupt-jpeg-rejected', async () => {
    reset394Fixture();
    await reloadSettings(page);
    await waitUploadIdle(page);
    const presignsBefore = state.presigns.length;
    const mediaPutsBefore = state.mediaPuts.length;
    const savesBefore = state.saves.length;
    const reelPutsBefore = state.reelPuts;
    const galleryWritesBefore = state.galleryWrites;
    await reelUploadInput(page).setInputFiles({
      name: 'empty.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.alloc(0),
    });
    const emptyFeedback = await waitUntil(
      async () => (await uploadText(page)).includes('This file is empty. Choose a JPG photo.'),
      4000
    );
    const emptyNoPreview =
      (await reelUpload(page).locator('img[src^="blob:"]').count()) === 0 &&
      (await page.locator('#reelUploadAlt').count()) === 0 &&
      (await waitUploadIdle(page));
    const trackingBefore = await blobTracking(page);
    const [corruptChooser] = await Promise.all([
      page.waitForEvent('filechooser', { timeout: 5000 }),
      reelUpload(page).getByRole('button', { name: 'Choose file', exact: true }).click(),
    ]);
    await corruptChooser.setFiles({
      name: 'corrupt.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
    });
    const corruptFeedback = await waitUntil(
      async () =>
        (await uploadText(page)).includes(
          'This file couldn’t be decoded as a JPG. Choose a different photo.'
        ),
      6000
    );
    const corruptIdle = await waitUploadIdle(page);
    const corruptNoPreview =
      (await reelUpload(page).locator('img[src^="blob:"]').count()) === 0 &&
      (await page.locator('#reelUploadAlt').count()) === 0 &&
      (await reelUpload(page).getByRole('button', { name: 'Add to reel', exact: true }).count()) ===
        0 &&
      (await reelUpload(page).getByRole('button', { name: 'Choose file', exact: true }).count()) ===
        1;
    const corruptUrlRevoked = await waitUntil(async () => {
      const tracking = await blobTracking(page);
      return (
        tracking.created.length > trackingBefore.created.length &&
        blobOutstanding(tracking).length === 0
      );
    }, 4000);
    const focusAfterCorrupt = await waitUntil(
      () =>
        reelUpload(page)
          .getByRole('button', { name: 'Choose file', exact: true })
          .evaluate((el) => el === document.activeElement)
          .catch(() => false),
      3000
    );
    const corruptActive = await page.evaluate(() => {
      const active = document.activeElement;
      return active
        ? `${active.tagName}#${active.id}[${active.getAttribute('aria-label') ?? ''}]`
        : null;
    });
    const noNetwork =
      state.presigns.length === presignsBefore &&
      state.mediaPuts.length === mediaPutsBefore &&
      state.saves.length === savesBefore &&
      state.reelPuts === reelPutsBefore &&
      state.galleryWrites === galleryWritesBefore;
    // A real, browser-decodable PNG under an image/jpeg MIME must fail the
    // JPEG signature before any preview/Add/presign.
    const trackingBeforePng = await blobTracking(page);
    await chooseReelFile(page, {
      name: 'decodable-mislabeled.jpg',
      mimeType: 'image/jpeg',
      buffer: PNG,
    });
    const mislabeledFeedback = await waitUntil(
      async () =>
        (await uploadText(page)).includes('This file isn’t a valid JPG. Choose a JPG photo.'),
      4000
    );
    const mislabeledIdle = await waitUploadIdle(page);
    const mislabeledNoPreview =
      (await reelUpload(page).locator('img[src^="blob:"]').count()) === 0 &&
      (await page.locator('#reelUploadAlt').count()) === 0 &&
      (await reelUpload(page).getByRole('button', { name: 'Add to reel', exact: true }).count()) ===
        0;
    const trackingAfterPng = await blobTracking(page);
    const mislabeledNoBlob =
      trackingAfterPng.created.length === trackingBeforePng.created.length &&
      blobOutstanding(trackingAfterPng).length === 0;
    const noNetworkAfterPng =
      state.presigns.length === presignsBefore &&
      state.mediaPuts.length === mediaPutsBefore &&
      state.saves.length === savesBefore &&
      state.reelPuts === reelPutsBefore &&
      state.galleryWrites === galleryWritesBefore;
    await chooseReelFile(page, {
      name: 'valid-after-corrupt.jpg',
      mimeType: 'image/jpeg',
      buffer: JPEG,
    });
    const validPreview = await waitReelPreview(page);
    const add = reelUpload(page).getByRole('button', { name: 'Add to reel', exact: true });
    const validAddDisabledBlank = !(await add.isEnabled());
    await fillReelAlt(page, 'Valid after corrupt');
    const validAddEnabled = await waitUntil(() => add.isEnabled(), 4000);
    const noPresignAfterValid =
      state.presigns.length === presignsBefore &&
      state.mediaPuts.length === mediaPutsBefore &&
      state.reelPuts === reelPutsBefore &&
      state.galleryWrites === galleryWritesBefore;
    const addClicked = await clickReelAdd(page);
    const onePresignSeen = await waitUntil(
      () =>
        state.presigns.length === presignsBefore + 1 &&
        state.mediaPuts.length === mediaPutsBefore + 1 &&
        state.saves.length === savesBefore &&
        state.reelPuts === reelPutsBefore &&
        state.galleryWrites === galleryWritesBefore,
      8000
    );
    const boundIdle = await waitUploadIdle(page);
    const noPublishingWrites =
      state.presigns.length === presignsBefore + 1 &&
      state.mediaPuts.length === mediaPutsBefore + 1 &&
      state.saves.length === savesBefore &&
      state.reelPuts === reelPutsBefore &&
      state.galleryWrites === galleryWritesBefore;
    const ok =
      emptyFeedback &&
      emptyNoPreview &&
      corruptFeedback &&
      corruptIdle &&
      corruptNoPreview &&
      corruptUrlRevoked &&
      focusAfterCorrupt &&
      noNetwork &&
      mislabeledFeedback &&
      mislabeledIdle &&
      mislabeledNoPreview &&
      mislabeledNoBlob &&
      noNetworkAfterPng &&
      validPreview &&
      validAddDisabledBlank &&
      validAddEnabled &&
      noPresignAfterValid &&
      addClicked &&
      onePresignSeen &&
      boundIdle &&
      noPublishingWrites;
    return {
      ok,
      detail: `empty=${emptyFeedback}/${emptyNoPreview} corrupt=${corruptFeedback}/${corruptIdle}/${corruptNoPreview}/${corruptUrlRevoked}/${focusAfterCorrupt}(${corruptActive}) noNet=${noNetwork} mislabeled=${mislabeledFeedback}/${mislabeledIdle}/${mislabeledNoPreview}/${mislabeledNoBlob}/${noNetworkAfterPng} valid=${validPreview}/${validAddDisabledBlank}/${validAddEnabled}/${noPresignAfterValid} add=${addClicked} presign=${onePresignSeen}/${boundIdle}/${noPublishingWrites} totals=${state.presigns.length - presignsBefore}/${state.mediaPuts.length - mediaPutsBefore}/${state.saves.length - savesBefore}/${state.reelPuts - reelPutsBefore}/${state.galleryWrites - galleryWritesBefore}`,
    };
  });

  // Case: one reservation transfers 4/5 → 5/5, failure releases to 4/5
  // while blocking Save, retry reserves 5/5, and the bound frame replaces
  // the reservation at 5/5 idle. Preview/alt survive failure; retry
  // publishes nothing until Save.
  await runGalleryCase('upload-add-reservation-failure-retry', async () => {
    reset394Fixture();
    const photos = makeGallerySet(5);
    state.galleryPhotos = photos;
    state.staffReel = {
      rotationEnabled: false,
      frames: photos.slice(0, 4).map(galleryReelFrame),
    };
    await reloadSettings(page);
    await waitUntil(async () => (await rowOrder(page)).length === 4, 8000);
    const presignsBefore = state.presigns.length;
    const mediaPutsBefore = state.mediaPuts.length;
    const savesBefore = state.saves.length;
    const reelPutsBefore = state.reelPuts;
    const galleryWritesBefore = state.galleryWrites;
    await chooseReelFile(page, {
      name: 'evening-portrait.jpg',
      mimeType: 'image/jpeg',
      buffer: JPEG,
    });
    const previewShown = await waitReelPreview(page);
    await fillReelAlt(page, 'Evening portrait');
    const fourOfFivePreview = await waitForBodyText(page, '4 of 5 frames');
    const addEnabled = await reelUpload(page)
      .getByRole('button', { name: 'Add to reel', exact: true })
      .isEnabled();
    const saveBlockedPreview = !(await sectionButton(page, 'homepage-reel', 'Save').isEnabled());
    state.mediaPutStatus = 500;
    state.presignDelayMs = 700;
    const addClicked = await clickReelAdd(page);
    const transferringSeen = await waitUntil(async () => {
      const text = await uploadText(page);
      return (
        text.includes('Uploading') &&
        (await page.getByText('5 of 5 frames').count()) > 0 &&
        (await reelUpload(page).getByRole('button', { name: 'Cancel', exact: true }).count()) === 1
      );
    }, 6000);
    const saveBlockedTransfer = !(await sectionButton(page, 'homepage-reel', 'Save').isEnabled());
    const discardEnabledTransfer = await sectionButton(
      page,
      'homepage-reel',
      'Discard'
    ).isEnabled();
    const failureShown = await waitUntil(async () => {
      const text = await uploadText(page);
      return (
        text.includes('Upload failed: 500') &&
        text.includes('Retry or cancel the upload before you save.')
      );
    }, 8000);
    state.presignDelayMs = 0;
    const previewAfterFailure = await waitReelPreview(page);
    const altAfterFailure = await page
      .locator('#reelUploadAlt')
      .inputValue()
      .catch(() => null);
    const fourOfFiveFailed = await waitForBodyText(page, '4 of 5 frames');
    const saveBlockedFailed = !(await sectionButton(page, 'homepage-reel', 'Save').isEnabled());
    const retryEnabled = await reelUpload(page)
      .getByRole('button', { name: 'Retry', exact: true })
      .isEnabled()
      .catch(() => false);
    const failedNotReserved = (await rowOrder(page)).length === 4 && fourOfFiveFailed;
    const countsAfterFailure =
      state.presigns.length === presignsBefore + 1 &&
      state.mediaPuts.length === mediaPutsBefore + 1 &&
      state.saves.length === savesBefore &&
      state.reelPuts === reelPutsBefore &&
      state.galleryWrites === galleryWritesBefore;
    state.mediaPutStatus = 200;
    const retryClicked = await clickReelRetry(page);
    const boundSeen = await waitUntil(
      async () =>
        (await rowOrder(page)).length === 5 &&
        (await waitForBodyText(page, 'New upload: not published until Save')) &&
        (await waitUploadIdle(page)),
      10000
    );
    const fiveOfFiveBound = await waitForBodyText(page, '5 of 5 frames');
    const boundAlt = await page
      .locator('#reelAlt-4')
      .inputValue()
      .catch(() => null);
    const saveEnabledBound = await sectionButton(page, 'homepage-reel', 'Save').isEnabled();
    const selectionCleared =
      (await reelUpload(page).locator('img[src^="blob:"]').count()) === 0 &&
      (await page.locator('#reelUploadAlt').count()) === 0;
    const tracking = await blobTracking(page);
    const boundBlobSrcs = await page
      .locator('[data-reel-row] img')
      .evaluateAll((imgs) => imgs.map((img) => img.getAttribute('src')).filter(Boolean));
    const boundPreviewKept = boundBlobSrcs.some((src) => src.startsWith('blob:'));
    const selectionBlobRevoked =
      tracking.created.length >= 2 &&
      tracking.revoked.some((url) => url === tracking.created[0]) &&
      blobOutstanding(tracking).some((url) => url !== tracking.created[0]);
    const countsAfterBound =
      state.presigns.length === presignsBefore + 2 &&
      state.mediaPuts.length === mediaPutsBefore + 2 &&
      state.saves.length === savesBefore &&
      state.reelPuts === reelPutsBefore &&
      state.galleryWrites === galleryWritesBefore;
    const ok =
      previewShown &&
      fourOfFivePreview &&
      addEnabled &&
      saveBlockedPreview &&
      addClicked &&
      transferringSeen &&
      saveBlockedTransfer &&
      discardEnabledTransfer &&
      failureShown &&
      previewAfterFailure &&
      altAfterFailure === 'Evening portrait' &&
      failedNotReserved &&
      saveBlockedFailed &&
      retryEnabled &&
      countsAfterFailure &&
      retryClicked &&
      boundSeen &&
      fiveOfFiveBound &&
      boundAlt === 'Evening portrait' &&
      saveEnabledBound &&
      selectionCleared &&
      boundPreviewKept &&
      selectionBlobRevoked &&
      countsAfterBound;
    return {
      ok,
      detail: `preview=${previewShown} 4of5=${fourOfFivePreview} addEnabled=${addEnabled} saveBlockedPreview=${saveBlockedPreview} add=${addClicked} transferring=${transferringSeen} saveBlockedTransfer=${saveBlockedTransfer} discardTransfer=${discardEnabledTransfer} failure=${failureShown} previewKept=${previewAfterFailure} altKept="${altAfterFailure}" failedNotReserved=${failedNotReserved} saveBlockedFailed=${saveBlockedFailed} retry=${retryEnabled} countsFail=${countsAfterFailure} retryClick=${retryClicked} bound=${boundSeen} 5of5=${fiveOfFiveBound} boundAlt="${boundAlt}" saveEnabled=${saveEnabledBound} selectionCleared=${selectionCleared} boundPreview=${boundPreviewKept} selectionRevoked=${selectionBlobRevoked} countsBound=${countsAfterBound}`,
    };
  });

  // Case: Gallery takes the fifth slot while previewing; preview and alt
  // remain, Add is unavailable, removing one pick enables it; Add reserves
  // once and stages the frame with no Gallery mutation or Save.
  await runGalleryCase('upload-gallery-takes-fifth-slot', async () => {
    reset394Fixture();
    const photos = makeGallerySet(5);
    state.galleryPhotos = photos;
    state.staffReel = {
      rotationEnabled: false,
      frames: photos.slice(0, 4).map(galleryReelFrame),
    };
    await reloadSettings(page);
    await waitUntil(async () => (await rowOrder(page)).length === 4, 8000);
    const galleryBefore = await gallerySnapshot();
    const presignsBefore = state.presigns.length;
    const mediaPutsBefore = state.mediaPuts.length;
    const savesBefore = state.saves.length;
    const galleryWritesBefore = state.galleryWrites;
    await chooseReelFile(page, {
      name: 'race-portrait.jpg',
      mimeType: 'image/jpeg',
      buffer: JPEG,
    });
    const previewShown = await waitReelPreview(page);
    await fillReelAlt(page, 'Gallery race portrait');
    const tile5 = page.getByRole('button', {
      name: 'Gallery photo 5, Portraits, Add to reel',
      exact: true,
    });
    const tileReady = await waitUntil(
      async () => (await tile5.count()) === 1 && (await tile5.first().isEnabled()),
      8000
    );
    if (tileReady) await tile5.first().click();
    const tookFifth = await waitUntil(
      async () =>
        (await rowOrder(page)).length === 5 && (await waitForBodyText(page, '5 of 5 frames')),
      6000
    );
    const previewKept = await waitReelPreview(page);
    const altKept =
      (await page
        .locator('#reelUploadAlt')
        .inputValue()
        .catch(() => null)) === 'Gallery race portrait';
    const addDisabledAtFive = !(await reelUpload(page)
      .getByRole('button', { name: 'Add to reel', exact: true })
      .isEnabled());
    const saveBlockedAtFive = !(await sectionButton(page, 'homepage-reel', 'Save').isEnabled());
    const noPresignYet = state.presigns.length === presignsBefore;
    await page
      .getByRole('button', { name: 'Remove Gallery photo 5 from the reel', exact: true })
      .click();
    const freed = await waitUntil(
      async () =>
        (await rowOrder(page)).length === 4 && (await waitForBodyText(page, '4 of 5 frames')),
      5000
    );
    const addReenabled = await waitUntil(
      () => reelUpload(page).getByRole('button', { name: 'Add to reel', exact: true }).isEnabled(),
      4000
    );
    const previewAfterRemove = await waitReelPreview(page);
    const altAfterRemove =
      (await page
        .locator('#reelUploadAlt')
        .inputValue()
        .catch(() => null)) === 'Gallery race portrait';
    const addClicked = await clickReelAdd(page);
    const bound = await waitUntil(
      async () =>
        (await rowOrder(page)).length === 5 &&
        (await waitForBodyText(page, 'New upload: not published until Save')) &&
        (await waitUploadIdle(page)),
      10000
    );
    const galleryAfter = await gallerySnapshot();
    const countsOk =
      state.presigns.length === presignsBefore + 1 &&
      state.mediaPuts.length === mediaPutsBefore + 1 &&
      state.saves.length === savesBefore &&
      state.galleryWrites === galleryWritesBefore &&
      deepEq(galleryAfter.text, galleryBefore.text);
    // Removing the bound row releases its staged preview URL without
    // touching the Gallery originals.
    const boundTracking = await blobTracking(page);
    const boundPreviewOutstanding = blobOutstanding(boundTracking);
    const boundPreviewPresent = boundPreviewOutstanding.length === 1;
    await page
      .getByRole('button', { name: 'Remove Gallery race portrait from the reel', exact: true })
      .click();
    const removedBound = await waitUntil(async () => {
      const tracking = await blobTracking(page);
      return (
        (await rowOrder(page)).length === 4 &&
        tracking.revoked.includes(boundPreviewOutstanding[0]) &&
        blobOutstanding(tracking).length === 0
      );
    }, 5000);
    const removalNoWrites =
      state.saves.length === savesBefore &&
      state.presigns.length === presignsBefore + 1 &&
      state.mediaPuts.length === mediaPutsBefore + 1 &&
      state.galleryWrites === galleryWritesBefore;
    const ok =
      previewShown &&
      tileReady &&
      tookFifth &&
      previewKept &&
      altKept &&
      addDisabledAtFive &&
      saveBlockedAtFive &&
      noPresignYet &&
      freed &&
      addReenabled &&
      previewAfterRemove &&
      altAfterRemove &&
      addClicked &&
      bound &&
      countsOk &&
      boundPreviewPresent &&
      removedBound &&
      removalNoWrites;
    return {
      ok,
      detail: `preview=${previewShown} tile=${tileReady} fifth=${tookFifth} previewKept=${previewKept} altKept=${altKept} addDisabled=${addDisabledAtFive} saveBlocked=${saveBlockedAtFive} noPresign=${noPresignYet} freed=${freed} reenabled=${addReenabled} previewAfterRemove=${previewAfterRemove} altAfterRemove=${altAfterRemove} add=${addClicked} bound=${bound} gallerySame=${deepEq(galleryAfter.text, galleryBefore.text)} galleryWrites=${state.galleryWrites - galleryWritesBefore} presigns=${state.presigns.length - presignsBefore} puts=${state.mediaPuts.length - mediaPutsBefore} saves=${state.saves.length - savesBefore} boundPreview=${boundPreviewPresent} removedBound=${removedBound} removalNoWrites=${removalNoWrites}`,
    };
  });

  // Case: cancel before Add and cancel after failure release the preview,
  // alt and local URLs; a failed row is not a reservation; zero presigns
  // on preview/cancel and zero publishing writes.
  await runGalleryCase('upload-cancel-and-failed-cleanup', async () => {
    reset394Fixture();
    await reloadSettings(page);
    await waitUploadIdle(page);
    const presignsBefore = state.presigns.length;
    const mediaPutsBefore = state.mediaPuts.length;
    const savesBefore = state.saves.length;
    await chooseReelFile(page, {
      name: 'cancel-preview.jpg',
      mimeType: 'image/jpeg',
      buffer: JPEG,
    });
    const previewShown = await waitReelPreview(page);
    const trackedPreview = await blobTracking(page);
    const cancelClicked = await cancelReelUpload(page);
    const idleAfterCancel = await waitUploadIdle(page);
    const clearedAfterCancel =
      (await reelUpload(page).locator('img[src^="blob:"]').count()) === 0 &&
      (await page.locator('#reelUploadAlt').count()) === 0 &&
      (await uploadText(page)).includes('Choose file');
    const canceledTracking = await blobTracking(page);
    const urlsRevokedAfterCancel =
      trackedPreview.created.length >= 1 &&
      canceledTracking.created.length >= 1 &&
      blobOutstanding(canceledTracking).length === 0 &&
      canceledTracking.revoked.includes(canceledTracking.created[0]);
    const noNetworkCancel =
      state.presigns.length === presignsBefore &&
      state.mediaPuts.length === mediaPutsBefore &&
      state.saves.length === savesBefore;
    await chooseReelFile(page, {
      name: 'cancel-preview.jpg',
      mimeType: 'image/jpeg',
      buffer: JPEG,
    });
    await waitReelPreview(page);
    await fillReelAlt(page, 'Failing portrait');
    state.mediaPutStatus = 500;
    const addClicked = await clickReelAdd(page);
    const failureShown = await waitUntil(
      async () => (await uploadText(page)).includes('Upload failed: 500'),
      8000
    );
    const previewAfterFailure = await waitReelPreview(page);
    const altAfterFailure =
      (await page
        .locator('#reelUploadAlt')
        .inputValue()
        .catch(() => null)) === 'Failing portrait';
    const zeroOfFiveFailed = await waitForBodyText(page, '0 of 5 frames');
    const failedSaveBlocked = !(await sectionButton(page, 'homepage-reel', 'Save').isEnabled());
    const failedRowAbsent = (await rowOrder(page)).length === 0;
    const cancelFailedClicked = await cancelReelUpload(page);
    const idleAfterFailedCancel = await waitUploadIdle(page);
    const clearedAfterFailedCancel =
      (await reelUpload(page).locator('img[src^="blob:"]').count()) === 0 &&
      (await page.locator('#reelUploadAlt').count()) === 0 &&
      !(await uploadText(page)).includes('Upload failed');
    const urlsRevokedAfterFailedCancel = await waitUntil(async () => {
      const tracking = await blobTracking(page);
      return tracking.created.length >= 2 && blobOutstanding(tracking).length === 0;
    }, 4000);
    const countsOk =
      state.presigns.length === presignsBefore + 1 &&
      state.mediaPuts.length === mediaPutsBefore + 1 &&
      state.saves.length === savesBefore &&
      (await rowOrder(page)).length === 0;
    state.mediaPutStatus = 200;
    const ok =
      previewShown &&
      cancelClicked &&
      idleAfterCancel &&
      clearedAfterCancel &&
      urlsRevokedAfterCancel &&
      noNetworkCancel &&
      addClicked &&
      failureShown &&
      previewAfterFailure &&
      altAfterFailure &&
      zeroOfFiveFailed &&
      failedSaveBlocked &&
      failedRowAbsent &&
      cancelFailedClicked &&
      idleAfterFailedCancel &&
      clearedAfterFailedCancel &&
      urlsRevokedAfterFailedCancel &&
      countsOk;
    return {
      ok,
      detail: `preview=${previewShown} cancel=${cancelClicked}/${idleAfterCancel}/${clearedAfterCancel} revoked=${urlsRevokedAfterCancel} noNet=${noNetworkCancel} add=${addClicked} failure=${failureShown} previewKept=${previewAfterFailure} altKept=${altAfterFailure} 0of5=${zeroOfFiveFailed} saveBlocked=${failedSaveBlocked} rowAbsent=${failedRowAbsent} cancelFailed=${cancelFailedClicked}/${idleAfterFailedCancel}/${clearedAfterFailedCancel} revokedFailed=${urlsRevokedAfterFailedCancel} counts=${countsOk}`,
    };
  });

  // Case: stale completion after cancel and replacement; no frame from an
  // abandoned generation, replacement keeps its own preview and resets alt.
  await runGalleryCase('upload-stale-cancel-and-replacement', async () => {
    reset394Fixture();
    await reloadSettings(page);
    await waitUploadIdle(page);
    const presignsBefore = state.presigns.length;
    const mediaPutsBefore = state.mediaPuts.length;
    const savesBefore = state.saves.length;
    state.mediaPutGate = mediaPutGate();
    await chooseReelFile(page, {
      name: 'stale-cancel.jpg',
      mimeType: 'image/jpeg',
      buffer: JPEG,
    });
    await waitReelPreview(page);
    await fillReelAlt(page, 'Stale cancel photo');
    await clickReelAdd(page);
    const firstPutStarted = await waitUntil(() => state.mediaPuts.length > mediaPutsBefore, 6000);
    const cancelClicked = await cancelReelUpload(page);
    const idleAfterCancel = await waitUploadIdle(page);
    state.mediaPutGate.release();
    state.mediaPutGate = null;
    await page.waitForTimeout(800);
    const staleUrlRevoked = await waitUntil(async () => {
      const tracking = await blobTracking(page);
      return tracking.created.length >= 1 && blobOutstanding(tracking).length === 0;
    }, 4000);
    const staleAbsent =
      (await rowOrder(page)).length === 0 &&
      (await page.getByText('Stale cancel photo').count()) === 0 &&
      (await uploadText(page)).includes('Choose file');

    state.mediaPutGate = mediaPutGate();
    const putBeforeReplacement = state.mediaPuts.length;
    await chooseReelFile(page, {
      name: 'abandoned.jpg',
      mimeType: 'image/jpeg',
      buffer: JPEG,
    });
    await waitReelPreview(page);
    await fillReelAlt(page, 'Abandoned photo');
    await clickReelAdd(page);
    const replacementPutStarted = await waitUntil(
      () => state.mediaPuts.length > putBeforeReplacement,
      6000
    );
    const cancelBeforeReplacement = await cancelReelUpload(page);
    const idleBeforeReplacement = await waitUploadIdle(page);
    const presignsBeforeReplacementPick = state.presigns.length;
    await chooseReelFile(page, {
      name: 'replacement.jpg',
      mimeType: 'image/jpeg',
      buffer: JPEG,
    });
    const replacementPreview = await waitReelPreview(page);
    const replacementFilename = (await uploadText(page)).includes('replacement.jpg');
    const replacementAltBlank =
      (await page
        .locator('#reelUploadAlt')
        .inputValue()
        .catch(() => null)) === '';
    state.mediaPutGate.release();
    state.mediaPutGate = null;
    await page.waitForTimeout(800);
    const abandonedAbsent =
      (await rowOrder(page)).length === 0 &&
      (await page.getByText('Abandoned photo').count()) === 0;
    const replacementKept =
      (await waitReelPreview(page)) &&
      (await uploadText(page)).includes('replacement.jpg') &&
      (await page
        .locator('#reelUploadAlt')
        .inputValue()
        .catch(() => null)) === '';
    const replacementNoPresign = state.presigns.length === presignsBeforeReplacementPick;
    const cancelReplacement = await cancelReelUpload(page);
    await waitUploadIdle(page);
    const allUrlsRevoked = await waitUntil(async () => {
      const tracking = await blobTracking(page);
      return tracking.created.length >= 3 && blobOutstanding(tracking).length === 0;
    }, 4000);
    const countsOk =
      state.saves.length === savesBefore &&
      state.presigns.length === presignsBefore + 2 &&
      state.mediaPuts.length === mediaPutsBefore + 2 &&
      (await rowOrder(page)).length === 0;
    const ok =
      firstPutStarted &&
      cancelClicked &&
      idleAfterCancel &&
      staleUrlRevoked &&
      staleAbsent &&
      replacementPutStarted &&
      cancelBeforeReplacement &&
      idleBeforeReplacement &&
      replacementPreview &&
      replacementFilename &&
      replacementAltBlank &&
      abandonedAbsent &&
      replacementKept &&
      replacementNoPresign &&
      cancelReplacement &&
      allUrlsRevoked &&
      countsOk;
    return {
      ok,
      detail: `put1=${firstPutStarted} cancel=${cancelClicked}/${idleAfterCancel} urlRevoked=${staleUrlRevoked} staleAbsent=${staleAbsent} put2=${replacementPutStarted} cancel2=${cancelBeforeReplacement}/${idleBeforeReplacement} replacement=${replacementPreview}/${replacementFilename}/${replacementAltBlank} abandoned=${abandonedAbsent} kept=${replacementKept} noPresign=${replacementNoPresign} cancel3=${cancelReplacement} revokedAll=${allUrlsRevoked} counts=${countsOk}`,
    };
  });

  // Case: keyboard chooser, visible drop affordance, focus treatment,
  // drag/drop valid + whole multi-file rejection, and same-file reset.
  await runGalleryCase('upload-keyboard-drop-and-focus', async () => {
    reset394Fixture();
    await reloadSettings(page);
    await waitUploadIdle(page);
    // Let React finish hydrating the freshly reloaded settings screen before
    // exercising the keyboard path.
    await page.waitForTimeout(250);
    const presignsBefore = state.presigns.length;
    const mediaPutsBefore = state.mediaPuts.length;
    const savesBefore = state.saves.length;
    const choose = reelUpload(page).getByRole('button', { name: 'Choose file', exact: true });
    const iconDecorative =
      (await reelUpload(page)
        .locator('[data-testid="reel-upload-drop"] svg[aria-hidden="true"]')
        .count()) > 0;
    await choose.focus();
    await page.waitForTimeout(100);
    const chooseFocused = await choose.evaluate((el) => el === document.activeElement);
    const focusTreatment = await page.locator('[data-testid="reel-upload-drop"]').evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
      };
    });
    const chooser = await keyboardFileChooser(page);
    await chooser.setFiles({ name: 'keyboard.jpg', mimeType: 'image/jpeg', buffer: JPEG });
    const keyboardPreview = await waitReelPreview(page);
    const keyboardFilename = (await uploadText(page)).includes('keyboard.jpg');
    const altVisible = (await page.locator('#reelUploadAlt').count()) === 1;
    const cancelButton = reelUpload(page).getByRole('button', { name: 'Cancel', exact: true });
    await cancelButton.focus();
    await page.keyboard.press('Enter');
    const keyboardCancelIdle = await waitUploadIdle(page);
    const keyboardNoPreview = (await reelUpload(page).locator('img[src^="blob:"]').count()) === 0;
    const sameFileAgain = await (async () => {
      await chooseReelFile(page, {
        name: 'keyboard.jpg',
        mimeType: 'image/jpeg',
        buffer: JPEG,
      });
      return waitReelPreview(page);
    })();
    await cancelReelUpload(page);
    await waitUploadIdle(page);
    const dropped = await dispatchReelDrop(page, [
      { name: 'dropped.jpg', mimeType: 'image/jpeg', base64: JPEG.toString('base64') },
    ]);
    const dropPreview = await waitReelPreview(page);
    const dropFilename = (await uploadText(page)).includes('dropped.jpg');
    const dropZeroPresign = state.presigns.length === presignsBefore;
    await cancelReelUpload(page);
    await waitUploadIdle(page);
    await dispatchReelDrop(page, [
      { name: 'one.jpg', mimeType: 'image/jpeg', base64: JPEG.toString('base64') },
      { name: 'two.jpg', mimeType: 'image/jpeg', base64: JPEG.toString('base64') },
    ]);
    const multiDropFeedback = await waitUntil(
      async () => (await uploadText(page)).includes('Choose just one JPG at a time.'),
      4000
    );
    await dispatchReelDrop(page, [
      { name: 'bad.png', mimeType: 'image/png', base64: PNG.toString('base64') },
    ]);
    const wrongDropFeedback = await waitUntil(
      async () => (await uploadText(page)).includes('Choose a JPG file.'),
      4000
    );
    const rejectedKeepIdle =
      (await reelUpload(page).locator('img[src^="blob:"]').count()) === 0 &&
      (await page.locator('#reelUploadAlt').count()) === 0 &&
      (await waitUploadIdle(page));
    const focusRingOk =
      focusTreatment.outlineStyle === 'solid' && parseFloat(focusTreatment.outlineWidth) >= 1;
    const ok =
      iconDecorative &&
      chooseFocused &&
      focusRingOk &&
      keyboardPreview &&
      keyboardFilename &&
      altVisible &&
      keyboardCancelIdle &&
      keyboardNoPreview &&
      sameFileAgain &&
      dropped &&
      dropPreview &&
      dropFilename &&
      dropZeroPresign &&
      multiDropFeedback &&
      wrongDropFeedback &&
      rejectedKeepIdle &&
      state.presigns.length === presignsBefore &&
      state.mediaPuts.length === mediaPutsBefore &&
      state.saves.length === savesBefore;
    return {
      ok,
      detail: `icon=${iconDecorative} focused=${chooseFocused} focus=${JSON.stringify(focusTreatment)} keyboard=${keyboardPreview}/${keyboardFilename}/${altVisible} cancel=${keyboardCancelIdle}/${keyboardNoPreview} sameFile=${sameFileAgain} drop=${dropped}/${dropPreview}/${dropFilename} dropNoPresign=${dropZeroPresign} multiDrop=${multiDropFeedback} wrongDrop=${wrongDropFeedback} rejectedIdle=${rejectedKeepIdle} noNet=${state.presigns.length === presignsBefore && state.mediaPuts.length === mediaPutsBefore && state.saves.length === savesBefore}`,
    };
  });

  // Case (#394 final review I6): the hidden file input is out of sequential
  // navigation and disabled outside idle; chooser/preview/transfer/failure
  // transitions deliberately transfer focus; actual Tab/Shift+Tab sequences
  // never land on an invisible second chooser.
  await runGalleryCase('upload-keyboard-focus-transitions', async () => {
    reset394Fixture();
    await reloadSettings(page);
    await waitUploadIdle(page);
    await page.waitForTimeout(200);
    const choose = reelUpload(page).getByRole('button', { name: 'Choose file', exact: true });
    const hiddenInput = reelUploadInput(page);
    const inputState = () =>
      hiddenInput.evaluate((el) => ({
        tabIndex: el.tabIndex,
        disabled: el.disabled,
        active: el === document.activeElement,
      }));
    const activeIs = async (locator) =>
      locator
        .first()
        .evaluate((el) => el === document.activeElement)
        .catch(() => false);
    const activeSummary = () =>
      page.evaluate(() => {
        const active = document.activeElement;
        return active
          ? {
              tag: active.tagName,
              id: active.id,
              name: (active.getAttribute('aria-label') ?? active.textContent ?? '')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 80),
            }
          : null;
      });
    const idleInput = await inputState();
    await choose.focus();
    await page.keyboard.press('Tab');
    const afterTabForward = await inputState();
    const forwardLeftUpload = !afterTabForward.active;
    await page.keyboard.press('Shift+Tab');
    const backOnChoose = await activeIs(choose);
    // Keyboard chooser → preview transfers focus to alt text.
    const chooser1 = await keyboardFileChooser(page);
    await chooser1.setFiles({ name: 'focus-one.jpg', mimeType: 'image/jpeg', buffer: JPEG });
    const preview1 = await waitReelPreview(page);
    const alt = page.locator('#reelUploadAlt');
    const focusOnAlt = await waitUntil(() => activeIs(alt), 3000);
    const previewInput = await inputState();
    await page.keyboard.type('Keyboard focus portrait');
    const altTyped = (await alt.inputValue().catch(() => null)) === 'Keyboard focus portrait';
    await page.keyboard.press('Tab');
    const focusOnCancel = await activeIs(
      reelUpload(page).getByRole('button', { name: 'Cancel', exact: true })
    );
    await page.keyboard.press('Tab');
    const add = reelUpload(page).getByRole('button', { name: 'Add to reel', exact: true });
    const focusOnAdd = await activeIs(add);
    await page.keyboard.press('Shift+Tab');
    const focusBackCancel = await activeIs(
      reelUpload(page).getByRole('button', { name: 'Cancel', exact: true })
    );
    // Add via keyboard → transferring transfers focus to Cancel and keeps
    // the hidden input disabled; completion returns focus to Choose file.
    await page.keyboard.press('Tab');
    const focusAddAgain = await activeIs(add);
    state.mediaPutGate = mediaPutGate();
    const putsBefore = state.mediaPuts.length;
    await page.keyboard.press('Enter');
    const putHeld = await waitUntil(() => state.mediaPuts.length > putsBefore, 6000);
    const cancel = reelUpload(page).getByRole('button', { name: 'Cancel', exact: true });
    const focusCancelTransfer = await waitUntil(() => activeIs(cancel), 3000);
    const transferringInput = await inputState();
    const transferringKept = await waitReelPreview(page);
    state.mediaPutGate.release();
    state.mediaPutGate = null;
    const boundIdle = await waitUploadIdle(page);
    await page.waitForTimeout(150);
    const focusChooseAfterBind = await waitUntil(() => activeIs(choose), 3000);
    const afterBindInput = await inputState();
    // Failure: Cancel stays focused; Tab reaches Retry; retry via Enter binds
    // and returns focus to Choose file.
    state.mediaPutStatus = 500;
    const chooser2 = await keyboardFileChooser(page);
    await chooser2.setFiles({ name: 'focus-two.jpg', mimeType: 'image/jpeg', buffer: JPEG });
    const preview2 = await waitReelPreview(page);
    const focusOnAlt2 = await waitUntil(() => activeIs(alt), 3000);
    await page.keyboard.type('Keyboard focus failure');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    const add2 = reelUpload(page).getByRole('button', { name: 'Add to reel', exact: true });
    const focusAdd2 = await activeIs(add2);
    await page.keyboard.press('Enter');
    const failedState = await waitUntil(async () => {
      const text = await uploadText(page);
      return (
        text.includes('Upload failed: 500') &&
        (await reelUpload(page).getByRole('button', { name: 'Retry', exact: true }).count()) === 1
      );
    }, 8000);
    const failedInput = await inputState();
    const focusCancelFailed = await activeIs(
      reelUpload(page).getByRole('button', { name: 'Cancel', exact: true })
    );
    state.mediaPutStatus = 200;
    await page.keyboard.press('Tab');
    const retry = reelUpload(page).getByRole('button', { name: 'Retry', exact: true });
    const focusRetry = await activeIs(retry);
    await page.keyboard.press('Enter');
    const retryBoundIdle = await waitUploadIdle(page);
    const focusChooseAfterRetry = await waitUntil(() => activeIs(choose), 3000);
    const ok =
      idleInput.tabIndex === -1 &&
      idleInput.disabled === false &&
      forwardLeftUpload &&
      backOnChoose &&
      preview1 &&
      focusOnAlt &&
      previewInput.tabIndex === -1 &&
      previewInput.disabled === true &&
      altTyped &&
      focusOnCancel &&
      focusOnAdd &&
      focusBackCancel &&
      focusAddAgain &&
      putHeld &&
      focusCancelTransfer &&
      transferringInput.disabled === true &&
      transferringKept &&
      boundIdle &&
      focusChooseAfterBind &&
      afterBindInput.tabIndex === -1 &&
      afterBindInput.disabled === false &&
      preview2 &&
      focusOnAlt2 &&
      focusAdd2 &&
      failedState &&
      failedInput.disabled === true &&
      focusCancelFailed &&
      focusRetry &&
      retryBoundIdle &&
      focusChooseAfterRetry;
    return {
      ok,
      detail: `idle=${JSON.stringify(idleInput)} tabForward=${forwardLeftUpload} back=${backOnChoose} preview=${preview1}/${focusOnAlt}/${altTyped}/${JSON.stringify(previewInput)} previewTabs=${focusOnCancel}/${focusOnAdd}/${focusBackCancel}/${focusAddAgain} transfer=${putHeld}/${focusCancelTransfer}/${JSON.stringify(transferringInput)}/${transferringKept} bound=${boundIdle}/${focusChooseAfterBind}/${JSON.stringify(afterBindInput)} failure=${preview2}/${focusOnAlt2}/${focusAdd2}/${failedState}/${JSON.stringify(failedInput)}/${focusCancelFailed} retry=${focusRetry}/${retryBoundIdle}/${focusChooseAfterRetry} active=${JSON.stringify(await activeSummary())}`,
    };
  });

  // Case: a failed Save retains the staged photo, its preview and framing;
  // a successful retry publishes once; Discard restores the latest saved
  // order and framing.
  await runGalleryCase('upload-save-failure-retry-and-discard', async () => {
    reset394Fixture();
    const savedGalleryFraming = { x: 0.25, y: 0.4, zoom: 1.5 };
    state.galleryPhotos = [GALLERY_PHOTO];
    state.staffReel = {
      rotationEnabled: false,
      frames: [{ ...galleryReelFrame(GALLERY_PHOTO), framing: savedGalleryFraming }],
    };
    await reloadSettings(page);
    await waitUntil(async () => (await rowOrder(page)).length === 1, 8000);
    const savesBefore = state.saves.length;
    const mediaPutsBefore = state.mediaPuts.length;
    const staged = await stageReelPhoto(page, {
      name: 'save-failure.jpg',
      alt: 'Save failure portrait',
    });
    const bound = await waitUntil(
      async () =>
        (await rowOrder(page)).length === 2 &&
        (await waitForBodyText(page, 'New upload: not published until Save')) &&
        (await waitUploadIdle(page)),
      10000
    );
    const previewBeforeFraming = await page
      .locator('[data-reel-row] img[src^="blob:"]')
      .first()
      .evaluate((img) => img.complete && img.naturalWidth > 0)
      .catch(() => false);
    await openFraming(page, 'Save failure portrait');
    await dragCropper(page, 30, 20);
    await setZoom(page, 1.5);
    const uploadFraming = await readCanonical(page);
    await page.getByRole('button', { name: 'Apply framing' }).click();
    await page
      .getByTestId('reel-framing-dialog')
      .waitFor({ state: 'detached', timeout: 10000 })
      .catch(() => undefined);
    const orderBeforeFail = await rowOrder(page);
    const publicBeforeFail = await fixtureJson('/api/v1/home-reel');
    state.saveMode = 'fail';
    const failedSaveClicked = await clickReelSave(page);
    const failedAnswered = failedSaveClicked && (await waitForSavedCount(savesBefore + 1));
    const failErrorSeen =
      failedAnswered && (await waitForBodyText(page, 'Fixture forced pre-commit failure.'));
    const publicAfterFail = await fixtureJson('/api/v1/home-reel');
    const draftAfterFail = await rowOrder(page);
    const stagedAltAfterFail = await page
      .locator('#reelAlt-1')
      .inputValue()
      .catch(() => null);
    const previewAfterFail = await page
      .locator('[data-reel-row] img[src^="blob:"]')
      .first()
      .evaluate((img) => img.complete && img.naturalWidth > 0)
      .catch(() => false);
    await openFraming(page, 'Save failure portrait');
    const framingAfterFail = await readCanonical(page);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page
      .getByTestId('reel-framing-dialog')
      .waitFor({ state: 'detached', timeout: 10000 })
      .catch(() => undefined);
    const framingRetainedAfterFail =
      framingAfterFail.x === uploadFraming.x &&
      framingAfterFail.y === uploadFraming.y &&
      framingAfterFail.zoom === uploadFraming.zoom;
    const failedSaveHeldDraft =
      failErrorSeen &&
      deepEq(draftAfterFail, orderBeforeFail) &&
      stagedAltAfterFail === 'Save failure portrait' &&
      previewAfterFail &&
      framingRetainedAfterFail &&
      deepEq(publicAfterFail, publicBeforeFail) &&
      state.saves.length === savesBefore + 1 &&
      state.saves[savesBefore]?.mode === 'fail';
    state.saveMode = 'complete';
    const retrySaveClicked = await clickReelSave(page);
    const retryAnswered = retrySaveClicked && (await waitForSavedCount(savesBefore + 2));
    await page.waitForTimeout(500);
    const retrySave = state.saves[savesBefore + 1];
    const retryBody = retrySave?.body;
    const uploadedFrame = retryBody?.frames?.find((frame) => frame.source === 'reel-upload');
    const retryPublishedOnce =
      retryAnswered &&
      retrySave?.mode === 'complete' &&
      retryBody?.frames?.length === 2 &&
      uploadedFrame?.alt === 'Save failure portrait' &&
      deepEq(uploadedFrame?.framing, framingOf(uploadFraming));
    const publicAfterRetry = await fixtureJson('/api/v1/home-reel');
    const publicRetryOk =
      publicAfterRetry.frames?.length === 2 &&
      publicAfterRetry.frames[0].title === GALLERY_PHOTO.title &&
      publicAfterRetry.frames[1].title === 'Save failure portrait';
    const savedOrder = await rowOrder(page);
    const savedStatus = (await sectionStatus(page, 'homepage-reel')) === 'Saved';
    const mediaPutsAfterSaves = state.mediaPuts.length;
    const allUrlsRevokedAfterSave = await waitUntil(async () => {
      const tracking = await blobTracking(page);
      return tracking.created.length >= 2 && blobOutstanding(tracking).length === 0;
    }, 4000);
    // Dirty order/framing, then Discard restores the latest saved read.
    await page.getByRole('button', { name: 'Move Save failure portrait up' }).click();
    await openFraming(page, 'Gallery portrait');
    await setZoom(page, 2);
    await page.getByRole('button', { name: 'Apply framing' }).click();
    await page
      .getByTestId('reel-framing-dialog')
      .waitFor({ state: 'detached', timeout: 10000 })
      .catch(() => undefined);
    const dirtyBeforeDiscard = (await sectionStatus(page, 'homepage-reel')) === 'Unsaved changes';
    const savesBeforeDiscard = state.saves.length;
    const discarded = await discardWithConfirm(page, 'homepage-reel');
    await page.waitForTimeout(500);
    const restoredOrder = await rowOrder(page);
    let restoredUploadFraming = null;
    let restoredGalleryFraming = null;
    try {
      await openFraming(page, 'Save failure portrait');
      restoredUploadFraming = await readCanonical(page);
      await page.getByRole('button', { name: 'Cancel' }).click();
      await page
        .getByTestId('reel-framing-dialog')
        .waitFor({ state: 'detached', timeout: 10000 })
        .catch(() => undefined);
      await openFraming(page, 'Gallery portrait');
      restoredGalleryFraming = await readCanonical(page);
      await page.getByRole('button', { name: 'Cancel' }).click();
      await page
        .getByTestId('reel-framing-dialog')
        .waitFor({ state: 'detached', timeout: 10000 })
        .catch(() => undefined);
    } catch {
      restoredUploadFraming = null;
      restoredGalleryFraming = null;
    }
    const discardRestored =
      discarded &&
      (await sectionStatus(page, 'homepage-reel')) === 'Saved' &&
      deepEq(restoredOrder, savedOrder) &&
      restoredUploadFraming !== null &&
      restoredUploadFraming.x === uploadFraming.x &&
      restoredUploadFraming.y === uploadFraming.y &&
      restoredUploadFraming.zoom === uploadFraming.zoom &&
      deepEq(framingOf(restoredGalleryFraming ?? {}), savedGalleryFraming) &&
      state.saves.length === savesBeforeDiscard;
    const ok =
      staged &&
      bound &&
      previewBeforeFraming &&
      failedSaveHeldDraft &&
      retryPublishedOnce &&
      publicRetryOk &&
      savedStatus &&
      allUrlsRevokedAfterSave &&
      mediaPutsAfterSaves === mediaPutsBefore + 1 &&
      dirtyBeforeDiscard &&
      discardRestored;
    return {
      ok,
      detail: `staged=${staged}/${bound} preview=${previewBeforeFraming} failDraft=${failedSaveHeldDraft} retryOnce=${retryPublishedOnce} publicRetry=${publicRetryOk} saved=${savedStatus} saveCleanup=${allUrlsRevokedAfterSave} puts=${mediaPutsAfterSaves - mediaPutsBefore} dirty=${dirtyBeforeDiscard} discard=${discardRestored} restoredOrder=${JSON.stringify(restoredOrder)} savedOrder=${JSON.stringify(savedOrder)} restoredUpload=${JSON.stringify(restoredUploadFraming)} expected=${JSON.stringify(uploadFraming)} restoredGallery=${JSON.stringify(restoredGalleryFraming)} framing=${JSON.stringify(framingAfterFail)}`,
    };
  });

  // Case: Keep editing preserves an active transfer; confirmed Discard
  // aborts/restores the latest saved order and framing, clears previews,
  // errors and temporary framing memory, and revokes all local URLs.
  await runGalleryCase('upload-keep-editing-and-discard-cleanup', async () => {
    reset394Fixture();
    state.galleryPhotos = [GALLERY_PHOTO, GALLERY_PHOTO_2];
    state.staffReel = {
      rotationEnabled: false,
      frames: [galleryReelFrame(GALLERY_PHOTO)],
    };
    await reloadSettings(page);
    await waitUntil(async () => (await rowOrder(page)).length === 1, 8000);
    const savesBefore = state.saves.length;
    const reelPutsBefore = state.reelPuts;
    const sitePutsBefore = state.siteSettingsPuts.length;
    state.mediaPutGate = mediaPutGate();
    const mediaPutsBefore = state.mediaPuts.length;
    await chooseReelFile(page, {
      name: 'keep-editing.jpg',
      mimeType: 'image/jpeg',
      buffer: JPEG,
    });
    await waitReelPreview(page);
    await fillReelAlt(page, 'Keep editing portrait');
    await clickReelAdd(page);
    const putStarted = await waitUntil(() => state.mediaPuts.length > mediaPutsBefore, 6000);
    const activeTransfer =
      (await reelUpload(page).getByRole('button', { name: 'Cancel', exact: true }).count()) === 1 &&
      (await waitReelPreview(page));
    const dialogOpened = await openDiscardDialog(page, 'homepage-reel');
    const keepEditing = await page
      .getByRole('button', { name: 'Keep editing', exact: true })
      .click()
      .then(() => true)
      .catch(() => false);
    await page
      .getByRole('alertdialog')
      .waitFor({ state: 'detached', timeout: 10000 })
      .catch(() => undefined);
    const transferHeld =
      (await reelUpload(page).getByRole('button', { name: 'Cancel', exact: true }).count()) === 1 &&
      (await waitReelPreview(page)) &&
      (await page
        .locator('#reelUploadAlt')
        .inputValue()
        .catch(() => null)) === 'Keep editing portrait' &&
      state.mediaPuts.length === mediaPutsBefore + 1;
    state.mediaPutGate.release();
    state.mediaPutGate = null;
    const keepBound = await waitUntil(
      async () =>
        (await rowOrder(page)).length === 2 &&
        (await waitForBodyText(page, 'New upload: not published until Save')) &&
        (await waitUploadIdle(page)),
      10000
    );
    const keepAlt = await page
      .locator('#reelAlt-1')
      .inputValue()
      .catch(() => null);
    const keepNoSave = state.saves.length === savesBefore && state.reelPuts === reelPutsBefore;

    // Pick Gallery photo 2, stage framing, remove it (temporary framing
    // memory), then start a failing upload so preview + error are active.
    await page
      .getByRole('button', { name: 'Gallery portrait two, Portraits, Add to reel', exact: true })
      .click();
    await waitUntil(async () => (await rowOrder(page)).length === 3, 5000);
    await openFraming(page, 'Gallery portrait two');
    await setZoom(page, 1.5);
    const gallery2Framing = await readCanonical(page);
    await page.getByRole('button', { name: 'Apply framing' }).click();
    await page
      .getByTestId('reel-framing-dialog')
      .waitFor({ state: 'detached', timeout: 10000 })
      .catch(() => undefined);
    await page
      .getByRole('button', { name: 'Remove Gallery portrait two from the reel', exact: true })
      .click();
    await waitUntil(async () => (await rowOrder(page)).length === 2, 5000);
    await chooseReelFile(page, {
      name: 'discard-me.jpg',
      mimeType: 'image/jpeg',
      buffer: JPEG,
    });
    await waitReelPreview(page);
    await fillReelAlt(page, 'Discard me');
    state.mediaPutStatus = 500;
    await clickReelAdd(page);
    const failureShown = await waitUntil(
      async () => (await uploadText(page)).includes('Upload failed: 500'),
      8000
    );
    const errorStateActive =
      failureShown &&
      (await waitReelPreview(page)) &&
      (await page.getByText('Retry or cancel the upload before you save.').count()) > 0 &&
      (await sectionStatus(page, 'homepage-reel')) === 'Unsaved changes';
    const savesBeforeDiscard = state.saves.length;
    const reelPutsBeforeDiscard = state.reelPuts;
    const sitePutsBeforeDiscard = state.siteSettingsPuts.length;
    const discarded = await discardWithConfirm(page, 'homepage-reel');
    await page.waitForTimeout(700);
    const restoredOrder = await rowOrder(page);
    const clearedAfterDiscard =
      (await sectionStatus(page, 'homepage-reel')) === 'Saved' &&
      deepEq(restoredOrder, [`gallery:${GALLERY_PHOTO_ID}`]) &&
      (await waitUploadIdle(page)) &&
      (await reelUpload(page).locator('img[src^="blob:"]').count()) === 0 &&
      (await page.locator('#reelUploadAlt').count()) === 0 &&
      (await page.getByText('Discard me').count()) === 0 &&
      (await page.getByText('Upload failed: 500').count()) === 0;
    const allUrlsRevokedAfterDiscard = await waitUntil(async () => {
      const tracking = await blobTracking(page);
      return tracking.created.length >= 3 && blobOutstanding(tracking).length === 0;
    }, 4000);
    const discardNoWrites =
      discarded &&
      state.saves.length === savesBeforeDiscard &&
      state.reelPuts === reelPutsBeforeDiscard &&
      state.siteSettingsPuts.length === sitePutsBeforeDiscard;
    // Temporary framing memory is cleared: re-adding photo 2 starts default.
    await page
      .getByRole('button', { name: 'Gallery portrait two, Portraits, Add to reel', exact: true })
      .click();
    await waitUntil(async () => (await rowOrder(page)).length === 2, 5000);
    let reAddedFraming = null;
    try {
      await openFraming(page, 'Gallery portrait two');
      reAddedFraming = await readCanonical(page);
      await page.getByRole('button', { name: 'Cancel' }).click();
      await page
        .getByTestId('reel-framing-dialog')
        .waitFor({ state: 'detached', timeout: 10000 })
        .catch(() => undefined);
    } catch {
      reAddedFraming = null;
    }
    const memoryCleared =
      reAddedFraming !== null &&
      reAddedFraming.x === null &&
      reAddedFraming.y === null &&
      reAddedFraming.zoom === 1 &&
      !deepEq(reAddedFraming, gallery2Framing);
    state.mediaPutStatus = 200;
    const ok =
      putStarted &&
      activeTransfer &&
      dialogOpened &&
      keepEditing &&
      transferHeld &&
      keepBound &&
      keepAlt === 'Keep editing portrait' &&
      keepNoSave &&
      errorStateActive &&
      clearedAfterDiscard &&
      allUrlsRevokedAfterDiscard &&
      discardNoWrites &&
      memoryCleared &&
      state.siteSettingsPuts.length === sitePutsBefore;
    return {
      ok,
      detail: `put=${putStarted} active=${activeTransfer} dialog=${dialogOpened} keep=${keepEditing}/${transferHeld} bound=${keepBound} alt="${keepAlt}" noSave=${keepNoSave} error=${errorStateActive} cleared=${clearedAfterDiscard} revoked=${allUrlsRevokedAfterDiscard} noWrites=${discardNoWrites} memoryCleared=${memoryCleared} reAdded=${JSON.stringify(reAddedFraming)} old=${JSON.stringify(gallery2Framing)}`,
    };
  });

  // Case (#394 final review I4): a failed background reel read keeps the
  // mounted editor, open Gallery dialog/scroll and active upload's Cancel
  // controls (inline retry warning instead of a full error screen).
  await runGalleryCase('background-reel-read-error-keeps-dialog-and-upload', async () => {
    reset394Fixture();
    await page.setViewportSize({ width: 1280, height: 600 });
    state.galleryPhotos = makeGallerySet(25);
    state.staffReel = {
      rotationEnabled: false,
      frames: [galleryReelFrame(makeGalleryPhoto(1))],
    };
    await reloadSettings(page);
    await waitUntil(async () => (await galleryInlineTiles().count()) === 6, 8000);
    const opened = await openGalleryDialog();
    const loaded24 = await loadGalleryPagesUntil(24);
    await galleryGridScrollTo(300);
    await page.waitForTimeout(150);
    const scrollBefore = await galleryGridScrollTop();
    const readsBefore = state.reelReads;
    state.reelReadMode = 'fail';
    await page.evaluate(() => {
      window.dispatchEvent(new Event('visibilitychange'));
    });
    const tilesBefore = await galleryDialogTiles().count();
    const focusRead = await waitUntil(() => state.reelReads > readsBefore, 8000);
    const warningDuringDialog = await waitUntil(
      async () => (await page.getByText('The framing dialog keeps your unsaved work.').count()) > 0,
      25_000
    );
    const dialogSurvives = (await galleryDialog().count()) === 1;
    const tilesKept = (await galleryDialogTiles().count()) === tilesBefore && tilesBefore >= 24;
    const scrollKept = Math.abs((await galleryGridScrollTop()) - scrollBefore) <= 2;
    const editorMounted = (await page.locator('[data-testid="reel-upload"]').count()) === 1;
    await closeGalleryDialog();
    const rowsKept = (await rowOrder(page)).length === 1;
    const retry = section(page, 'homepage-reel').getByRole('button', {
      name: 'Retry',
      exact: true,
    });
    const retryShown = (await retry.count()) === 1;
    const readsBeforeRetry = state.reelReads;
    state.reelReadMode = 'ok';
    if (retryShown) await retry.click();
    const retried = await waitUntil(() => state.reelReads > readsBeforeRetry, 8000);
    const warningCleared = await waitUntil(
      async () =>
        (await page.getByText('The framing dialog keeps your unsaved work.').count()) === 0,
      4000
    );
    const galleryOk =
      opened &&
      loaded24 &&
      scrollBefore > 0 &&
      focusRead &&
      dialogSurvives &&
      tilesKept &&
      scrollKept &&
      warningDuringDialog &&
      editorMounted &&
      rowsKept &&
      retryShown &&
      retried &&
      warningCleared;

    reset394Fixture();
    state.galleryPhotos = [GALLERY_PHOTO, GALLERY_PHOTO_2];
    state.staffReel = {
      rotationEnabled: false,
      frames: [galleryReelFrame(GALLERY_PHOTO)],
    };
    await reloadSettings(page);
    await waitUntil(async () => (await rowOrder(page)).length === 1, 8000);
    state.mediaPutGate = mediaPutGate();
    const putsBefore = state.mediaPuts.length;
    await chooseReelFile(page, {
      name: 'background-error.jpg',
      mimeType: 'image/jpeg',
      buffer: JPEG,
    });
    const previewShown = await waitReelPreview(page);
    await fillReelAlt(page, 'Background error portrait');
    const addClicked = await clickReelAdd(page);
    const putHeld = await waitUntil(() => state.mediaPuts.length > putsBefore, 6000);
    const cancel = reelUpload(page).getByRole('button', { name: 'Cancel', exact: true });
    const transferringSeen = (await cancel.count()) === 1 && (await waitReelPreview(page));
    const uploadReadsBefore = state.reelReads;
    state.reelReadMode = 'fail';
    await page.evaluate(() => {
      window.dispatchEvent(new Event('visibilitychange'));
    });
    const uploadFocusRead = await waitUntil(() => state.reelReads > uploadReadsBefore, 8000);
    const uploadWarningSeen = await waitUntil(
      async () => (await page.getByText('The framing dialog keeps your unsaved work.').count()) > 0,
      25_000
    );
    const cancelRemains =
      (await cancel.count()) === 1 && (await cancel.isVisible()) && (await cancel.isEnabled());
    const uploadAreaKept =
      (await reelUpload(page).count()) === 1 &&
      (await waitReelPreview(page)) &&
      (await page
        .locator('#reelUploadAlt')
        .inputValue()
        .catch(() => null)) === 'Background error portrait';
    const transferStillHeld = state.mediaPuts.length === putsBefore + 1;
    const cancelClicked = await cancel
      .click()
      .then(() => true)
      .catch(() => false);
    const idleAfterCancel = await waitUploadIdle(page);
    state.mediaPutGate.release();
    state.mediaPutGate = null;
    await page.waitForTimeout(800);
    const staleAbsent =
      (await rowOrder(page)).length === 1 &&
      (await page.getByText('Background error portrait').count()) === 0 &&
      (await uploadText(page)).includes('Choose file');
    const uploadRetry = section(page, 'homepage-reel').getByRole('button', {
      name: 'Retry',
      exact: true,
    });
    state.reelReadMode = 'ok';
    const uploadReadsBeforeRetry = state.reelReads;
    if ((await uploadRetry.count()) > 0) await uploadRetry.click();
    const uploadRetried = await waitUntil(() => state.reelReads > uploadReadsBeforeRetry, 8000);
    const uploadWarningCleared = await waitUntil(
      async () =>
        (await page.getByText('The framing dialog keeps your unsaved work.').count()) === 0,
      4000
    );
    const uploadOk =
      previewShown &&
      addClicked &&
      putHeld &&
      transferringSeen &&
      uploadFocusRead &&
      uploadWarningSeen &&
      cancelRemains &&
      uploadAreaKept &&
      transferStillHeld &&
      cancelClicked &&
      idleAfterCancel &&
      staleAbsent &&
      uploadRetried &&
      uploadWarningCleared;
    await page.setViewportSize({ width: 1280, height: 900 });
    return {
      ok: galleryOk && uploadOk,
      detail: `gallery=${opened}/${loaded24}/${scrollBefore}/${focusRead}/${dialogSurvives}/${tilesKept}/${scrollKept}/${warningDuringDialog}/${editorMounted}/${rowsKept}/${retryShown}/${retried}/${warningCleared} upload=${previewShown}/${addClicked}/${putHeld}/${transferringSeen}/${uploadFocusRead}/${uploadWarningSeen}/${cancelRemains}/${uploadAreaKept}/${transferStillHeld}/${cancelClicked}/${idleAfterCancel}/${staleAbsent}/${uploadRetried}/${uploadWarningCleared}`,
    };
  });

  // ================= #394 settled verification matrix =================
  // 320 / 390 / desktop widths in light and dark, all seven scenarios,
  // keyboard-only actions, focus/label/scroll/overflow/framing audits and
  // representative screenshots into the fresh evidence directory.
  const MATRIX_CONFIGS = [
    { id: '320-light', width: 320, height: 720, theme: 'light' },
    { id: '320-dark', width: 320, height: 720, theme: 'dark' },
    { id: '390-light', width: 390, height: 844, theme: 'light' },
    { id: '390-dark', width: 390, height: 844, theme: 'dark' },
    { id: 'desktop-light', width: 1280, height: 900, theme: 'light' },
    { id: 'desktop-dark', width: 1280, height: 900, theme: 'dark' },
  ];
  const matrixActive = () =>
    page.evaluate(() => {
      const el = document.activeElement;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const dialog = el.closest('[role="dialog"],[role="alertdialog"]');
      const guard =
        el.hasAttribute('data-base-ui-focus-guard') ||
        Boolean(el.closest('[data-base-ui-focus-guard]'));
      return {
        tag: el.tagName,
        id: el.id || null,
        name: (el.getAttribute('aria-label') ?? el.textContent ?? '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 120),
        inDialog: Boolean(dialog) || guard,
        visible: rect.width > 0 && rect.height > 0,
        focusRing:
          (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 1) ||
          (style.boxShadow !== 'none' && style.boxShadow.length > 0),
      };
    });
  const matrixLayoutAudit = () =>
    page.evaluate(() => {
      const doc = document.documentElement;
      const topbar = document.querySelector('header.sticky.top-0');
      const sections = [...document.querySelectorAll('section[data-settings-section]')].map(
        (el) => {
          const rect = el.getBoundingClientRect();
          return {
            key: el.getAttribute('data-settings-section'),
            left: Math.round(rect.left),
            right: Math.round(rect.right),
          };
        }
      );
      return {
        innerWidth: window.innerWidth,
        scrollWidth: doc.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        noHorizontalOverflow:
          doc.scrollWidth <= window.innerWidth + 1 &&
          document.body.scrollWidth <= window.innerWidth + 1,
        sectionsFit:
          sections.length === 2 &&
          sections.every((s) => s.left >= -1 && s.right <= window.innerWidth + 1),
        dark: doc.classList.contains('dark'),
        topbarBottom: topbar ? Math.round(topbar.getBoundingClientRect().bottom) : null,
        bodyBg: getComputedStyle(document.body).backgroundColor,
      };
    });
  const matrixLabelsOk = async () => {
    const checks = [
      section(page, 'site').getByRole('heading', { name: 'Site', exact: true }),
      section(page, 'homepage-reel').getByRole('heading', {
        name: 'Homepage Reel',
        exact: true,
      }),
      page.getByLabel('Brand name', { exact: true }),
      page.getByRole('heading', { name: 'Upload to Reel', exact: true }),
      page.getByRole('heading', { name: 'Choose from Gallery', exact: true }),
      sectionButton(page, 'site', 'Save'),
      sectionButton(page, 'site', 'Discard'),
      sectionButton(page, 'homepage-reel', 'Save'),
      sectionButton(page, 'homepage-reel', 'Discard'),
    ];
    for (const locator of checks) {
      if ((await locator.count()) === 0) return false;
      if (!(await locator.first().isVisible())) return false;
    }
    return true;
  };
  const matrixRowLayoutAudit = () =>
    page.evaluate(() => {
      const rows = [...document.querySelectorAll('[data-reel-row]')].map((row) => {
        const rowRect = row.getBoundingClientRect();
        const rect = (el) => {
          const r = el.getBoundingClientRect();
          return {
            left: r.left,
            top: r.top,
            right: r.right,
            bottom: r.bottom,
            width: r.width,
            height: r.height,
          };
        };
        const intersects = (a, b) =>
          a.left < b.right - 1 &&
          a.right > b.left + 1 &&
          a.top < b.bottom - 1 &&
          a.bottom > b.top + 1;
        const title = row.querySelector('[data-reel-title]');
        const adjust = [...row.querySelectorAll('button')].find((button) =>
          (button.textContent ?? '').includes('Adjust framing')
        );
        const alt = row.querySelector('input[id^="reelAlt-"]');
        const actions = row.querySelector('[data-reel-actions]');
        const controls = [
          ...row.querySelectorAll('button, input:not([type="file"]), textarea'),
        ].filter((el) => el.getBoundingClientRect().width > 0);
        const titleRect = title ? rect(title) : null;
        const adjustRect = adjust ? rect(adjust) : null;
        const altRect = alt ? rect(alt) : null;
        const actionsRect = actions ? rect(actions) : null;
        const insideRow = (r) => r.left >= rowRect.left - 1 && r.right <= rowRect.right + 1;
        return {
          hasTitle: Boolean(title),
          titleWidth: Math.round(titleRect?.width ?? 0),
          titleInside: titleRect ? insideRow(titleRect) : false,
          hasAdjust: Boolean(adjust),
          adjustWidth: Math.round(adjustRect?.width ?? 0),
          adjustInside: adjustRect ? insideRow(adjustRect) : false,
          adjustNotClipped: adjust ? adjust.scrollWidth <= adjust.clientWidth + 1 : false,
          hasAlt: Boolean(alt),
          altWidth: Math.round(altRect?.width ?? 0),
          altInside: altRect ? insideRow(altRect) : false,
          actionsInside: actionsRect ? insideRow(actionsRect) : false,
          actionsSeparate: actionsRect && titleRect ? !intersects(actionsRect, titleRect) : false,
          controlsInside: controls.every((control) => insideRow(rect(control))),
          rowOverflow: row.scrollWidth > row.clientWidth + 1,
        };
      });
      const hasAltRow = rows.some((row) => row.hasAlt);
      const ok =
        rows.length >= 2 &&
        rows.every(
          (row) =>
            row.hasTitle &&
            row.titleWidth >= 80 &&
            row.titleInside &&
            row.hasAdjust &&
            row.adjustWidth >= 100 &&
            row.adjustInside &&
            row.adjustNotClipped &&
            row.actionsInside &&
            row.actionsSeparate &&
            row.controlsInside &&
            !row.rowOverflow
        ) &&
        hasAltRow &&
        rows.filter((row) => row.hasAlt).every((row) => row.altWidth >= 150 && row.altInside);
      return { ok, rows };
    });
  // #394 final review I6: every matrix action reaches its target by actual
  // Tab / Shift+Tab navigation from the current focus, never programmatic
  // element.focus(). Tagging the target lets the browser report which tab
  // stop actually received focus after each real key press.
  let matrixTabTokenSeq = 0;
  const matrixFocusByTab = async (locator, maxSteps = 160) => {
    if ((await locator.count()) === 0) return false;
    const target = locator.first();
    if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) {
      return true;
    }
    const token = `probe-tab-${++matrixTabTokenSeq}`;
    const tagged = await target
      .evaluate((el, value) => {
        el.setAttribute('data-probe-tab-target', value);
        return true;
      }, token)
      .catch(() => false);
    if (!tagged) return false;
    const isAtTarget = () =>
      page.evaluate((value) => {
        const active = document.activeElement;
        return Boolean(active && active.getAttribute('data-probe-tab-target') === value);
      }, token);
    try {
      const plan = await page.evaluate((value) => {
        const targetEl = document.querySelector(`[data-probe-tab-target="${value}"]`);
        if (!targetEl) return null;
        const active = document.activeElement;
        const dialog = targetEl.closest('[role="dialog"]');
        const openDialog = [...document.querySelectorAll('[role="dialog"]')].find(
          (candidate) => candidate.getBoundingClientRect().width > 0
        );
        const scope = dialog ?? openDialog ?? document;
        const selector =
          'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
        const focusables = [...scope.querySelectorAll(selector)].filter((el) => {
          if (el.closest('[inert]') || el.getAttribute('aria-hidden') === 'true') return false;
          const rect = el.getBoundingClientRect();
          if (rect.width <= 0 && rect.height <= 0) return false;
          const style = getComputedStyle(el);
          return style.display !== 'none' && style.visibility !== 'hidden';
        });
        const targetIndex = focusables.indexOf(targetEl);
        const activeIndex = focusables.indexOf(active);
        if (targetIndex < 0 || activeIndex < 0) {
          return { targetIndex, activeIndex, steps: null };
        }
        const count = focusables.length;
        const forward = (targetIndex - activeIndex + count) % count;
        const backward = (activeIndex - targetIndex + count) % count;
        return {
          targetIndex,
          activeIndex,
          steps:
            forward <= backward
              ? { key: 'Tab', count: forward }
              : { key: 'Shift+Tab', count: backward },
        };
      }, token);
      if (!plan || plan.targetIndex < 0) return false;
      if (plan.steps && plan.steps.count > 0) {
        for (let step = 0; step < plan.steps.count; step += 1) {
          await page.keyboard.press(plan.steps.key);
        }
        if (await isAtTarget()) return true;
      }
      const directions =
        plan.steps?.key === 'Shift+Tab' ? ['Shift+Tab', 'Tab'] : ['Tab', 'Shift+Tab'];
      for (const key of directions) {
        for (let step = 0; step < maxSteps; step += 1) {
          await page.keyboard.press(key);
          if (await isAtTarget()) return true;
        }
      }
      return false;
    } finally {
      await target
        .evaluate((el) => el.removeAttribute('data-probe-tab-target'))
        .catch(() => undefined);
    }
  };
  const matrixKeyboardPress = async (locator, key = 'Enter') => {
    if ((await locator.count()) === 0) return false;
    const focused = await matrixFocusByTab(locator);
    if (!focused) return false;
    await page.waitForTimeout(30);
    await page.keyboard.press(key);
    return true;
  };
  const matrixKeyboardType = async (locator, text) => {
    if ((await locator.count()) === 0) return false;
    const focused = await matrixFocusByTab(locator);
    if (!focused) return false;
    await page.keyboard.press('Control+A');
    await page.keyboard.type(text);
    return true;
  };
  const matrixChooseFileKeyboard = async (trigger, file) => {
    if ((await trigger.count()) === 0) return false;
    for (const key of ['Enter', 'Space']) {
      const focused = await matrixFocusByTab(trigger);
      if (!focused) continue;
      await page.waitForTimeout(80);
      const stillFocused = await trigger
        .first()
        .evaluate((el) => el === document.activeElement)
        .catch(() => false);
      if (!stillFocused) continue;
      try {
        const [chooser] = await Promise.all([
          page.waitForEvent('filechooser', { timeout: 3000 }),
          page.keyboard.press(key),
        ]);
        await chooser.setFiles(file);
        return true;
      } catch {
        await page.waitForTimeout(200);
      }
    }
    return false;
  };
  const matrixSelectSiteTabKeyboard = async () => {
    const tab = page
      .getByRole('group', { name: 'Settings sections' })
      .getByRole('button', { name: 'Site', exact: true });
    if (!(await matrixFocusByTab(tab))) return false;
    await page.keyboard.press('Enter');
    return true;
  };
  const matrixOpenGalleryDialog = async () => {
    const trigger = galleryTrigger();
    if ((await trigger.count()) === 0) return false;
    if (!(await matrixFocusByTab(trigger))) return false;
    await page.keyboard.press('Enter');
    return page
      .getByTestId('reel-gallery-dialog')
      .waitFor({ timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
  };
  const matrixReload = async (config) => {
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await page.waitForTimeout(150);
    let rendered = false;
    for (let attempt = 0; attempt < 2 && !rendered; attempt += 1) {
      await page.reload({ waitUntil: 'networkidle', timeout: 60_000 });
      await page.waitForTimeout(200);
      await matrixSelectSiteTabKeyboard().catch(() => undefined);
      rendered = await page
        .getByRole('heading', { name: 'Upload to Reel' })
        .waitFor({ timeout: 12_000 })
        .then(() => true)
        .catch(() => false);
    }
    if (!rendered) throw new Error('matrix settings screen did not render after reload');
    await page
      .waitForFunction(
        () => {
          const picker = document.querySelector('[data-testid="reel-gallery-picker"]');
          return picker && !(picker.textContent ?? '').includes('Loading Gallery photos…');
        },
        undefined,
        { timeout: 12_000 }
      )
      .catch(() => undefined);
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await page.waitForTimeout(250);
    const isDark = () => page.evaluate(() => document.documentElement.classList.contains('dark'));
    if ((await isDark()) !== (config.theme === 'dark')) {
      const toggle = page.getByRole('button', { name: 'Toggle theme', exact: true });
      if (!(await matrixFocusByTab(toggle))) {
        throw new Error('matrix could not tab to the theme toggle');
      }
      await page.keyboard.press('Enter');
      await waitUntil(async () => (await isDark()) === (config.theme === 'dark'), 4000);
      await page.waitForTimeout(120);
    }
    return { dark: await isDark(), themeOk: (await isDark()) === (config.theme === 'dark') };
  };
  const matrixStart = async (config, setup) => {
    await page.setViewportSize({ width: config.width, height: config.height });
    reset394Fixture();
    if (setup) setup();
    const theme = await matrixReload(config);
    return { ...theme, audit: await matrixLayoutAudit() };
  };
  const matrixReadFraming = async (title) => {
    const trigger = page.getByRole('button', {
      name: `Adjust framing for ${title}`,
      exact: true,
    });
    if (!(await matrixFocusByTab(trigger))) {
      throw new Error(`matrix could not tab to Adjust framing for ${title}`);
    }
    await page.keyboard.press('Enter');
    await page.getByTestId('reel-framing-dialog').waitFor({ timeout: 10_000 });
    await page.locator('#reel-framing-cropper').waitFor({ timeout: 10_000 });
    const canonical = await readCanonical(page);
    await page.keyboard.press('Escape');
    await page
      .getByTestId('reel-framing-dialog')
      .waitFor({ state: 'detached', timeout: 10_000 })
      .catch(() => undefined);
    return canonical;
  };
  const matrixDialogGeometry = (testId) =>
    page.evaluate((tid) => {
      const el = document.querySelector(`[data-testid="${tid}"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const grid = el.querySelector('[data-testid="reel-gallery-grid"]');
      const gridStyle = grid ? getComputedStyle(grid) : null;
      return {
        inViewport:
          r.left >= -1 &&
          r.top >= -1 &&
          r.right <= window.innerWidth + 1 &&
          r.bottom <= window.innerHeight + 1,
        rect: {
          left: Math.round(r.left),
          top: Math.round(r.top),
          right: Math.round(r.right),
          bottom: Math.round(r.bottom),
        },
        gridScrollable: grid ? grid.scrollHeight > grid.clientHeight + 1 : false,
        gridOverflowY: gridStyle?.overflowY ?? null,
        gridOverscroll: gridStyle?.overscrollBehaviorY ?? null,
        gridScrollHeight: grid?.scrollHeight ?? 0,
        gridClientHeight: grid?.clientHeight ?? 0,
        windowScrollY: Math.round(window.scrollY),
      };
    }, testId);
  const matrixAlertGeometry = () => alertDialogAudit(page);
  const matrixScrollGridKeyboard = async () => {
    const grid = galleryDialog().getByTestId('reel-gallery-grid');
    if (!(await matrixFocusByTab(grid))) {
      throw new Error('matrix could not tab to the gallery grid');
    }
    await page.waitForTimeout(100);
    for (let attempt = 0; attempt < 8 && (await galleryGridScrollTop()) <= 1; attempt += 1) {
      await page.keyboard.press('PageDown');
      await page.waitForTimeout(150);
    }
    for (let attempt = 0; attempt < 20 && (await galleryGridScrollTop()) <= 1; attempt += 1) {
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(50);
    }
    let previous = await galleryGridScrollTop();
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await page.waitForTimeout(120);
      const current = await galleryGridScrollTop();
      if (current === previous) return current;
      previous = current;
    }
    return previous;
  };
  const dispatchReelDropSized = (specs) =>
    page.evaluate((payload) => {
      const drop = document.querySelector('[data-testid="reel-upload-drop"]');
      if (!drop) return false;
      const dt = new DataTransfer();
      for (const item of payload) {
        let bytes;
        if (item.base64) {
          const raw = Uint8Array.from(atob(item.base64), (ch) => ch.charCodeAt(0));
          const total = item.size ?? raw.length;
          bytes = new Uint8Array(total);
          bytes.set(raw.subarray(0, Math.min(raw.length, total)));
        } else {
          bytes = new Uint8Array(item.size ?? 0);
        }
        dt.items.add(new File([bytes], item.name, { type: item.mimeType }));
      }
      drop.dispatchEvent(
        new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt })
      );
      drop.dispatchEvent(
        new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })
      );
      return true;
    }, specs);

  // Observe the landing *before* any more keyboard navigation. These cases
  // used to fall through to body because the fifth slot disables Choose file.
  const matrixFocused = (target) =>
    target.evaluate((el) => el === document.activeElement).catch(() => false);
  const matrixFifthFocus = async (config, action) => {
    const photos = makeGallerySet(7);
    const start = await matrixStart(config, () => {
      state.galleryPhotos = photos;
      state.staffReel = {
        rotationEnabled: false,
        frames: photos.slice(0, 4).map(galleryReelFrame),
      };
    });
    const before = [
      state.saves.length,
      state.siteSettingsPuts.length,
      state.reelPuts,
      state.galleryWrites,
    ];
    const transfers = state.mediaPuts.length;
    const presigns = state.presigns.length;
    const upload = reelUpload(page);
    const choose = upload.getByRole('button', { name: 'Choose file', exact: true });
    const cancel = upload.getByRole('button', { name: 'Cancel', exact: true });
    const add = upload.getByRole('button', { name: 'Add to reel', exact: true });
    const alt = page.locator('#reelUploadAlt');
    const chosen = await matrixChooseFileKeyboard(choose, {
      name: 'fifth.jpg',
      mimeType: 'image/jpeg',
      buffer: JPEG,
    });
    const preview = chosen && (await waitReelPreview(page)) && (await matrixFocused(alt));
    if (!preview) throw new Error('Fifth preview did not focus Alt text');
    await page.keyboard.type('Fifth portrait');
    await page.keyboard.press('Tab');
    const tabCancel = await matrixFocused(cancel);
    await page.keyboard.press('Tab');
    const tabAdd = await matrixFocused(add);
    if (!tabCancel || !tabAdd) throw new Error(`Invalid preview order: ${tabCancel}/${tabAdd}`);
    const fifth = page.locator('[data-reel-row]').nth(4);
    const message = upload.getByText('The reel is full. Remove a reel photo to upload another.', {
      exact: true,
    });
    const framing = fifth.getByRole('button', {
      name: 'Adjust framing for Fifth portrait',
      exact: true,
    });
    if (action === 'cancel') {
      const picked = await matrixKeyboardPress(galleryInlineTile(photos[4].id));
      await fifth.waitFor();
      if (!picked || !(await add.isDisabled()) || !(await matrixKeyboardPress(cancel))) {
        throw new Error('Gallery did not take the last slot with Cancel available');
      }
    } else {
      const gate = mediaPutGate();
      state.mediaPutGate = gate;
      try {
        await page.keyboard.press('Enter');
        const held = await waitUntil(() => state.mediaPuts.length > transfers, 6000);
        if (!held || !(await matrixFocused(cancel)))
          throw new Error('No focused Cancel during transfer');
        if (action === 'leave') {
          await page.keyboard.press('Tab');
          if (!(await matrixFocused(galleryTrigger())))
            throw new Error('Could not Tab to See more');
        }
      } finally {
        gate.release();
        state.mediaPutGate = null;
      }
    }
    await choose.waitFor();
    await page.waitForTimeout(150);
    const landed = await matrixActive();
    const target = action === 'cancel' ? message : action === 'leave' ? galleryTrigger() : framing;
    const correct = await matrixFocused(target);
    const inView = await target.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const header = el.closest('section').querySelector('[data-section-actions]');
      return rect.top >= header.getBoundingClientRect().bottom && rect.bottom <= innerHeight;
    });
    await capture(page, `matrix-${config.id}-fifth-${action}.png`);
    const idleFull =
      (await choose.isDisabled()) &&
      (await reelUploadInput(page).isDisabled()) &&
      (await message.isVisible()) &&
      (await rowOrder(page)).length === 5 &&
      (action === 'cancel' ||
        ((await framing.isEnabled()) &&
          (await fifth.getAttribute('data-reel-row')).startsWith('reel-upload:')));
    // A programmatic capacity stop isn't a new entry in sequential order.
    await page.keyboard.press('Tab');
    const forward = await matrixFocused(
      action === 'bind'
        ? fifth.locator('[data-focus-target="up"]')
        : action === 'cancel'
          ? galleryTrigger()
          : galleryInlineTile(photos[0].id)
    );
    await page.keyboard.press('Shift+Tab');
    const backward = await matrixFocused(
      action === 'cancel' ? fifth.locator('[data-focus-target="remove"]') : target
    );
    const noWrites = deepEq(before, [
      state.saves.length,
      state.siteSettingsPuts.length,
      state.reelPuts,
      state.galleryWrites,
    ]);
    const count = action === 'cancel' ? 0 : 1;
    const staged =
      state.mediaPuts.length - transfers === count && state.presigns.length - presigns === count;
    const audit = await matrixLayoutAudit();
    return {
      ok:
        start.themeOk &&
        audit.noHorizontalOverflow &&
        idleFull &&
        correct &&
        inView &&
        landed?.focusRing &&
        forward &&
        backward &&
        noWrites &&
        staged,
      detail: `active=${JSON.stringify(landed)} full=${idleFull} correct=${correct} visible=${inView} tab=${forward}/${backward} noWrites=${noWrites} staged=${staged}`,
    };
  };

  // Roomy B: measure rendered children, not Tailwind classes. The final
  // phone override in the reviewed prototype also makes the dialog two-up.
  const matrixRoomy = async (config) => {
    const photos = makeGallerySet(12);
    photos[1].title = 'The Santos family at sunset on the Dipolog waterfront';
    const start = await matrixStart(config, () => {
      state.galleryPhotos = photos;
      state.staffReel = {
        rotationEnabled: false,
        frames: photos.slice(0, 3).map(galleryReelFrame),
      };
    });
    const phone = config.width < 768;
    const wide = config.width >= 1120;
    const reel = section(page, 'homepage-reel');
    const captureFrom = async (locator, name) => {
      if (!evidenceDirArg) return;
      await locator.evaluate(async (el) => {
        const section = el.closest('section');
        const actions = section.querySelector('[data-section-actions]');
        const start = el === actions ? section : el;
        window.scrollBy(
          0,
          start.getBoundingClientRect().top - 56 - (el === actions ? 0 : actions.offsetHeight + 8)
        );
        // Let the incoming sticky actions paint after the section handoff.
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      });
      await capture(page, `matrix-${config.id}-roomy-${name}.png`);
    };
    const columns = (tiles) =>
      tiles.evaluateAll((items) => {
        const bounds = items.map((item) => item.getBoundingClientRect());
        return bounds.filter(
          (r) => r.width > 0 && r.height > 0 && Math.abs(r.top - bounds[0].top) < 1
        ).length;
      });
    const layout = await page.evaluate(() => {
      const box = (el) => el?.getBoundingClientRect();
      const actions = [...document.querySelectorAll('[data-section-actions]')].map((bar) => {
        const [discard, save] = [...bar.querySelectorAll('button')].map(box);
        const title = box(bar.querySelector('h2'));
        const status = box(bar.querySelector('[role="status"]'));
        return {
          wrap:
            discard.top > title.bottom &&
            Math.abs(save.width - discard.width) < 1 &&
            Math.abs(discard.left - box(bar).left) < 1 &&
            Math.abs(save.right - box(bar).right) < 1,
          stacked:
            status.top > title.bottom && discard.top < status.bottom && discard.left > title.right,
          width: Math.min(discard.width, save.width),
          height: Math.min(discard.height, save.height),
          padding: parseFloat(getComputedStyle(bar).paddingTop),
        };
      });
      const row = box(document.querySelector('[data-reel-row]'));
      const lead = box(document.querySelector('[data-reel-lead] img')?.parentElement);
      const summary = box(document.querySelector('[data-reel-arrange]'));
      const thumb = box(document.querySelector('[data-reel-row] img')?.parentElement);
      const drop = document.querySelector('[data-testid="reel-upload-drop"]');
      const icon = box(drop.querySelector('svg'));
      const choose = box(drop.querySelector('button'));
      const description = box(drop.querySelector('p'));
      const grid = document.querySelector('[data-testid="reel-gallery-inline"]');
      return {
        actions,
        thumb: thumb?.width,
        clamp: getComputedStyle(document.querySelector('[data-reel-title]')).webkitLineClamp,
        leadWidth: lead?.width,
        leadHeight: lead?.height,
        leadRatio: lead?.width / summary?.width,
        gap: row.left - lead?.right,
        single: Math.abs(row.width - summary?.width) < 1,
        centered:
          icon.bottom < description.top &&
          description.bottom < choose.top &&
          Math.abs((choose.left + choose.right - icon.left - icon.right) / 2) < 1,
        chooseHeight: choose.height,
        gridGap: parseFloat(getComputedStyle(grid).columnGap),
      };
    });
    const actionsOk =
      layout.actions.length === 2 &&
      layout.actions.every(
        (bar) =>
          bar.width >= 94 &&
          bar.height >= (phone ? 44 : 40) &&
          (phone ? bar.wrap && bar.padding === 13 : bar.stacked && bar.padding === 16)
      );
    const arrangeOk =
      (wide
        ? Math.abs(layout.leadRatio - 0.32) < 0.001 &&
          Math.abs(layout.leadWidth - (layout.leadHeight * 4) / 3) < 1 &&
          Math.abs(layout.gap - 24) < 1
        : layout.single && layout.leadWidth === 0) &&
      layout.thumb === (config.width < 370 ? 82 : phone ? 90 : 100) &&
      layout.clamp === '2';
    await captureFrom(section(page, 'site').locator('[data-section-actions]'), 'site');
    await captureFrom(reel.locator('[data-section-actions]'), 'list');
    await captureFrom(reelUpload(page), 'upload');
    await captureFrom(galleryPicker(), 'gallery');
    const inline = await columns(galleryInlineTiles());
    const inlineOk =
      (await galleryInlineTiles().count()) === 6 &&
      inline === (wide ? 3 : 2) &&
      layout.gridGap === (phone ? 14 : 16) &&
      (await galleryTrigger().isVisible());
    if (!(await matrixOpenGalleryDialog())) throw new Error('No Roomy Gallery dialog');
    await galleryDialogTiles().first().waitFor();
    await page.waitForTimeout(150);
    const dialog = await columns(galleryDialogTiles());
    const dialogOk = dialog === (phone ? 2 : wide ? 4 : 3);
    await capture(page, `matrix-${config.id}-roomy-dialog.png`);
    await page.keyboard.press('Escape');
    await galleryDialog().waitFor({ state: 'detached' });
    const returned = await waitUntil(galleryTriggerFocused, 3000);
    const choose = reelUpload(page).getByRole('button', { name: 'Choose file', exact: true });
    const chosen = await matrixChooseFileKeyboard(choose, {
      name: 'evening-portrait.jpg',
      mimeType: 'image/jpeg',
      buffer: JPEG,
    });
    if (!chosen || !(await waitReelPreview(page))) throw new Error('No Roomy JPG preview');
    const preview = await reelUpload(page).evaluate((upload) => {
      const figure = upload.querySelector('figure');
      const image = figure.querySelector('img').parentElement.getBoundingClientRect();
      const detail = figure.parentElement;
      const style = getComputedStyle(detail);
      const width =
        detail.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      return { ratio: image.width / width, height: image.height };
    });
    const uploadOk =
      layout.centered &&
      layout.chooseHeight >= (phone ? 44 : 40) &&
      Math.abs(preview.ratio - (phone ? 1 : 0.29)) < 0.001 &&
      preview.height === (phone ? 176 : 210);
    if (!(await matrixFocused(page.locator('#reelUploadAlt'))))
      throw new Error('Unfocused preview');
    await page.keyboard.type('A photographer holding her camera at dusk.');
    await captureFrom(reelUpload(page), 'preview');
    const cancelled = await matrixKeyboardPress(
      reelUpload(page).getByRole('button', { name: 'Cancel' })
    );
    const back = cancelled && (await waitUploadIdle(page)) && (await matrixFocused(choose));
    return {
      ok:
        start.themeOk &&
        start.audit.noHorizontalOverflow &&
        start.audit.sectionsFit &&
        actionsOk &&
        arrangeOk &&
        inlineOk &&
        dialogOk &&
        returned &&
        uploadOk &&
        back,
      detail: `actions=${actionsOk} arrange=${arrangeOk} inline=${inline}/${inlineOk} dialog=${dialog}/${dialogOk} upload=${uploadOk} focus=${returned}/${back} layout=${JSON.stringify(layout)} preview=${JSON.stringify(preview)}`,
    };
  };

  await runGalleryCase('matrix-tablet-light-roomy', () =>
    matrixRoomy({ id: 'tablet-light', width: 900, height: 900, theme: 'light' })
  );
  for (const config of MATRIX_CONFIGS) {
    await runGalleryCase(`matrix-${config.id}-roomy`, () => matrixRoomy(config));
    for (const action of ['bind', 'cancel', 'leave']) {
      await runGalleryCase(`matrix-${config.id}-keyboard-fifth-${action}`, () =>
        matrixFifthFocus(config, action)
      );
    }
    await runGalleryCase(
      `matrix-${config.id}-keyboard-sticky-independent-reset-framing`,
      async () => {
        const framedGallery = { x: 0.25, y: 0.4, zoom: 1.5 };
        const framedReel = { x: 0.8, y: 0.2, zoom: 2 };
        const MATRIX_REEL_ID = '00000000-0000-4000-8000-0000000f9001';
        const start = await matrixStart(config, () => {
          state.galleryPhotos = [GALLERY_PHOTO, GALLERY_PHOTO_2];
          state.staffReel = {
            rotationEnabled: false,
            frames: [
              { ...galleryReelFrame(GALLERY_PHOTO), framing: framedGallery },
              {
                id: MATRIX_REEL_ID,
                photoUrl: `${fixtureOrigin}/images/reel-matrix.jpg`,
                title: 'Matrix reel photo',
                isPublic: true,
                source: 'reel-only',
                framing: framedReel,
              },
            ],
          };
        });
        const initialAudit = await matrixLayoutAudit();
        const labelsInitial = await matrixLabelsOk();

        // Scenario 1: sticky handoff; Site-only dirty keeps Reel clean, and the
        // Site draft/indicator survives scrolling to Reel and back.
        const brand = section(page, 'site').getByLabel('Brand name', { exact: true });
        await matrixKeyboardType(brand, `Matrix ${config.id} Site`);
        const siteDirty = (await sectionStatus(page, 'site')) === 'Unsaved changes';
        const reelClean = (await sectionStatus(page, 'homepage-reel')) === 'Saved';
        const reelSaveDisabled = await sectionButton(page, 'homepage-reel', 'Save').isDisabled();
        const reelDiscardDisabled = await sectionButton(
          page,
          'homepage-reel',
          'Discard'
        ).isDisabled();
        const geometry = await page.evaluate(() => {
          const site = document.querySelector('section[data-settings-section="site"]');
          const reel = document.querySelector('section[data-settings-section="homepage-reel"]');
          if (!site || !reel) return null;
          return {
            siteTop: site.getBoundingClientRect().top + window.scrollY,
            reelTop: reel.getBoundingClientRect().top + window.scrollY,
          };
        });
        const stickySite = geometry ? await stickyAt(geometry.siteTop + 140) : null;
        const stickyReel = geometry ? await stickyAt(geometry.reelTop + 140) : null;
        await capture(page, `matrix-${config.id}-sticky.png`);
        const stickyBack = geometry ? await stickyAt(geometry.siteTop + 140) : null;
        const stickyOk =
          activeTitle(stickySite) === 'Site' &&
          activeTitle(stickyReel) === 'Homepage Reel' &&
          activeTitle(stickyBack) === 'Site' &&
          stickySite?.headers.length === 2 &&
          stickyReel?.headers.length === 2;
        const brandAfterScroll = await brand.inputValue().catch(() => null);
        const siteDraftHeld =
          brandAfterScroll === `Matrix ${config.id} Site` &&
          (await sectionStatus(page, 'site')) === 'Unsaved changes' &&
          (await sectionStatus(page, 'homepage-reel')) === 'Saved' &&
          reelSaveDisabled &&
          reelDiscardDisabled;
        const auditSticky = await matrixLayoutAudit();
        const rowLayout = await matrixRowLayoutAudit();
        const rowLayoutOk = rowLayout.ok;
        await page
          .locator('[data-reel-row]')
          .first()
          .scrollIntoViewIfNeeded()
          .catch(() => undefined);
        await capture(page, `matrix-${config.id}-rows.png`);
        await page.evaluate(() => window.scrollTo(0, 0)).catch(() => undefined);

        // Scenario 2: dirty both, save Site only (Reel edits/indicator stay),
        // then reorder and a failed Reel Save preserves draft/order/framing.
        await matrixKeyboardPress(
          page.getByRole('button', {
            name: 'Gallery portrait two, Portraits, Add to reel',
            exact: true,
          })
        );
        const reelAdded = await waitUntil(
          async () => (await rowOrder(page)).includes(`gallery:${GALLERY_PHOTO_2_ID}`),
          5000
        );
        const bothDirty =
          reelAdded &&
          (await sectionStatus(page, 'site')) === 'Unsaved changes' &&
          (await sectionStatus(page, 'homepage-reel')) === 'Unsaved changes';
        const sitePutsBefore = state.siteSettingsPuts.length;
        const reelPutsBefore = state.reelPuts;
        const siteSavePressed = await matrixKeyboardPress(sectionButton(page, 'site', 'Save'));
        const siteSaved = await waitUntil(
          () => state.siteSettingsPuts.length === sitePutsBefore + 1,
          6000
        );
        await page.waitForTimeout(250);
        const independentSaveOk =
          siteSavePressed &&
          siteSaved &&
          state.reelPuts === reelPutsBefore &&
          (await sectionStatus(page, 'site')) === 'Saved' &&
          (await sectionStatus(page, 'homepage-reel')) === 'Unsaved changes' &&
          (await rowOrder(page)).includes(`gallery:${GALLERY_PHOTO_2_ID}`);
        const framedGalleryBefore = await matrixReadFraming('Gallery portrait');
        const framedReelBefore = await matrixReadFraming('Matrix reel photo');
        const orderBeforeMove = await rowOrder(page);
        await matrixKeyboardPress(
          page.getByRole('button', { name: 'Move Gallery portrait down', exact: true })
        );
        const moved = await waitUntil(
          async () => !deepEq(await rowOrder(page), orderBeforeMove),
          4000
        );
        const orderAfterMove = await rowOrder(page);
        const framedGalleryMove = await matrixReadFraming('Gallery portrait');
        const framedReelMove = await matrixReadFraming('Matrix reel photo');
        const framingReorderOk =
          moved &&
          sameCanonical(framedGalleryBefore, framedGalleryMove) &&
          sameCanonical(framedReelBefore, framedReelMove);
        const publicBeforeFail = await fixtureJson('/api/v1/home-reel');
        const reelPutsBeforeFail = state.reelPuts;
        state.saveMode = 'fail';
        await matrixKeyboardPress(sectionButton(page, 'homepage-reel', 'Save'));
        const failedSaveAnswered = await waitUntil(
          async () =>
            state.reelPuts === reelPutsBeforeFail + 1 &&
            (await waitForBodyText(page, 'Fixture forced pre-commit failure.', 5000)),
          7000
        );
        const publicAfterFail = await fixtureJson('/api/v1/home-reel');
        const failDraftOk =
          failedSaveAnswered &&
          deepEq(await rowOrder(page), orderAfterMove) &&
          (await sectionStatus(page, 'homepage-reel')) === 'Unsaved changes' &&
          (await sectionStatus(page, 'site')) === 'Saved' &&
          deepEq(publicAfterFail, publicBeforeFail);
        const framedGalleryFail = await matrixReadFraming('Gallery portrait');
        const framedReelFail = await matrixReadFraming('Matrix reel photo');
        const framingFailOk =
          sameCanonical(framedGalleryBefore, framedGalleryFail) &&
          sameCanonical(framedReelBefore, framedReelFail);
        state.saveMode = 'complete';

        // Scenario 3: a failed upload preview/error is active; Discard confirm
        // Keep editing holds draft, confirm restores order/framing and clears
        // previews/errors without touching Gallery photos.
        const galleryBeforeDiscard = await gallerySnapshot();
        const galleryWritesBeforeDiscard = state.galleryWrites;
        const chooserAtDiscard = await matrixChooseFileKeyboard(
          reelUpload(page).getByRole('button', { name: 'Choose file', exact: true }),
          { name: 'matrix-discard.jpg', mimeType: 'image/jpeg', buffer: JPEG }
        );
        const previewBeforeDiscard = await waitReelPreview(page);
        await matrixKeyboardType(page.locator('#reelUploadAlt'), 'Matrix discard error');
        state.mediaPutStatus = 500;
        await matrixKeyboardPress(
          reelUpload(page).getByRole('button', { name: 'Add to reel', exact: true })
        );
        const uploadErrorShown = await waitUntil(
          async () => ((await reelUpload(page).innerText()) ?? '').includes('Upload failed: 500'),
          8000
        );
        state.mediaPutStatus = 200;
        const draftBeforeDiscard = await rowOrder(page);
        await matrixKeyboardPress(sectionButton(page, 'homepage-reel', 'Discard'));
        const discardDialogOpen = await page
          .getByRole('alertdialog')
          .waitFor({ timeout: 5000 })
          .then(() => true)
          .catch(() => false);
        await page.waitForTimeout(450);
        const discardGeometry = await matrixAlertGeometry();
        const discardFocus = await matrixActive();
        await capture(page, `matrix-${config.id}-discard-confirm.png`);
        const keepPressed = await matrixKeyboardPress(
          page.getByRole('alertdialog').getByRole('button', { name: 'Keep editing', exact: true })
        );
        const keptDialogClosed = await page
          .getByRole('alertdialog')
          .waitFor({ state: 'detached', timeout: 10_000 })
          .then(() => true)
          .catch(() => false);
        await page.waitForTimeout(200);
        const keptRowOrder = deepEq(await rowOrder(page), draftBeforeDiscard);
        const keptStatus = (await sectionStatus(page, 'homepage-reel')) === 'Unsaved changes';
        const keptPreview = await waitReelPreview(page);
        const keptError = ((await reelUpload(page).innerText()) ?? '').includes(
          'Upload failed: 500'
        );
        const keptDraft =
          keptDialogClosed && keptRowOrder && keptStatus && keptPreview && keptError;
        await matrixKeyboardPress(sectionButton(page, 'homepage-reel', 'Discard'));
        await page.getByRole('alertdialog').waitFor({ timeout: 5000 });
        const savesBeforeConfirm = state.saves.length;
        const reelPutsBeforeConfirm = state.reelPuts;
        const sitePutsBeforeConfirm = state.siteSettingsPuts.length;
        const confirmPressed = await matrixKeyboardPress(
          page
            .getByRole('alertdialog')
            .getByRole('button', { name: 'Discard changes', exact: true })
        );
        const confirmDialogClosed = await page
          .getByRole('alertdialog')
          .waitFor({ state: 'detached', timeout: 10_000 })
          .then(() => true)
          .catch(() => false);
        await page.waitForTimeout(400);
        const restoredOrder = await rowOrder(page);
        const focusAfterDiscard = await waitUntil(async () => {
          const active = await matrixActive();
          return (
            active?.id === 'homepage-reel-section-heading' ||
            Boolean(active?.name.includes('Homepage Reel'))
          );
        }, 3000);
        const galleryAfterDiscard = await gallerySnapshot();
        const idleAfterDiscard = await waitUploadIdle(page);
        const discardCleared =
          idleAfterDiscard &&
          (await reelUpload(page).locator('img[src^="blob:"]').count()) === 0 &&
          (await page.locator('#reelUploadAlt').count()) === 0 &&
          (await reelUpload(page).getByText('Upload failed: 500').count()) === 0 &&
          (await section(page, 'homepage-reel')
            .getByText('Fixture forced pre-commit failure.')
            .count()) === 0 &&
          (await sectionStatus(page, 'homepage-reel')) === 'Saved' &&
          deepEq(restoredOrder, [`gallery:${GALLERY_PHOTO_ID}`, `reel-only:${MATRIX_REEL_ID}`]);
        const discardNoWrites =
          state.saves.length === savesBeforeConfirm &&
          state.reelPuts === reelPutsBeforeConfirm &&
          state.siteSettingsPuts.length === sitePutsBeforeConfirm &&
          state.galleryWrites === galleryWritesBeforeDiscard &&
          deepEq(galleryAfterDiscard.text, galleryBeforeDiscard.text);
        const framedGalleryDiscard = await matrixReadFraming('Gallery portrait');
        const framedReelDiscard = await matrixReadFraming('Matrix reel photo');
        const framingDiscardOk =
          sameCanonical(framedGalleryBefore, framedGalleryDiscard) &&
          sameCanonical(framedReelBefore, framedReelDiscard);
        const auditAfterDiscard = await matrixLayoutAudit();
        const labelsAfter = await matrixLabelsOk();
        const noOverflow = [start.audit, initialAudit, auditSticky, auditAfterDiscard].every(
          (audit) => audit.noHorizontalOverflow && audit.sectionsFit
        );
        const focusOk =
          Boolean(discardFocus?.inDialog) &&
          Boolean(discardGeometry?.inViewport) &&
          Boolean(discardGeometry?.unobstructed) &&
          Array.isArray(discardGeometry?.buttons) &&
          discardGeometry.buttons.includes('Keep editing') &&
          discardGeometry.buttons.includes('Discard changes') &&
          discardGeometry.buttonBoxes.every((button) => !button.disabled) &&
          focusAfterDiscard;
        const ok =
          start.themeOk &&
          start.dark === (config.theme === 'dark') &&
          noOverflow &&
          labelsInitial &&
          labelsAfter &&
          stickyOk &&
          rowLayoutOk &&
          siteDirty &&
          reelClean &&
          siteDraftHeld &&
          bothDirty &&
          independentSaveOk &&
          framingReorderOk &&
          failDraftOk &&
          framingFailOk &&
          chooserAtDiscard &&
          previewBeforeDiscard &&
          uploadErrorShown &&
          discardDialogOpen &&
          keepPressed &&
          keptDraft &&
          confirmPressed &&
          confirmDialogClosed &&
          discardCleared &&
          discardNoWrites &&
          framingDiscardOk &&
          focusOk;
        return {
          ok,
          detail: `theme=${start.dark}/${start.themeOk} overflow=${noOverflow} labels=${labelsInitial}/${labelsAfter} rows=${rowLayoutOk}(${JSON.stringify(rowLayout.rows)}) s1=${stickyOk}/${siteDirty}/${reelClean}/${siteDraftHeld} s2=${bothDirty}/${independentSaveOk}/${failDraftOk} framing=${framingReorderOk}/${framingFailOk}/${framingDiscardOk} s3=${discardDialogOpen}/${keepPressed}/${keptDraft}(${keptDialogClosed}/${keptRowOrder}/${keptStatus}/${keptPreview}/${keptError})/${confirmPressed}/${confirmDialogClosed}/${discardCleared}/${discardNoWrites} discardSetup=${chooserAtDiscard}/${previewBeforeDiscard}/${uploadErrorShown} focus=${discardFocus?.inDialog}/${discardGeometry?.inViewport}/${discardGeometry?.unobstructed}/${focusAfterDiscard} toasts=${JSON.stringify(discardGeometry?.toasts ?? [])} audit=${JSON.stringify(auditAfterDiscard)}`,
        };
      }
    );

    await runGalleryCase(`matrix-${config.id}-keyboard-capacity-dialog-upload`, async () => {
      const six = makeGallerySet(6);
      const countsStart4 = {
        saves: state.saves.length,
        reelPuts: state.reelPuts,
        galleryWrites: state.galleryWrites,
        presigns: state.presigns.length,
        mediaPuts: state.mediaPuts.length,
      };
      const start4 = await matrixStart(config, () => {
        state.galleryPhotos = six;
        state.staffReel = {
          rotationEnabled: false,
          frames: six.slice(0, 5).map(galleryReelFrame),
        };
      });
      const audit4 = await matrixLayoutAudit();
      const labels4 = await matrixLabelsOk();

      // Scenario 4 (#394 final review I7): at 5/5 the add area stays visible
      // but unavailable (chooser disabled, drop ignored, no preview/dirty);
      // removal re-enables it. A preview started at 4/5 survives Gallery
      // taking the fifth slot, with Add disabled until a slot frees again.
      const fiveOfFive = await waitForBodyText(page, '5 of 5 frames');
      const inline6 = (await galleryInlineTiles().count()) === 6;
      const noSeeMoreAt6 = (await galleryTrigger().count()) === 0;
      const guidanceAt5 = ((await gallerySectionText()) ?? '').includes(
        'Select a numbered photo to remove it from the reel and free a slot.'
      );
      const tile6 = galleryInlineTile(six[5].id);
      const tile6DisabledAt5 = (await tile6.count()) === 1 && !(await galleryLocatorEnabled(tile6));
      const tile1 = galleryInlineTile(six[0].id);
      const tile1LabelAt5 = (await tile1.getAttribute('aria-label').catch(() => null)) ?? '';
      const removalAvailableAt5 =
        tile1LabelAt5.includes('Remove from reel') &&
        tile1LabelAt5.includes('position 1') &&
        (await galleryLocatorEnabled(tile1));
      const choose = reelUpload(page).getByRole('button', { name: 'Choose file', exact: true });
      const uploadAreaVisibleAt5 =
        (await choose.isVisible().catch(() => false)) &&
        (await reelUpload(page)
          .getByTestId('reel-upload-drop')
          .isVisible()
          .catch(() => false));
      const chooseDisabledAt5 = !(await choose.isEnabled().catch(() => true));
      const capGuidanceAt5 = ((await reelUpload(page).innerText()) ?? '').includes(
        'The reel is full. Remove a reel photo to upload another.'
      );
      const dropAttemptAt5 = await dispatchReelDrop(page, [
        { name: 'matrix-at-cap.jpg', mimeType: 'image/jpeg', base64: JPEG.toString('base64') },
      ]);
      await page.waitForTimeout(350);
      const dropIgnoredAt5 =
        (await reelUpload(page).locator('img[src^="blob:"]').count()) === 0 &&
        (await page.locator('#reelUploadAlt').count()) === 0 &&
        (await waitUploadIdle(page));
      const cleanAtCap = (await sectionStatus(page, 'homepage-reel')) === 'Saved';
      const removeTwo = page.getByRole('button', {
        name: 'Gallery photo 2, Portraits, Remove from reel, position 2',
        exact: true,
      });
      const removeTwoPressed = await matrixKeyboardPress(removeTwo);
      const freedTo4 = await waitUntil(
        async () =>
          (await rowOrder(page)).length === 4 && (await waitForBodyText(page, '4 of 5 frames')),
        5000
      );
      const tile6EnabledAfterRemove = await waitUntil(() => galleryLocatorEnabled(tile6), 3000);
      const chooseEnabledAfterRemove = await waitUntil(() => choose.isEnabled(), 3000);
      const chooserAt4 = await matrixChooseFileKeyboard(choose, {
        name: 'matrix-at-cap.jpg',
        mimeType: 'image/jpeg',
        buffer: JPEG,
      });
      const previewAt4 = await waitReelPreview(page);
      await matrixKeyboardType(page.locator('#reelUploadAlt'), 'At cap portrait');
      const addAt4 = reelUpload(page).getByRole('button', { name: 'Add to reel', exact: true });
      const addEnabledAt4 = await waitUntil(() => addAt4.isEnabled(), 3000);
      // Gallery takes the fifth slot while the preview is open.
      await matrixKeyboardPress(tile6);
      const tookFifthWithPreview = await waitUntil(
        async () =>
          (await rowOrder(page)).length === 5 && (await waitForBodyText(page, '5 of 5 frames')),
        5000
      );
      const previewKeptAt5 = await waitReelPreview(page);
      const altKeptAt5 =
        (await page
          .locator('#reelUploadAlt')
          .inputValue()
          .catch(() => null)) === 'At cap portrait';
      const addDisabledAt5 = !(await addAt4.isEnabled());
      const capFeedback = ((await reelUpload(page).innerText()) ?? '').includes(
        'Remove a reel photo to add this JPG, or cancel the preview to save.'
      );
      await capture(page, `matrix-${config.id}-capacity.png`);
      // Free the slot by removing the just-added Gallery photo.
      const removeSix = await matrixKeyboardPress(tile6);
      const freedWithPreview = await waitUntil(
        async () =>
          (await rowOrder(page)).length === 4 && (await waitForBodyText(page, '4 of 5 frames')),
        5000
      );
      const addEnabledAfterRemove = await waitUntil(() => addAt4.isEnabled(), 3000);
      const previewKeptAt4 = await waitReelPreview(page);
      const altKeptAt4 =
        (await page
          .locator('#reelUploadAlt')
          .inputValue()
          .catch(() => null)) === 'At cap portrait';
      const cancelAt4 = await matrixKeyboardPress(
        reelUpload(page).getByRole('button', { name: 'Cancel', exact: true })
      );
      const idleAfterCancel = (await waitUploadIdle(page)) && (await matrixFocused(choose));
      await matrixKeyboardPress(tile6);
      const refilled5 = await waitUntil(
        async () =>
          (await rowOrder(page)).length === 5 && (await waitForBodyText(page, '5 of 5 frames')),
        5000
      );
      const noWrites4 =
        state.saves.length === countsStart4.saves &&
        state.reelPuts === countsStart4.reelPuts &&
        state.galleryWrites === countsStart4.galleryWrites &&
        state.presigns.length === countsStart4.presigns &&
        state.mediaPuts.length === countsStart4.mediaPuts;

      // Scenario 5: 50 eligible photos; six inline + See more; dialog opens
      // from first, keyboard-paged via failure/Retry/Load more in 12-row
      // batches, picks across both views through 5/5, removal at capacity,
      // Escape focus return, scroll retention, tab trap, containment.
      const photos50 = makeGallerySet(50);
      reset394Fixture();
      state.galleryPhotos = photos50;
      state.galleryPageFailOnce.add(2);
      const theme5 = await matrixReload(config);
      await waitUntil(async () => (await galleryInlineTiles().count()) === 6, 8000);
      const audit5 = await matrixLayoutAudit();
      const pageLogStart = state.galleryPageLog.length;
      const dialogOpened = await matrixOpenGalleryDialog();
      const firstTileId = dialogOpened
        ? await galleryDialogTiles()
            .first()
            .getAttribute('data-gallery-photo-id')
            .catch(() => null)
        : null;
      const dialogGeometryOpen = await matrixDialogGeometry('reel-gallery-dialog');
      const dialogFocusOpen = await matrixActive();
      const auditDialogOpen = await matrixLayoutAudit();
      await capture(page, `matrix-${config.id}-gallery-dialog.png`);
      const tiles12 = await waitUntil(async () => (await galleryDialogTiles().count()) >= 12, 8000);
      let failedBatch = await waitUntil(
        async () => ((await galleryDialogText()) ?? '').includes('Couldn’t load more photos.'),
        1400
      );
      const windowScrollBeforeGrid = await page.evaluate(() => Math.round(window.scrollY));
      let gridScrolledByKeyboard = false;
      let keyboardFocusOk = true;
      for (let attempt = 0; attempt < 4 && !failedBatch; attempt += 1) {
        const grid = galleryDialog().getByTestId('reel-gallery-grid');
        keyboardFocusOk = keyboardFocusOk && (await matrixFocusByTab(grid));
        await page.keyboard.press('PageDown');
        await page.keyboard.press('End');
        await page.waitForTimeout(250);
        gridScrolledByKeyboard = gridScrolledByKeyboard || (await galleryGridScrollTop()) > 0;
        failedBatch = await waitUntil(
          async () => ((await galleryDialogText()) ?? '').includes('Couldn’t load more photos.'),
          2000
        );
      }
      const kept12 = (await galleryDialogTiles().count()) === 12;
      const failProgress = await galleryProgress();
      const retryButton = galleryDialog().getByRole('button', { name: 'Retry', exact: true });
      const retryShown = (await retryButton.count()) === 1;
      const windowScrollDuringGrid = await page.evaluate(() => Math.round(window.scrollY));
      const retryFocusOk = retryShown && (await matrixFocusByTab(retryButton));
      const focusOnRetry = await matrixActive();
      state.galleryPageDelayMs = 400;
      let retryPressed = false;
      if (retryFocusOk) {
        await page.keyboard.press('Enter');
        retryPressed = true;
      }
      const loadingFocusSeen = await waitUntil(async () => {
        const active = await matrixActive();
        return Boolean(active?.inDialog && active?.name.includes('Loading'));
      }, 2500);
      const retriedTo24 = await waitUntil(
        async () => (await galleryDialogTiles().count()) >= 24,
        10_000
      );
      state.galleryPageDelayMs = 0;
      const focusAfterRetry = await matrixActive();
      const retryFocusKept = Boolean(focusAfterRetry?.inDialog);
      let keyboardLoads = 0;
      for (
        let attempt = 0;
        attempt < 7 && (await galleryDialogTiles().count()) < 50;
        attempt += 1
      ) {
        const load = galleryDialog().getByTestId('reel-gallery-next');
        if ((await load.count()) === 0 || !(await galleryLocatorEnabled(load))) {
          await page.waitForTimeout(350);
          continue;
        }
        const grid = galleryDialog().getByTestId('reel-gallery-grid');
        const gridFocused = await matrixFocusByTab(grid);
        keyboardFocusOk = keyboardFocusOk && gridFocused;
        await page.keyboard.press('Home');
        for (let up = 0; up < 4; up += 1) await page.keyboard.press('PageUp');
        await page.waitForTimeout(120);
        if ((await load.count()) === 0 || !(await galleryLocatorEnabled(load))) {
          await page.waitForTimeout(250);
          continue;
        }
        const before = await galleryDialogTiles().count();
        const loadFocused = await matrixFocusByTab(load);
        keyboardFocusOk = keyboardFocusOk && loadFocused;
        if (loadFocused && (await galleryLocatorEnabled(load))) {
          await page.waitForTimeout(30);
          await page.keyboard.press('Enter');
          keyboardLoads += 1;
        }
        await waitUntil(async () => (await galleryDialogTiles().count()) > before, 8000);
        await page.waitForTimeout(250);
      }
      const all50 = await waitUntil(async () => (await galleryDialogTiles().count()) === 50, 8000);
      const completionFocusKept = await waitUntil(
        async () => Boolean((await matrixActive())?.inDialog),
        2000
      );
      const progress50 = await galleryProgress();
      const segmentPages = state.galleryPageLog.slice(pageLogStart).map((entry) => entry.page);
      const batchesOk =
        segmentPages.includes(2) &&
        segmentPages.includes(3) &&
        segmentPages.includes(4) &&
        segmentPages.includes(5) &&
        !segmentPages.includes(6);
      let dialogPicked = true;
      for (let index = 0; index < 5; index += 1) {
        const tile = galleryDialog().locator(`[data-gallery-photo-id="${photos50[index].id}"]`);
        const pressed = await matrixKeyboardPress(tile);
        if (!pressed) {
          dialogPicked = false;
          break;
        }
        const selected = await waitUntil(
          async () => (await tile.getAttribute('aria-pressed').catch(() => null)) === 'true',
          2500
        );
        if (!selected || (await galleryDialog().count()) === 0) {
          dialogPicked = false;
          break;
        }
      }
      const dialogAt5 = ((await galleryDialogText()) ?? '').includes('5/5 slots used.');
      const dialogTile6Disabled = !(await galleryLocatorEnabled(
        galleryDialog().locator(`[data-gallery-photo-id="${photos50[5].id}"]`)
      ));
      const tile2SelectedLabel =
        (await galleryDialog()
          .locator(`[data-gallery-photo-id="${photos50[1].id}"]`)
          .getAttribute('aria-label')
          .catch(() => null)) ?? '';
      const positionsOk =
        tile2SelectedLabel.includes('Remove from reel') &&
        tile2SelectedLabel.includes('position 2');
      await matrixKeyboardPress(
        galleryDialog().locator(`[data-gallery-photo-id="${photos50[1].id}"]`)
      );
      const dialogTo4 = await waitUntil(
        async () => ((await galleryDialogText()) ?? '').includes('4/5 slots used.'),
        3000
      );
      const dialogTile6Enabled = await waitUntil(
        () =>
          galleryLocatorEnabled(
            galleryDialog().locator(`[data-gallery-photo-id="${photos50[5].id}"]`)
          ),
        3000
      );
      const tile2OffLabel =
        (await galleryDialog()
          .locator(`[data-gallery-photo-id="${photos50[1].id}"]`)
          .getAttribute('aria-label')
          .catch(() => null)) ?? '';
      const scrollBeforeClose = await matrixScrollGridKeyboard();
      const escaped = await closeGalleryDialog();
      const focusBackAfterClose = await waitUntil(galleryTriggerFocused, 3000);
      const inlineTile2Label =
        (await galleryInlineTile(photos50[1].id)
          .getAttribute('aria-label')
          .catch(() => null)) ?? '';
      const inlineTile2Addable = inlineTile2Label.includes('Add to reel');
      await matrixKeyboardPress(galleryInlineTile(photos50[1].id));
      const inlineTo5 = await waitUntil(
        async () =>
          (await rowOrder(page)).length === 5 && (await waitForBodyText(page, '5 of 5 frames')),
        5000
      );
      const reopened = await matrixOpenGalleryDialog();
      const reopenedTiles = await waitUntil(
        async () => (await galleryDialogTiles().count()) === 50,
        6000
      );
      const scrollRestored = await waitUntil(
        async () => Math.abs((await galleryGridScrollTop()) - scrollBeforeClose) <= 2,
        4000
      );
      const reopenFocus = await waitUntil(
        async () => Boolean((await matrixActive())?.inDialog),
        3000
      );
      const tile2ReopenLabel =
        (await galleryDialog()
          .locator(`[data-gallery-photo-id="${photos50[1].id}"]`)
          .getAttribute('aria-label')
          .catch(() => null)) ?? '';
      const reopenPositionOk =
        tile2ReopenLabel.includes('Remove from reel') && tile2ReopenLabel.includes('position 5');
      let trapped = true;
      let focusRingSeen = false;
      for (let step = 0; step < 12; step += 1) {
        await page.keyboard.press('Tab');
        const active = await matrixActive();
        trapped = trapped && Boolean(active?.inDialog);
        if (active?.focusRing) focusRingSeen = true;
      }
      const escapedReopen = await closeGalleryDialog();
      const focusBackReopen = await waitUntil(galleryTriggerFocused, 3000);
      const auditAfterDialog = await matrixLayoutAudit();
      const dialogOk =
        dialogOpened &&
        Boolean(dialogFocusOpen?.inDialog) &&
        firstTileId === photos50[0].id &&
        tiles12 &&
        failedBatch &&
        kept12 &&
        failProgress === '12 of 50 photos loaded' &&
        retryShown &&
        retryFocusOk &&
        Boolean(focusOnRetry?.name.includes('Retry')) &&
        retryPressed &&
        loadingFocusSeen &&
        retriedTo24 &&
        retryFocusKept &&
        keyboardFocusOk &&
        keyboardLoads >= 1 &&
        all50 &&
        completionFocusKept &&
        progress50 === '50 of 50 photos loaded' &&
        batchesOk &&
        dialogPicked &&
        dialogAt5 &&
        dialogTile6Disabled &&
        positionsOk &&
        dialogTo4 &&
        dialogTile6Enabled &&
        tile2OffLabel.includes('Add to reel') &&
        scrollBeforeClose > 0 &&
        escaped &&
        focusBackAfterClose &&
        inlineTile2Addable &&
        inlineTo5 &&
        reopened &&
        reopenedTiles &&
        scrollRestored &&
        reopenPositionOk &&
        trapped &&
        focusRingSeen &&
        escapedReopen &&
        focusBackReopen &&
        Boolean(dialogGeometryOpen?.inViewport) &&
        dialogGeometryOpen?.gridOverflowY === 'auto' &&
        dialogGeometryOpen?.gridOverscroll === 'contain' &&
        windowScrollBeforeGrid === windowScrollDuringGrid &&
        auditDialogOpen.noHorizontalOverflow &&
        auditAfterDialog.noHorizontalOverflow &&
        theme5.themeOk &&
        theme5.dark === (config.theme === 'dark');

      // Scenario 6: keyboard upload chooser, invalid/multi/oversize plain
      // feedback, exact-cap accepted preview, alt required, one Add/PUT, no
      // Save or Gallery mutation.
      reset394Fixture();
      state.galleryPhotos = [GALLERY_PHOTO, GALLERY_PHOTO_2];
      state.staffReel = {
        rotationEnabled: false,
        frames: [{ ...galleryReelFrame(GALLERY_PHOTO), framing: { x: 0.25, y: 0.4, zoom: 1.5 } }],
      };
      const theme6 = await matrixReload(config);
      const audit6 = await matrixLayoutAudit();
      const labels6 = await matrixLabelsOk();
      const countsStart6 = {
        saves: state.saves.length,
        reelPuts: state.reelPuts,
        galleryWrites: state.galleryWrites,
        presigns: state.presigns.length,
        mediaPuts: state.mediaPuts.length,
      };
      const uploadCopy = (await reelUpload(page).innerText()) ?? '';
      const copy6 =
        uploadCopy.includes('One JPG') &&
        uploadCopy.includes('10 MiB') &&
        uploadCopy.includes('only Save publishes');
      const pngChosen = await matrixChooseFileKeyboard(
        reelUpload(page).getByRole('button', { name: 'Choose file', exact: true }),
        { name: 'matrix-bad.png', mimeType: 'image/png', buffer: PNG }
      );
      const pngFeedback = await waitUntil(
        async () => ((await reelUpload(page).innerText()) ?? '').includes('Choose a JPG file.'),
        4000
      );
      const noPreviewPng = (await reelUpload(page).locator('img[src^="blob:"]').count()) === 0;
      const multiDropped = await dispatchReelDrop(page, [
        { name: 'one.jpg', mimeType: 'image/jpeg', base64: JPEG.toString('base64') },
        { name: 'two.jpg', mimeType: 'image/jpeg', base64: JPEG.toString('base64') },
      ]);
      const multiFeedback = await waitUntil(
        async () =>
          ((await reelUpload(page).innerText()) ?? '').includes('Choose just one JPG at a time.'),
        4000
      );
      const oversizeDropped = await dispatchReelDropSized([
        { name: 'matrix-too-big.jpg', mimeType: 'image/jpeg', size: 10_485_761 },
      ]);
      const oversizeFeedback = await waitUntil(
        async () =>
          ((await reelUpload(page).innerText()) ?? '').includes(
            'This file is too large. Choose a JPG up to 10 MiB.'
          ),
        4000
      );
      const capDropped = await dispatchReelDropSized([
        {
          name: 'matrix-cap.jpg',
          mimeType: 'image/jpeg',
          base64: JPEG.toString('base64'),
          size: 10_485_760,
        },
      ]);
      const capPreview = await waitReelPreview(page);
      const capFilename = ((await reelUpload(page).innerText()) ?? '').includes('matrix-cap.jpg');
      const capAdd = reelUpload(page).getByRole('button', { name: 'Add to reel', exact: true });
      const capAddDisabled = !(await capAdd.isEnabled());
      const capCancel = await matrixKeyboardPress(
        reelUpload(page).getByRole('button', { name: 'Cancel', exact: true })
      );
      const capIdle = await waitUploadIdle(page);
      const validChosen = await matrixChooseFileKeyboard(
        reelUpload(page).getByRole('button', { name: 'Choose file', exact: true }),
        { name: 'matrix-upload.jpg', mimeType: 'image/jpeg', buffer: JPEG }
      );
      const preview6 = await waitReelPreview(page);
      const altVisible = (await page.locator('#reelUploadAlt').count()) === 1;
      const add6 = reelUpload(page).getByRole('button', { name: 'Add to reel', exact: true });
      const addDisabledNoAlt = !(await add6.isEnabled());
      await capture(page, `matrix-${config.id}-upload-preview.png`);
      const altTyped = await matrixKeyboardType(
        page.locator('#reelUploadAlt'),
        'Matrix uploaded portrait'
      );
      const addEnabledAlt = await add6.isEnabled();
      const addPressed = await matrixKeyboardPress(add6);
      const bound6 = await waitUntil(
        async () =>
          (await rowOrder(page)).length === 2 &&
          (await waitForBodyText(page, 'New upload: not published until Save')) &&
          (await waitUploadIdle(page)),
        10_000
      );
      const boundAlt = await page
        .locator('#reelAlt-1')
        .inputValue()
        .catch(() => null);
      const oneUpload =
        state.presigns.length === countsStart6.presigns + 1 &&
        state.mediaPuts.length === countsStart6.mediaPuts + 1;
      const noWrites6 =
        state.saves.length === countsStart6.saves &&
        state.reelPuts === countsStart6.reelPuts &&
        state.galleryWrites === countsStart6.galleryWrites;
      const audit6Bound = await matrixLayoutAudit();
      const uploadOk =
        copy6 &&
        pngChosen &&
        pngFeedback &&
        noPreviewPng &&
        multiDropped &&
        multiFeedback &&
        oversizeDropped &&
        oversizeFeedback &&
        capDropped &&
        capPreview &&
        capFilename &&
        capAddDisabled &&
        capCancel &&
        capIdle &&
        validChosen &&
        preview6 &&
        altVisible &&
        addDisabledNoAlt &&
        altTyped &&
        addEnabledAlt &&
        addPressed &&
        bound6 &&
        boundAlt === 'Matrix uploaded portrait' &&
        oneUpload &&
        noWrites6;
      const noOverflow =
        start4.audit.noHorizontalOverflow &&
        audit4.noHorizontalOverflow &&
        audit5.noHorizontalOverflow &&
        audit6.noHorizontalOverflow &&
        audit6Bound.noHorizontalOverflow;
      const capacityOk =
        fiveOfFive &&
        inline6 &&
        noSeeMoreAt6 &&
        guidanceAt5 &&
        tile6DisabledAt5 &&
        removalAvailableAt5 &&
        uploadAreaVisibleAt5 &&
        chooseDisabledAt5 &&
        capGuidanceAt5 &&
        dropAttemptAt5 &&
        dropIgnoredAt5 &&
        cleanAtCap &&
        removeTwoPressed &&
        freedTo4 &&
        tile6EnabledAfterRemove &&
        chooseEnabledAfterRemove &&
        chooserAt4 &&
        previewAt4 &&
        addEnabledAt4 &&
        tookFifthWithPreview &&
        previewKeptAt5 &&
        altKeptAt5 &&
        addDisabledAt5 &&
        capFeedback &&
        removeSix &&
        freedWithPreview &&
        addEnabledAfterRemove &&
        previewKeptAt4 &&
        altKeptAt4 &&
        cancelAt4 &&
        idleAfterCancel &&
        refilled5 &&
        noWrites4;
      const ok =
        start4.themeOk &&
        start4.dark === (config.theme === 'dark') &&
        theme6.themeOk &&
        noOverflow &&
        labels4 &&
        labels6 &&
        capacityOk &&
        dialogOk &&
        uploadOk;
      return {
        ok,
        detail: `theme=${start4.dark}/${start4.themeOk}/${theme6.dark}/${theme6.themeOk} overflow=${noOverflow} labels=${labels4}/${labels6} s4=${fiveOfFive}/${inline6}/${noSeeMoreAt6}/${guidanceAt5}/${tile6DisabledAt5}/${removalAvailableAt5}/${uploadAreaVisibleAt5}/${chooseDisabledAt5}/${capGuidanceAt5}/${dropAttemptAt5}/${dropIgnoredAt5}/${cleanAtCap}/${freedTo4}/${tile6EnabledAfterRemove}/${chooseEnabledAfterRemove}/${chooserAt4}/${previewAt4}/${addEnabledAt4}/${tookFifthWithPreview}/${previewKeptAt5}/${altKeptAt5}/${addDisabledAt5}/${capFeedback}/${removeSix}/${freedWithPreview}/${addEnabledAfterRemove}/${previewKeptAt4}/${altKeptAt4}/${cancelAt4}/${idleAfterCancel}/${refilled5}/${noWrites4} s5=${dialogOpened}/${dialogFocusOpen?.inDialog}/${firstTileId === photos50[0].id}/${tiles12}/${failedBatch}/${kept12}/${failProgress}/${retryShown}/${retryFocusOk}/${focusOnRetry?.name}/${retryPressed}/${loadingFocusSeen}/${retriedTo24}/${retryFocusKept}/${keyboardFocusOk}/${keyboardLoads}/${all50}/${completionFocusKept}/${progress50}/${batchesOk}/${dialogPicked}/${dialogAt5}/${dialogTile6Disabled}/${positionsOk}/${dialogTo4}/${dialogTile6Enabled}/${tile2OffLabel}/${scrollBeforeClose}->${await galleryGridScrollTop()}/${escaped}/${focusBackAfterClose}/${inlineTile2Addable}/${inlineTo5}/${reopened}/${reopenedTiles}/${scrollRestored}/${reopenFocus}/${reopenPositionOk}/${trapped}/${focusRingSeen}/${escapedReopen}/${focusBackReopen}/${dialogGeometryOpen?.inViewport}/${dialogGeometryOpen?.gridOverflowY}/${dialogGeometryOpen?.gridOverscroll}/${windowScrollBeforeGrid}===${windowScrollDuringGrid}/${gridScrolledByKeyboard}/${auditDialogOpen.noHorizontalOverflow}/${auditAfterDialog.noHorizontalOverflow} s6=${copy6}/${pngChosen}/${pngFeedback}/${multiFeedback}/${oversizeFeedback}/${capPreview}/${capFilename}/${capAddDisabled}/${capCancel}/${validChosen}/${preview6}/${altVisible}/${addDisabledNoAlt}/${addEnabledAlt}/${addPressed}/${bound6}/${oneUpload}/${noWrites6}`,
      };
    });
  }

  await context.close();
  check(
    'framing-no-unexpected-writes',
    state.unexpectedWrites.length === 0 &&
      state.galleryWrites === 0 &&
      state.externalRequests.length === 0 &&
      state.routeErrors.length === 0 &&
      state.unexpectedGets.length === 0 &&
      state.fixtureErrors.length === 0,
    `unexpectedWrites=[${state.unexpectedWrites.join('; ')}] galleryWrites=${state.galleryWrites} externalRequests=[${state.externalRequests.join('; ')}] routeErrors=[${state.routeErrors.join('; ')}] unexpectedGets=[${state.unexpectedGets.join('; ')}] fixtureErrors=[${state.fixtureErrors.join('; ')}]`
  );
} catch (err) {
  console.error('probe error:', err instanceof Error ? err.message : err);
  exitCode = 1;
} finally {
  await shutdown();
}

const failures = results.filter((r) => !r.ok);
console.log(
  JSON.stringify(
    {
      base,
      fixtureOrigin,
      cases: results.length,
      failures: failures.map((f) => f.caseName),
      presigns: state.presigns.length,
      mediaPuts: state.mediaPuts.length,
      saves: state.saves.length,
      siteSettingsReads: state.siteSettingsReads,
      siteSettingsPuts: state.siteSettingsPuts.length,
      siteSettingsWrites: state.siteSettingsWrites,
      reelReads: state.reelReads,
      reelPuts: state.reelPuts,
      galleryWrites: state.galleryWrites,
      unexpectedWrites: state.unexpectedWrites,
      unexpectedGets: state.unexpectedGets,
      requestCounts: state.requestCounts,
      galleryPageRequests: state.galleryPageLog,
      galleryByIdRequests: state.galleryByIdLog,
      galleryByIdResponses: state.galleryByIdResponseLog,
      galleryListReads: state.galleryListReads,
      staffReads: state.staffReadAuth.length,
      staffAuthEvery: state.staffReadAuth.length > 0 && state.staffReadAuth.every(Boolean),
      externalRequests: state.externalRequests,
      blockedRedirects: state.blockedRedirects,
      unexpectedSocketOrigins: state.unexpectedSocketOrigins,
      redirectTargetHits: state.redirectTargetHits,
      routeErrors: state.routeErrors,
      fixtureErrors: state.fixtureErrors,
      snapshotReads: state.snapshotReads,
    },
    null,
    2
  )
);
if (failures.length > 0 || results.length === 0) exitCode = 1;
process.exit(exitCode);
