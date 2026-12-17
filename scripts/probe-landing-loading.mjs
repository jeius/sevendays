// #400: imported by probe-home-reel.mjs only. Use the real client router,
// server functions and API client. No CSS overrides, masks or fake clocks.
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const routes = {
  home: {
    label: 'Home',
    to: '/',
    path: '/api/v1/service-packages',
    queryKey: ['service-packages'],
    outcomes: ['minimal', 'empty', 'failure', 'reel-failure'],
    landmarks: {
      viewfinder: '[data-home-composition] > section:first-child',
      heading: 'h1',
      copy: 'h1 + p',
      actions: 'h1 + p + div',
    },
  },
  services: {
    label: 'Services',
    to: '/services',
    path: '/api/v1/studio-services',
    queryKey: ['studio-services'],
    outcomes: ['short', 'empty', 'failure'],
    landmarks: {
      heading: 'h1',
      copy: 'h1 + p',
      grid: 'section:first-child > .grid',
      card: 'section:first-child > .grid > :first-child',
    },
  },
};
export const loadingCaseIds = Object.keys(routes);

const copy = {
  homeTitle: 'Portraits in natural light.',
  homeDescription: 'From graduation photos to family portraits, plan a session at our studio.',
  servicesTitle: 'Studio services',
  servicesDescription: 'Find portraits, printing and framing at a studio near you.',
};
const dates = { createdAt: '2026-09-04T00:00:00.000Z', updatedAt: '2026-09-04T00:00:00.000Z' };
const widths = [
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
];

// Public read shapes from packages/api-client/test/mock-api.ts. Keep the
// selected data deterministic even when several loaders race the held GET.
export function loadingResponses(id, outcome, emptySettings, frame) {
  const rows = (count, row) => Array.from({ length: count }, (_, i) => row(i + 1));
  const branches = rows(3, (i) => ({
    ...dates,
    id: frame(10 + i).id,
    name: `Studio ${i}`,
    address: `${i} Main St`,
    phone: '+63 917 000 0000',
    acceptsWalkIns: true,
    latitude: null,
    longitude: null,
    googleMapsUrl: null,
    appleMapsUrl: null,
    coverImageUrl: frame(i).photoUrl,
  }));
  const count = outcome === 'empty' ? 0 : outcome === 'minimal' || outcome === 'short' ? 1 : 6;
  const packages = rows(count, (i) => ({
    ...dates,
    id: frame(20 + i).id,
    name: `Portrait package ${i}`,
    slug: `portrait-package-${i}`,
    description: 'A portrait session with prints.',
    priceCents: 250000,
    durationMinutes: 30,
    isActive: true,
    isFeatured: i <= 3,
    coverImageUrl: frame(i).photoUrl,
    inclusions: [],
    frames: [],
  }));
  const services = rows(count, (i) => ({
    ...dates,
    id: frame(30 + i).id,
    name: `Studio session ${i}`,
    description: 'Studio portraits and ID photos.',
    priceCents: 50000,
    isActive: true,
    coverImageUrl: frame(i).photoUrl,
    bookableBranchIds: [branches[0].id],
    applicableAddonServiceIds: [],
  }));
  const categories = [{ id: frame(40).id, name: 'Graduation' }];
  const photos = rows(count, (i) => ({
    ...frame(40 + i, `Graduation ${i}`),
    caption: null,
    categoryId: categories[0].id,
  }));
  const testimonials = rows(count, (i) => ({
    id: frame(50 + i).id,
    person: `Graduate ${i}`,
    quote: 'The photos came out better than we hoped.',
  }));
  const settings = { ...emptySettings, ...copy };
  if (outcome === 'short') settings.servicesDescription = '';
  const reel = {
    rotationEnabled: true,
    frames: [frame(1, 'Portrait one'), frame(2, 'Portrait two')],
  };
  const responses = new Map([
    ['/api/v1/site-settings', { body: settings }],
    ['/api/v1/branches', { body: branches }],
    ['/api/v1/service-packages', { body: packages }],
    ['/api/v1/studio-services', { body: services }],
    ['/api/v1/gallery', { body: { categories: count ? categories : [], photos } }],
    ['/api/v1/testimonials', { body: testimonials }],
    ['/api/v1/home-reel', { body: reel }],
  ]);
  const failure = { status: 500, body: { error: 'fixture failure' } };
  if (outcome === 'failure') responses.set(routes[id].path, failure);
  if (outcome === 'reel-failure') responses.set('/api/v1/home-reel', failure);
  return responses;
}

async function enter(page, base, theme) {
  page.setDefaultTimeout(10_000);
  await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
  await page.goto(`${base}/share-your-story`, { waitUntil: 'load', timeout: 30_000 });
  await page.locator('header').waitFor();
  await page.locator('main textarea').waitFor();
  await page.locator('footer').getByText('Studio 1', { exact: true }).waitFor();
  await page
    .waitForFunction(() => window.__TSR_ROUTER__ != null)
    .catch(() => {
      throw new Error('missing window.__TSR_ROUTER__ (router-core 1.172.0)');
    });
  // The root's useQuery observer attaches on mount, not during SSR.
  await page.waitForFunction(() => {
    const router = window.__TSR_ROUTER__;
    const cache = router.options.context.queryClient.getQueryCache();
    const settings = cache.find({ queryKey: ['site-settings'], exact: true });
    return router.state.status === 'idle' && settings?.getObserversCount() && settings.state.data;
  });
  await page.waitForFunction(() => document.fonts.status === 'loaded');
}

// Runs in Chromium. Record even the first pending paint, then every frame
// (including any gap between trees) until the real destination has settled.
function navigate({ to, params, search, queryKey }) {
  const router = window.__TSR_ROUTER__;
  const client = router.options.context.queryClient;
  if (client.getQueryState(queryKey)) client.removeQueries({ queryKey, exact: true });
  const started = performance.now();
  const trace = { started, frames: [], done: false };
  window.loadingTrace = trace;
  const sample = () => {
    const pending = !!document.querySelector(
      'main [aria-busy="true"], main [data-slot="skeleton"]'
    );
    if (pending || trace.frames.length) {
      trace.frames.push({
        ms: performance.now() - started,
        pending,
        top: document.querySelector('footer')?.getBoundingClientRect().top ?? null,
      });
    }
    trace.raf = requestAnimationFrame(sample);
  };
  sample();
  router.navigate({ to, params, search }).then(
    () => {
      trace.elapsed = performance.now() - started;
      trace.done = true;
    },
    (error) => {
      trace.error = String(error);
      trace.done = true;
    }
  );
}

function measure(landmarks) {
  const main = document.querySelector('main');
  const footer = document.querySelector('footer');
  const region = main.querySelector('[aria-busy="true"]');
  // Suspense can retain the previous page under display:none. Pair the
  // destination's landmarks, never that tree's zero-sized heading.
  const surface = region ?? main;
  const shapes = [...surface.querySelectorAll('[data-slot="skeleton"]')];
  const heading = surface.querySelector('h1');
  const strip = surface.querySelector('[data-strip="call-visit"]');
  const link = strip?.querySelector('a');
  const hero = surface.querySelector('[data-home-composition] > section:first-child');
  const boxes = {};
  for (const [name, selector] of Object.entries(landmarks)) {
    const el = surface.querySelector(selector);
    if (!el) continue;
    const { x, y, width, height } = el.getBoundingClientRect();
    boxes[name] = { x, y, width, height };
  }
  const type = heading && getComputedStyle(heading);
  const interactive =
    'input, textarea, select, button, a, [role=button], [contenteditable], [tabindex]';
  return {
    boxes,
    pathname: location.pathname,
    theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
    motion: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduce' : 'no-preference',
    viewport: { width: innerWidth, height: innerHeight },
    busy: region?.getAttribute('aria-label'),
    reserved: !!main.querySelector('[data-reserve]'),
    viewportMinimum: getComputedStyle(main.parentElement).minHeight,
    shapes: shapes.length,
    decorative: shapes.every(
      (el) => region?.contains(el) && el.getAttribute('aria-hidden') === 'true'
    ),
    animations: [...new Set(shapes.map((el) => getComputedStyle(el).animationName))],
    sweeps: [...new Set(shapes.map((el) => getComputedStyle(el, '::after').animationName))],
    controls: [...main.querySelectorAll(interactive)]
      .filter((el) => surface.contains(el) || el.checkVisibility())
      .map((el) => el.getAttribute('href') ?? el.tagName),
    heading: heading?.innerText,
    type: type && [
      type.fontFamily,
      type.fontSize,
      type.lineHeight,
      type.fontWeight,
      type.letterSpacing,
    ],
    description: surface.querySelector('h1 + p')?.innerText,
    minHeight: hero && parseFloat(getComputedStyle(hero).minHeight),
    image: hero?.querySelector('img')?.getAttribute('src'),
    actions: hero?.querySelector('h1 + p + div')?.childElementCount,
    strips: [...surface.querySelectorAll('[data-strip]')].map((el) => el.dataset.strip),
    packages: surface.querySelectorAll('[data-strip="featured"] h3').length,
    services: surface.querySelectorAll('[data-strip="services"] h3').length,
    cards: surface.querySelectorAll('article').length,
    closing: strip?.innerText,
    branchLink: link?.getAttribute('href'),
    footer: footer.getBoundingClientRect().toJSON(),
    footerPosition: getComputedStyle(footer).position,
    footerVisible: footer.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
    contentBottom: main.lastElementChild?.getBoundingClientRect().bottom,
    text: main.innerText,
  };
}

async function capture(page, route, file) {
  await page.waitForFunction(() => document.fonts.status === 'loaded');
  const sample = await page.evaluate(measure, route.landmarks);
  sample.namedRegion = await page
    .getByRole('region', { name: `Loading ${route.label}`, exact: true })
    .isVisible();
  sample.accessibleHeading = await page
    .locator('main')
    .getByRole('heading', {
      level: 1,
      name: sample.heading,
      exact: true,
    })
    .isVisible();
  if (sample.branchLink) {
    const branch = page.locator('[data-strip="call-visit"]').getByRole('link', {
      name: 'Find a branch',
      exact: true,
    });
    sample.branchLinkUsable = (await branch.isVisible()) && (await branch.isEnabled());
  }
  await page.screenshot({ path: file });
  return sample;
}

function differences({ pending, loaded, outcome }) {
  const deltas = {};
  // The global error page has no shared first-screen landmarks.
  if (outcome === 'failure') return deltas;
  for (const [name, before] of Object.entries(pending.boxes)) {
    const after = loaded.boxes[name];
    if (!after) continue;
    for (const key of Object.keys(before)) {
      // The list's length is unknown. Measure its start and the actual
      // first card's height, not the bottom of an arbitrarily long grid.
      if (name === 'grid' && key === 'height') continue;
      deltas[`${name}.${key}`] = after[key] - before[key];
    }
  }
  return deltas;
}

function checkResult({ id, outcome, viewport, theme, motion, loaded, trace }) {
  assert.equal(trace.error, undefined);
  assert.equal(loaded.pathname, routes[id].to);
  assert.deepEqual(loaded.viewport, viewport);
  assert.equal(loaded.theme, theme);
  assert.equal(loaded.motion, motion);
  assert.equal(loaded.busy, undefined);
  assert.equal(loaded.shapes, 0);
  assert.equal(loaded.reserved, false);
  assert.equal(loaded.footerPosition, 'static');
  assert(loaded.footerVisible && loaded.footer.height > 0);
  assert(loaded.accessibleHeading, 'missing loaded heading');
  const flowTop = Math.max(loaded.contentBottom, viewport.height - loaded.footer.height);
  assert(
    Math.abs(loaded.footer.top - flowTop) <= 1,
    `footer outside flow: ${loaded.footer.top} vs ${flowTop}`
  );
  if (outcome === 'failure') {
    assert.equal(loaded.heading, 'Something went wrong.');
    assert.match(loaded.text, /Try again/);
    return;
  }
  assert.equal(loaded.heading, copy[`${id}Title`]);
  if (id === 'home') {
    assert.equal(loaded.packages, outcome === 'empty' ? 0 : outcome === 'minimal' ? 1 : 3);
    assert.equal(loaded.services, outcome === 'empty' ? 0 : outcome === 'minimal' ? 1 : 6);
    assert.equal(loaded.actions, 2);
    if (outcome === 'empty') {
      assert.deepEqual(loaded.strips, ['gallery', 'testimonials']);
      assert.match(loaded.text, /Portfolio coming soon/);
      assert.match(loaded.text, /Client words are on their way/);
    }
    if (outcome === 'reel-failure') {
      assert.equal(loaded.image, '/photos/cover_photo.jpg');
      assert.doesNotMatch(loaded.text, /01 \/ 02/);
    } else {
      assert.match(loaded.image, /\/images\/frame[12]\.png$/);
    }
  } else if (id === 'services') {
    assert.equal(loaded.cards, outcome === 'empty' ? 0 : outcome === 'short' ? 1 : 6);
    assert(loaded.branchLinkUsable);
  }
}

function checkPending(report) {
  const { id, outcome, viewport, theme, motion, pending, loaded, trace } = report;
  const route = routes[id];
  assert(
    trace.frames.some((f) => f.pending),
    'no pending frame observed'
  );
  assert(
    pending.namedRegion && pending.busy === `Loading ${route.label}`,
    `missing named busy region: Loading ${route.label}`
  );
  assert(pending.reserved);
  assert.equal(pending.viewportMinimum, `${viewport.height}px`);
  assert.deepEqual(pending.viewport, viewport);
  assert.equal(pending.theme, theme);
  assert.equal(pending.motion, motion);
  assert(pending.shapes && pending.decorative, 'missing or exposed decorative shapes');
  assert.deepEqual(pending.animations, ['none']);
  assert.deepEqual(pending.sweeps, [motion === 'reduce' ? 'none' : 'skeletonSweep']);
  assert.deepEqual(pending.controls, id === 'services' ? ['/branches'] : []);
  assert.equal(pending.heading, copy[`${id}Title`]);
  assert(pending.accessibleHeading, 'pending heading hidden from assistive technology');
  const noCopy = id === 'services' && outcome === 'short';
  assert.equal(pending.description, noCopy ? undefined : copy[`${id}Description`]);
  if (id === 'home') {
    assert.equal(pending.image, undefined);
    assert(pending.minHeight >= viewport.height * 0.82 - 0.01);
    assert.equal(pending.actions, 2);
    assert.deepEqual(pending.strips, ['featured', 'gallery', 'services', 'testimonials']);
  } else if (id === 'services') {
    assert.match(pending.closing, /Call or visit a branch/);
    assert.equal(pending.branchLink, '/branches');
    assert(pending.branchLinkUsable);
    assert(pending.boxes.card.height >= 288);
  }
  const long = outcome === 'long' || outcome === 'reel-failure';
  assert(pending.footerVisible && pending.footer.top >= viewport.height);
  assert(
    trace.frames.some((frame) => !frame.pending),
    'missing settled footer frames'
  );
  for (const frame of trace.frames) {
    assert(frame.top != null, 'footer missing during navigation');
    if (frame.pending || long)
      assert(frame.top >= viewport.height, `footer intrusion: ${JSON.stringify(frame)}`);
  }
  if (long) assert(loaded.footer.top >= viewport.height);
  for (const name of Object.keys(route.landmarks)) {
    if (name === 'copy' && noCopy) {
      assert(!loaded.boxes.copy);
      continue;
    }
    const before = pending.boxes[name];
    assert(before?.width && before.height, `missing pending ${name}`);
    if (outcome === 'failure' || (name === 'card' && outcome === 'empty')) continue;
    const after = loaded.boxes[name];
    assert(after?.width && (after.height || name === 'grid'), `missing loaded ${name}`);
  }
  if (outcome === 'failure') return;
  assert.deepEqual(pending.type, loaded.type);
  assert.equal(pending.description, loaded.description);
  if (id === 'home') assert.equal(pending.minHeight, loaded.minHeight);
  for (const [name, delta] of Object.entries(report.deltas)) {
    assert(Math.abs(delta) <= 1, `${name} moved ${delta} CSS px`);
  }
}

async function visit(page, fixtures, report, prefix) {
  const { id, outcome } = report;
  const route = routes[id];
  const fast = outcome === 'fast';
  if (fast) {
    // Time a fast data read, not compilation of a cold Vite chunk. This
    // loads component code only, not the route loader or any query data.
    await page.waitForFunction(async (to) => {
      const router = window.__TSR_ROUTER__;
      await router.loadRouteChunk(router.routesById[to] ?? router.routesById[`${to}/`]);
      return true;
    }, route.to);
  }
  fixtures.hold(route.path);
  try {
    await page.evaluate(navigate, route);
    await fixtures.waitForRead(route.path);
    report.held = route.path;
    if (!fast) {
      // Also accept the old unlabelled skeleton here: capture BOTH states
      // and verify routing/fixtures before checking pending semantics.
      await page.waitForFunction(() => {
        const trace = window.loadingTrace;
        return trace.frames.at(-1)?.pending && performance.now() - trace.started >= 1000;
      });
      report.pending = await capture(page, route, `${prefix}-pending.png`);
      if (outcome === 'follow-link') {
        // Exercise the actual link before releasing Services, without
        // hovering a preload target or disturbing a geometry measurement.
        const strip = page.locator('[data-strip="call-visit"]');
        await strip.getByRole('link', { name: 'Find a branch' }).press('Enter');
        await page.locator('main').getByText('Studio 1', { exact: true }).waitFor();
        assert.equal(new URL(page.url()).pathname, '/branches');
        await page.screenshot({ path: `${prefix}-loaded.png` });
        return;
      }
    }
  } finally {
    fixtures.release(route.path);
  }
  await page.waitForFunction(
    () => window.loadingTrace.done && window.__TSR_ROUTER__.state.status === 'idle'
  );
  await page.locator('main h1').waitFor();
  if (id === 'services' && outcome !== 'empty' && outcome !== 'failure') {
    // Reveal has an existing 16px entrance. Sample the actual settled
    // card, not an intermediate animation transform.
    await page.waitForFunction(() => {
      const card = document.querySelector('main [data-reveal][data-shown]');
      return card && getComputedStyle(card).opacity === '1' && !card.getAnimations().length;
    });
  }
  report.loaded = await capture(page, route, `${prefix}-loaded.png`);
  report.trace = await page.evaluate(() => {
    cancelAnimationFrame(window.loadingTrace.raf);
    return window.loadingTrace;
  });
  if (!fast) {
    report.deltas = differences(report);
    const distances = Object.values(report.deltas).map(Math.abs);
    report.worstDelta = distances.length ? Math.max(...distances) : null;
    report.minimumFooterTop = Math.min(...report.trace.frames.map((frame) => frame.top));
  }
  checkResult(report);
  if (fast) {
    assert.equal(report.trace.frames.length, 0, 'pending flash on fast navigation');
    assert(report.trace.elapsed < 500, `fast navigation took ${report.trace.elapsed}ms`);
  } else {
    checkPending(report);
  }
}

export async function runLoadingChecks({ browser, base, cases, fixtures }) {
  assert(cases.length, 'no loading cases selected');
  for (const id of cases) assert(Object.hasOwn(routes, id), `unknown loading case: ${id}`);
  const dir = await mkdtemp(join(tmpdir(), 'probe-landing-loading-'));
  console.log(`Loading evidence: ${dir}`);
  const totals = { base: 0, outcomes: 0, navigation: 0 };
  const failures = [];
  async function run(ids, outcome, viewport, theme, motion) {
    fixtures.select(ids[0], outcome);
    const context = await browser.newContext({
      viewport,
      colorScheme: theme,
      reducedMotion: motion,
    });
    const page = await context.newPage();
    try {
      await enter(page, base, theme);
      for (const id of ids) {
        const key = [
          ids.length > 1 ? `between-${id}` : id,
          outcome,
          viewport.width,
          theme,
          motion,
        ].join('-');
        const prefix = join(dir, key);
        const report = { id, outcome, viewport, theme, motion };
        try {
          await visit(page, fixtures, report, prefix);
          const group =
            ids.length > 1 || outcome === 'fast' || outcome === 'follow-link'
              ? 'navigation'
              : outcome === 'long'
                ? 'base'
                : 'outcomes';
          totals[group]++;
          const elapsed = report.trace ? `${report.trace.elapsed.toFixed(0)}ms` : 'link followed';
          console.log(
            `PASS ${key}: ${report.held} ${elapsed}, Δ=${report.worstDelta ?? 'n/a'} footer=${report.minimumFooterTop ?? 'n/a'}`
          );
        } catch (err) {
          report.error = err.message;
          failures.push(key);
          console.error(`FAIL ${key}: held=${report.held} loaded=${report.loaded?.heading}`, err);
          await page.screenshot({ path: `${prefix}-failure.png` });
          break;
        } finally {
          await writeFile(`${prefix}.json`, JSON.stringify(report, null, 2));
        }
      }
    } finally {
      await context.close();
    }
  }
  for (const viewport of widths) {
    for (const theme of ['light', 'dark']) {
      for (const motion of ['no-preference', 'reduce']) {
        for (const id of cases) await run([id], 'long', viewport, theme, motion);
        assert(!failures.length, `failed loading checks: ${failures.join(', ')}`);
        if (cases.includes('home') && cases.includes('services')) {
          // Home primes Services; the second held read proves exact eviction.
          await run(['home', 'services'], 'long', viewport, theme, motion);
        }
        if (cases.includes('services'))
          await run(['services'], 'follow-link', viewport, theme, motion);
        for (const id of cases) await run([id], 'fast', viewport, theme, motion);
        assert(!failures.length, `failed navigations: ${failures.join(', ')}`);
        for (const id of cases) {
          for (const outcome of routes[id].outcomes)
            await run([id], outcome, viewport, theme, motion);
        }
        assert(!failures.length, `failed outcomes: ${failures.join(', ')}`);
      }
    }
  }
  console.log('Loading checks:', totals);
  assert(!failures.length && totals.base === cases.length * 12, 'incomplete loading run');
}
