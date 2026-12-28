import {
  addonServices as addonServicesTable,
  appointmentAddonServices,
  appointments as appointmentsTable,
  servicePackages as servicePackagesTable,
  studioServices as studioServicesTable,
} from '@sevendays/db';
import { createAppointmentSchema } from '@sevendays/types';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/index.js';
import { resetErrorCapture, setErrorCapture } from '../src/observability/capture.js';
import { createAppointment } from '../src/services/appointments.js';
import { EMAIL_FROM, ResendRejectionError } from '../src/services/confirmation-email.js';
import { signUpSession } from './helpers/auth.js';
import { createTestDb } from './helpers/db.js';
import { mailOffTestEnv, testEnv } from './helpers/env.js';
import type { FixtureIds } from './helpers/fixtures.js';
import { loadFixtures } from './helpers/fixtures.js';
import { truncateAll } from './helpers/truncate.js';

const url = process.env.TEST_DATABASE_URL as string;
const db = createTestDb(url);
let ids: FixtureIds;

// M2 ticket 09, the confirmation email's send seam. The Resend SDK is
// mocked at the module boundary: these tests prove the wire contract
// (payload + idempotency key) and the waitUntil mechanics over real
// Postgres; the builder's copy rules are the pure unit suite's job
// (src/services/confirmation-email.test.ts).
const { sendMock, resendCtorMock } = vi.hoisted(() => ({
  sendMock: vi.fn(),
  resendCtorMock: vi.fn(),
}));
vi.mock('resend', () => ({
  // `new Resend(...)` at the call site, vitest 4 rejects `new` on a vi.fn
  // whose implementation is an arrow; the named `function` impl returning
  // the mock instance is the constructor-shaped equivalent. (Named, so the
  // style fixer doesn't rewrite it back to an arrow.)
  Resend: vi.fn(function Resend() {
    resendCtorMock();
    return { emails: { send: sendMock } };
  }),
}));

// Hono throws on c.executionCtx unless the request carries an execution
// context (app.request's 4th argument), the fake records waitUntil
// promises so a test can await the fire-and-forget send.
function fakeExecCtx() {
  const ctx = {
    promises: [] as Promise<unknown>[],
    waitUntil(promise: Promise<unknown>) {
      ctx.promises.push(promise);
    },
    passThroughOnException() {},
  };
  return ctx;
}

const MISSING_UUID = 'f0000000-0000-4000-8000-000000000000';

// The intake floor (ticket 03) rejects at-or-before-now, so a hard-coded
// future date rots into a mass 400 failure the calendar day it passes.
// All future timestamps are now-relative; past-side tests mock the clock.
const futureDate = (days = 5) => new Date(Date.now() + days * 24 * 60 * 60 * 1000);
const FUTURE_ISO = () => futureDate().toISOString();

// The list is session-gated (M4 ticket 04): every list read goes through a
// real BetterAuth session minted by the test issuer (helpers/auth.ts). The
// session is minted per call, AFTER beforeEach's truncateAll wiped the
// auth tables; a cached token would die with the truncate.
const authedListHeaders = async () => ({
  authorization: `Bearer ${(await signUpSession(url, 'list-reader@sevendays.test')).token}`,
});

beforeEach(async () => {
  await truncateAll(db);
  ids = await loadFixtures(db);
  sendMock.mockReset();
  resendCtorMock.mockReset();
  sendMock.mockResolvedValue({ data: { id: 'email-id' }, error: null });
});

const payload = (overrides: Record<string, unknown> = {}) => ({
  branchId: ids.branchA,
  servicePackageId: ids.packageCombined,
  customerName: 'Ana Reyes',
  customerEmail: 'ana@example.com',
  customerPhone: '+63 917 000 0000',
  scheduledAt: FUTURE_ISO(),
  addonServiceIds: [ids.addonMakeup],
  ...overrides,
});

const createViaApi = async (body: Record<string, unknown>) => {
  const ctx = fakeExecCtx();
  const res = await app.request(
    '/api/v1/appointments',
    {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    },
    testEnv(url),
    ctx
  );
  expect(res.status).toBe(201);
  await Promise.all(ctx.promises); // the scheduled send resolves before the test ends
  return res.json();
};

describe('POST /api/v1/appointments', () => {
  it('persists with snapshots and embedded add-ons', async () => {
    const ctx = fakeExecCtx();
    const res = await app.request(
      '/api/v1/appointments',
      {
        method: 'POST',
        body: JSON.stringify(payload()),
        headers: { 'content-type': 'application/json' },
      },
      testEnv(url),
      ctx
    );
    expect(res.status).toBe(201);
    await Promise.all(ctx.promises);
    const body = await res.json();
    expect(body.bookedPriceCents).toBe(150000);
    expect(body.kind).toBe('scheduled');
    expect(body.status).toBe('pending');
    expect(body.addonServices).toEqual([
      { addonServiceId: ids.addonMakeup, name: 'Makeup', priceCents: 12000 },
    ]);
  });

  it('returns 201 with an empty add-on list', async () => {
    const ctx = fakeExecCtx();
    const res = await app.request(
      '/api/v1/appointments',
      {
        method: 'POST',
        body: JSON.stringify(payload({ addonServiceIds: [] })),
        headers: { 'content-type': 'application/json' },
      },
      testEnv(url),
      ctx
    );
    expect(res.status).toBe(201);
    expect((await res.json()).addonServices).toEqual([]);
  });

  it('rejects an unknown branch with a per-entity 400', async () => {
    const ctx = fakeExecCtx();
    const res = await app.request(
      '/api/v1/appointments',
      {
        method: 'POST',
        body: JSON.stringify(payload({ branchId: MISSING_UUID })),
        headers: { 'content-type': 'application/json' },
      },
      testEnv(url),
      ctx
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Unknown branchId.');
  });

  it('rejects an inactive Service Package reference', async () => {
    const ctx = fakeExecCtx();
    const res = await app.request(
      '/api/v1/appointments',
      {
        method: 'POST',
        body: JSON.stringify(payload({ servicePackageId: ids.packageRetired })),
        headers: { 'content-type': 'application/json' },
      },
      testEnv(url),
      ctx
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/package/i);
  });

  it('rejects an inactive Add-on Service reference', async () => {
    const ctx = fakeExecCtx();
    const res = await app.request(
      '/api/v1/appointments',
      {
        method: 'POST',
        body: JSON.stringify(payload({ addonServiceIds: [ids.addonRetired] })),
        headers: { 'content-type': 'application/json' },
      },
      testEnv(url),
      ctx
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Add-on Service is inactive.');
  });

  it('rejects a duplicate add-on id', async () => {
    const ctx = fakeExecCtx();
    const res = await app.request(
      '/api/v1/appointments',
      {
        method: 'POST',
        body: JSON.stringify(payload({ addonServiceIds: [ids.addonMakeup, ids.addonMakeup] })),
        headers: { 'content-type': 'application/json' },
      },
      testEnv(url),
      ctx
    );
    expect(res.status).toBe(400);
  });

  it('rejects an invalid payload in the uniform error shape', async () => {
    const ctx = fakeExecCtx();
    const res = await app.request(
      '/api/v1/appointments',
      {
        method: 'POST',
        body: JSON.stringify(payload({ customerEmail: 'not-an-email' })),
        headers: { 'content-type': 'application/json' },
      },
      testEnv(url),
      ctx
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(typeof body.error).toBe('string');
    expect(body.error.length).toBeGreaterThan(0);
  });

  it('rejects a kind outside the enum', async () => {
    const ctx = fakeExecCtx();
    const res = await app.request(
      '/api/v1/appointments',
      {
        method: 'POST',
        body: JSON.stringify(payload({ kind: 'emergency' })),
        headers: { 'content-type': 'application/json' },
      },
      testEnv(url),
      ctx
    );
    expect(res.status).toBe(400);
  });
});

describe('GET /api/v1/appointments', () => {
  it('returns the created appointment, newest first', async () => {
    const first = await createViaApi(payload({ customerName: 'First' }));
    const second = await createViaApi(payload({ customerName: 'Second' }));
    const res = await app.request(
      '/api/v1/appointments',
      { headers: await authedListHeaders() },
      testEnv(url)
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.map((a: { id: string }) => a.id)).toEqual([second.id, first.id]);
  });

  it('filters by branch', async () => {
    await createViaApi(payload({ branchId: ids.branchA }));
    await createViaApi(payload({ branchId: ids.branchB }));
    const res = await app.request(
      `/api/v1/appointments?branchId=${ids.branchA}`,
      { headers: await authedListHeaders() },
      testEnv(url)
    );
    const body = await res.json();
    expect(body).toHaveLength(1);
    expect(body[0].branchId).toBe(ids.branchA);
  });

  it('returns an empty list for an unknown branch', async () => {
    const res = await app.request(
      `/api/v1/appointments?branchId=${MISSING_UUID}`,
      { headers: await authedListHeaders() },
      testEnv(url)
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it('rejects a malformed branchId with 400', async () => {
    const res = await app.request(
      '/api/v1/appointments?branchId=not-a-uuid',
      { headers: await authedListHeaders() },
      testEnv(url)
    );
    expect(res.status).toBe(400);
    expect(typeof (await res.json()).error).toBe('string');
  });

  it('caps the list at 200', async () => {
    for (let i = 0; i < 201; i++) {
      await db.insert(appointmentsTable).values({
        branchId: ids.branchA,
        servicePackageId: ids.packageCombined,
        customerName: `Customer ${i}`,
        customerEmail: `customer${i}@example.com`,
        customerPhone: '+63 917 000 0000',
        scheduledAt: futureDate(),
        bookedPriceCents: 150000,
      });
    }
    const res = await app.request(
      '/api/v1/appointments',
      { headers: await authedListHeaders() },
      testEnv(url)
    );
    expect((await res.json()).length).toBe(200);
  });

  it('rejects an unauthenticated caller with the uniform 401 (M4 ticket 04)', async () => {
    const res = await app.request('/api/v1/appointments', undefined, testEnv(url));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Authentication required.' });
  });
});

describe('GET /api/v1/appointments/:id', () => {
  it('returns a single appointment with stitched add-on entries (200)', async () => {
    const created = (await createViaApi(
      payload({
        addonServiceIds: [ids.addonMakeup, ids.addonHairstyle],
      })
    )) as { id: string };
    const res = await app.request(`/api/v1/appointments/${created.id}`, undefined, testEnv(url));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe(created.id);
    expect(body.bookedPriceCents).toBe(150000);
    // Set-assert the entries: intake writes both junction rows in ONE insert,
    // so their createdAt ties and the stitch's orderBy gives no order
    // guarantee between them, the SHAPE is what's pinned, not entry order.
    expect(body.addonServices).toHaveLength(2);
    const byId = new Map(
      (body.addonServices as { addonServiceId: string; name: string; priceCents: number }[]).map(
        (e) => [e.addonServiceId, e]
      )
    );
    expect(byId.get(ids.addonMakeup)).toEqual({
      addonServiceId: ids.addonMakeup,
      name: 'Makeup',
      priceCents: 12000,
    });
    expect(byId.get(ids.addonHairstyle)).toEqual({
      addonServiceId: ids.addonHairstyle,
      name: 'Hairstyle',
      priceCents: 6000,
    });
  });

  it('returns 404 with the uniform envelope for an unknown id', async () => {
    const res = await app.request(`/api/v1/appointments/${MISSING_UUID}`, undefined, testEnv(url));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('Appointment not found.');
  });

  it('rejects a non-uuid id with the uniform 400 envelope', async () => {
    const res = await app.request('/api/v1/appointments/not-a-uuid', undefined, testEnv(url));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(typeof body.error).toBe('string');
    expect(body.error.length).toBeGreaterThan(0);
  });

  it('stays public without a session (uuid-opacity ruling, M4 ticket 04)', async () => {
    const created = (await createViaApi(payload())) as { id: string };
    const res = await app.request(`/api/v1/appointments/${created.id}`, undefined, testEnv(url));
    expect(res.status).toBe(200);
  });

  it('returns the same shape as the list endpoint (single-get parity)', async () => {
    const created = (await createViaApi(payload())) as { id: string };
    const single = await (
      await app.request(`/api/v1/appointments/${created.id}`, undefined, testEnv(url))
    ).json();
    const listed = await (
      await app.request(
        '/api/v1/appointments',
        { headers: await authedListHeaders() },
        testEnv(url)
      )
    ).json();
    const fromList = (listed as { id: string }[]).find((a) => a.id === created.id);
    expect(fromList).toBeDefined();
    expect(Object.keys(single).sort()).toEqual(Object.keys(fromList).sort());
  });
});

// Seam 1 of the intake spec, the module's interface is the only place
// intake behavior is proven: rejection failures carry the module-owned
// message, and the happy path commits record + junction rows in one
// transaction. Complements the HTTP-level tests above (route = one call to
// badRequest with result.message).
describe('createAppointment module seam', () => {
  const moduleInput = (overrides: Record<string, unknown> = {}) =>
    createAppointmentSchema.parse(payload(overrides));

  it('carries the exact rejection message for all five reasons', async () => {
    await expect(createAppointment(db, moduleInput({ branchId: MISSING_UUID }))).resolves.toEqual({
      ok: false,
      reason: 'branch',
      message: 'Unknown branchId.',
    });
    await expect(
      createAppointment(db, moduleInput({ servicePackageId: MISSING_UUID }))
    ).resolves.toEqual({ ok: false, reason: 'package', message: 'Unknown servicePackageId.' });
    await expect(
      createAppointment(db, moduleInput({ servicePackageId: ids.packageRetired }))
    ).resolves.toEqual({
      ok: false,
      reason: 'package_inactive',
      message: 'Service Package is inactive.',
    });
    await expect(
      createAppointment(db, moduleInput({ addonServiceIds: [MISSING_UUID] }))
    ).resolves.toEqual({ ok: false, reason: 'addon', message: 'Unknown addonServiceId.' });
    await expect(
      createAppointment(db, moduleInput({ addonServiceIds: [ids.addonRetired] }))
    ).resolves.toEqual({
      ok: false,
      reason: 'addon_inactive',
      message: 'Add-on Service is inactive.',
    });
  });

  it('commits the record and its junction rows through one transaction', async () => {
    const result = await createAppointment(db, moduleInput());
    expect(result.ok).toBe(true);
    if (!result.ok) return; // narrows for TS; the line above already failed otherwise
    expect(result.record.bookedPriceCents).toBe(150000);
    expect(result.record.addonServices).toEqual([
      { addonServiceId: ids.addonMakeup, name: 'Makeup', priceCents: 12000 },
    ]);
    const junction = await db
      .select({
        appointmentId: appointmentAddonServices.appointmentId,
        addonServiceId: appointmentAddonServices.addonServiceId,
      })
      .from(appointmentAddonServices)
      .where(eq(appointmentAddonServices.appointmentId, result.record.id));
    expect(junction).toHaveLength(1);
    expect(junction[0]?.addonServiceId).toBe(ids.addonMakeup);
  });
});

// The DB-enforced half of exactly-one (M2 ticket 02): the schema-level
// refine and the intake checks are client-side; these inserts go straight
// to the table and prove the appointments_offering_exactly_one CHECK
// rejects both-set and neither at the storage layer (spec user story 31).
describe('appointments offering CHECK (db-level)', () => {
  const baseValues = () => ({
    branchId: ids.branchA,
    customerName: 'Check Probe',
    customerEmail: 'check@example.com',
    customerPhone: '+63 917 000 0000',
    scheduledAt: futureDate(),
    bookedPriceCents: 150000,
  });

  // Drizzle wraps driver errors: the PG message (with the CHECK name) sits
  // on err.cause, unwrap before matching the constraint name.
  const constraintError = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (err) {
      const cause = (err as { cause?: unknown }).cause;
      expect((cause as Error | undefined)?.message).toMatch(/appointments_offering_exactly_one/);
      return;
    }
    throw new Error('insert should have been rejected by the exactly-one CHECK');
  };

  it('rejects an insert with both offering refs set', async () => {
    await constraintError(
      db
        .insert(appointmentsTable)
        .values({
          ...baseValues(),
          servicePackageId: ids.packageCombined,
          studioServiceId: ids.servicePortrait,
        })
        .returning({ id: appointmentsTable.id })
    );
  });

  it('rejects an insert with neither offering ref set', async () => {
    await constraintError(
      db.insert(appointmentsTable).values(baseValues()).returning({ id: appointmentsTable.id })
    );
  });
});

// M2 ticket 03, the service path at the module seam: same failure-variant
// contract as the package path, plus the floor (mocked clock, never a
// public export). Complements the HTTP-level tests below (route = one
// call to badRequest with result.message).
describe('createAppointment module seam, service path + floor (ticket 03)', () => {
  const moduleInput = (overrides: Record<string, unknown> = {}) =>
    createAppointmentSchema.parse(
      payload({
        servicePackageId: null,
        studioServiceId: ids.serviceStudio,
        addonServiceIds: [],
        ...overrides,
      })
    );

  it('rejects an inactive service with the service_inactive wording', async () => {
    await expect(
      createAppointment(db, moduleInput({ studioServiceId: ids.serviceRetired }))
    ).resolves.toEqual({
      ok: false,
      reason: 'service_inactive',
      message: 'Studio Service is inactive.',
    });
  });

  it('rejects an unknown-but-valid service uuid', async () => {
    await expect(
      createAppointment(db, moduleInput({ studioServiceId: MISSING_UUID }))
    ).resolves.toEqual({ ok: false, reason: 'service', message: 'Unknown studioServiceId.' });
  });

  it('rejects an active service outside the branch (not bookable there)', async () => {
    await expect(createAppointment(db, moduleInput({ branchId: ids.branchB }))).resolves.toEqual({
      ok: false,
      reason: 'service_not_bookable_at_branch',
      message: "That service isn't offered at the branch you picked.",
    });
  });

  it('rejects a non-applicable add-on on a service booking', async () => {
    await expect(
      createAppointment(db, moduleInput({ addonServiceIds: [ids.addonMakeup] }))
    ).resolves.toEqual({
      ok: false,
      reason: 'addon_not_applicable',
      message: "That add-on doesn't apply to the service you picked.",
    });
  });

  it('rejects a linked-but-inactive add-on BEFORE the matrix (addon_inactive)', async () => {
    await expect(
      createAppointment(db, moduleInput({ addonServiceIds: [ids.addonRetired] }))
    ).resolves.toEqual({
      ok: false,
      reason: 'addon_inactive',
      message: 'Add-on Service is inactive.',
    });
  });

  it('rejects at-or-before-now and accepts one second after (mocked clock, no export)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-09-10T00:00:00.000Z'));
      // Typed rejections RESOLVE { ok: false }, never throw (the module's
      // failure-variant contract, same as the five package-path reasons).
      await expect(
        createAppointment(db, moduleInput({ scheduledAt: '2026-09-10T00:00:00.000Z' }))
      ).resolves.toEqual({
        ok: false,
        reason: 'past_datetime',
        message: 'Your chosen schedule is already in the past. Please pick a future date and time.',
      });
      await expect(
        createAppointment(db, moduleInput({ scheduledAt: '2026-09-10T00:00:01.000Z' }))
      ).resolves.toMatchObject({ ok: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it('commits a service booking with the service-price snapshot', async () => {
    const result = await createAppointment(
      db,
      moduleInput({ studioServiceId: ids.servicePortrait })
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return; // narrows for TS; the line above already failed otherwise
    expect(result.record.studioServiceId).toBe(ids.servicePortrait);
    expect(result.record.servicePackageId).toBeNull();
    expect(result.record.bookedPriceCents).toBe(50000);
    expect(result.record.addonServices).toEqual([]);
  });
});

// M2 ticket 03, the service path through the HTTP seam. The thin route is
// already the forwarding layer (badRequest(c, result.message)); these pin
// the 201 record and the module-owned wordings arriving verbatim.
describe('POST /api/v1/appointments, service path (ticket 03)', () => {
  const servicePayload = (overrides: Record<string, unknown> = {}) => ({
    branchId: ids.branchA,
    servicePackageId: null,
    studioServiceId: ids.servicePortrait,
    customerName: 'Ana Reyes',
    customerEmail: 'ana@example.com',
    customerPhone: '+63 917 000 0000',
    scheduledAt: FUTURE_ISO(),
    addonServiceIds: [ids.addonMakeup],
    ...overrides,
  });

  const post = async (body: Record<string, unknown>) => {
    const ctx = fakeExecCtx();
    const res = await app.request(
      '/api/v1/appointments',
      {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'content-type': 'application/json' },
      },
      testEnv(url),
      ctx
    );
    await Promise.all(ctx.promises);
    return res;
  };

  it('books a Studio Service: 201 with the service-price snapshot and the applicable add-on', async () => {
    const res = await post(servicePayload());
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.studioServiceId).toBe(ids.servicePortrait);
    expect(body.servicePackageId).toBeNull();
    expect(body.bookedPriceCents).toBe(50000);
    expect(body.addonServices).toEqual([
      { addonServiceId: ids.addonMakeup, name: 'Makeup', priceCents: 12000 },
    ]);
  });

  it('rejects both offerings with the schema-level 400 (uniform envelope)', async () => {
    const res = await post(servicePayload({ servicePackageId: ids.packageCombined }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('Invalid request payload.');
    expect(body.details[0]?.message).toContain(
      'Exactly one of servicePackageId and studioServiceId'
    );
  });

  it('rejects neither offering with the schema-level 400 (uniform envelope)', async () => {
    const res = await post(servicePayload({ studioServiceId: null }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('Invalid request payload.');
    expect(body.details[0]?.message).toContain(
      'Exactly one of servicePackageId and studioServiceId'
    );
  });

  it('rejects an inactive service: the route forwards the module-owned wording verbatim', async () => {
    const res = await post(servicePayload({ studioServiceId: ids.serviceRetired }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Studio Service is inactive.');
  });

  it('rejects a service not bookable at the branch', async () => {
    const res = await post(
      servicePayload({ studioServiceId: ids.serviceStudio, branchId: ids.branchB })
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("That service isn't offered at the branch you picked.");
  });

  it('rejects a non-applicable add-on on a service booking', async () => {
    const res = await post(
      servicePayload({ studioServiceId: ids.serviceStudio, addonServiceIds: [ids.addonMakeup] })
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("That add-on doesn't apply to the service you picked.");
  });

  it('rejects a past scheduledAt through the HTTP seam: 400 with the past_datetime message', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-09-10T00:00:00.000Z'));
      const res = await post(servicePayload({ scheduledAt: '2026-09-10T00:00:00.000Z' }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe(
        'Your chosen schedule is already in the past. Please pick a future date and time.'
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

// M2 ticket 09, the confirmation email at the HTTP seam: scheduled through
// the request's execution context AFTER the commit, never blocking the
// response, never failing the booking. Fixture facts asserted here come
// from loadFixtures(): branch 'Test Branch A', package 'Combined Package',
// add-on 'Makeup', the send resolves the two names from the db AT SEND
// TIME (inside waitUntil), which is what these assertions prove.
describe('POST /api/v1/appointments, confirmation email (ticket 09)', () => {
  afterEach(() => {
    resetErrorCapture();
    vi.restoreAllMocks();
  });

  const postBooking = async (ctx: ReturnType<typeof fakeExecCtx>) =>
    app.request(
      '/api/v1/appointments',
      {
        method: 'POST',
        body: JSON.stringify(payload()),
        headers: { 'content-type': 'application/json' },
      },
      testEnv(url),
      ctx
    );

  it('sends via the SDK inside waitUntil: resolved names, money-free html, idempotency key', async () => {
    const ctx = fakeExecCtx();
    const res = await postBooking(ctx);
    expect(res.status).toBe(201);
    const created = await res.json();

    // The send's db reads need real I/O turns, the SDK call cannot have
    // happened by response time (fire-and-forget, not awaited inline).
    expect(sendMock).not.toHaveBeenCalled();
    await Promise.all(ctx.promises);
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        from: EMAIL_FROM,
        to: 'ana@example.com',
        subject: expect.stringContaining('Booking scheduled: Combined Package, '),
        html: expect.any(String),
      }),
      { idempotencyKey: `booking-confirm/${created.id}` }
    );
    const sent = sendMock.mock.calls[0]?.[0] as { html: string } | undefined;
    const html = sent?.html ?? '';
    expect(html).toContain('Test Branch A'); // branch resolved at send time from branchId
    expect(html).toContain('Combined Package'); // offering resolved from servicePackageId
    expect(html).toContain('Makeup'); // add-on name rides the record's embedded entries
    expect(html).not.toContain('₱'); // money-free over the wire too
  });

  it("the response doesn't wait on the send (parked send, 201 first)", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    sendMock.mockImplementation(() => gate.then(() => ({ data: { id: 'email-id' }, error: null })));
    const ctx = fakeExecCtx();
    const res = await postBooking(ctx);
    expect(res.status).toBe(201); // resolved while the send is still parked on the gate
    release();
    await Promise.all(ctx.promises);
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it('a typed Resend failure never fails the booking, the failed email event with the classified code, 201 stands', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      lines.push(String(args[0]));
    });
    // The SDK's REAL failure shape: it resolves { data: null, error }, it
    // does not throw (resend@6 Response contract).
    sendMock.mockResolvedValue({
      data: null,
      error: { message: 'internal error', statusCode: 500, name: 'internal_server_error' },
    });
    const ctx = fakeExecCtx();
    const res = await postBooking(ctx);
    expect(res.status).toBe(201);
    const created = await res.json();
    await Promise.all(ctx.promises);
    const failed = lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((line) => line.evt === 'email' && line.phase === 'failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({
      appointmentId: created.id,
      code: 'resend:internal_server_error',
    });
    expect(failed[0]?.requestId).toBe(res.headers.get('x-request-id'));
  });

  it('a typed Resend failure is captured at the send seam (M6 #184), the original error, recipient-free; a successful send is not captured', async () => {
    const captured: unknown[] = [];
    setErrorCapture((error) => captured.push(error));
    // Success leg first: the beforeEach default sendMock resolves ok, a
    // completed booking must never reach Sentry (failures only).
    const okCtx = fakeExecCtx();
    expect((await postBooking(okCtx)).status).toBe(201);
    await Promise.all(okCtx.promises);
    expect(captured).toHaveLength(0);
    // Failure leg: the SDK's real shape, it resolves { data: null, error },
    // and the send seam reifies it as ResendRejectionError. #208: the free
    // text now ECHOES THE RECIPIENT (resend's real failure messages can),
    // so the PII floor below actually discriminates, the #184 floor was
    // weak because a PII-free mock message could never fail it.
    sendMock.mockResolvedValue({
      data: null,
      error: {
        message: 'internal error sending to ana@example.com',
        statusCode: 500,
        name: 'internal_server_error',
      },
    });
    const failCtx = fakeExecCtx();
    const res = await postBooking(failCtx);
    expect(res.status).toBe(201); // booking stands, capture rides the catch
    await Promise.all(failCtx.promises);
    expect(captured).toHaveLength(1);
    expect(captured[0]).toBeInstanceOf(ResendRejectionError);
    expect((captured[0] as ResendRejectionError).rejectionName).toBe('internal_server_error');
    // PII floor, now discriminating: the captured message is the CLASSIFIED
    // line (built from the rejection name alone), resend's recipient-
    // echoing free text never rides the capture.
    expect((captured[0] as Error).message).toBe('resend rejected the send (internal_server_error)');
    expect((captured[0] as Error).message).not.toContain('ana@example.com');
  });

  it('a thrown send failure never fails the booking either, code send_failed, 201 stands', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      lines.push(String(args[0]));
    });
    sendMock.mockRejectedValue(new Error('network down'));
    const ctx = fakeExecCtx();
    const res = await postBooking(ctx);
    expect(res.status).toBe(201);
    await Promise.all(ctx.promises);
    const failed = lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((line) => line.evt === 'email' && line.phase === 'failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ code: 'send_failed' });
  });

  it("email attempt + sent events ride the booking request (appointmentId + the request's requestId)", async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      lines.push(String(args[0]));
    });
    const ctx = fakeExecCtx();
    const res = await postBooking(ctx);
    expect(res.status).toBe(201);
    const created = await res.json();
    await Promise.all(ctx.promises);
    const parsed = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    const emailLines = parsed.filter((line) => line.evt === 'email');
    expect(emailLines).toHaveLength(2); // attempt, then sent, nothing else
    expect(emailLines[0]).toMatchObject({ phase: 'attempt', appointmentId: created.id });
    expect(emailLines[1]).toMatchObject({ phase: 'sent', appointmentId: created.id });
    const requestId = res.headers.get('x-request-id');
    expect(emailLines.every((line) => line.requestId === requestId)).toBe(true);
    const access = parsed.find((line) => line.evt === 'access');
    expect(access?.requestId).toBe(requestId);
    expect(access?.route).toBe('/api/v1/appointments');
  });

  it('PII sweep: a booking carrying customer email/phone + UA + x-forwarded-for leaves NONE of them in any line, and every line fits the five schemas', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      lines.push(String(args[0]));
    });
    const email = 'pii-sweep-customer@sevendays.test';
    const phone = '+63 917 555 0199';
    const ctx = fakeExecCtx();
    const res = await app.request(
      '/api/v1/appointments',
      {
        method: 'POST',
        body: JSON.stringify(payload({ customerEmail: email, customerPhone: phone })),
        headers: {
          'content-type': 'application/json',
          'user-agent': 'pii-sweep-agent/1.0',
          'x-forwarded-for': '203.0.113.7',
        },
      },
      testEnv(url),
      ctx
    );
    expect(res.status).toBe(201);
    await Promise.all(ctx.promises);
    expect(lines.length).toBeGreaterThan(0);
    // (a) none of the carried values appear anywhere in the raw stream
    const raw = lines.join('\n');
    for (const forbidden of [email, phone, 'pii-sweep-agent', '203.0.113.7']) {
      expect(raw.includes(forbidden)).toBe(false);
    }
    // (b) every line's key set is within the five enumerated schemas
    const allowed = new Set([
      'time',
      'level',
      'msg',
      'requestId',
      'evt',
      'method',
      'route',
      'status',
      'durationMs',
      'actorId',
      'entity',
      'entityId',
      'op',
      'reason',
      'phase',
      'appointmentId',
      'code',
      'purpose',
      'name',
      'message',
      'stack',
    ]);
    for (const line of lines) {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      for (const key of Object.keys(parsed)) {
        expect(allowed.has(key)).toBe(true);
      }
    }
  });
});

describe('mail-off private Development target (#445 Task 2)', () => {
  it('catalog reads stay 200 with mail off and no provider credentials', async () => {
    const res = await app.request('/api/v1/service-packages', undefined, mailOffTestEnv(url));
    expect(res.status).toBe(200);
    const body = (await res.json()) as unknown[];
    expect(Array.isArray(body)).toBe(true);
  });

  it('a valid booking is 201 with unchanged customerEmail and zero provider calls or background work', async () => {
    const ctx = fakeExecCtx();
    const body = payload({ customerEmail: 'anon-booking@example.com' });
    const res = await app.request(
      '/api/v1/appointments',
      {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'content-type': 'application/json' },
      },
      mailOffTestEnv(url),
      ctx
    );
    expect(res.status).toBe(201);
    const created = (await res.json()) as { customerEmail: string; id: string };
    expect(created.customerEmail).toBe('anon-booking@example.com');
    expect(created.id).toBeTruthy();
    expect(ctx.promises).toHaveLength(0);
    expect(sendMock).not.toHaveBeenCalled();
    expect(resendCtorMock).not.toHaveBeenCalled();
  });
});

describe('unpriced bookings (ADR-0020)', () => {
  // The CMS checkbox is the UI path; these pin the wire contract: null is
  // the unpriced state end to end, and priced snapshots never rewrite.
  // Catalog prices are nulled with direct db updates, the row-level truth,
  // not another API call.

  it('books an unpriced package, 201, null offering snapshot, priced add-on lines retained', async () => {
    await db
      .update(servicePackagesTable)
      .set({ priceCents: null })
      .where(eq(servicePackagesTable.id, ids.packageCombined));
    const created = (await createViaApi(payload())) as {
      bookedPriceCents: number | null;
      addonServices: { addonServiceId: string; name: string; priceCents: number | null }[];
    };
    expect(created.bookedPriceCents).toBeNull();
    expect(created.addonServices).toEqual([
      { addonServiceId: ids.addonMakeup, name: 'Makeup', priceCents: 12000 },
    ]);
  });

  it('books an unpriced studio service, 201, null snapshot (both offering paths unpriced-able)', async () => {
    await db
      .update(studioServicesTable)
      .set({ priceCents: null })
      .where(eq(studioServicesTable.id, ids.servicePortrait));
    const created = (await createViaApi(
      payload({ servicePackageId: null, studioServiceId: ids.servicePortrait })
    )) as { bookedPriceCents: number | null };
    expect(created.bookedPriceCents).toBeNull();
  });

  it('snapshots a null entry for an unpriced add-on while priced add-ons keep theirs', async () => {
    await db
      .update(addonServicesTable)
      .set({ priceCents: null })
      .where(eq(addonServicesTable.id, ids.addonMakeup));
    const created = (await createViaApi(
      payload({ addonServiceIds: [ids.addonMakeup, ids.addonHairstyle] })
    )) as { addonServices: { addonServiceId: string; priceCents: number | null }[] };
    const byId = new Map(created.addonServices.map((entry) => [entry.addonServiceId, entry]));
    expect(byId.get(ids.addonMakeup)?.priceCents).toBeNull();
    expect(byId.get(ids.addonHairstyle)?.priceCents).toBe(6000);
  });

  it("ADR-0020's invariant: a snapshot taken while priced keeps the price after the row goes unpriced", async () => {
    const created = (await createViaApi(payload())) as { id: string };
    await db
      .update(servicePackagesTable)
      .set({ priceCents: null })
      .where(eq(servicePackagesTable.id, ids.packageCombined));
    const res = await app.request(`/api/v1/appointments/${created.id}`, undefined, testEnv(url));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { bookedPriceCents: number | null }).bookedPriceCents).toBe(
      150000
    );
  });
});
