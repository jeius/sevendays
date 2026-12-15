import { MEDIA_UPLOAD_CAP_BYTES } from '@sevendays/types';
import { describe, expect, it } from 'vitest';
import { type ReelUploadPhase, reelFileError, reelUploadControls } from './reel-upload';

const jpg = { type: 'image/jpeg', size: 10_485_760 };
const smallJpg = { type: 'image/jpeg', size: 1024 };

describe('reelFileError: one JPG up to the inclusive limit', () => {
  it('accepts one JPG at the inclusive 10 MiB / 10,485,760-byte cap', () => {
    expect(MEDIA_UPLOAD_CAP_BYTES).toBe(10_485_760);
    expect(reelFileError([jpg])).toBeNull();
    expect(reelFileError([smallJpg])).toBeNull();
  });

  it('rejects multiple files, a wrong type and an oversized file', () => {
    expect(reelFileError([jpg, jpg])).not.toBeNull();
    expect(reelFileError([{ type: 'image/png', size: 1024 }])).not.toBeNull();
    expect(reelFileError([{ type: 'image/jpeg', size: 10_485_761 }])).not.toBeNull();
    expect(reelFileError([{ type: 'image/webp', size: 1 }])).not.toBeNull();
  });

  it('treats an empty chooser cancellation as a no-op', () => {
    expect(reelFileError([])).toBeNull();
  });

  it('rejects an empty zero-byte file', () => {
    expect(reelFileError([{ type: 'image/jpeg', size: 0 }])).toBe(
      'This file is empty. Choose a JPG photo.'
    );
  });

  it('rejects the whole multi-file selection rather than choosing the first', () => {
    const firstIsValid = [jpg, { type: 'image/png', size: 1 }];
    expect(reelFileError(firstIsValid)).not.toBeNull();
    const secondIsValid = [{ type: 'image/png', size: 1 }, jpg];
    expect(reelFileError(secondIsValid)).not.toBeNull();
  });
});

describe('reelUploadControls: preview is not a reservation', () => {
  it('keeps four frames at 4/5, blocks Save and disables Add without alt', () => {
    expect(reelUploadControls(4, 'preview', '  ', false)).toEqual({
      slotsUsed: 4,
      canAdd: false,
      blocksSave: true,
    });
  });

  it('enables Add at four with a nonblank alt and disables it at five', () => {
    expect(reelUploadControls(4, 'preview', 'Evening portrait', false)).toEqual({
      slotsUsed: 4,
      canAdd: true,
      blocksSave: true,
    });
    expect(reelUploadControls(5, 'preview', 'Evening portrait', false)).toEqual({
      slotsUsed: 5,
      canAdd: false,
      blocksSave: true,
    });
  });

  it('requires a nonblank trimmed alt and no Save in flight', () => {
    expect(reelUploadControls(4, 'preview', '\n\t', false).canAdd).toBe(false);
    expect(reelUploadControls(4, 'preview', '  Portrait  ', false).canAdd).toBe(true);
    expect(reelUploadControls(4, 'preview', 'Portrait', true).canAdd).toBe(false);
    expect(reelUploadControls(4, 'failed', 'Portrait', true).canAdd).toBe(false);
  });

  it('requires a successfully decoded preview before Add', () => {
    expect(reelUploadControls(4, 'preview', 'Portrait', false, false)).toEqual({
      slotsUsed: 4,
      canAdd: false,
      blocksSave: true,
    });
    expect(reelUploadControls(4, 'failed', 'Portrait', false, false).canAdd).toBe(false);
    expect(reelUploadControls(4, 'preview', 'Portrait', false, true).canAdd).toBe(true);
  });
});

describe('reelUploadControls: transfer reserves exactly one', () => {
  it('four frames → transferring 5/5, failed 4/5 with Save blocked, retry 5/5', () => {
    expect(reelUploadControls(4, 'transferring', 'Portrait', false)).toEqual({
      slotsUsed: 5,
      canAdd: false,
      blocksSave: true,
    });
    expect(reelUploadControls(4, 'failed', 'Portrait', false)).toEqual({
      slotsUsed: 4,
      canAdd: true,
      blocksSave: true,
    });
    expect(reelUploadControls(4, 'transferring', 'Portrait', false)).toEqual({
      slotsUsed: 5,
      canAdd: false,
      blocksSave: true,
    });
  });

  it('bound five frames plus idle is 5/5 and does not block Save', () => {
    expect(reelUploadControls(5, 'idle', '', false)).toEqual({
      slotsUsed: 5,
      canAdd: false,
      blocksSave: false,
    });
    expect(reelUploadControls(5, 'idle', '', false).blocksSave).toBe(false);
  });

  it('a failed preview keeps the trimmed alt and retry eligibility while blocked', () => {
    expect(reelUploadControls(4, 'failed', '  Portrait  ', false)).toEqual({
      slotsUsed: 4,
      canAdd: true,
      blocksSave: true,
    });
    expect(reelUploadControls(5, 'failed', 'Portrait', false)).toEqual({
      slotsUsed: 5,
      canAdd: false,
      blocksSave: true,
    });
  });

  it('idle never enables Add and never reserves or blocks on its own', () => {
    for (const phase of ['idle'] as const) {
      const controls = reelUploadControls(4, phase, 'Portrait', false);
      expect(controls).toEqual({ slotsUsed: 4, canAdd: false, blocksSave: false });
    }
    expect(reelUploadControls(0, 'idle', '', false).slotsUsed).toBe(0);
  });

  it('non-idle phases always block Save', () => {
    const phases: ReelUploadPhase[] = ['preview', 'transferring', 'failed'];
    for (const phase of phases) {
      expect(reelUploadControls(0, phase, '', false).blocksSave).toBe(true);
    }
  });
});
