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
import { createServer } from 'node:http';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const argOf = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const baseUrlArg = argOf('--base-url');
const fixturePortArg = argOf('--fixture-port');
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

// 1x1 JPEG (the browser-side upload fixture) and 1x1 PNG (image reads).
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwcJC4nICIsIxwcK' +
    'DcpLDAxNDQ0Hyc5PTgyPC4zNDH/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIy' +
    'MjL/wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAU' +
    'AQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==',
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

const CLEANUP_WARNING = 'The reel was updated, but photo cleanup couldn’t be confirmed.';
const REMOVAL_WARNING =
  'If you save this removal, you’ll need to upload this photo again to add it back to the reel.';

// Mutable fixture state. `saveMode`: 'complete' | 'unconfirmed' publish;
// 'fail' answers a pre-commit 400 and publishes nothing.
const state = {
  staffReel: { rotationEnabled: false, frames: [] },
  saveMode: 'complete',
  presigns: [],
  mediaPuts: [],
  saves: [],
  staffReadAuth: [],
  snapshotReads: 0,
  galleryWrites: 0,
  unexpectedWrites: [],
  unexpectedGets: [],
  requestCounts: {},
  mintedFrameSeq: 0,
};

function publishFrames(body) {
  const frames = body.frames.map((frame) => {
    if (frame.source === 'gallery') {
      const photo = GALLERY_PHOTO;
      return {
        id: photo.id,
        photoUrl: photo.photoUrl,
        title: photo.title,
        galleryPhotoId: photo.id,
        isPublic: true,
        source: 'gallery',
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
  const url = new URL(req.url ?? '/', fixtureOrigin);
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
  req.on('end', () => {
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
      res.writeHead(200, cors);
      res.end();
      return;
    }
    if (path.startsWith('/images/')) {
      if (req.method !== 'GET') {
        state.unexpectedWrites.push(`${req.method} ${path}`);
        return json(405, { error: 'probe fixture rejects writes' });
      }
      const isPng = path.endsWith('.png');
      res.writeHead(200, { ...cors, 'content-type': isPng ? 'image/png' : 'image/jpeg' });
      res.end(isPng ? PNG : JPEG);
      return;
    }
    if (path === '/api/v1/admin/media/presign' && req.method === 'POST') {
      state.presigns.push({ body: parsed, hasAuth });
      const key = `tmp/${randomUUID()}.jpg`;
      return json(200, { key, uploadUrl: `${fixtureOrigin}/media-upload/${key}` });
    }
    if (path === '/api/v1/admin/home-reel' && req.method === 'GET') {
      recordStaffRead();
      return json(200, state.staffReel);
    }
    if (path === '/api/v1/admin/home-reel' && req.method === 'PUT') {
      if (state.saveMode === 'fail') {
        state.saves.push({ body: parsed, hasAuth, responseBody: null, mode: 'fail' });
        return json(400, {
          error: 'Fixture forced pre-commit failure.',
          details: [{ path: ['frames', '0', 'stagingKey'] }],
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
    if (req.method === 'GET') {
      switch (path) {
        case '/api/v1/site-settings':
          return json(200, EMPTY_SITE_SETTINGS);
        case '/api/v1/home-reel':
          return json(200, publicReel());
        case '/api/v1/admin/gallery-categories':
          recordStaffRead();
          return json(200, [GALLERY_CATEGORY]);
        case '/api/v1/admin/gallery-photos':
          recordStaffRead();
          return json(200, [GALLERY_PHOTO]);
        case '/api/v1/admin/service-packages':
        case '/api/v1/admin/branches':
        case '/api/v1/admin/testimonials':
        case '/api/v1/admin/testimonial-submissions':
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

let browser;
let exitCode = 0;
async function shutdown() {
  try {
    if (browser) await browser.close();
  } catch {}
  try {
    fixture.closeAllConnections?.();
    await new Promise((r) => fixture.close(() => r()));
  } catch {}
}
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    const code = signal === 'SIGINT' ? 130 : 143;
    void shutdown().finally(() => process.exit(code));
  });
}

try {
  await new Promise((resolveListen) => fixture.listen(fixturePort, '127.0.0.1', resolveListen));

  const galleryBefore = await gallerySnapshot();
  const publicBefore = await fixtureJson('/api/v1/home-reel');

  browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(`  [console.error] ${m.text().slice(0, 200)}`);
  });
  page.on('response', (r) => {
    if (r.status() >= 400) {
      const u = new URL(r.url());
      console.log(`  [http ${r.status()}] ${r.request().method()} ${u.pathname}`);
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
  const bodySnippet = (await page.evaluate(() => document.body?.innerText ?? '').catch(() => ''))
    .replace(/\s+/g, ' ')
    .slice(0, 300);
  console.log(`  [settings body] ${bodySnippet}`);
  check(
    'sign-in',
    signedIn && cardUp,
    `staff sign-in reached settings, Home Reel card rendered=${cardUp} url=${page.url()} loginFailureShown=${loginFailureShown}`
  );
  if (!cardUp) throw new Error('admin Home Reel card never rendered; aborting browser cases');

  const uploadButton = page.getByRole('button', { name: 'Upload to Reel', exact: true });
  const blankAltBlocks = await uploadButton.isDisabled();

  // Case: alt + staging. Blank alt blocks; with alt + JPEG the presign
  // rides home-reel-photo/image/jpeg with a forwarded staff bearer, the
  // fixture receives the JPEG PUT, a staged preview row appears, and
  // neither the public fixture nor the Save count moves before Save.
  await page.locator('#reelUploadAlt').fill('Studio portrait');
  const altEnables = await uploadButton.isEnabled();
  await page
    .locator('input[type="file"][aria-label="Choose a photo to upload to the reel"]')
    .setInputFiles({
      name: 'studio-portrait.jpg',
      mimeType: 'image/jpeg',
      buffer: JPEG,
    });
  const stagedRowSeen = await waitForBodyText(page, 'New upload — not published until Save');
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
    blankAltBlocks &&
      altEnables &&
      presignOk &&
      putOk &&
      stagedRowSeen &&
      deepEq(publicAfterStaging, publicBefore) &&
      state.saves.length === 0,
    `blankAltBlocks=${blankAltBlocks} altEnables=${altEnables} presign=${presignOk} put=${putOk} stagedRow=${stagedRowSeen} publicUnchanged=${deepEq(publicAfterStaging, publicBefore)} saves=${state.saves.length}`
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
  const bodyOk =
    saved1 &&
    deepEq(save1.body, {
      rotationEnabled: false,
      frames: [{ source: 'reel-upload', stagingKey, alt: 'Studio portrait' }],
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
  check(
    'removal-failure',
    Boolean(warningSeen2 && errorSeen && deepEq(publicAfterFail, publicAfterSave) && draftIntact),
    `errorToast=${errorSeen} publicUnchanged=${deepEq(publicAfterFail, publicAfterSave)} draftIntact=${draftIntact}`
  );

  // Case: unconfirmed cleanup after commit. The SAME removal now saves
  // with photoCleanup unconfirmed: the published fixture updates, the
  // editor reseeds, the approved cleanup warning shows, and there is
  // no normal "Saved." confirmation and no repeat media PUT.
  // Sonner toasts do not reliably expire during a headless run, so the
  // "no normal Save confirmation" proof is a count delta: baseline the
  // extant "Saved." toasts now, then require no NEW one after this Save.
  const toastTextsNow = async () =>
    page
      .locator('[data-sonner-toast]')
      .evaluateAll((els) => els.map((e) => e.textContent ?? ''))
      .catch(() => []);
  const savedToastCount = async () =>
    (await toastTextsNow()).filter((t) => t.includes('Saved.')).length;
  const savedBefore = await savedToastCount();
  state.saveMode = 'unconfirmed';
  const clicked3 = await clickReelSave(page);
  const saved3 = clicked3 && (await waitForSavedCount(3));
  const cleanupSeen = saved3 && (await waitForBodyText(page, CLEANUP_WARNING));
  await page.waitForTimeout(800);
  const toastTexts = await toastTextsNow();
  const savedAfter = toastTexts.filter((t) => t.includes('Saved.')).length;
  const noSavedToast = savedAfter <= savedBefore;
  const publicAfterUnconfirmed = await fixtureJson('/api/v1/home-reel');
  const editorReseeded =
    (await page.getByText(REMOVAL_WARNING).count()) === 0 && (await removeButton.count()) === 0;
  check(
    'removal-unconfirmed',
    Boolean(
      cleanupSeen &&
        toastTexts.some((t) => t.includes('photo cleanup')) &&
        noSavedToast &&
        deepEq(publicAfterUnconfirmed, { rotationEnabled: false, frames: [] }) &&
        editorReseeded &&
        state.mediaPuts.length === 1 &&
        state.saves[2]?.responseBody?.photoCleanup === 'unconfirmed'
    ),
    `cleanupWarning=${cleanupSeen} noSavedToast=${noSavedToast} (savedToasts ${savedBefore}->${savedAfter}) cleanupToast=${toastTexts.some((t) => t.includes('photo cleanup'))} publicEmptied=${deepEq(publicAfterUnconfirmed, { rotationEnabled: false, frames: [] })} reseeded=${editorReseeded} mediaPuts=${state.mediaPuts.length}`
  );

  await context.close();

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
    state.unexpectedWrites.length === 0 && state.galleryWrites === 0 && staffAuthOk,
    `unexpectedWrites=[${state.unexpectedWrites.join('; ')}] galleryWrites=${state.galleryWrites} authForwarded=${staffAuthOk} (staffReads=${state.staffReadAuth.length}, snapshotReads=${state.snapshotReads}, presignAuth=${state.presigns.every((p) => p.hasAuth)})`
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
      galleryWrites: state.galleryWrites,
      unexpectedWrites: state.unexpectedWrites,
      unexpectedGets: state.unexpectedGets,
      requestCounts: state.requestCounts,
      staffReads: state.staffReadAuth.length,
      staffAuthEvery: state.staffReadAuth.every(Boolean),
      snapshotReads: state.snapshotReads,
    },
    null,
    2
  )
);
if (failures.length > 0 || results.length === 0) exitCode = 1;
process.exit(exitCode);
