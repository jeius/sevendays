// #394 Task 4: the Home Reel upload preview law. Choosing a file is local
// and free: it validates one JPG against the shared 10 MiB cap and shows a
// preview without presigning or reserving a reel slot. Only Add starts the
// transfer, which reserves exactly one slot until the bound frame replaces
// it (or a failure releases it). The server-side media validation stays the
// final authority; this is the courtesy check before any preview/presign.
import { MEDIA_UPLOAD_CAP_BYTES } from '@sevendays/types';
import { HOME_REEL_MAX_FRAMES } from './home-reel-state';

export type ReelUploadPhase = 'idle' | 'preview' | 'transferring' | 'failed';

/**
 * Validate one chooser/drop selection before preview or presign.
 * Returns null for one `image/jpeg` at or under the inclusive cap, and for
 * an empty chooser cancellation (the caller treats empty as a no-op).
 * Multiple files reject the whole selection, never silently taking one.
 */
export function reelFileError(files: readonly Pick<File, 'type' | 'size'>[]): string | null {
  if (files.length === 0) {
    return null;
  }
  if (files.length !== 1) {
    return 'Choose just one JPG at a time.';
  }
  const file = files[0] as Pick<File, 'type' | 'size'>;
  if (file.type !== 'image/jpeg') {
    return 'Choose a JPG file.';
  }
  if (file.size === 0) {
    return 'This file is empty. Choose a JPG photo.';
  }
  if (file.size > MEDIA_UPLOAD_CAP_BYTES) {
    return 'This file is too large. Choose a JPG up to 10 MiB.';
  }
  return null;
}

export const JPEG_SIGNATURE_PREFIX = [0xff, 0xd8, 0xff] as const;
export const REEL_JPEG_SIGNATURE_ERROR = 'This file isn’t a valid JPG. Choose a JPG photo.';

/** The picker-only first-bytes check: a JPEG starts SOI (FF D8) followed by
 * a marker byte (FF). The browser preview must still decode before Add; the
 * server's media validation remains authoritative. */
export function isJpegSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= JPEG_SIGNATURE_PREFIX.length &&
    JPEG_SIGNATURE_PREFIX.every((byte, index) => bytes[index] === byte)
  );
}

export type ReelFileSelection = Pick<File, 'type' | 'size'> & {
  slice(start?: number, end?: number): { arrayBuffer(): Promise<ArrayBuffer> };
};

export async function reelFileSignatureError(
  file: Pick<ReelFileSelection, 'slice'>
): Promise<string | null> {
  try {
    const head = new Uint8Array(await file.slice(0, JPEG_SIGNATURE_PREFIX.length).arrayBuffer());
    return isJpegSignature(head) ? null : REEL_JPEG_SIGNATURE_ERROR;
  } catch {
    return REEL_JPEG_SIGNATURE_ERROR;
  }
}

/** Validate one chooser/drop selection completely before preview/Add: the
 * sync MIME/empty/cap checks run first (without reading bytes), then the
 * JPEG signature rejects decodable non-JPEG bytes mislabeled image/jpeg. */
export async function reelFileSelectionError(
  files: readonly ReelFileSelection[]
): Promise<string | null> {
  const basic = reelFileError(files);
  if (basic !== null || files.length === 0) {
    return basic;
  }
  return reelFileSignatureError(files[0] as ReelFileSelection);
}

export type ReelUploadControls = {
  slotsUsed: number;
  canAdd: boolean;
  blocksSave: boolean;
};

/**
 * The card's capacity and readiness law for the upload phase. Every draft
 * frame counts, plus one ONLY while transferring: a preview or a retryable
 * failure reserves nothing. A non-idle phase always blocks Save (and makes
 * Discard available); Add requires preview/failed, a nonblank alt, available
 * capacity and no Save in flight.
 */
export function reelUploadControls(
  frameCount: number,
  phase: ReelUploadPhase,
  alt: string,
  saving: boolean,
  previewDecoded = true
): ReelUploadControls {
  const slotsUsed = frameCount + (phase === 'transferring' ? 1 : 0);
  const blocksSave = phase !== 'idle';
  const canAdd =
    (phase === 'preview' || phase === 'failed') &&
    previewDecoded &&
    alt.trim() !== '' &&
    slotsUsed < HOME_REEL_MAX_FRAMES &&
    !saving;
  return { slotsUsed, canAdd, blocksSave };
}
