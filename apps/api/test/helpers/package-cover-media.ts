import { vi } from 'vitest';

// Stub media for the #411 Task 3 package-cover Save tests: an in-memory R2
// bucket plus an Images binding stub that derives verified WebP markers from
// marker JPEGs. Task 2's unit suite pins the real transform semantics; these
// tests pin Save publication, ownership transitions, retirement and rollback
// over real Postgres without a live bucket or binding.

const STUB_IMAGE_PREFIX = 'STUB-IMAGE:';

export type StubImageMeta = { format: string; width: number; height: number };

export function stubImageBytes(meta: StubImageMeta): Uint8Array {
  return new TextEncoder().encode(`${STUB_IMAGE_PREFIX}${JSON.stringify(meta)}`);
}

export function parseStubImage(bytes: Uint8Array): StubImageMeta | null {
  const text = new TextDecoder().decode(bytes);
  if (!text.startsWith(STUB_IMAGE_PREFIX)) return null;
  const parsed = JSON.parse(text.slice(STUB_IMAGE_PREFIX.length)) as Partial<StubImageMeta>;
  if (
    typeof parsed.format !== 'string' ||
    typeof parsed.width !== 'number' ||
    typeof parsed.height !== 'number'
  ) {
    return null;
  }
  return { format: parsed.format, width: parsed.width, height: parsed.height };
}

export function toStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

export async function readStream(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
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

export type BucketObjectSeed = {
  contentType: string;
  bytes?: Uint8Array;
  size?: number;
};

export type StoredCoverObject = {
  bytes: Uint8Array;
  contentType: string;
  cacheControl: string | undefined;
  size: number;
  deleted: boolean;
};

export type CoverBucketOptions = {
  failDelete?: (key: string) => boolean;
  onDelete?: (key: string) => void | Promise<void>;
  onPut?: (callIndex: number, key: string) => void | Promise<void>;
};

export function createCoverBucket(
  initial: Record<string, BucketObjectSeed> = {},
  options: CoverBucketOptions = {}
) {
  const objects = new Map<string, StoredCoverObject>();
  for (const [key, seed] of Object.entries(initial)) {
    const bytes = seed.bytes ?? stubImageBytes({ format: seed.contentType, width: 1, height: 1 });
    objects.set(key, {
      bytes,
      contentType: seed.contentType,
      cacheControl: undefined,
      size: seed.size ?? bytes.byteLength,
      deleted: false,
    });
  }
  const putCalls: { key: string; options: unknown; index: number }[] = [];
  const deleteCalls: string[] = [];
  const getCalls: string[] = [];
  const headCalls: string[] = [];

  const bucket = {
    async head(key: string) {
      headCalls.push(key);
      const stored = objects.get(key);
      if (!stored || stored.deleted) return null;
      return {
        key,
        size: stored.size,
        httpMetadata: { contentType: stored.contentType, cacheControl: stored.cacheControl },
      };
    },
    async get(key: string) {
      getCalls.push(key);
      const stored = objects.get(key);
      if (!stored || stored.deleted) return null;
      return {
        key,
        size: stored.size,
        httpMetadata: { contentType: stored.contentType, cacheControl: stored.cacheControl },
        body: toStream(stored.bytes),
      };
    },
    async put(key: string, value: unknown, putOptions?: unknown) {
      const index = putCalls.length + 1;
      putCalls.push({ key, options: putOptions, index });
      await options.onPut?.(index, key);
      let bytes: Uint8Array;
      if (value instanceof ReadableStream) {
        bytes = await readStream(value as ReadableStream<Uint8Array>);
      } else if (value instanceof Uint8Array) {
        bytes = value;
      } else if (value instanceof ArrayBuffer) {
        bytes = new Uint8Array(value);
      } else if (typeof value === 'string') {
        bytes = new TextEncoder().encode(value);
      } else {
        bytes = new Uint8Array();
      }
      const httpMetadata = (
        putOptions as { httpMetadata?: { contentType?: string; cacheControl?: string } } | undefined
      )?.httpMetadata;
      objects.set(key, {
        bytes,
        contentType: httpMetadata?.contentType ?? '',
        cacheControl: httpMetadata?.cacheControl,
        size: bytes.byteLength,
        deleted: false,
      });
      return { key };
    },
    async delete(keys: string | string[]) {
      for (const key of Array.isArray(keys) ? keys : [keys]) {
        deleteCalls.push(key);
        await options.onDelete?.(key);
        if (options.failDelete?.(key)) {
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
    putCalls,
    deleteCalls,
    getCalls,
    headCalls,
    object: (key: string) => objects.get(key),
    liveKeys: () =>
      [...objects.entries()]
        .filter(([, stored]) => !stored.deleted)
        .map(([key]) => key)
        .sort(),
    liveRenditionKeys: () =>
      [...objects.entries()]
        .filter(([, stored]) => !stored.deleted && stored.contentType === 'image/webp')
        .map(([key]) => key)
        .sort(),
  };
}

export type ImagesStubOptions = {
  /** Return a non-WebP MIME for this requested width (format failure). */
  wrongMimeByWidth?: Record<number, string>;
  /** Throw from .output() for this requested width (transform failure). */
  throwOutputByWidth?: Record<number, true>;
  /** Reject a specific .info() call (metadata failure). */
  infoFault?: (callIndex: number) => 'reject' | undefined;
  /** Awaited at the start of .output(), to interleave two Saves. */
  onInput?: (callIndex: number) => void | Promise<void>;
};

export function createImagesStub(options: ImagesStubOptions = {}) {
  let infoCallIndex = 0;
  let inputCallIndex = 0;

  const infoSpy = vi.fn(async (stream: ReadableStream<Uint8Array>) => {
    const callIndex = ++infoCallIndex;
    const bytes = await readStream(stream);
    const fault = options.infoFault?.(callIndex);
    if (fault === 'reject') {
      throw new Error('forced Images.info rejection');
    }
    const meta = parseStubImage(bytes);
    if (!meta) throw new Error('stub image bytes missing marker');
    return {
      format: meta.format,
      fileSize: bytes.byteLength,
      width: meta.width,
      height: meta.height,
    };
  });

  const inputSpy = vi.fn((stream: ReadableStream<Uint8Array>) => {
    const callIndex = ++inputCallIndex;
    let requestedWidth: number | undefined;
    let transformCount = 0;
    const transformer = {
      transform(transform: { width?: number } & Record<string, unknown>) {
        transformCount += 1;
        requestedWidth = transform.width;
        return transformer;
      },
      output(outputOptions: unknown) {
        return (async () => {
          await options.onInput?.(callIndex);
          if (transformCount !== 1 || requestedWidth === undefined) {
            throw new Error('expected exactly one width transform');
          }
          const width = requestedWidth;
          if (options.throwOutputByWidth?.[width]) {
            throw new Error('forced Images output rejection');
          }
          const bytes = await readStream(stream);
          const source = parseStubImage(bytes);
          if (!source) throw new Error('stub source image missing marker');
          const outWidth = Math.min(width, source.width);
          const outHeight = Math.max(1, Math.round((outWidth * source.height) / source.width));
          const format = (outputOptions as { format: string }).format;
          const outBytes = stubImageBytes({ format, width: outWidth, height: outHeight });
          const mime = options.wrongMimeByWidth?.[width] ?? format;
          return {
            contentType: () => mime,
            response: () =>
              new Response(outBytes, { status: 200, headers: { 'content-type': mime } }),
            image: () => toStream(outBytes),
          };
        })();
      },
    };
    return transformer;
  });

  return {
    binding: { info: infoSpy, input: inputSpy } as unknown as ImagesBinding,
    infoSpy,
    inputSpy,
  };
}
