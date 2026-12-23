import type { StoredRendition } from '@sevendays/types';
import { describe, expect, it } from 'vitest';
import type { Env } from '../src/env.js';
import { IMMUTABLE_CACHE_CONTROL } from '../src/services/media.js';
import {
  type CoverDerivation,
  coverWidths,
  derivePackageCover,
} from '../src/services/package-cover-renditions.js';

const ORIGINAL_KEY = 'covers/00000000-0000-4000-8000-000000000001.jpg';
const ORIGINAL_CONTENT_TYPE = 'image/jpeg';
const WEBP_CONTENT_TYPE = 'image/webp';
const RENDITION_KEY_PATTERN = /^renditions\/package-cover\/[0-9a-f-]{36}\.webp$/;

// Structurally real JPEG bytes: SOI, APP1 with an EXIF Orientation tag, DQT,
// SOF0 with the RAW axes, SOS and EOI. The Images binding applies EXIF
// orientation when it decodes and transforms the image, so a fixture with
// orientation 6 has raw axes that differ from its displayed axes.
type JpegFixtureInput = { rawWidth: number; rawHeight: number; orientation: number };

function makeJpegFixture(input: JpegFixtureInput): Uint8Array {
  const exifPayload = [
    0x45,
    0x78,
    0x69,
    0x66,
    0x00,
    0x00, // "Exif\0\0"
    0x49,
    0x49,
    0x2a,
    0x00,
    0x08,
    0x00,
    0x00,
    0x00, // TIFF header, little-endian, IFD0 at offset 8
    0x01,
    0x00, // one IFD entry
    0x12,
    0x01,
    0x03,
    0x00,
    0x01,
    0x00,
    0x00,
    0x00, // Orientation (0x0112), SHORT, count 1
    input.orientation & 0xff,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00, // next IFD offset
  ];
  const app1Length = exifPayload.length + 2;
  const quantizationTable = Array.from({ length: 64 }, () => 0x01);
  const components = [0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01];
  return Uint8Array.from([
    0xff,
    0xd8, // SOI
    0xff,
    0xe1,
    (app1Length >> 8) & 0xff,
    app1Length & 0xff,
    ...exifPayload,
    0xff,
    0xdb,
    0x00,
    0x43,
    0x00,
    ...quantizationTable, // DQT
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    (input.rawHeight >> 8) & 0xff,
    input.rawHeight & 0xff,
    (input.rawWidth >> 8) & 0xff,
    input.rawWidth & 0xff,
    ...components, // SOF0, raw axes
    0xff,
    0xda,
    0x00,
    0x08,
    0x01,
    0x01,
    0x00,
    0x00,
    0x3f,
    0x00, // SOS
    0x00, // one byte of scan payload
    0xff,
    0xd9, // EOI
  ]);
}

function readUint16(bytes: Uint8Array, offset: number, littleEndian: boolean): number {
  const first = bytes[offset] ?? 0;
  const second = bytes[offset + 1] ?? 0;
  return littleEndian ? first | (second << 8) : (first << 8) | second;
}

function readUint32(bytes: Uint8Array, offset: number, littleEndian: boolean): number {
  const a = bytes[offset] ?? 0;
  const b = bytes[offset + 1] ?? 0;
  const c = bytes[offset + 2] ?? 0;
  const d = bytes[offset + 3] ?? 0;
  return littleEndian ? a | (b << 8) | (c << 16) | (d << 24) : (a << 24) | (b << 16) | (c << 8) | d;
}

function parseJpegFixture(bytes: Uint8Array): JpegFixtureInput & { format: 'image/jpeg' } {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('fixture is not a JPEG');
  let orientation = 1;
  let width = 0;
  let height = 0;
  let offset = 2;
  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1] ?? 0;
    offset += 2;
    if (marker === 0xd9) break;
    if (marker === 0xda || marker === 0xd8 || marker === 0x01) continue;
    const length = readUint16(bytes, offset, false);
    const payload = offset + 2;
    if (marker === 0xe1 && bytes[payload] === 0x45 && bytes[payload + 1] === 0x78) {
      const tiff = payload + 6;
      const littleEndian = bytes[tiff] === 0x49;
      const ifd = tiff + readUint32(bytes, tiff + 4, littleEndian);
      const entries = readUint16(bytes, ifd, littleEndian);
      for (let entry = 0; entry < entries; entry += 1) {
        const start = ifd + 2 + entry * 12;
        if (readUint16(bytes, start, littleEndian) === 0x0112) {
          orientation = readUint16(bytes, start + 8, littleEndian);
        }
      }
    } else if (marker === 0xc0 || marker === 0xc2) {
      height = readUint16(bytes, payload + 1, false);
      width = readUint16(bytes, payload + 3, false);
    }
    offset += length;
  }
  if (!width || !height) throw new Error('fixture has no SOF dimensions');
  return { format: 'image/jpeg', width, height, rawWidth: width, rawHeight: height, orientation };
}

function displayDims(meta: JpegFixtureInput): { width: number; height: number } {
  const transposes = meta.orientation >= 5 && meta.orientation <= 8;
  return transposes
    ? { width: meta.rawHeight, height: meta.rawWidth }
    : { width: meta.rawWidth, height: meta.rawHeight };
}

const STUB_IMAGE_PREFIX = 'STUB-IMAGE:';

function encodeStubImage(format: string, width: number, height: number): Uint8Array {
  return new TextEncoder().encode(
    `${STUB_IMAGE_PREFIX}${JSON.stringify({ format, width, height })}`
  );
}

function parseStubImage(
  bytes: Uint8Array
): { format: string; width: number; height: number } | null {
  const text = new TextDecoder().decode(bytes);
  if (!text.startsWith(STUB_IMAGE_PREFIX)) return null;
  const parsed = JSON.parse(text.slice(STUB_IMAGE_PREFIX.length)) as {
    format: string;
    width: number;
    height: number;
  };
  return parsed;
}

function toStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

async function readStream(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return joined;
}

type StoredObject = {
  bytes: Uint8Array;
  contentType: string;
  cacheControl: string | undefined;
  deleted: boolean;
};

type BucketOptions = {
  originalKey: string;
  originalBytes: Uint8Array;
  failPutOnCall?: (callIndex: number, key: string) => boolean;
  failDeleteOnCall?: (callIndex: number, key: string) => boolean;
  failGetOnCall?: (callIndex: number, key: string) => boolean;
};

function createBucketStub(options: BucketOptions) {
  const objects = new Map<string, StoredObject>([
    [
      options.originalKey,
      {
        bytes: options.originalBytes,
        contentType: ORIGINAL_CONTENT_TYPE,
        cacheControl: undefined,
        deleted: false,
      },
    ],
  ]);
  const getCalls: string[] = [];
  const putCalls: { key: string; valueWasStream: boolean; options: unknown }[] = [];
  const deleteCalls: string[][] = [];
  const deleteKeys: string[] = [];

  const bucket = {
    async get(key: string) {
      getCalls.push(key);
      if (options.failGetOnCall?.(getCalls.length, key)) {
        throw new Error(`forced get failure for ${key}`);
      }
      const stored = objects.get(key);
      if (!stored || stored.deleted) return null;
      return {
        key,
        size: stored.bytes.byteLength,
        httpMetadata: {
          contentType: stored.contentType,
          cacheControl: stored.cacheControl,
        },
        body: toStream(stored.bytes),
      };
    },
    async put(key: string, value: unknown, putOptions: unknown) {
      const callIndex = putCalls.length + 1;
      const valueWasStream = value instanceof ReadableStream;
      putCalls.push({ key, valueWasStream, options: putOptions });
      if (options.failPutOnCall?.(callIndex, key)) {
        throw new Error(`forced put failure for ${key}`);
      }
      const bytes = valueWasStream
        ? await readStream(value as ReadableStream<Uint8Array>)
        : new Uint8Array();
      const httpMetadata = (
        putOptions as { httpMetadata?: { contentType?: string; cacheControl?: string } } | undefined
      )?.httpMetadata;
      objects.set(key, {
        bytes,
        contentType: httpMetadata?.contentType ?? '',
        cacheControl: httpMetadata?.cacheControl,
        deleted: false,
      });
      return { key };
    },
    async delete(keys: string | string[]) {
      const list = Array.isArray(keys) ? keys : [keys];
      deleteCalls.push(list);
      const callIndex = deleteCalls.length;
      for (const key of list) {
        deleteKeys.push(key);
        if (options.failDeleteOnCall?.(callIndex, key)) {
          throw new Error(`forced delete failure for ${key}`);
        }
        const stored = objects.get(key);
        if (stored) objects.set(key, { ...stored, deleted: true });
      }
    },
  } as unknown as R2Bucket;

  return {
    bucket,
    objects,
    getCalls,
    putCalls,
    deleteCalls,
    deleteKeys,
    liveKeys: () =>
      [...objects.entries()]
        .filter(([, stored]) => !stored.deleted)
        .map(([key]) => key)
        .sort(),
  };
}

type InfoFault = 'reject' | { result: unknown };

type ImagesOptions = {
  /** Model a binding whose .info() already reports display axes. */
  orientInfo?: boolean;
  infoFault?: (callIndex: number) => InfoFault | undefined;
  wrongMimeByWidth?: Record<number, string>;
  missingBodyByWidth?: Record<number, true>;
  statusByWidth?: Record<number, number>;
  outputDimsByWidth?: Record<number, { width: number; height: number }>;
  storedFormatByWidth?: Record<number, string>;
};

function createImagesStub(options: ImagesOptions = {}) {
  const infoCalls: { callIndex: number; bytes: Uint8Array; result: unknown }[] = [];
  const inputCalls: {
    index: number;
    bytes: Uint8Array;
    stream: ReadableStream<Uint8Array>;
    transforms: unknown[];
  }[] = [];
  const outputCalls: {
    index: number;
    inputIndex: number;
    width: number;
    transform: unknown;
    options: unknown;
    transformCount: number;
  }[] = [];
  let infoIndex = 0;
  let inputIndex = 0;
  let outputIndex = 0;
  let activeOutputs = 0;
  let maxConcurrentOutputs = 0;

  const parseInfo = (
    bytes: Uint8Array
  ): { format: string; fileSize: number; width: number; height: number } => {
    const stub = parseStubImage(bytes);
    if (stub) {
      return {
        format: stub.format,
        fileSize: bytes.byteLength,
        width: stub.width,
        height: stub.height,
      };
    }
    const jpeg = parseJpegFixture(bytes);
    const shown = options.orientInfo
      ? displayDims(jpeg)
      : { width: jpeg.rawWidth, height: jpeg.rawHeight };
    return {
      format: jpeg.format,
      fileSize: bytes.byteLength,
      width: shown.width,
      height: shown.height,
    };
  };

  const binding = {
    async info(stream: ReadableStream<Uint8Array>) {
      const callIndex = ++infoIndex;
      const bytes = await readStream(stream);
      const fault = options.infoFault?.(callIndex);
      if (fault === 'reject') {
        infoCalls.push({ callIndex, bytes, result: undefined });
        throw new Error('forced Images.info rejection');
      }
      if (fault) {
        infoCalls.push({ callIndex, bytes, result: fault.result });
        return fault.result;
      }
      const result = parseInfo(bytes);
      infoCalls.push({ callIndex, bytes, result });
      return result;
    },
    input(stream: ReadableStream<Uint8Array>) {
      const index = ++inputIndex;
      const transforms: unknown[] = [];
      let activeTransform: { width?: number } | undefined;
      const transformer = {
        transform(transform: unknown) {
          transforms.push(transform);
          if (transforms.length === 1) activeTransform = transform as { width?: number };
          return transformer;
        },
        output(outputOptions: unknown) {
          const indexForOutput = ++outputIndex;
          return (async () => {
            activeOutputs += 1;
            maxConcurrentOutputs = Math.max(maxConcurrentOutputs, activeOutputs);
            try {
              if (transforms.length !== 1) {
                throw new Error(`expected exactly one transform, saw ${transforms.length}`);
              }
              if (activeTransform?.width === undefined) {
                throw new Error('expected a width transform');
              }
              const bytes = await readStream(stream);
              inputCalls.push({ index, bytes, stream, transforms });
              const requestedWidth = activeTransform.width;
              const jpeg = parseJpegFixture(bytes);
              const shown = displayDims(jpeg);
              let outWidth = Math.min(requestedWidth, shown.width);
              let outHeight = Math.max(1, Math.round((outWidth * shown.height) / shown.width));
              const override = options.outputDimsByWidth?.[requestedWidth];
              if (override) {
                outWidth = override.width;
                outHeight = override.height;
              }
              const requestedFormat = (outputOptions as { format: string }).format;
              const storedFormat = options.storedFormatByWidth?.[requestedWidth] ?? requestedFormat;
              const headerMime =
                options.wrongMimeByWidth?.[requestedWidth] ??
                (requestedFormat === 'image/webp' ? WEBP_CONTENT_TYPE : requestedFormat);
              const status = options.statusByWidth?.[requestedWidth] ?? 200;
              const missingBody = options.missingBodyByWidth?.[requestedWidth] === true;
              const bodyBytes = encodeStubImage(storedFormat, outWidth, outHeight);
              outputCalls.push({
                index: indexForOutput,
                inputIndex: index,
                width: requestedWidth,
                transform: activeTransform,
                options: outputOptions,
                transformCount: transforms.length,
              });
              return {
                contentType: () => headerMime,
                response: () =>
                  new Response(missingBody ? null : bodyBytes, {
                    status,
                    headers: { 'content-type': headerMime },
                  }),
                image: () => toStream(bodyBytes),
              };
            } finally {
              activeOutputs -= 1;
            }
          })();
        },
      };
      return transformer;
    },
  } as unknown as ImagesBinding;

  return {
    binding,
    infoCalls,
    inputCalls,
    outputCalls,
    get maxConcurrentOutputs() {
      return maxConcurrentOutputs;
    },
  };
}

function createHarness(
  overrides: {
    fixture?: JpegFixtureInput;
    bucket?: Partial<Omit<BucketOptions, 'originalKey' | 'originalBytes'>>;
    images?: ImagesOptions;
  } = {}
) {
  const fixture = overrides.fixture ?? { rawWidth: 2048, rawHeight: 1536, orientation: 1 };
  const originalBytes = makeJpegFixture(fixture);
  const bucket = createBucketStub({
    originalKey: ORIGINAL_KEY,
    originalBytes,
    ...overrides.bucket,
  });
  const images = createImagesStub(overrides.images);
  const env: Pick<Env, 'MEDIA_BUCKET' | 'IMAGES'> = {
    MEDIA_BUCKET: bucket.bucket,
    IMAGES: images.binding,
  };
  return { fixture, originalBytes, bucket, images, env };
}

function failureOf(result: CoverDerivation) {
  if (result.derived) throw new Error('expected a failed derivation result');
  return result;
}

function expectNoStorageDetails(result: CoverDerivation): void {
  const serialized = JSON.stringify(result);
  expect(serialized).not.toContain(ORIGINAL_KEY);
  expect(serialized).not.toContain('renditions/');
  expect(serialized).not.toContain('covers/');
  expect(serialized).not.toContain('tmp/');
}

function expectOriginalPreserved(harness: ReturnType<typeof createHarness>): void {
  const original = harness.bucket.objects.get(ORIGINAL_KEY);
  expect(original?.deleted).toBe(false);
  expect(original?.bytes).toEqual(harness.originalBytes);
  expect(harness.bucket.deleteKeys).not.toContain(ORIGINAL_KEY);
  expect(harness.bucket.liveKeys()).toContain(ORIGINAL_KEY);
}

describe('coverWidths', () => {
  it('caps without duplicate widths', () => {
    expect(coverWidths(599)).toEqual([599]);
    expect(coverWidths(1600)).toEqual([800, 1600]);
    expect(coverWidths(2048)).toEqual([800, 1600, 2048]);
    expect(coverWidths(6000)).toEqual([800, 1600, 2400, 3200]);
  });
});

describe('derivePackageCover', () => {
  it('outputs one immutable object per width', async () => {
    const harness = createHarness();
    const result = await derivePackageCover(harness.env, ORIGINAL_KEY);
    if (!result.derived) throw new Error(`expected a derived result, got ${result.reason}`);

    expect(result.width).toBe(2048);
    expect(result.height).toBe(1536);
    expect(result.renditions.map((rendition) => rendition.width)).toEqual([800, 1600, 2048]);
    expect(result.renditions).toEqual([
      expect.objectContaining({ format: 'webp', width: 800, height: 600 }),
      expect.objectContaining({ format: 'webp', width: 1600, height: 1200 }),
      expect.objectContaining({ format: 'webp', width: 2048, height: 1536 }),
    ]);

    const keys = result.renditions.map((rendition) => rendition.key);
    expect(new Set(keys).size).toBe(3);
    for (const rendition of result.renditions) {
      expect(rendition).toMatchObject<StoredRendition>({
        key: rendition.key,
        format: 'webp',
        width: rendition.width,
        height: rendition.height,
      });
      expect(rendition.key).toMatch(RENDITION_KEY_PATTERN);
      const stored = harness.bucket.objects.get(rendition.key);
      if (!stored) throw new Error(`expected stored object for ${rendition.key}`);
      expect(stored.deleted).toBe(false);
      expect(stored.cacheControl).toBe(IMMUTABLE_CACHE_CONTROL);
      expect(stored.contentType).toBe(WEBP_CONTENT_TYPE);
      expect(parseStubImage(stored.bytes)).toEqual({
        format: 'image/webp',
        width: rendition.width,
        height: rendition.height,
      });
    }

    // One fresh original read + one immutable streamed put per width.
    expect(harness.images.inputCalls).toHaveLength(3);
    for (const input of harness.images.inputCalls) {
      expect(input.bytes).toEqual(harness.originalBytes);
      expect(input.transforms).toHaveLength(1);
      const transform = input.transforms[0] as { width: number; fit: string };
      expect(transform.fit).toBe('scale-down');
      expect([800, 1600, 2048]).toContain(transform.width);
    }
    expect(new Set(harness.images.inputCalls.map((input) => input.stream)).size).toBe(3);
    expect(harness.images.outputCalls.map((call) => call.options)).toEqual([
      { format: 'image/webp', quality: 80 },
      { format: 'image/webp', quality: 80 },
      { format: 'image/webp', quality: 80 },
    ]);
    expect(harness.images.outputCalls.map((call) => call.width).sort((a, b) => a - b)).toEqual([
      800, 1600, 2048,
    ]);
    for (const call of harness.images.outputCalls) {
      expect(call.transformCount).toBe(1);
      expect(call.transform).toEqual({ width: call.width, fit: 'scale-down' });
    }
    expect(harness.images.maxConcurrentOutputs).toBe(1);

    expect(harness.bucket.putCalls).toHaveLength(3);
    for (const put of harness.bucket.putCalls) {
      expect(put.key).toMatch(RENDITION_KEY_PATTERN);
      expect(put.key.startsWith('tmp/')).toBe(false);
      expect(put.valueWasStream).toBe(true);
      expect(put.options).toEqual({
        httpMetadata: {
          contentType: WEBP_CONTENT_TYPE,
          cacheControl: IMMUTABLE_CACHE_CONTROL,
        },
      });
    }

    // Every width takes its bytes from the Original; every stored output is
    // read back and verified before the next width begins.
    expect(harness.images.infoCalls).toHaveLength(4);
    expect(harness.images.infoCalls[0]?.bytes).toEqual(harness.originalBytes);
    expect(harness.bucket.getCalls.filter((key) => key === ORIGINAL_KEY)).toHaveLength(4);
    for (const rendition of result.renditions) {
      expect(harness.bucket.getCalls.filter((key) => key === rendition.key)).toHaveLength(1);
    }
    expect(harness.bucket.getCalls).toHaveLength(7);
    expect(harness.bucket.deleteCalls).toEqual([]);
    expect(harness.bucket.liveKeys()).toEqual([...keys, ORIGINAL_KEY].sort());
    expectOriginalPreserved(harness);

    // A second derivation mints a distinct set of immutable keys.
    const second = await derivePackageCover(harness.env, ORIGINAL_KEY);
    if (!second.derived) throw new Error(`expected a derived result, got ${second.reason}`);
    const secondKeys = second.renditions.map((rendition) => rendition.key);
    expect(secondKeys.filter((key) => keys.includes(key))).toEqual([]);
    expect(new Set([...keys, ...secondKeys]).size).toBe(6);
    expect(harness.bucket.deleteCalls).toEqual([]);
    expectOriginalPreserved(harness);
  });

  it('derives a portrait cover from its shorter width', async () => {
    const harness = createHarness({
      fixture: { rawWidth: 1200, rawHeight: 1600, orientation: 1 },
    });
    const result = await derivePackageCover(harness.env, ORIGINAL_KEY);
    if (!result.derived) throw new Error(`expected a derived result, got ${result.reason}`);
    expect(result).toMatchObject({ derived: true, width: 1200, height: 1600 });
    expect(result.renditions.map(({ width, height }) => ({ width, height }))).toEqual([
      { width: 800, height: 1067 },
      { width: 1200, height: 1600 },
    ]);
    expect(harness.images.maxConcurrentOutputs).toBe(1);
    expect(harness.bucket.deleteCalls).toEqual([]);
    expectOriginalPreserved(harness);
  });

  it('establishes display axes from output geometry for an EXIF-rotated fixture whose raw axes differ', async () => {
    const fixture = { rawWidth: 1600, rawHeight: 1200, orientation: 6 };
    const meta = parseJpegFixture(makeJpegFixture(fixture));
    expect({ width: meta.rawWidth, height: meta.rawHeight, orientation: meta.orientation }).toEqual(
      {
        width: 1600,
        height: 1200,
        orientation: 6,
      }
    );
    expect(displayDims(fixture)).toEqual({ width: 1200, height: 1600 });

    const harness = createHarness({ fixture });
    const result = await derivePackageCover(harness.env, ORIGINAL_KEY);
    if (!result.derived) throw new Error(`expected a derived result, got ${result.reason}`);
    // The binding's .info() reported the raw axes, not the display axes.
    expect(harness.images.infoCalls[0]?.result).toMatchObject({ width: 1600, height: 1200 });
    expect(result).toMatchObject({ derived: true, width: 1200, height: 1600 });
    expect(result.renditions.map(({ width, height }) => ({ width, height }))).toEqual([
      { width: 800, height: 1067 },
      { width: 1200, height: 1600 },
    ]);
    expect(harness.bucket.deleteCalls).toEqual([]);
    expectOriginalPreserved(harness);
  });

  it('establishes display axes when .info() reports displayed axes', async () => {
    const harness = createHarness({
      fixture: { rawWidth: 1600, rawHeight: 1200, orientation: 6 },
      images: { orientInfo: true },
    });
    const result = await derivePackageCover(harness.env, ORIGINAL_KEY);
    if (!result.derived) throw new Error(`expected a derived result, got ${result.reason}`);
    expect(harness.images.infoCalls[0]?.result).toMatchObject({ width: 1200, height: 1600 });
    expect(result).toMatchObject({ derived: true, width: 1200, height: 1600 });
    expect(result.renditions.map(({ width }) => width)).toEqual([800, 1200]);
  });

  it('resolves a rotated cover wider than the ladder cap from transformed output geometry', async () => {
    const harness = createHarness({
      fixture: { rawWidth: 6000, rawHeight: 4000, orientation: 6 },
    });
    const result = await derivePackageCover(harness.env, ORIGINAL_KEY);
    if (!result.derived) throw new Error(`expected a derived result, got ${result.reason}`);
    expect(result).toMatchObject({ derived: true, width: 4000, height: 6000 });
    expect(result.renditions.map(({ width, height }) => ({ width, height }))).toEqual([
      { width: 800, height: 1200 },
      { width: 1600, height: 2400 },
      { width: 2400, height: 3600 },
      { width: 3200, height: 4800 },
    ]);
    // Observed four-width success call budget (mocks, not platform metering):
    // 9 R2 gets (1 metadata + 4 Original + 4 verification), 4 puts, 0 deletes;
    // 5 info calls (1 source + 4 verification), 4 input/transform/output each.
    expect(harness.bucket.getCalls).toHaveLength(9);
    expect(harness.bucket.putCalls).toHaveLength(4);
    expect(harness.bucket.deleteCalls).toEqual([]);
    expect(harness.images.infoCalls).toHaveLength(5);
    expect(harness.images.inputCalls).toHaveLength(4);
    expect(harness.images.outputCalls).toHaveLength(4);
    expect(harness.images.maxConcurrentOutputs).toBe(1);
  });
});

describe('derivePackageCover never publishes partial output', () => {
  const WIDE = { rawWidth: 6000, rawHeight: 4000, orientation: 1 } as const;
  const LAST_PROCESSED_WIDTH = 2400;

  it('rejects a metadata .info() rejection before any output', async () => {
    const harness = createHarness({
      fixture: WIDE,
      images: { infoFault: (callIndex) => (callIndex === 1 ? 'reject' : undefined) },
    });
    const result = failureOf(await derivePackageCover(harness.env, ORIGINAL_KEY));
    expect(result).toMatchObject({
      derived: false,
      width: null,
      height: null,
      renditions: [],
      reason: 'metadata',
    });
    expect('orphaned' in result).toBe(false);
    expectNoStorageDetails(result);
    expect(harness.images.inputCalls).toEqual([]);
    expect(harness.images.outputCalls).toEqual([]);
    expect(harness.bucket.putCalls).toEqual([]);
    expect(harness.bucket.deleteCalls).toEqual([]);
    expect(harness.bucket.liveKeys()).toEqual([ORIGINAL_KEY]);
    expectOriginalPreserved(harness);
  });

  it('rejects absent source dimensions without inventing them', async () => {
    const harness = createHarness({
      fixture: WIDE,
      images: {
        infoFault: (callIndex) =>
          callIndex === 1 ? { result: { format: ORIGINAL_CONTENT_TYPE } } : undefined,
      },
    });
    const result = failureOf(await derivePackageCover(harness.env, ORIGINAL_KEY));
    expect(result).toMatchObject({
      derived: false,
      width: null,
      height: null,
      renditions: [],
      reason: 'metadata',
    });
    expectNoStorageDetails(result);
    expect(harness.bucket.putCalls).toEqual([]);
    expect(harness.bucket.deleteCalls).toEqual([]);
    expect(harness.bucket.liveKeys()).toEqual([ORIGINAL_KEY]);
    expectOriginalPreserved(harness);
  });

  it('rejects a wrong MIME on the last width and cleans up every prior attempt object', async () => {
    const harness = createHarness({
      fixture: WIDE,
      images: { wrongMimeByWidth: { [LAST_PROCESSED_WIDTH]: ORIGINAL_CONTENT_TYPE } },
    });
    const result = failureOf(await derivePackageCover(harness.env, ORIGINAL_KEY));
    expect(result).toMatchObject({
      derived: false,
      width: 6000,
      height: 4000,
      renditions: [],
      reason: 'format',
    });
    expect('orphaned' in result).toBe(false);
    expectNoStorageDetails(result);
    expect(harness.images.outputCalls.map((call) => call.width)).toEqual([
      3200,
      800,
      1600,
      LAST_PROCESSED_WIDTH,
    ]);
    expect(harness.bucket.putCalls).toHaveLength(3);
    expect(harness.bucket.deleteKeys).toHaveLength(3);
    expect(harness.bucket.liveKeys()).toEqual([ORIGINAL_KEY]);
    expectOriginalPreserved(harness);
    // Call budget observed by this suite (not a platform metering claim).
    expect(harness.bucket.getCalls).toHaveLength(8);
    expect(harness.bucket.putCalls).toHaveLength(3);
    expect(harness.bucket.deleteKeys).toHaveLength(3);
    expect(harness.images.infoCalls).toHaveLength(4);
    expect(harness.images.inputCalls).toHaveLength(4);
    expect(harness.images.outputCalls).toHaveLength(4);
  });

  it('rejects a non-2xx transform response on the last width', async () => {
    const harness = createHarness({
      fixture: WIDE,
      images: { statusByWidth: { [LAST_PROCESSED_WIDTH]: 500 } },
    });
    const result = failureOf(await derivePackageCover(harness.env, ORIGINAL_KEY));
    expect(result).toMatchObject({
      derived: false,
      width: 6000,
      height: 4000,
      renditions: [],
      reason: 'transform',
    });
    expectNoStorageDetails(result);
    expect(harness.bucket.putCalls).toHaveLength(3);
    expect(harness.bucket.liveKeys()).toEqual([ORIGINAL_KEY]);
    expectOriginalPreserved(harness);
  });

  it('rejects a missing response body on the last width', async () => {
    const harness = createHarness({
      fixture: WIDE,
      images: { missingBodyByWidth: { [LAST_PROCESSED_WIDTH]: true } },
    });
    const result = failureOf(await derivePackageCover(harness.env, ORIGINAL_KEY));
    expect(result).toMatchObject({
      derived: false,
      width: 6000,
      height: 4000,
      renditions: [],
      reason: 'transform',
    });
    expectNoStorageDetails(result);
    expect(harness.bucket.putCalls).toHaveLength(3);
    expect(harness.bucket.deleteKeys).toHaveLength(3);
    expect(harness.bucket.liveKeys()).toEqual([ORIGINAL_KEY]);
    expectOriginalPreserved(harness);
  });

  it('rejects wrong stored output dimensions and removes the verified-and-rejected object', async () => {
    const harness = createHarness({
      fixture: WIDE,
      images: {
        outputDimsByWidth: {
          [LAST_PROCESSED_WIDTH]: { width: LAST_PROCESSED_WIDTH, height: 1800 },
        },
      },
    });
    const result = failureOf(await derivePackageCover(harness.env, ORIGINAL_KEY));
    expect(result).toMatchObject({
      derived: false,
      width: 6000,
      height: 4000,
      renditions: [],
      reason: 'geometry',
    });
    expectNoStorageDetails(result);
    expect(harness.bucket.putCalls).toHaveLength(4);
    expect(harness.bucket.deleteKeys).toHaveLength(4);
    expect(harness.bucket.getCalls).toHaveLength(9);
    expect(harness.bucket.liveKeys()).toEqual([ORIGINAL_KEY]);
    expectOriginalPreserved(harness);
  });

  it('rejects a stored object whose format is not WebP', async () => {
    const harness = createHarness({
      fixture: WIDE,
      images: { storedFormatByWidth: { [LAST_PROCESSED_WIDTH]: ORIGINAL_CONTENT_TYPE } },
    });
    const result = failureOf(await derivePackageCover(harness.env, ORIGINAL_KEY));
    expect(result).toMatchObject({
      derived: false,
      width: 6000,
      height: 4000,
      renditions: [],
      reason: 'format',
    });
    expectNoStorageDetails(result);
    expect(harness.bucket.putCalls).toHaveLength(4);
    expect(harness.bucket.deleteKeys).toHaveLength(4);
    expect(harness.bucket.liveKeys()).toEqual([ORIGINAL_KEY]);
    expectOriginalPreserved(harness);
  });

  it('rejects a failed final put and cleans the earlier outputs', async () => {
    const harness = createHarness({
      fixture: WIDE,
      bucket: { failPutOnCall: (callIndex) => callIndex === 4 },
    });
    const result = failureOf(await derivePackageCover(harness.env, ORIGINAL_KEY));
    expect(result).toMatchObject({
      derived: false,
      width: 6000,
      height: 4000,
      renditions: [],
      reason: 'storage',
    });
    expectNoStorageDetails(result);
    expect(harness.bucket.putCalls).toHaveLength(4);
    expect(harness.bucket.deleteKeys).toHaveLength(4);
    expect(harness.bucket.getCalls).toHaveLength(8);
    expect(harness.images.infoCalls).toHaveLength(4);
    expect(harness.images.inputCalls).toHaveLength(4);
    expect(harness.images.outputCalls).toHaveLength(4);
    expect(harness.bucket.liveKeys()).toEqual([ORIGINAL_KEY]);
    expectOriginalPreserved(harness);
  });

  it('fails safely when display geometry cannot be established', async () => {
    const harness = createHarness({
      fixture: WIDE,
      images: { outputDimsByWidth: { 3200: { width: 3200, height: 3000 } } },
    });
    const result = failureOf(await derivePackageCover(harness.env, ORIGINAL_KEY));
    expect(result).toMatchObject({
      derived: false,
      width: null,
      height: null,
      renditions: [],
      reason: 'geometry',
    });
    expect('orphaned' in result).toBe(false);
    expectNoStorageDetails(result);
    expect(harness.images.outputCalls).toHaveLength(1);
    expect(harness.bucket.putCalls).toHaveLength(1);
    expect(harness.bucket.deleteKeys).toHaveLength(1);
    expect(harness.bucket.liveKeys()).toEqual([ORIGINAL_KEY]);
    expectOriginalPreserved(harness);
  });

  it('preserves the fallback and reports an orphan without exposing a key when cleanup fails', async () => {
    const harness = createHarness({
      fixture: WIDE,
      images: { wrongMimeByWidth: { [LAST_PROCESSED_WIDTH]: ORIGINAL_CONTENT_TYPE } },
      bucket: { failDeleteOnCall: (callIndex) => callIndex === 1 },
    });
    const result = failureOf(await derivePackageCover(harness.env, ORIGINAL_KEY));
    expect(result).toMatchObject({
      derived: false,
      width: 6000,
      height: 4000,
      renditions: [],
      reason: 'format',
      orphaned: true,
    });
    expectNoStorageDetails(result);
    expect(JSON.stringify(result)).not.toContain('package-cover');
    expect('key' in result).toBe(false);

    // The first attempt object survives as the reported orphan; the rest of
    // this attempt's keys are still cleaned; the Original stays untouched.
    const liveKeys = harness.bucket.liveKeys();
    expect(liveKeys).toHaveLength(2);
    expect(liveKeys).toContain(ORIGINAL_KEY);
    const orphanKey = liveKeys.find((key) => key !== ORIGINAL_KEY) ?? '';
    expect(orphanKey).toMatch(RENDITION_KEY_PATTERN);
    expect(JSON.stringify(result)).not.toContain(orphanKey);
    expect(harness.bucket.deleteKeys).toHaveLength(3);
    expect(new Set(harness.bucket.deleteKeys).size).toBe(3);
    expect(harness.bucket.deleteKeys).toContain(orphanKey);
    expectOriginalPreserved(harness);
  });
});
