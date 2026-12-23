// #415 task 1: pins the cold homepage entry-byte accounting and the refusal
// cases that keep an incomplete local measurement from becoming a baseline.
// Importing the probe module must never start servers or a browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import { assertCompleteColdLoad, entryTotals } from './probe-landing-entry.mjs';

const origin = 'http://127.0.0.1:4415';

function responseRow(requestId, overrides = {}) {
  return {
    requestId,
    url: `${origin}/assets/entry-abc123.js`,
    resourceType: 'script',
    mimeType: 'text/javascript',
    status: 200,
    decodedBytes: 100,
    ...overrides,
  };
}

test('counts a preload once per transfer', () => {
  const script = responseRow('req-script-1');
  const jsPreload = responseRow('req-preload-1', {
    url: `${origin}/assets/preload-abc123.js`,
    resourceType: 'other',
    mimeType: 'text/javascript; charset=utf-8',
    decodedBytes: 40,
  });
  const css = responseRow('req-css-1', {
    url: `${origin}/assets/styles-abc123.css`,
    resourceType: 'stylesheet',
    mimeType: 'text/css',
    decodedBytes: 20,
  });
  const repeatedPreload = { ...jsPreload };
  const externalScript = responseRow('req-external-script', {
    url: 'https://cdn.example.test/analytics.js',
    resourceType: 'script',
    decodedBytes: 900,
  });
  const externalImage = responseRow('req-external-image', {
    url: 'https://cdn.example.test/hero.webp',
    resourceType: 'image',
    mimeType: 'image/webp',
    decodedBytes: 700,
  });
  const rows = [script, jsPreload, css, repeatedPreload, externalScript, externalImage];

  assert.deepEqual(entryTotals(origin, rows), { jsBytes: 140, cssBytes: 20 });

  // Same URL, separate transfer: a new request id counts as another transfer.
  const secondTransferOfScript = { ...script, requestId: 'req-script-2' };
  assert.deepEqual(entryTotals(origin, [...rows, secondTransferOfScript]), {
    jsBytes: 240,
    cssBytes: 20,
  });

  const unreadableCss = responseRow('req-css-unreadable', {
    url: `${origin}/assets/styles-broken.css`,
    resourceType: 'stylesheet',
    mimeType: 'text/css',
    decodedBytes: null,
  });
  assert.throws(() => entryTotals(origin, [...rows, unreadableCss]));

  const failedScript = responseRow('req-script-failed', {
    url: `${origin}/assets/entry-broken.js`,
    resourceType: 'script',
    mimeType: 'text/javascript',
    status: 500,
    decodedBytes: 50,
  });
  assert.throws(() => entryTotals(origin, [...rows, failedScript]));
});

test('rejects incomplete cold loads', () => {
  const baseRows = [
    responseRow('req-script-1'),
    responseRow('req-css-1', {
      url: `${origin}/assets/styles-abc123.css`,
      resourceType: 'stylesheet',
      mimeType: 'text/css',
      decodedBytes: 20,
    }),
  ];
  const completeLoad = {
    origin,
    timedOut: false,
    fixtureMarkerPresent: true,
    responses: baseRows,
  };
  assert.deepEqual(assertCompleteColdLoad(completeLoad), { jsBytes: 100, cssBytes: 20 });

  assert.throws(
    () => assertCompleteColdLoad({ ...completeLoad, origin: 'http://sevendays.example' }),
    /loopback/i
  );
  assert.throws(
    () => assertCompleteColdLoad({ ...completeLoad, fixtureMarkerPresent: false }),
    /fixture marker/i
  );
  assert.throws(
    () => assertCompleteColdLoad({ ...completeLoad, timedOut: true }),
    /timeout|timed out/i
  );

  const zeroJs = [baseRows[1]];
  const zeroCss = [baseRows[0]];
  assert.throws(() => entryTotals(origin, zeroJs), /js/i);
  assert.throws(() => entryTotals(origin, zeroCss), /css/i);

  // `entryTotals` itself refuses a non-loopback target, not only the wrapper.
  assert.throws(() => entryTotals('http://sevendays.example', baseRows), /loopback/i);
});
