// The cover upload loop (M5 #139, ADR-0019): presign (server-side, through
// the admin server fn) → browser-direct XHR PUT to the presigned URL (the
// one by-design browser call; the bucket CORS lists the admin origins) →
// the staging key rides the NEXT atomic package save, whose commit is the
// real verify/promote gate (#136/#137). Framework-free on purpose: #143's
// lib-seam suite drives this loop with a fake presign + a stubbed XHR.

import type { MediaPresignRequest, MediaPresignResponse, MediaPurpose } from '@sevendays/types';
import { MEDIA_UPLOAD_CAP_BYTES } from '@sevendays/types';

/**
 * The upload status machine the caller renders. `#143 seam: the cover
 * status machine`. `failed` carries the message; `bound` carries the
 * staging key to put on `coverImageKey` and the local object-URL preview.
 */
export type CoverUploadStatus =
  | { phase: 'idle' }
  | { phase: 'presigning' }
  | { phase: 'uploading'; sent: number; total: number }
  | { phase: 'bound'; stagingKey: string; previewUrl: string }
  | { phase: 'failed'; message: string };

/**
 * `#143 seam: the presign → upload → bind loop`. The full path, in order:
 *
 * 1. Client pre-checks BEFORE any network call, type must be allowed for
 *    the purpose (site-logo: JPG or PNG, #246; else image/jpeg), size
 *    ≤ 10 MiB. The commit re-verifies server-side (#136's contract); the
 *    client check is courtesy, never trusted.
 * 2. `presigning` → the injected `presign` fn (the component wires the
 *    admin server fn in) with `{ purpose, contentType: <the purpose's allowed type> }`
 *    (the caller's purpose, 'package-cover' by default, 'branch-cover'
 *    from the branch editor since M7 #214).
 * 3. `uploading`, XHR PUT (fetch has no upload progress, the spec's XHR
 *    ruling) with `Content-Type: the file's type`; progress events map to
 *    `{ sent, total }`; a non-2xx response fails with the status code.
 * 4. `bound` with `stagingKey` (the presigned `key`, it rides the NEXT
 *    atomic package save, whose commit is the real verify/promote gate)
 *    and a local `previewUrl`.
 *
 * Settlement: every failure emits `failed` through `onStatus` first, the
 * machine never stalls. The promise RESOLVES on pre-check/presign/non-2xx
 * failures (the HTTP-level story is fully told by the machine) and
 * REJECTS only on XHR `error`/`abort` (network anomaly / cancellation).
 *
 * The `previewUrl` object URL is revoked by the CALLER, the editor
 * revokes on replace/unmount.
 *
 * `#382 review:` an optional `AbortSignal` cancels the presign wait and
 * the XHR PUT (the editor abandons an in-flight upload with it); an
 * abort surfaces through the same `failed` status + rejection the XHR
 * abort path already used, and late progress/load callbacks are ignored.
 */
export async function uploadCover(
  file: File,
  presign: (req: MediaPresignRequest) => Promise<MediaPresignResponse>,
  onStatus: (status: CoverUploadStatus) => void,
  purpose: MediaPurpose = 'package-cover',
  signal?: AbortSignal
): Promise<void> {
  if (signal?.aborted) {
    onStatus({ phase: 'failed', message: 'Upload canceled.' });
    return;
  }
  // (1) Courtesy pre-checks, before any network call. The commit is the
  // real gate, these are never trusted server-side (#136). #246: allowed
  // types are per-purpose, the site-logo purpose also accepts PNG (owner
  // ruling 2026-11-13); every other purpose stays JPG-only (#170).
  const allowedTypes = purpose === 'site-logo' ? ['image/jpeg', 'image/png'] : ['image/jpeg'];
  if (!allowedTypes.includes(file.type)) {
    onStatus({
      phase: 'failed',
      message:
        purpose === 'site-logo'
          ? 'Only JPG or PNG files are supported.'
          : 'Only JPG files are supported.',
    });
    return;
  }
  if (file.size > MEDIA_UPLOAD_CAP_BYTES) {
    onStatus({ phase: 'failed', message: 'That file is over the 10 MiB cap.' });
    return;
  }

  // (2) Presign through the injected seam, the server assigns the key;
  // the client never supplies key text (ADR-0019).
  onStatus({ phase: 'presigning' });
  let stagingKey: string;
  let uploadUrl: string;
  try {
    const presignRequest: MediaPresignRequest =
      purpose === 'site-logo'
        ? { purpose, contentType: file.type as 'image/jpeg' | 'image/png' }
        : { purpose, contentType: 'image/jpeg' };
    const presigned = await presign(presignRequest);
    if (signal?.aborted) {
      onStatus({ phase: 'failed', message: 'Upload canceled.' });
      return;
    }
    stagingKey = presigned.key;
    uploadUrl = presigned.uploadUrl;
  } catch (error) {
    onStatus({
      phase: 'failed',
      message: error instanceof Error ? error.message : 'Could not start the upload.',
    });
    return;
  }

  // (3) Browser-direct XHR PUT, the one by-design browser call; fetch has
  // no upload progress, so the XHR ruling stands.
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let aborted = false;
    const onAbortSignal = () => {
      aborted = true;
      xhr.abort();
    };
    signal?.addEventListener('abort', onAbortSignal, { once: true });
    const detach = () => signal?.removeEventListener('abort', onAbortSignal);
    xhr.open('PUT', uploadUrl);
    xhr.setRequestHeader('Content-Type', file.type);
    xhr.upload.onprogress = (event) => {
      if (aborted) return;
      onStatus({ phase: 'uploading', sent: event.loaded, total: event.total });
    };
    xhr.onload = () => {
      detach();
      if (aborted) return;
      if (xhr.status >= 200 && xhr.status < 300) {
        // (4) Bound, the staging key rides the NEXT atomic save; the
        // object URL is the caller's to revoke (replace/unmount).
        onStatus({
          phase: 'bound',
          stagingKey,
          previewUrl: URL.createObjectURL(file),
        });
        resolve();
      } else {
        onStatus({ phase: 'failed', message: 'Upload failed: ' + xhr.status });
        resolve();
      }
    };
    xhr.onerror = () => {
      detach();
      if (aborted) return;
      onStatus({ phase: 'failed', message: 'Upload failed: network error.' });
      reject(new Error('Upload failed: network error.'));
    };
    xhr.onabort = () => {
      detach();
      onStatus({ phase: 'failed', message: 'Upload canceled.' });
      reject(new Error('Upload canceled.'));
    };
    xhr.send(file);
  });
}
