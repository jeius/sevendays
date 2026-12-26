import { isAbsolute, resolve } from 'node:path';
import type { Plugin } from 'vite';

export interface LinkedCssAsset {
  /** Canonical source path from the chunk's `*.css?url` module ID. */
  source: string;
  /** Emitted CSS asset file name verified against that source identity. */
  file: string;
}

export interface EntryChunk {
  file: string;
  bytes: number;
  isEntry: boolean;
  moduleIds: string[];
  imports: string[];
  css: string[];
  /** Linked stylesheet assets resolved from module source IDs. */
  linkedCss?: LinkedCssAsset[];
}

export interface EntryGraph {
  chunks: EntryChunk[];
  styles: Record<string, number>;
}

export interface EntryReport {
  jsBytes: number;
  cssBytes: number;
  jsFiles: string[];
  cssFiles: string[];
}

export type EntryBytes = {
  jsBytes: number;
  cssBytes: number;
};

const ENTRY_BYTE_FIELDS = [
  ['jsBytes', 'JS'],
  ['cssBytes', 'CSS'],
] as const;

function assertEntryBytes(value: EntryBytes, label: string): void {
  if (!value || typeof value !== 'object') {
    throw new Error(`${label} must provide JS and CSS byte counts`);
  }
  for (const [field, className] of ENTRY_BYTE_FIELDS) {
    const bytes = value[field];
    if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes < 0) {
      throw new Error(
        `${label} ${className} byte count must be a nonnegative integer; received ${String(bytes)}`
      );
    }
  }
}

export function budgetFor(before: EntryBytes, after: EntryBytes): EntryBytes {
  assertEntryBytes(before, 'budget calibration before');
  assertEntryBytes(after, 'budget calibration after');
  const limits: EntryBytes = { jsBytes: 0, cssBytes: 0 };
  for (const [field, className] of ENTRY_BYTE_FIELDS) {
    const saving = before[field] - after[field];
    if (saving <= 0) {
      throw new Error(
        `${className} entry budget cannot be calibrated without a positive saving: before ${before[field]} B, after ${after[field]} B`
      );
    }
    limits[field] = after[field] + Math.floor(saving / 4);
  }
  return limits;
}

export function assertEntryBudget(actual: EntryBytes, limits: EntryBytes): void {
  assertEntryBytes(actual, 'entry budget measurement');
  assertEntryBytes(limits, 'entry budget limits');
  const overages: string[] = [];
  for (const [field, className] of ENTRY_BYTE_FIELDS) {
    const excess = actual[field] - limits[field];
    if (excess > 0) {
      overages.push(
        `${className} actual ${actual[field]} B, allowed ${limits[field]} B, excess ${excess} B`
      );
    }
  }
  if (overages.length > 0) {
    throw new Error(`entry budget exceeded: ${overages.join('; ')}`);
  }
}

/**
 * Fixed, review-gated calibration pair for the landing homepage entry budget.
 *
 * Both sides are post-order client generateBundle totals measured by
 * `measureEntry` on matched production builds with the same profile:
 * - before: d5783401e7fe7a5685add4c661b6af5eab057ee7 (1046934 JS / 125572 CSS)
 * - after: 18f7bf5164f3ffe023724a36648dde468ca1515e (1008093 JS / 118600 CSS)
 *
 * Build profile: Node v24.16.0, pnpm 11.24.0, Vite 8.2.2, Playwright 1.63.0,
 * lockfile sha256 5a8dabbb2f74e8ac0c1057d2284c8296ba5bb96b453dd5140e1feb764e70c35f,
 * VITE_SENTRY_* and VITE_POSTHOG_* unset, no .env or .dev.vars present.
 * These are build measurements, not browser totals.
 *
 * Limits are derived once below. Rebuilding never ratchets them; any change to
 * this pair or the limits requires explicit review and new evidence.
 */
export const ENTRY_BUDGET_CALIBRATION = Object.freeze({
  before: Object.freeze({ jsBytes: 1046934, cssBytes: 125572 }),
  after: Object.freeze({ jsBytes: 1008093, cssBytes: 118600 }),
  beforeRevision: 'd5783401e7fe7a5685add4c661b6af5eab057ee7',
  afterRevision: '18f7bf5164f3ffe023724a36648dde468ca1515e',
  buildProfile: Object.freeze({
    node: 'v24.16.0',
    pnpm: '11.24.0',
    vite: '8.2.2',
    playwright: '1.63.0',
    lockfileSha256: '5a8dabbb2f74e8ac0c1057d2284c8296ba5bb96b453dd5140e1feb764e70c35f',
    telemetryEnv: 'VITE_SENTRY_* and VITE_POSTHOG_* unset',
    envFiles: 'no .env or .dev.vars present',
  }),
});

export const ENTRY_BUDGET_LIMITS: EntryBytes = Object.freeze(
  budgetFor(ENTRY_BUDGET_CALIBRATION.before, ENTRY_BUDGET_CALIBRATION.after)
);

interface BundleAssetLike {
  type: 'asset';
  fileName: string;
  source: string | Uint8Array;
  originalFileNames?: readonly string[];
  viteMetadata?: {
    importedCss?: ReadonlySet<string>;
    importedAssets?: ReadonlySet<string>;
  };
}

interface BundleChunkLike {
  type: 'chunk';
  fileName: string;
  code: string;
  isEntry: boolean;
  moduleIds: readonly string[];
  imports: readonly string[];
  viteMetadata?: {
    importedCss?: ReadonlySet<string>;
    importedAssets?: ReadonlySet<string>;
  };
}

type BundleLike = Record<string, BundleChunkLike | BundleAssetLike>;

const HOME_ROUTE_MODULE = 'src/routes/index.tsx';
const ROOT_STYLESHEET_MODULE = 'src/styles.css';
const SPLIT_TSR_QUERY = 'tsr-split';
const SPLIT_COMPONENT_VALUE = 'component';
const UTF8 = new TextEncoder();

function utf8Bytes(value: string): number {
  return UTF8.encode(value).byteLength;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function normalizeSlashes(value: string): string {
  return value.replace(/\\/g, '/');
}

function moduleParts(moduleId: string): { path: string; query: URLSearchParams } {
  const normalized = normalizeSlashes(moduleId);
  const hashIndex = normalized.indexOf('#');
  const withoutHash = hashIndex === -1 ? normalized : normalized.slice(0, hashIndex);
  const queryIndex = withoutHash.indexOf('?');
  const rawPath = queryIndex === -1 ? withoutHash : withoutHash.slice(0, queryIndex);
  const rawQuery = queryIndex === -1 ? '' : withoutHash.slice(queryIndex + 1);
  const path = rawPath.startsWith('./') ? rawPath.slice(2) : rawPath;
  return { path, query: new URLSearchParams(rawQuery) };
}

function isHomeComponentModule(moduleId: string): boolean {
  const { path, query } = moduleParts(moduleId);
  const matchesPath = path === HOME_ROUTE_MODULE || path.endsWith(`/${HOME_ROUTE_MODULE}`);
  return matchesPath && query.get(SPLIT_TSR_QUERY) === SPLIT_COMPONENT_VALUE;
}

function cssUrlModulePath(moduleId: string): string | null {
  const { path, query } = moduleParts(moduleId);
  if (!path.toLowerCase().endsWith('.css') || !query.has('url')) return null;
  return path;
}

function isRootStylesheetSource(source: string): boolean {
  const { path } = moduleParts(source);
  return path === ROOT_STYLESHEET_MODULE || path.endsWith(`/${ROOT_STYLESHEET_MODULE}`);
}

function canonicalPath(value: string, root: string): string {
  const normalized = normalizeSlashes(value);
  if (isAbsolute(normalized) || /^[A-Za-z]:\//.test(normalized)) {
    return normalized;
  }
  return normalizeSlashes(resolve(root, normalized));
}

function validateChunk(chunk: EntryChunk, index: number): void {
  if (!chunk || typeof chunk !== 'object') {
    throw new Error(`entry graph chunk at index ${index} must be an object`);
  }
  if (typeof chunk.file !== 'string' || chunk.file.length === 0) {
    throw new Error(`entry graph chunk at index ${index} requires a file name`);
  }
  if (typeof chunk.bytes !== 'number' || !Number.isInteger(chunk.bytes) || chunk.bytes < 0) {
    throw new Error(`entry graph chunk ${chunk.file} requires nonnegative integer bytes`);
  }
  if (typeof chunk.isEntry !== 'boolean') {
    throw new Error(`entry graph chunk ${chunk.file} requires an isEntry boolean`);
  }
  if (!isStringArray(chunk.moduleIds)) {
    throw new Error(`entry graph chunk ${chunk.file} requires moduleIds strings`);
  }
  if (!isStringArray(chunk.imports)) {
    throw new Error(`entry graph chunk ${chunk.file} requires static import file names`);
  }
  if (chunk.imports.some((file) => file.length === 0)) {
    throw new Error(`entry graph chunk ${chunk.file} has an empty static import target`);
  }
  if (!isStringArray(chunk.css)) {
    throw new Error(`entry graph chunk ${chunk.file} requires CSS file names`);
  }
  if (chunk.css.some((file) => file.length === 0)) {
    throw new Error(`entry graph chunk ${chunk.file} has an empty CSS asset name`);
  }
  if (chunk.linkedCss !== undefined) {
    if (!Array.isArray(chunk.linkedCss)) {
      throw new Error(`entry graph chunk ${chunk.file} requires linkedCss entries`);
    }
    for (const linked of chunk.linkedCss) {
      if (
        !linked ||
        typeof linked !== 'object' ||
        typeof linked.source !== 'string' ||
        linked.source.length === 0 ||
        typeof linked.file !== 'string' ||
        linked.file.length === 0
      ) {
        throw new Error(`entry graph chunk ${chunk.file} has an invalid linked CSS entry`);
      }
    }
  }
}

function styleBytes(styles: Record<string, number>, file: string): number {
  if (!Object.hasOwn(styles, file)) {
    throw new Error(`missing CSS asset stats for ${file}`);
  }
  const bytes = styles[file];
  if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes < 0) {
    throw new Error(`invalid CSS byte length for ${file}`);
  }
  return bytes;
}

export function measureEntry(graph: EntryGraph): EntryReport {
  if (!graph || typeof graph !== 'object') {
    throw new Error('entry graph is missing');
  }
  if (!Array.isArray(graph.chunks)) {
    throw new Error('entry graph requires chunks');
  }
  if (!graph.styles || typeof graph.styles !== 'object' || Array.isArray(graph.styles)) {
    throw new Error('entry graph requires a styles map');
  }

  const chunks = new Map<string, EntryChunk>();
  for (const [index, chunk] of graph.chunks.entries()) {
    validateChunk(chunk, index);
    if (chunks.has(chunk.file)) {
      throw new Error(`entry graph has duplicate chunk file ${chunk.file}`);
    }
    chunks.set(chunk.file, chunk);
  }

  const entryChunks = graph.chunks.filter((chunk) => chunk.isEntry);
  const [entry, ...extraEntries] = entryChunks;
  if (!entry) {
    throw new Error('app entry chunk is missing');
  }
  if (extraEntries.length > 0) {
    throw new Error(
      `app entry chunk is ambiguous: ${entryChunks.map((chunk) => chunk.file).join(', ')}`
    );
  }

  const homeChunks = graph.chunks.filter((chunk) =>
    chunk.moduleIds.some((moduleId) => isHomeComponentModule(moduleId))
  );
  const [home, ...extraHome] = homeChunks;
  if (!home) {
    throw new Error(
      'homepage route component is missing: no chunk contains a src/routes/index.tsx?tsr-split=component module'
    );
  }
  if (extraHome.length > 0) {
    throw new Error(
      `homepage route component is ambiguous: ${homeChunks.map((chunk) => chunk.file).join(', ')}`
    );
  }

  const selected = new Set<string>();
  const queue = [entry.file, home.file];
  for (let index = 0; index < queue.length; index += 1) {
    const file = queue[index];
    if (file === undefined || selected.has(file)) continue;
    const chunk = chunks.get(file);
    if (!chunk) {
      throw new Error(`missing static import target: ${file}`);
    }
    selected.add(file);
    for (const target of chunk.imports) {
      if (!chunks.has(target)) {
        throw new Error(`missing static import target: ${target} (imported by ${file})`);
      }
      if (!selected.has(target)) queue.push(target);
    }
  }

  const cssSet = new Set<string>();
  for (const file of selected) {
    const chunk = chunks.get(file);
    if (!chunk) {
      throw new Error(`missing static import target: ${file}`);
    }
    for (const style of chunk.css) {
      styleBytes(graph.styles, style);
      cssSet.add(style);
    }
  }

  // The root stylesheet must be the emitted asset tied to the `styles.css?url`
  // source identity in the selected graph, not merely any eager CSS.
  const rootCssFiles = new Set<string>();
  for (const file of selected) {
    const chunk = chunks.get(file);
    if (!chunk) {
      throw new Error(`missing static import target: ${file}`);
    }
    for (const linked of chunk.linkedCss ?? []) {
      if (!isRootStylesheetSource(linked.source)) continue;
      if (!chunk.css.includes(linked.file) || !cssSet.has(linked.file)) {
        throw new Error(
          `linked root CSS asset ${linked.file} from ${linked.source} is not counted in chunk ${file}`
        );
      }
      styleBytes(graph.styles, linked.file);
      rootCssFiles.add(linked.file);
    }
  }
  if (rootCssFiles.size === 0) {
    throw new Error(
      'app entry has no linked root CSS stylesheet from src/styles.css in the selected graph'
    );
  }
  if (rootCssFiles.size > 1) {
    throw new Error(
      `linked root CSS stylesheet is ambiguous: ${[...rootCssFiles].sort().join(', ')}`
    );
  }

  const jsFiles = [...selected].sort();
  const cssFiles = [...cssSet].sort();
  let jsBytes = 0;
  for (const file of jsFiles) {
    const chunk = chunks.get(file);
    if (!chunk) {
      throw new Error(`missing static import target: ${file}`);
    }
    jsBytes += chunk.bytes;
  }
  let cssBytes = 0;
  for (const file of cssFiles) {
    cssBytes += styleBytes(graph.styles, file);
  }

  return { jsBytes, cssBytes, jsFiles, cssFiles };
}

function collectClientEntryGraph(bundle: BundleLike, root: string): EntryGraph {
  const styles: Record<string, number> = {};
  const cssAssets: { fileName: string; originalPaths: string[] }[] = [];
  const items = Object.values(bundle);

  for (const item of items) {
    if (item.type !== 'asset' || !item.fileName.endsWith('.css')) continue;
    styles[item.fileName] =
      typeof item.source === 'string' ? utf8Bytes(item.source) : item.source.byteLength;
    cssAssets.push({
      fileName: item.fileName,
      originalPaths: (item.originalFileNames ?? []).map((original) =>
        canonicalPath(original, root)
      ),
    });
  }

  const chunks: EntryChunk[] = [];
  for (const item of items) {
    if (item.type !== 'chunk') continue;
    const css = new Set<string>();
    const linkedCss: LinkedCssAsset[] = [];
    const metadata = item.viteMetadata;

    for (const file of metadata?.importedCss ?? []) {
      if (!Object.hasOwn(styles, file)) {
        throw new Error(`unresolved CSS asset in chunk ${item.fileName}: ${file}`);
      }
      css.add(file);
    }

    for (const moduleId of item.moduleIds) {
      const sourcePath = cssUrlModulePath(moduleId);
      if (sourcePath === null) continue;
      const canonical = canonicalPath(sourcePath, root);
      const matches = cssAssets.filter((asset) => asset.originalPaths.includes(canonical));
      const [match] = matches;
      if (!match || matches.length !== 1) {
        throw new Error(`unresolved linked CSS asset for ${moduleId} in chunk ${item.fileName}`);
      }
      const verified =
        metadata?.importedAssets?.has(match.fileName) || metadata?.importedCss?.has(match.fileName);
      if (!verified) {
        throw new Error(
          `linked CSS asset ${match.fileName} is not recorded in Vite metadata for chunk ${item.fileName}`
        );
      }
      css.add(match.fileName);
      if (
        !linkedCss.some((linked) => linked.source === canonical && linked.file === match.fileName)
      ) {
        linkedCss.push({ source: canonical, file: match.fileName });
      }
    }

    chunks.push({
      file: item.fileName,
      bytes: utf8Bytes(item.code),
      isEntry: item.isEntry,
      moduleIds: [...item.moduleIds],
      imports: [...item.imports],
      css: [...css],
      linkedCss,
    });
  }

  return { chunks, styles };
}

const LARGEST_CONTRIBUTOR_COUNT = 5;

function contributorSummary(rows: { file: string; bytes: number }[]): string {
  const shown = rows.slice(0, LARGEST_CONTRIBUTOR_COUNT);
  const listed = shown.map((row) => `${row.file} ${row.bytes} B`).join(', ');
  const remaining = rows.length - shown.length;
  return remaining > 0 ? `${listed} (+${remaining} more)` : listed;
}

function logEntryReport(
  logger: { info: (message: string) => void },
  graph: EntryGraph,
  report: EntryReport,
  limits: EntryBytes
): void {
  const chunkBytes = new Map(graph.chunks.map((chunk) => [chunk.file, chunk.bytes]));
  const jsRows = report.jsFiles
    .map((file) => ({ file, bytes: chunkBytes.get(file) ?? 0 }))
    .sort((left, right) => right.bytes - left.bytes || left.file.localeCompare(right.file));
  const cssRows = report.cssFiles
    .map((file) => ({ file, bytes: graph.styles[file] ?? 0 }))
    .sort((left, right) => right.bytes - left.bytes || left.file.localeCompare(right.file));

  logger.info(
    `[landing-entry-budget] client build report: JS ${report.jsBytes} B across ${report.jsFiles.length} files; CSS ${report.cssBytes} B across ${report.cssFiles.length} files`
  );
  logger.info(
    `[landing-entry-budget] JS actual ${report.jsBytes} B, budget ${limits.jsBytes} B, headroom ${limits.jsBytes - report.jsBytes} B`
  );
  logger.info(
    `[landing-entry-budget] CSS actual ${report.cssBytes} B, budget ${limits.cssBytes} B, headroom ${limits.cssBytes - report.cssBytes} B`
  );
  logger.info(`[landing-entry-budget] largest JS contributors: ${contributorSummary(jsRows)}`);
  logger.info(`[landing-entry-budget] largest CSS contributors: ${contributorSummary(cssRows)}`);
  for (const row of jsRows) {
    logger.info(`[landing-entry-budget] JS ${row.bytes} B ${row.file}`);
  }
  for (const row of cssRows) {
    logger.info(`[landing-entry-budget] CSS ${row.bytes} B ${row.file}`);
  }
}

export function landingEntryBudget(): Plugin {
  return {
    name: 'landing-entry-budget',
    apply: 'build',
    applyToEnvironment: (environment) => environment.config.consumer === 'client',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        if (this.environment.config.consumer !== 'client') return;
        const graph = collectClientEntryGraph(bundle as BundleLike, this.environment.config.root);
        const report = measureEntry(graph);
        logEntryReport(this.environment.logger, graph, report, ENTRY_BUDGET_LIMITS);
        assertEntryBudget(report, ENTRY_BUDGET_LIMITS);
      },
    },
  };
}
