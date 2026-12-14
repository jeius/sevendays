// Recording R2Bucket stub for the write tests that ride the commit contract
// (#137): the Map-backed shape of services/media.test.ts's stubBucket as a
// shared helper. head/get feed commitUpload's verify, put records the
// promote (key + options), delete records deletions, assertions run
// against the recorded calls, so promote/delete semantics are pinned
// without a mock's looseness.
export function stubCommitBucket(
  initial: Record<string, { size: number; contentType: string }> = {},
  options: {
    /** Return true for a key whose delete must reject (retirement-failure pin, #382). */
    failDelete?: (key: string) => boolean;
    /** Awaited inside every delete, before the failure check (commit-visibility hook, #382). */
    onDelete?: (key: string) => void | Promise<void>;
    /** Per-key artificial delete latency in ms (slow-retirement pin, #382 review). */
    delayDelete?: (key: string) => number;
    /** Awaited inside put, before recording (mid-Save race hook, #382 wave 2). */
    onPut?: (key: string) => void | Promise<void>;
    /** Keys whose get returns null despite head succeeding (vanish race, #382 wave 2). */
    vanishOnGet?: (key: string) => boolean;
    /** Awaited inside delete, before marking deleted (held-delete pin, #382 wave 2). */
    holdDelete?: (key: string) => void | Promise<void>;
  } = {}
) {
  const objects = new Map(
    Object.entries(initial).map(([key, meta]) => [key, { ...meta, deleted: false }])
  );
  const putCalls: { key: string; value: unknown; options: unknown }[] = [];
  const deleteCalls: string[] = [];
  // Read recording (targeted correction Important 4): service HEAD/GET
  // calls are distinguishable from the test's own inspect-only reads, so
  // a pin can assert no recheck/retry happened.
  const headCalls: string[] = [];
  const getCalls: string[] = [];
  const bucket = {
    async head(key: string) {
      headCalls.push(key);
      const obj = objects.get(key);
      if (!obj || obj.deleted) return null;
      return { key, size: obj.size, httpMetadata: { contentType: obj.contentType } };
    },
    async get(key: string) {
      getCalls.push(key);
      if (options.vanishOnGet?.(key)) return null;
      const obj = objects.get(key);
      if (!obj || obj.deleted) return null;
      return {
        key,
        size: obj.size,
        httpMetadata: { contentType: obj.contentType },
        body: 'staging-bytes',
      };
    },
    async put(key: string, value: unknown, putOptions: unknown) {
      await options.onPut?.(key);
      putCalls.push({ key, value, options: putOptions });
      objects.set(key, { size: 1, contentType: 'image/jpeg' });
      return { key };
    },
    async delete(keys: string | string[]) {
      for (const key of [keys].flat()) {
        deleteCalls.push(key);
        await options.onDelete?.(key);
        const delayMs = options.delayDelete?.(key) ?? 0;
        if (delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
        await options.holdDelete?.(key);
        if (options.failDelete?.(key)) {
          // The key rides the message on purpose: the sanitized-log pin
          // asserts it never reaches a log line.
          throw new Error(`forced delete failure for ${key}`);
        }
        const existing = objects.get(key);
        if (existing) objects.set(key, { ...existing, deleted: true });
      }
    },
  };
  return { bucket: bucket as unknown as R2Bucket, putCalls, deleteCalls, headCalls, getCalls };
}
