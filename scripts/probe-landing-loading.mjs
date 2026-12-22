// #400: imported by probe-home-reel.mjs only. Use the real client router,
// server functions and API client. No CSS overrides, masks or fake clocks.
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const catalogLandmarks = {
  heading: 'h1, .text-4xl:has(> [data-slot="skeleton"])',
  copy: '.text-4xl + .max-w-prose',
  grid: '.grid',
  card: '.grid > :first-child',
  cover: '.grid [class*="aspect-"]',
  body: '.grid [class*="aspect-"] + div',
};

const bookQuestion = 'Where would you like to book?';
const prefill = {
  branch: '00000000-0000-4000-8000-000000000012',
  service: '00000000-0000-4000-8000-000000000031',
};
const appointmentId = '99999999-9999-4999-8999-999999999999';
const missingId = '88888888-8888-4888-8888-888888888888';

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
    link: { name: 'Find a branch', to: '/branches', result: 'Studio 1' },
    outcomes: ['short', 'empty', 'failure', 'missing-settings'],
    landmarks: {
      heading: catalogLandmarks.heading,
      copy: catalogLandmarks.copy,
      grid: 'section:first-child > .grid',
      card: 'section:first-child > .grid > :first-child',
    },
  },
  packages: {
    label: 'Packages',
    to: '/packages',
    path: '/api/v1/service-packages',
    queryKey: ['service-packages'],
    outcomes: ['short', 'empty', 'failure', 'missing-settings'],
    landmarks: catalogLandmarks,
  },
  'package-detail': {
    label: 'Package details',
    to: '/packages/$slug',
    link: { name: 'All packages', to: '/packages', result: 'Portrait package 1' },
    outcomes: ['short', 'unknown', 'inactive', 'failure'],
    landmarks: {
      back: 'a[href="/packages"]',
      split: 'a[href="/packages"] + .grid',
      plate: '.grid > :first-child',
      panel: '.grid > :nth-child(2)',
      heading: 'h1, [data-slot="skeleton"].text-2xl',
      sheet: 'h2',
      groups: 'h2 + .grid',
    },
  },
  branches: {
    label: 'Branches',
    to: '/branches',
    path: '/api/v1/branches',
    queryKey: ['branches'],
    outcomes: ['short', 'empty', 'failure', 'missing-settings'],
    landmarks: catalogLandmarks,
  },
  about: {
    label: 'About',
    to: '/about',
    path: '/api/v1/gallery',
    queryKey: ['gallery'],
    alsoHold: { path: '/api/v1/testimonials', queryKey: ['testimonials'] },
    link: { name: 'Share your story', to: '/share-your-story', result: 'Your experience' },
    outcomes: ['short', 'empty', 'failure', 'testimonials-failure', 'missing-settings'],
    landmarks: {
      heading: catalogLandmarks.heading,
      copy: catalogLandmarks.copy,
      story: '.text-4xl + .max-w-prose + div',
      portfolio: '#gallery h2',
      tabs: '#gallery h2 + div',
      grid: '#gallery .grid',
      tile: '#gallery .grid > :first-child',
      testimonials: '#testimonials h2',
      submission: '#testimonials > div:last-child',
    },
  },
  book: {
    label: 'Book',
    to: '/book',
    // Base UI Progress includes a visually hidden presentation span ("x").
    pendingText: `x${bookQuestion}Your booking`,
    path: '/api/v1/service-packages',
    queryKey: ['service-packages'],
    outcomes: ['prefill', 'short', 'empty', 'failure'],
    landmarks: {
      heading: 'h2',
      progress: '[role=progressbar][aria-label="Booking step 1 of 5"]',
      panel: '.grid > :has(> h2)',
      branchArea: 'section[data-step="1"]',
      rail: '[data-summary-rail]',
    },
  },
  'booking-details': {
    label: 'Booking details',
    to: '/booking/$id',
    pendingText: '',
    outcomes: ['missing', 'failure'],
    landmarks: { confirmation: '.max-w-lg.rounded-xl.border' },
  },
};
export const loadingCaseIds = Object.keys(routes);

function routeFor(id, outcome) {
  const route = routes[id];
  if (id === 'book' && outcome === 'prefill') return { ...route, search: prefill };
  if (id === 'booking-details') {
    const uuid = isMissing(outcome) ? missingId : appointmentId;
    return {
      ...route,
      params: { id: uuid },
      pathname: `/booking/${uuid}`,
      path: `/api/v1/appointments/${uuid}`,
      queryKey: ['appointments', 'by-id', uuid],
    };
  }
  if (id !== 'package-detail') return route;
  const slug = isMissing(outcome) ? `${outcome}-package` : 'portrait-package-1';
  return {
    ...route,
    params: { slug },
    pathname: `/packages/${slug}`,
    path: `/api/v1/service-packages/${slug}`,
    queryKey: ['service-packages', 'by-slug', slug],
  };
}

function isMissing(outcome) {
  return outcome === 'unknown' || outcome === 'inactive' || outcome === 'missing';
}

function isFailure(outcome) {
  return outcome === 'failure' || outcome === 'testimonials-failure';
}

const copy = {
  homeTitle: 'Portraits in natural light.',
  homeDescription: 'From graduation photos to family portraits, plan a session at our studio.',
  servicesTitle: 'Studio services',
  servicesDescription: 'Find portraits, printing and framing at a studio near you.',
  packagesTitle: 'Portrait packages',
  packagesDescription: 'Browse our studio packages and see what each session includes.',
  branchesTitle: 'Our studios',
  branchesDescription: 'Call or visit one of our three branches.',
  aboutTitle: 'About our studio',
  aboutDescription: 'Meet the people behind the portraits.',
  aboutStory: 'We began in a small studio.\nToday our team works in three cities.',
};
const dates = { createdAt: '2026-09-04T00:00:00.000Z', updatedAt: '2026-09-04T00:00:00.000Z' };
const widths = [
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
];

function bookBranchCount(outcome) {
  if (outcome === 'empty') return 0;
  if (outcome === 'short') return 1;
  // Exercise a scrolling two-column layout on desktop as well as phones.
  return outcome === 'long' ? 9 : 3;
}

// Public read shapes from packages/api-client/test/mock-api.ts. Keep the
// selected data deterministic even when several loaders race the held GET.
export function loadingResponses(id, outcome, emptySettings, frame) {
  const rows = (count, row) => Array.from({ length: count }, (_, i) => row(i + 1));
  const count = outcome === 'empty' ? 0 : outcome === 'minimal' || outcome === 'short' ? 1 : 6;
  const branchCount =
    id === 'book' ? bookBranchCount(outcome) : id === 'branches' ? Math.min(count, 3) : 3;
  const branches = rows(branchCount, (i) => ({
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
    coverImageUrl: outcome === 'short' ? null : frame(i).photoUrl,
  }));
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
    coverImageUrl: outcome === 'short' ? null : frame(i).photoUrl,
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
    bookableBranchIds: outcome === 'prefill' ? branches.map((b) => b.id) : [branches[0].id],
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
  if (outcome === 'short' && ['services', 'packages', 'branches'].includes(id)) {
    settings[`${id}Description`] = '';
  }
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
  const route = routeFor(id, outcome);
  if (id === 'book') responses.set('/api/v1/addon-services', { body: [] });
  if (id === 'booking-details') {
    const appointment = {
      ...dates,
      id: appointmentId,
      branchId: branches[0].id,
      servicePackageId: packages[0].id,
      studioServiceId: null,
      customerName: 'Ada Lovelace',
      customerEmail: 'ada@example.com',
      customerPhone: '+63 917 222 2222',
      scheduledAt: '2026-12-25T01:30:00.000Z',
      status: 'pending',
      kind: 'scheduled',
      bookedPriceCents: 220000,
      notes: null,
      addonServices: [{ addonServiceId: frame(70).id, name: 'Extra print', priceCents: 12000 }],
    };
    responses.set(
      route.path,
      isMissing(outcome)
        ? { status: 404, body: { error: 'Appointment not found.' } }
        : { body: appointment }
    );
  }
  if (id === 'package-detail') {
    if (isMissing(outcome)) {
      // Public API deliberately gives both slugs the same response.
      responses.set(route.path, { status: 404, body: { error: 'Package not found.' } });
    } else {
      responses.set(route.path, { body: detailFixture(packages[0], outcome, frame) });
    }
  }
  const failure = { status: 500, body: { error: 'fixture failure' } };
  if (outcome === 'failure') responses.set(route.path, failure);
  if (outcome === 'testimonials-failure') responses.set(route.alsoHold.path, failure);
  if (outcome === 'missing-settings') responses.set('/api/v1/site-settings', failure);
  if (outcome === 'reel-failure') responses.set('/api/v1/home-reel', failure);
  return responses;
}

function detailFixture(pkg, outcome, frame) {
  if (outcome === 'short') return { ...pkg, priceCents: null };
  const frameId = frame(60).id;
  return {
    ...pkg,
    frames: [{ id: frameId, frameNumber: 1 }],
    inclusions: Array.from({ length: 21 }, (_, index) => {
      const kind = ['framed_picture', 'print', 'privilege'][index % 3];
      return {
        ...dates,
        id: frame(70 + index).id,
        kind,
        quantity: kind === 'privilege' ? null : 1,
        printSize:
          kind === 'privilege' ? null : { id: frame(61).id, code: '8R', description: '8R' },
        attires: [{ id: frame(62).id, name: 'Toga' }],
        frameId: kind === 'framed_picture' ? frameId : null,
        description: `Portrait ${index + 1}`,
      };
    }),
  };
}

async function checkStoryForm(page) {
  const form = page.locator('main form');
  assert(await form.getByLabel('Your experience').isEditable());
  assert(await form.getByLabel('Your name').isEditable());
  assert(await form.getByRole('button', { name: 'Send my story' }).isDisabled());
  assert.equal(await page.locator('main [aria-busy=true], main [data-slot=skeleton]').count(), 0);
}

async function enter(page, base, theme, outcome, id) {
  page.setDefaultTimeout(10_000);
  await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
  await page.goto(`${base}/share-your-story`, { waitUntil: 'load', timeout: 30_000 });
  await page.locator('header').waitFor();
  await page.locator('main textarea').waitFor();
  if (id !== 'book' || outcome !== 'empty') {
    await page.locator('footer').getByText('Studio 1', { exact: true }).waitFor();
  }
  await page
    .waitForFunction(() => window.__TSR_ROUTER__ != null)
    .catch(() => {
      throw new Error('missing window.__TSR_ROUTER__ (router-core 1.172.0)');
    });
  // The root's useQuery observer attaches on mount, not during SSR.
  await page.waitForFunction((missing) => {
    const router = window.__TSR_ROUTER__;
    const cache = router.options.context.queryClient.getQueryCache();
    const settings = cache.find({ queryKey: ['site-settings'], exact: true });
    return (
      router.state.status === 'idle' &&
      settings?.getObserversCount() &&
      (missing ? !settings.state.data : !!settings.state.data)
    );
  }, outcome === 'missing-settings');
  await page.waitForFunction(() => document.fonts.status === 'loaded');
  await checkStoryForm(page);
}

// Runs in Chromium. Record even the first pending paint, then every frame
// (including any gap between trees) until the real destination has settled.
function navigate({ to, params, search, queryKey, alsoHold, pendingText, fast }) {
  const router = window.__TSR_ROUTER__;
  const client = router.options.context.queryClient;
  for (const key of [queryKey, alsoHold?.queryKey]) {
    if (key && client.getQueryState(key)) client.removeQueries({ queryKey: key, exact: true });
  }
  // Drop the dev module waterfall from Chromium's finite resource buffer.
  if (fast) performance.clearResourceTimings();
  const started = performance.now();
  const trace = { started, frames: [], done: false };
  if (fast) trace.paints = [];
  window.loadingTrace = trace;
  const sample = (timestamp) => {
    if (fast && !trace.done && timestamp !== undefined) {
      trace.paints.push(performance.now() - started);
    }
    const region = document.querySelector('main [aria-busy="true"]');
    const pending = !!region || !!document.querySelector('main [data-slot="skeleton"]');
    // A transient selection or confirmation is still a leak, even when
    // it disappears before the screenshot. Ignore the previous Suspense tree.
    if (region && pendingText !== undefined) {
      const unexpected = region.querySelector(
        'button, a, input, textarea, select, [role=button], [aria-pressed], [aria-selected], [data-offering], [data-back], dl, svg, img, [role=status]'
      );
      if (region.textContent !== pendingText || unexpected) {
        trace.unverified ??= { text: region.textContent, element: unexpected?.outerHTML };
      }
    }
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

function checkFast(trace, heldReads) {
  assert.equal(trace.frames.length, 0, 'pending flash on fast navigation');
  assert(trace.reads.length >= heldReads, 'missing browser timing for held server-function reads');
  // Count opportunities to present the route, not wall time spent waiting
  // on loopback/Vite or a descheduled browser. Check *all* gaps, including
  // before the first read. Overlapping reads (five on Home) count only once.
  trace.unblockedPaints = trace.paints.filter(
    (ms) => !trace.reads.some(({ start, end }) => start <= ms && ms <= end)
  );
  // Allow dispatch and React commit, but not a minimum-duration wait:
  // six frames in headless Chromium are ~100ms, vs 30 for a 500ms hold.
  assert(
    trace.unblockedPaints.length < 6,
    `fast navigation waited ${trace.unblockedPaints.length} frames outside data reads (${trace.elapsed}ms total)`
  );
}

function measure({ landmarks, to }) {
  const main = document.querySelector('main');
  const footer = document.querySelector('footer');
  const region = main.querySelector('[aria-busy="true"]');
  // Suspense can retain the previous page under display:none. Pair the
  // destination's landmarks, never that tree's zero-sized heading.
  const surface = region ?? main;
  const shapes = [...surface.querySelectorAll('[data-slot="skeleton"]')];
  const heading = surface.querySelector(to === '/book' ? 'h1, h2' : 'h1');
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
  const line = landmarks.heading && surface.querySelector(landmarks.heading);
  const type = line && getComputedStyle(line);
  const visible = (selector) =>
    document.querySelector(selector)?.checkVisibility({
      visibilityProperty: true,
      opacityProperty: true,
    });
  const interactive =
    'input, textarea, select, button, a, [role=button], [contenteditable], [tabindex]';
  return {
    boxes,
    chrome:
      visible('header a[href="/"]') &&
      visible('footer nav a') &&
      visible(
        innerWidth >= 768 ? 'header [aria-label="Toggle theme"]' : 'header [aria-label="Menu"]'
      ),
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
    headingLevel: heading && Number(heading.tagName[1]),
    book: to === '/book' && {
      search: Object.fromEntries(new URLSearchParams(location.search)),
      step: surface.querySelector(landmarks.progress)?.getAttribute('aria-valuenow'),
      choices: [...surface.querySelectorAll('section[data-step="1"] button')].map((button) => ({
        name: button.firstElementChild?.innerText,
        pressed: button.getAttribute('aria-pressed'),
        enabled: !button.disabled && button.checkVisibility(),
      })),
      summary: [...surface.querySelectorAll('[data-summary-rail] dd')].map((dd) => dd.innerText),
    },
    type: type && [
      type.fontFamily,
      type.fontSize,
      type.lineHeight,
      type.fontWeight,
      type.letterSpacing,
    ],
    description: surface.querySelector('h1 + p')?.innerText,
    copyPlaceholders: ['copy', 'story'].filter((name) => {
      const box = landmarks[name] && surface.querySelector(landmarks[name]);
      const shape = '[data-slot="skeleton"][aria-hidden="true"]';
      return box && !box.textContent && (box.matches(shape) || box.querySelector(shape));
    }),
    story: [...surface.querySelectorAll('[data-about-anchors] h1 ~ div p')].map((p) => p.innerText),
    photos: surface.querySelectorAll('[data-portfolio-grid] img').length,
    quotes: surface.querySelectorAll('blockquote').length,
    groups: surface.querySelectorAll('section h3').length,
    plates: surface.querySelectorAll('a[href^="/packages/"]').length,
    bodyPadding: boxes.body && getComputedStyle(surface.querySelector(landmarks.body)).padding,
    gridColumns:
      boxes.grid &&
      getComputedStyle(surface.querySelector(landmarks.grid)).gridTemplateColumns.split(' ').length,
    rowSize: boxes.grid && getComputedStyle(surface.querySelector(landmarks.grid)).gridAutoRows,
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
  const sample = await page.evaluate(measure, route);
  sample.namedRegion = await page
    .getByRole('region', { name: `Loading ${route.label}`, exact: true })
    .isVisible();
  sample.accessibleHeading =
    !!sample.heading &&
    (await page
      .locator('main')
      .getByRole('heading', { level: sample.headingLevel, name: sample.heading, exact: true })
      .isVisible());
  if (route.link) {
    const link = page.locator('main').getByRole('link', { name: route.link.name, exact: true });
    sample.linkUsable =
      (await link.isVisible()) &&
      (await link.isEnabled()) &&
      (await link.getAttribute('href')) === route.link.to;
  }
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

function differences({ pending, loaded, outcome, viewport }) {
  const deltas = {};
  // Global replacements have no shared first-screen landmarks.
  if (isFailure(outcome) || isMissing(outcome)) return deltas;
  for (const [name, before] of Object.entries(pending.boxes)) {
    const after = loaded.boxes[name];
    if (!after) continue;
    for (const key of Object.keys(before)) {
      // Only compare stable heights, not arbitrary list lengths.
      if (key === 'height' && ['grid', 'groups', 'confirmation'].includes(name)) continue;
      if (
        key === 'height' &&
        viewport.width < 768 &&
        outcome === 'short' &&
        ['panel', 'split'].includes(name)
      )
        continue;
      deltas[`${name}.${key}`] = after[key] - before[key];
    }
  }
  return deltas;
}

// Keep the raw coordinates AND deltas in evidence, even where the loaded
// page changes its content-dependent position by design.
function positionException({ id, outcome }, key) {
  if (
    id === 'about' &&
    ['short', 'empty'].includes(outcome) &&
    ['testimonials.y', 'submission.y'].includes(key)
  ) {
    return 'Fewer portfolio rows before this section';
  }
}

function checkResult({ id, outcome, viewport, theme, motion, loaded, trace }) {
  assert.equal(trace.error, undefined);
  const route = routeFor(id, outcome);
  assert.equal(loaded.pathname, route.pathname ?? route.to);
  assert(loaded.chrome, 'missing loaded chrome');
  assert.deepEqual(loaded.viewport, viewport);
  assert.equal(loaded.theme, theme);
  assert.equal(loaded.motion, motion);
  assert.equal(loaded.busy, undefined);
  assert.equal(loaded.shapes, 0);
  assert.equal(loaded.reserved, false);
  assert.equal(loaded.footerPosition, 'static');
  assert(loaded.footerVisible && loaded.footer.height > 0);
  // The verified card opens with a paragraph, not a page heading.
  const verified = id === 'booking-details' && !isFailure(outcome) && !isMissing(outcome);
  if (!verified) assert(loaded.accessibleHeading, 'missing loaded heading');
  const flowTop = Math.max(loaded.contentBottom, viewport.height - loaded.footer.height);
  assert(
    Math.abs(loaded.footer.top - flowTop) <= 1,
    `footer outside flow: ${loaded.footer.top} vs ${flowTop}`
  );
  if (id === 'book' && isFailure(outcome)) {
    assert(!loaded.boxes.rail && !loaded.boxes.branchArea);
    assert.deepEqual(loaded.book.choices, []);
    assert.deepEqual(loaded.book.summary, []);
  }
  if (id === 'booking-details' && !verified) {
    assert(!loaded.boxes.confirmation);
    assert.doesNotMatch(loaded.text, /confirmed|✓|Confirmation #|Ada|ada@|PHT|₱/);
  }
  if (isFailure(outcome)) {
    assert.equal(loaded.heading, 'Something went wrong.');
    assert.match(loaded.text, /Try again/);
    return;
  }
  if (isMissing(outcome)) {
    assert.equal(loaded.heading, 'This page never developed.');
    assert.match(loaded.text, /Back to home/);
    assert.deepEqual(loaded.controls, ['/', '/branches']);
    return;
  }
  if (id === 'book') {
    const filled = outcome === 'prefill';
    assert.equal(loaded.heading, bookQuestion);
    assert.equal(loaded.book.step, '20');
    assert.deepEqual(loaded.book.search, route.search ?? {});
    assert.deepEqual(
      loaded.book.choices,
      Array.from({ length: bookBranchCount(outcome) }, (_, i) => ({
        name: `Studio ${i + 1}`,
        pressed: String(filled && i === 1),
        enabled: true,
      }))
    );
    assert.deepEqual(
      loaded.book.summary,
      filled
        ? ['Studio 2', 'Studio session 1', 'Not scheduled yet', '₱500.00']
        : ['-', '-', 'Not scheduled yet', '₱0.00']
    );
    return;
  }
  if (verified) {
    assert(loaded.boxes.confirmation);
    for (const text of [
      'Booking confirmed ✓',
      appointmentId,
      'Studio 1',
      'Portrait package 1',
      'Extra print · ₱120.00',
      'Dec 25, 2026, 9:30 AM (PHT)',
      '₱2,320.00',
      'ada@example.com',
    ]) {
      assert(loaded.text.includes(text), `missing verified detail: ${text}`);
    }
    return;
  }
  const title = id === 'package-detail' ? 'Portrait package 1' : copy[`${id}Title`];
  assert.equal(loaded.heading, outcome === 'missing-settings' ? route.label : title);
  if (route.link) assert(loaded.linkUsable, `missing loaded ${route.link.name} link`);
  const count = outcome === 'empty' ? 0 : outcome === 'short' ? 1 : 6;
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
      assert.equal(loaded.image, '/photos/cover_photo.webp');
      assert.doesNotMatch(loaded.text, /01 \/ 02/);
    } else {
      assert.match(loaded.image, /\/images\/frame[12]\.png$/);
    }
  } else if (id === 'services') {
    assert.equal(loaded.cards, outcome === 'empty' ? 0 : outcome === 'short' ? 1 : 6);
    assert(loaded.branchLinkUsable);
  } else if (id === 'packages' || id === 'branches') {
    const packages = id === 'packages';
    assert.equal(packages ? loaded.plates : loaded.cards, packages ? count : Math.min(count, 3));
    if (!count) {
      assert.match(loaded.text, packages ? /No packages to show/ : /Our branches are being set up/);
      assert.match(loaded.text, /Back to home/);
      assert.deepEqual(loaded.controls, ['/']);
    } else {
      assert.match(loaded.text, packages ? /Portrait package 1/ : /Studio 1/);
      if (count === 1) assert.match(loaded.text, /Cover photo coming soon/);
      if (!packages) assert.doesNotMatch(loaded.text, /Open in Maps/);
    }
  } else if (id === 'package-detail') {
    assert.match(loaded.text, /What's included/);
    if (outcome === 'short') {
      assert.match(loaded.text, /Cover photo coming soon/);
      assert.doesNotMatch(loaded.text, /₱/);
      assert.equal(loaded.groups, 0);
      assert(!loaded.controls.includes('BUTTON'));
    } else {
      assert.equal(loaded.groups, 3);
      assert.match(loaded.text, /₱/);
      assert(loaded.controls.includes('BUTTON'));
    }
  } else if (id === 'about') {
    assert.equal(loaded.photos, count);
    assert.equal(loaded.quotes, count);
    if (outcome !== 'missing-settings') assert.deepEqual(loaded.story, copy.aboutStory.split('\n'));
    if (!count) {
      assert.match(loaded.text, /Portfolio coming soon/);
      assert.match(loaded.text, /What clients say is coming soon/);
      assert.deepEqual(loaded.controls, ['/share-your-story']);
    } else {
      assert.match(loaded.text, /Graduation/);
      assert.match(loaded.text, /The photos came out better/);
    }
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
  const reserve = id !== 'booking-details';
  assert.equal(pending.reserved, reserve);
  assert(pending.chrome, 'missing pending chrome');
  if (reserve) assert.equal(pending.viewportMinimum, `${viewport.height}px`);
  assert.deepEqual(pending.viewport, viewport);
  assert.equal(pending.theme, theme);
  assert.equal(pending.motion, motion);
  assert(pending.shapes && pending.decorative, 'missing or exposed decorative shapes');
  assert.deepEqual(pending.animations, ['none']);
  assert.deepEqual(pending.sweeps, [motion === 'reduce' ? 'none' : 'skeletonSweep']);
  assert.deepEqual(pending.controls, route.link ? [route.link.to] : []);
  if (route.link) assert(pending.linkUsable, `missing pending ${route.link.name} link`);
  const unresolved =
    outcome === 'missing-settings' || id === 'package-detail' || id === 'booking-details';
  if (unresolved) {
    assert.equal(pending.heading, undefined, 'invented unresolved heading');
  } else {
    assert.equal(pending.heading, id === 'book' ? bookQuestion : copy[`${id}Title`]);
    assert(pending.accessibleHeading, 'pending heading hidden from assistive technology');
  }
  const omittedCopy = outcome === 'short' && ['services', 'packages', 'branches'].includes(id);
  assert.equal(
    pending.description,
    unresolved || omittedCopy ? undefined : copy[`${id}Description`]
  );
  if (route.pendingText !== undefined) {
    assert.equal(trace.unverified, undefined, 'unverified booking content during pending');
    assert.equal(pending.text.replaceAll('\n', ''), route.pendingText);
  }
  if (id === 'book') {
    assert.equal(pending.book.step, '20');
    assert.deepEqual(pending.book.search, routeFor(id, outcome).search ?? {});
    assert.deepEqual(pending.book.choices, []);
    assert.deepEqual(pending.book.summary, []);
  } else if (id === 'home') {
    assert.equal(pending.image, undefined);
    assert(pending.minHeight >= viewport.height * 0.82 - 0.01);
    assert.equal(pending.actions, 2);
    assert.deepEqual(pending.strips, ['featured', 'gallery', 'services', 'testimonials']);
  } else if (id === 'services') {
    assert.match(pending.closing, /Call or visit a branch/);
    assert.equal(pending.branchLink, '/branches');
    assert(pending.branchLinkUsable);
    assert(pending.boxes.card.height >= 288);
  } else if (id === 'packages' || id === 'branches') {
    const ratio = id === 'packages' ? 4 / 3 : 16 / 9;
    assert.equal(pending.gridColumns, viewport.width < 640 ? 1 : 2);
    assert.equal(pending.bodyPadding, id === 'packages' ? '20px' : '24px');
    assert(Math.abs(pending.boxes.cover.width / ratio - pending.boxes.cover.height) <= 1);
    assert.doesNotMatch(pending.text, /Open in Maps/);
  } else if (id === 'package-detail') {
    const { plate, panel } = pending.boxes;
    assert(plate.height >= (viewport.width < 768 ? 256 : 416));
    assert(
      viewport.width < 768 ? panel.y >= plate.y + plate.height : panel.x >= plate.x + plate.width
    );
    assert.match(pending.text, /What's included/);
    if (outcome === 'short' && viewport.width < 768) {
      // These two heights are content-sized. Verify the only difference
      // is the omitted price (28px) and its 4px flex gap.
      for (const name of ['panel', 'split']) {
        assert.equal(pending.boxes[name].height - loaded.boxes[name].height, 32);
      }
    }
  } else if (id === 'about') {
    if (!unresolved) assert.deepEqual(pending.story, copy.aboutStory.split('\n'));
    assert.equal(pending.gridColumns, viewport.width < 768 ? 2 : 4);
    assert.equal(pending.rowSize, viewport.width < 768 ? '144px' : '176px');
    assert.match(pending.text, /Portfolio/);
    assert.match(pending.text, /Kind words/);
    assert.match(pending.text, /Shot with us recently/);
  }
  const expectedLong =
    (reserve && ['long', 'reel-failure', 'missing-settings'].includes(outcome)) ||
    (id === 'book' && outcome === 'prefill' && viewport.width < 768);
  // Even a sparse catalog can leave enough static content to fill the screen.
  // Use the settled content, not the footer itself, to decide which traces to guard.
  const measuredLong = reserve && loaded.contentBottom >= viewport.height;
  const long = expectedLong || measuredLong;
  report.footerGuard = expectedLong ? 'fixture' : measuredLong ? 'geometry' : null;
  assert(pending.footerVisible && pending.footerPosition === 'static');
  if (reserve) assert(pending.footer.top >= viewport.height);
  assert(
    trace.frames.some((frame) => !frame.pending),
    'missing settled footer frames'
  );
  for (const frame of trace.frames) {
    assert(frame.top != null, 'footer missing during navigation');
    if ((reserve && frame.pending) || long)
      assert(frame.top >= viewport.height, `footer intrusion: ${JSON.stringify(frame)}`);
  }
  if (long) assert(loaded.footer.top >= viewport.height);
  for (const name of Object.keys(report.expectedDisplacements)) {
    assert(Object.hasOwn(report.deltas, name), `missing displacement measurement: ${name}`);
  }
  for (const [name, delta] of Object.entries(report.deltas)) {
    if (report.exceptions[name]) continue;
    const expected = report.expectedDisplacements[name] ?? 0;
    assert(Math.abs(delta - expected) <= 1, `${name} moved ${delta} CSS px; expected ${expected}`);
  }
  if (outcome === 'missing-settings') {
    assert.deepEqual(pending.copyPlaceholders, id === 'about' ? ['copy', 'story'] : ['copy']);
  }
  for (const name of Object.keys(route.landmarks)) {
    if (name === 'copy' && omittedCopy) {
      assert(!loaded.boxes.copy);
      continue;
    }
    const before = pending.boxes[name];
    const emptyArea = name === 'branchArea' && outcome === 'empty';
    assert(before?.width && (before.height || emptyArea), `missing pending ${name}`);
    if (isFailure(outcome) || isMissing(outcome)) continue;
    if (outcome === 'empty') {
      if (['packages', 'branches'].includes(id) && name !== 'heading') continue;
      if (id === 'about' && ['tabs', 'grid', 'tile'].includes(name)) continue;
      if (name === 'card') continue;
    }
    if (name === 'groups' && outcome === 'short') continue;
    const after = loaded.boxes[name];
    assert(
      after?.width && (after.height || name === 'grid' || emptyArea),
      `missing loaded ${name}`
    );
  }
  if (isFailure(outcome) || isMissing(outcome)) return;
  assert.deepEqual(pending.type, loaded.type);
  const emptyLine = outcome === 'empty' && ['packages', 'branches'].includes(id);
  if (!unresolved && !emptyLine) assert.equal(pending.description, loaded.description);
  if (id === 'home') assert.equal(pending.minHeight, loaded.minHeight);
}

async function visit(page, fixtures, report, prefix) {
  const { id, outcome } = report;
  const route = routeFor(id, outcome);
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
  const paths = route.alsoHold ? [route.path, route.alsoHold.path] : [route.path];
  try {
    for (const path of paths) fixtures.hold(path);
    await page.evaluate(navigate, { ...route, fast });
    await Promise.all(paths.map((path) => fixtures.waitForRead(path)));
    report.held = paths.join(',');
    if (!fast) {
      // Also accept the old unlabelled skeleton here: capture BOTH states
      // and verify routing/fixtures before checking pending semantics.
      await page.waitForFunction(() => {
        const trace = window.loadingTrace;
        return trace.frames.at(-1)?.pending && performance.now() - trace.started >= 1000;
      });
      report.pending = await capture(page, route, `${prefix}-pending.png`);
      if (outcome === 'follow-link') {
        // Exercise the actual link before releasing the reads, without
        // hovering a preload target or disturbing a geometry measurement.
        const main = page.locator('main');
        await main.getByRole('link', { name: route.link.name, exact: true }).press('Enter');
        await main.getByText(route.link.result, { exact: true }).waitFor();
        assert.equal(new URL(page.url()).pathname, route.link.to);
        if (id === 'about') await checkStoryForm(page);
        await page.screenshot({ path: `${prefix}-loaded.png` });
        return;
      }
    }
  } finally {
    for (const path of paths) fixtures.release(path);
  }
  await page.waitForFunction(
    () => window.loadingTrace.done && window.__TSR_ROUTER__.state.status === 'idle'
  );
  const result = id === 'book' ? 'h2' : route.landmarks.confirmation;
  await page.locator(result ? `main h1:visible, main ${result}:visible` : 'main h1').waitFor();
  if (
    ['services', 'packages', 'branches', 'about'].includes(id) &&
    outcome !== 'empty' &&
    !isFailure(outcome)
  ) {
    // Reveal has an existing 16px entrance. Sample the actual settled
    // card, not an intermediate animation transform.
    await page.waitForFunction(() => {
      const card = document.querySelector('main [data-reveal][data-shown]');
      return card && getComputedStyle(card).opacity === '1' && !card.getAnimations().length;
    });
  }
  report.loaded = await capture(page, route, `${prefix}-loaded.png`);
  report.trace = await page.evaluate(() => {
    const trace = window.loadingTrace;
    cancelAnimationFrame(trace.raf);
    if (trace.paints) {
      trace.reads = performance
        .getEntriesByType('resource')
        .filter(
          (entry) =>
            entry.name.startsWith(`${location.origin}/_serverFn/`) &&
            entry.startTime >= trace.started &&
            entry.startTime <= trace.started + trace.elapsed
        )
        .map((entry) => ({
          start: entry.startTime - trace.started,
          end: entry.responseEnd - trace.started,
        }));
    }
    return trace;
  });
  if (!fast) {
    report.deltas = differences(report);
    report.exceptions = {};
    report.expectedDisplacements = {};
    if (id === 'package-detail' && outcome === 'short') {
      // #400 owner waiver: preserve the loaded panel's vertical centering.
      // Without the 28px price and 4px gap, only these offsets are permitted.
      report.displacementReason = 'Owner-approved unpriced package: no price row or gap';
      report.expectedDisplacements =
        report.viewport.width >= 768 ? { 'heading.y': 16 } : { 'sheet.y': -32 };
    }
    const distances = [];
    for (const [name, delta] of Object.entries(report.deltas)) {
      const reason = positionException(report, name);
      if (reason) report.exceptions[name] = reason;
      else distances.push(Math.abs(delta - (report.expectedDisplacements[name] ?? 0)));
    }
    report.worstDelta = distances.length ? Math.max(...distances) : null;
    report.minimumFooterTop = Math.min(...report.trace.frames.map((frame) => frame.top));
  }
  checkResult(report);
  if (fast) {
    checkFast(report.trace, paths.length);
  } else {
    checkPending(report);
    if (isMissing(outcome)) {
      await page
        .locator('main')
        .getByRole('link', { name: 'Call or visit a branch' })
        .press('Enter');
      await page.locator('main').getByText('Studio 1', { exact: true }).waitFor();
      assert.equal(new URL(page.url()).pathname, '/branches');
    }
  }
}

export async function runLoadingChecks({ browser, base, cases, fixtures }) {
  assert(cases.length, 'no loading cases selected');
  for (const id of cases) assert(Object.hasOwn(routes, id), `unknown loading case: ${id}`);
  const dir = await mkdtemp(join(tmpdir(), 'probe-landing-loading-'));
  console.log(`Loading evidence: ${dir}`);
  const totals = { base: 0, outcomes: 0, navigation: 0, geometryOnlyFooterGuards: 0 };
  const failures = [];
  async function run(ids, outcome, viewport, theme, motion) {
    // Hydrate the root with real branches even when the *next* read is
    // empty or broken. navigate removes precisely that primed query.
    const primeBranches = ids[0] === 'branches' && ['empty', 'failure'].includes(outcome);
    fixtures.select(ids[0], primeBranches ? 'long' : outcome);
    const context = await browser.newContext({
      viewport,
      colorScheme: theme,
      reducedMotion: motion,
    });
    const page = await context.newPage();
    try {
      await enter(page, base, theme, outcome, ids[0]);
      if (primeBranches) fixtures.select(ids[0], outcome);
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
          if (report.footerGuard === 'geometry') totals.geometryOnlyFooterGuards++;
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
        for (const id of cases) {
          if (routes[id].link) await run([id], 'follow-link', viewport, theme, motion);
        }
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
