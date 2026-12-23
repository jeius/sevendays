import { isAbsolute, resolve } from 'node:path';
import type { Plugin } from 'vite';

export interface EntryChunk {
  file: string;
  bytes: number;
  isEntry: boolean;
  moduleIds: string[];
  imports: string[];
  css: string[];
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

  if (entry.css.length === 0) {
    throw new Error('app entry has no linked root CSS stylesheet');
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
    }

    chunks.push({
      file: item.fileName,
      bytes: utf8Bytes(item.code),
      isEntry: item.isEntry,
      moduleIds: [...item.moduleIds],
      imports: [...item.imports],
      css: [...css],
    });
  }

  return { chunks, styles };
}

function logEntryReport(
  logger: { info: (message: string) => void },
  graph: EntryGraph,
  report: EntryReport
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
        logEntryReport(this.environment.logger, graph, report);
      },
    },
  };
}
