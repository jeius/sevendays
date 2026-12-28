import type { Database } from '@sevendays/db';
import {
  attires,
  frames,
  images,
  packageInclusionAttires,
  packageInclusions,
  printSizes,
  servicePackages,
} from '@sevendays/db';
import { slugifyName } from '@sevendays/db/catalog-rows';
import type {
  AuditAction,
  CreateServicePackageInput,
  PackageSaveInclusionInput,
  ServicePackageRead,
  ServicePackageWithInclusions,
  UpdateServicePackageInput,
} from '@sevendays/types';
import { and, asc, eq, getTableColumns, inArray, ne, or } from 'drizzle-orm';
import type { Env } from '../env.js';
import { logMediaFailure } from '../observability/events.js';
import type { RequestLogger } from '../observability/logger.js';
import {
  type AdminCreateResult,
  AdminSaveError,
  type AdminWriteFailure,
  type AdminWriteResult,
  conflict,
  guardUnique,
} from './admin-shared.js';
import { type AuditActor, writeAuditRow } from './audit.js';
import { commitUpload } from './media.js';
import {
  deleteCoverOwnedObjects,
  packageCoverOwnedKeys,
  packageCoverRead,
  pruneDerivedCoverOriginal,
} from './package-cover.js';
import { type CoverDerivation, derivePackageCover } from './package-cover-renditions.js';
import { assemblePackageRead } from './service-packages.js';

// The package write model (M5 #137, spec § Mutation shapes): one atomic
// save, entity fields + coverImageKey + frames[] + inclusions[] in ONE
// transaction. Array order is the order: frameNumber = frames array order,
// inclusion position = array order, junction position = attire order per
// inclusion (all 1-based). Children are REWRITTEN (delete + insert) inside
// the transaction, nothing references frame/inclusion ids durably
// (appointments snapshot at the package level; reads re-assemble per
// request), so row-id churn is invisible. A bad reference throws
// AdminSaveError INSIDE the transaction, a returned failure value would
// COMMIT the rows already written; the throw is what makes drizzle roll
// back (the "no partial junction writes" guarantee). The whole transaction
// rides guardUnique so a raced 23505 lands in the same 400 vocabulary.
// M6 #185: the save's transaction now ends with its audit row, one per
// REQUEST (the spec's request-grain ruling).

type PackageRow = typeof servicePackages.$inferSelect;
type Detail = { path: string[]; message: string };
type PackageTxOutcome =
  | { ok: true; retiredKeys: string[]; pruneOriginalKey: string | null }
  | { ok: false; reason: 'not_found' };

type MediaReadEnv = Pick<
  Env,
  'MEDIA_PUBLIC_BASE_URL' | 'ENVIRONMENT' | 'MEDIA_SITE_ORIGIN' | 'MEDIA_ADMIN_ORIGIN'
>;
export type SaveEnv = Pick<
  Env,
  | 'MEDIA_BUCKET'
  | 'MEDIA_PUBLIC_BASE_URL'
  | 'ENVIRONMENT'
  | 'MEDIA_SITE_ORIGIN'
  | 'MEDIA_ADMIN_ORIGIN'
  | 'IMAGES'
  | 'COVER_RENDITIONS_ENABLED'
>;

const PACKAGE_UNIQUE: Record<string, string> = {
  service_packages_name_unique: 'name',
  service_packages_slug_unique: 'slug',
};

// The advanced-slug format (agent ruling): exactly the alphabet
// slugifyName emits, lowercase letters/digits joined by single dashes.
// Keeps the /packages/:slug URL space stable; the editor's break-links
// warning precedes this in the UI.
const SLUG_FORMAT = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function toRead(
  row: ServicePackageWithInclusions,
  env: MediaReadEnv,
  image: typeof images.$inferSelect | null
): ServicePackageRead {
  // The wire rename (ADR-0019): strip the raw key, project both cover
  // generations (#411).
  const { coverImageKey, ...rest } = row;
  return {
    ...rest,
    ...packageCoverRead(env, coverImageKey, image, { id: row.id, surface: 'admin' }),
  };
}

/**
 * The five reads + stitch scoped to the given rows, the public readers'
 * query bodies with NO activity filter anywhere (admin reads include
 * deactivated rows and always assemble the FULL composition). Order pin:
 * inclusions AND junctions by (position, id), the save rewrites children
 * with fresh uuids, so an id-ordering would scramble after the first PUT;
 * positions are the maintained order. (The public reads keep created_at/id
 * until #138.)
 */
async function fetchComposition(
  db: Database,
  packageRows: PackageRow[]
): Promise<ServicePackageWithInclusions[]> {
  const packageIds = packageRows.map((p) => p.id);
  const inclusionRows = await db
    .select()
    .from(packageInclusions)
    .where(inArray(packageInclusions.servicePackageId, packageIds))
    .orderBy(asc(packageInclusions.position), asc(packageInclusions.id));
  const inclusionIds = inclusionRows.map((i) => i.id);
  const junctionRows =
    inclusionIds.length > 0
      ? await db
          .select({
            inclusionId: packageInclusionAttires.inclusionId,
            id: attires.id,
            name: attires.name,
          })
          .from(packageInclusionAttires)
          .innerJoin(attires, eq(packageInclusionAttires.attireId, attires.id))
          .where(inArray(packageInclusionAttires.inclusionId, inclusionIds))
          .orderBy(asc(packageInclusionAttires.position), asc(packageInclusionAttires.id))
      : [];
  const printSizeIds = [
    ...new Set(inclusionRows.map((i) => i.printSizeId).filter((id): id is string => id !== null)),
  ];
  const printSizeRows =
    printSizeIds.length > 0
      ? await db.select().from(printSizes).where(inArray(printSizes.id, printSizeIds))
      : [];
  const frameRows = await db
    .select()
    .from(frames)
    .where(inArray(frames.servicePackageId, packageIds))
    .orderBy(asc(frames.frameNumber));
  return assemblePackageRead(packageRows, inclusionRows, junctionRows, printSizeRows, frameRows);
}

export async function listAdminPackages(
  db: Database,
  env: MediaReadEnv
): Promise<ServicePackageRead[]> {
  const rows = await db
    .select({ package: getTableColumns(servicePackages), image: getTableColumns(images) })
    .from(servicePackages)
    .leftJoin(images, eq(images.imageKey, servicePackages.coverImageKey))
    .orderBy(asc(servicePackages.name));
  if (rows.length === 0) return [];
  const imageByPackageId = new Map(
    rows.map((row) => [row.package.id, row.image?.imageKey ? row.image : null])
  );
  const assembled = await fetchComposition(
    db,
    rows.map((row) => row.package)
  );
  return assembled.map((row) => toRead(row, env, imageByPackageId.get(row.id) ?? null));
}

export async function getAdminPackage(
  db: Database,
  env: MediaReadEnv,
  id: string
): Promise<ServicePackageRead | null> {
  const [row] = await db
    .select({ package: getTableColumns(servicePackages), image: getTableColumns(images) })
    .from(servicePackages)
    .leftJoin(images, eq(images.imageKey, servicePackages.coverImageKey))
    .where(eq(servicePackages.id, id))
    .limit(1);
  if (!row) return null;
  const [assembled] = await fetchComposition(db, [row.package]);
  return assembled ? toRead(assembled, env, row.image?.imageKey ? row.image : null) : null;
}

type CoverPromotion = {
  finalKey: string;
  /** null when conversion is off; otherwise Task 2's verified/fallback result. */
  derivation: CoverDerivation | null;
  /** Every fresh unreferenced object minted by this attempt. */
  freshKeys: string[];
};

type CoverResolution =
  | {
      ok: true;
      finalKey: string | null | undefined;
      promotion: CoverPromotion | null;
    }
  | AdminWriteFailure;

/**
 * The cover commit (controller ruling): HEAD-verify through ticket 02's
 * commitUpload ONLY when a key is present, presence-encoding makes
 * "changed" structural (stored keys are immutable final keys, inputs are
 * staging keys, and the staging-key regex rejects final keys, so a present
 * string is always a new bind). undefined = unchanged, null = clear,
 * string = bind/replace. A commit failure re-paths its details onto the
 * payload field and resolves as the conflict failure (→ 400). Runs BEFORE
 * the transaction, bucket I/O never holds a tx open.
 *
 * #411: only a new promoted upload can trigger conversion, gated solely by
 * the exact Worker binding value 'on'. Failed derivation never fails the
 * Save; it yields the underived fallback promotion. All fresh objects stay
 * unreferenced until the transaction commits, so rollback can remove them
 * and uncertainty never guesses.
 */
async function resolveCover(
  env: SaveEnv,
  key: string | null | undefined,
  log?: RequestLogger,
  correlationId?: string
): Promise<CoverResolution> {
  if (key === undefined) return { ok: true, finalKey: undefined, promotion: null };
  if (key === null) return { ok: true, finalKey: null, promotion: null };
  const commit = await commitUpload(env.MEDIA_BUCKET, {
    stagingKey: key,
    purpose: 'package-cover',
  });
  if (!commit.ok) {
    // M6 #183: the cover-commit seam's typed failure (see admin-gallery's
    // commitStagingKey, the route-level 'conflict' cannot name it).
    if (log) {
      logMediaFailure(log, { op: 'commit', reason: commit.reason });
    }
    return {
      ok: false,
      reason: 'conflict',
      message: commit.message,
      details: (commit.details ?? [{ path: ['key'], message: commit.message }]).map(
        (detail): Detail => ({ path: ['coverImageKey'], message: detail.message })
      ),
    };
  }
  const finalKey = commit.finalKey;
  if (env.COVER_RENDITIONS_ENABLED !== 'on') {
    return {
      ok: true,
      finalKey,
      promotion: { finalKey, derivation: null, freshKeys: [finalKey] },
    };
  }
  let derivation: CoverDerivation;
  try {
    derivation = await derivePackageCover(env, finalKey);
  } catch {
    if (log) {
      logMediaFailure(log, {
        op: 'publish',
        reason: 'derive_threw',
        ...(correlationId !== undefined ? { correlationId } : {}),
      });
    }
    derivation = {
      derived: false,
      width: null,
      height: null,
      renditions: [],
      reason: 'transform',
    };
  }
  if (!derivation.derived && derivation.orphaned && log) {
    logMediaFailure(log, {
      op: 'retire',
      reason: 'orphaned',
      ...(correlationId !== undefined ? { correlationId } : {}),
    });
  }
  const freshKeys = derivation.derived
    ? [finalKey, ...derivation.renditions.map((rendition) => rendition.key)]
    : [finalKey];
  return {
    ok: true,
    finalKey,
    promotion: { finalKey, derivation, freshKeys },
  };
}

function isPositiveDimension(value: number | null): value is number {
  return value !== null && Number.isInteger(value) && value > 0;
}

/**
 * The Image row a newly promoted upload publishes when conversion is on:
 * derived with Task 2's complete verified set (Original still present as
 * `originalKey` until post-commit pruning), or underived with the retained
 * JPEG and any valid failure geometry. Conversion off publishes no Image
 * record (the old generation remains).
 */
function newCoverImageValues(promotion: CoverPromotion): typeof images.$inferInsert | null {
  const derivation = promotion.derivation;
  if (!derivation) return null;
  if (derivation.derived) {
    return {
      imageKey: promotion.finalKey,
      purpose: 'package-cover',
      status: 'derived',
      originalKey: promotion.finalKey,
      width: derivation.width,
      height: derivation.height,
      renditions: derivation.renditions,
    };
  }
  const width = isPositiveDimension(derivation.width) ? derivation.width : null;
  const height = isPositiveDimension(derivation.height) ? derivation.height : null;
  const hasGeometry = width !== null && height !== null;
  return {
    imageKey: promotion.finalKey,
    purpose: 'package-cover',
    status: 'underived',
    originalKey: promotion.finalKey,
    width: hasGeometry ? width : null,
    height: hasGeometry ? height : null,
    renditions: [],
  };
}

async function cleanupFreshPromotion(
  env: SaveEnv,
  promotion: CoverPromotion | null,
  log?: RequestLogger,
  correlationId?: string
): Promise<void> {
  if (!promotion) return;
  await deleteCoverOwnedObjects(env, promotion.freshKeys, log, correlationId);
}

function entityFields(input: CreateServicePackageInput | UpdateServicePackageInput) {
  return {
    name: input.name,
    description: input.description,
    priceCents: input.priceCents,
    durationMinutes: input.durationMinutes,
    isActive: input.isActive,
    isFeatured: input.isFeatured,
  };
}

/**
 * The transaction body's order is deliberate: current-row resolve → name/
 * slug pre-checks → ROW WRITE → reference checks → children rewrite. The
 * reference checks run AFTER the row write so the rollback is observable:
 * an invalid reference throwing once the entity row is written is exactly
 * what the PUT-rollback test asserts (the rename did not stick).
 */
async function runPackageSave(
  db: Database,
  env: SaveEnv,
  args: {
    audit: AuditActor;
    input: CreateServicePackageInput | UpdateServicePackageInput;
    slug: string;
    finalKey: string | null | undefined;
    promotion: CoverPromotion | null;
    updateId: string | null;
    correlationId: string;
  },
  log?: RequestLogger
): Promise<AdminWriteResult<ServicePackageRead>> {
  let packageId = args.updateId ?? '';
  let wasActive = true; // M6 #185: the BEFORE state the deactivate ruling reads
  let callbackThrew = false;
  let callbackError: unknown;
  let outcome: { ok: true; row: PackageTxOutcome } | AdminWriteFailure;
  try {
    outcome = await guardUnique(PACKAGE_UNIQUE, () =>
      db.transaction(async (tx): Promise<PackageTxOutcome> => {
        try {
          const retiredKeys: string[] = [];
          let pruneOriginalKey: string | null = null;
          if (args.updateId !== null) {
            const [current] = await tx
              .select()
              .from(servicePackages)
              .where(eq(servicePackages.id, args.updateId))
              .for('update');
            if (!current) return { ok: false, reason: 'not_found' };
            wasActive = current.isActive;
            if (args.input.name !== current.name) {
              const [nameClash] = await tx
                .select({ id: servicePackages.id })
                .from(servicePackages)
                .where(
                  and(
                    eq(servicePackages.name, args.input.name),
                    ne(servicePackages.id, args.updateId)
                  )
                )
                .limit(1);
              if (nameClash) throw new AdminSaveError(conflict('name'));
            }
            if (args.slug !== current.slug) {
              const [slugClash] = await tx
                .select({ id: servicePackages.id })
                .from(servicePackages)
                .where(
                  and(eq(servicePackages.slug, args.slug), ne(servicePackages.id, args.updateId))
                )
                .limit(1);
              if (slugClash) throw new AdminSaveError(conflict('slug'));
            }
            const storedCover = args.finalKey === undefined ? current.coverImageKey : args.finalKey;
            const coverChanged =
              args.finalKey !== undefined && args.finalKey !== current.coverImageKey;
            let outgoingImage: typeof images.$inferSelect | null = null;
            if (coverChanged && current.coverImageKey !== null) {
              const [outgoing] = await tx
                .select()
                .from(images)
                .where(
                  and(
                    eq(images.imageKey, current.coverImageKey),
                    eq(images.purpose, 'package-cover')
                  )
                )
                .for('update');
              outgoingImage = outgoing ?? null;
              retiredKeys.push(...packageCoverOwnedKeys(current.coverImageKey, outgoingImage));
            }
            await tx
              .update(servicePackages)
              .set({
                ...entityFields(args.input),
                slug: args.slug,
                coverImageKey: storedCover,
                updatedAt: new Date(),
              })
              .where(eq(servicePackages.id, args.updateId));
            if (coverChanged && args.promotion) {
              const imageValues = newCoverImageValues(args.promotion);
              if (imageValues) {
                await tx.insert(images).values(imageValues);
                pruneOriginalKey = args.promotion.derivation?.derived
                  ? args.promotion.finalKey
                  : null;
              }
            }
            if (coverChanged && outgoingImage) {
              await tx.delete(images).where(eq(images.imageKey, outgoingImage.imageKey));
            }
          } else {
            const [clash] = await tx
              .select({ name: servicePackages.name })
              .from(servicePackages)
              .where(
                or(eq(servicePackages.name, args.input.name), eq(servicePackages.slug, args.slug))
              )
              .limit(1);
            if (clash) {
              // The spec's ruling: a create-time slug collision IS a name
              // collision. They part ways only when a different name collapses
              // to the same slug, name whichever field actually clashed.
              throw new AdminSaveError(conflict(clash.name === args.input.name ? 'name' : 'slug'));
            }
            const [created] = await tx
              .insert(servicePackages)
              .values({
                ...entityFields(args.input),
                slug: args.slug,
                coverImageKey: args.finalKey ?? null,
              })
              .returning({ id: servicePackages.id });
            if (!created) throw new Error('insert service_packages: no row returned');
            packageId = created.id;
            if (args.promotion) {
              const imageValues = newCoverImageValues(args.promotion);
              if (imageValues) {
                await tx.insert(images).values(imageValues);
                pruneOriginalKey = args.promotion.derivation?.derived
                  ? args.promotion.finalKey
                  : null;
              }
            }
          }

          // Reference resolution (inside the tx, a throw rolls back everything).
          const printSizeIds = [
            ...new Set(
              args.input.inclusions
                .map((i) => i.printSizeId)
                .filter((id): id is string => id !== null)
            ),
          ];
          if (printSizeIds.length > 0) {
            const known = await tx
              .select({ id: printSizes.id })
              .from(printSizes)
              .where(inArray(printSizes.id, printSizeIds));
            const knownIds = new Set(known.map((r) => r.id));
            const missing = printSizeIds.filter((lookupId) => !knownIds.has(lookupId));
            if (missing.length > 0) {
              throw new AdminSaveError({
                ok: false,
                reason: 'invalid',
                message: 'Unknown print size in inclusions.',
                details: missing.map(
                  (lookupId): Detail => ({
                    path: ['inclusions'],
                    message: `unknown printSizeId ${lookupId}`,
                  })
                ),
              });
            }
          }
          const attireIds = [...new Set(args.input.inclusions.flatMap((i) => i.attireIds))];
          if (attireIds.length > 0) {
            const known = await tx
              .select({ id: attires.id })
              .from(attires)
              .where(inArray(attires.id, attireIds));
            const knownIds = new Set(known.map((r) => r.id));
            const missing = attireIds.filter((attireId) => !knownIds.has(attireId));
            if (missing.length > 0) {
              throw new AdminSaveError({
                ok: false,
                reason: 'invalid',
                message: 'Unknown attire in inclusions.',
                details: missing.map(
                  (attireId): Detail => ({
                    path: ['inclusions'],
                    message: `unknown attireId ${attireId}`,
                  })
                ),
              });
            }
          }

          // Rewrite the children. Deleting inclusions cascades their junction
          // rows (package_inclusion_attires.inclusion_id ON DELETE CASCADE);
          // the explicit order is inclusions BEFORE frames (inclusions hold the
          // frame FK).
          await tx
            .delete(packageInclusions)
            .where(eq(packageInclusions.servicePackageId, packageId));
          await tx.delete(frames).where(eq(frames.servicePackageId, packageId));
          const frameRows =
            args.input.frames.length > 0
              ? await tx
                  .insert(frames)
                  .values(
                    args.input.frames.map((_frame, index) => ({
                      servicePackageId: packageId,
                      frameNumber: index + 1,
                    }))
                  )
                  .returning({ id: frames.id })
              : [];
          const frameIdByToken = new Map<string, string>();
          args.input.frames.forEach((frame, index) => {
            const row = frameRows[index];
            if (row) frameIdByToken.set(frame.id, row.id);
          });
          const inclusionRows =
            args.input.inclusions.length > 0
              ? await tx
                  .insert(packageInclusions)
                  .values(
                    args.input.inclusions.map((inclusion: PackageSaveInclusionInput, index) => ({
                      servicePackageId: packageId,
                      kind: inclusion.kind,
                      quantity: inclusion.quantity,
                      printSizeId: inclusion.printSizeId,
                      frameId: inclusion.frameId
                        ? (frameIdByToken.get(inclusion.frameId) ?? null)
                        : null,
                      description: inclusion.description,
                      position: index + 1,
                    }))
                  )
                  .returning({ id: packageInclusions.id })
              : [];
          const junctionPairs = args.input.inclusions.flatMap(
            (inclusion: PackageSaveInclusionInput, index) => {
              const inclusionRow = inclusionRows[index];
              if (!inclusionRow)
                throw new Error('insert package_inclusions: fewer rows than entries');
              // Duplicate attire ids collapse (the booking schema's dedupe precedent).
              return [...new Set(inclusion.attireIds)].map((attireId, attireIndex) => ({
                inclusionId: inclusionRow.id,
                attireId,
                position: attireIndex + 1,
              }));
            }
          );
          if (junctionPairs.length > 0) {
            await tx.insert(packageInclusionAttires).values(junctionPairs);
          }
          // M6 #185: the atomic save is ONE committed request, entity row,
          // children, and this audit row commit together or not at all (an
          // AdminSaveError above has already rolled everything back, row
          // included, the mid-tx test's gate).
          const action: AuditAction =
            args.updateId === null
              ? 'create'
              : wasActive && args.input.isActive === false
                ? 'deactivate'
                : 'update';
          await writeAuditRow(tx, args.audit, {
            entity: 'service-package',
            entityId: packageId,
            action,
            summary: args.input.name,
          });
          return { ok: true, retiredKeys, pruneOriginalKey };
        } catch (error) {
          callbackThrew = true;
          callbackError = error;
          throw error;
        }
      })
    );
  } catch (error) {
    if (callbackThrew && error === callbackError) {
      // The callback error reached us after postgres.js's rollback completed:
      // confirmed non-publication. Remove only fresh objects from this attempt;
      // existing rows, objects and audit were never changed.
      await cleanupFreshPromotion(env, args.promotion, log, args.correlationId);
      if (error instanceof AdminSaveError) return error.failure;
      throw error;
    }
    // Unknown commit outcome (commit/rollback/connection failure): never guess
    // which objects to delete; log the operation and a private correlation id
    // for later reconciliation, which must verify committed ownership first.
    if (log) {
      logMediaFailure(log, {
        op: 'publish',
        reason: 'outcome_unknown',
        correlationId: args.correlationId,
      });
    }
    throw error;
  }
  if (!outcome.ok) {
    // guardUnique mapped a unique violation after the transaction rolled back;
    // the Save did not commit, so fresh promoted objects are unreferenced.
    await cleanupFreshPromotion(env, args.promotion, log, args.correlationId);
    return outcome;
  }
  const saved = outcome.row;
  if (!saved.ok) {
    await cleanupFreshPromotion(env, args.promotion, log, args.correlationId);
    return saved;
  }
  // After-commit retirement: delete the outgoing cover's owned key set, then
  // prune a newly derived row's Original JPEG and clear its pointer only when
  // that delete succeeded. Every fault is caught and logged inside the
  // helpers, so a committed Save is never reported failed.
  await deleteCoverOwnedObjects(env, saved.retiredKeys, log, args.correlationId);
  if (saved.pruneOriginalKey) {
    await pruneDerivedCoverOriginal(
      db,
      env,
      saved.pruneOriginalKey,
      saved.pruneOriginalKey,
      log,
      args.correlationId
    );
  }
  const read = await getAdminPackage(db, env, packageId);
  if (!read) throw new Error('package save: read-back after commit found no row');
  return { ok: true, row: read };
}

export async function createAdminPackage(
  db: Database,
  env: SaveEnv,
  audit: AuditActor,
  input: CreateServicePackageInput,
  log?: RequestLogger
): Promise<AdminCreateResult<ServicePackageRead>> {
  const correlationId = crypto.randomUUID();
  const cover = await resolveCover(env, input.coverImageKey, log, correlationId);
  if (!cover.ok) return cover;
  const slug = slugifyName(input.name);
  const result = await runPackageSave(
    db,
    env,
    {
      audit,
      input,
      slug,
      finalKey: cover.finalKey,
      promotion: cover.promotion,
      updateId: null,
      correlationId,
    },
    log
  );
  // The save's not_found branch is PUT-only (it fires when updateId misses);
  // with updateId statically null it cannot fire, the guard keeps the wider
  // AdminWriteResult honest at the type level instead of a cast.
  if (!result.ok && result.reason === 'not_found') {
    throw new Error('package create: not_found is unreachable (updateId is null)');
  }
  return result;
}

export async function updateAdminPackage(
  db: Database,
  env: SaveEnv,
  audit: AuditActor,
  id: string,
  input: UpdateServicePackageInput,
  log?: RequestLogger
): Promise<AdminWriteResult<ServicePackageRead>> {
  if (!SLUG_FORMAT.test(input.slug)) {
    return {
      ok: false,
      reason: 'invalid',
      message: 'Invalid slug.',
      details: [
        { path: ['slug'], message: 'must be lowercase letters, digits, and single dashes' },
      ],
    };
  }
  const correlationId = crypto.randomUUID();
  const cover = await resolveCover(env, input.coverImageKey, log, correlationId);
  if (!cover.ok) return cover;
  return runPackageSave(
    db,
    env,
    {
      audit,
      input,
      slug: input.slug,
      finalKey: cover.finalKey,
      promotion: cover.promotion,
      updateId: id,
      correlationId,
    },
    log
  );
}
