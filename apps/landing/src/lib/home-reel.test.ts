import type { HomeReel, HomeReelFraming } from '@sevendays/types';
import { describe, expect, it } from 'vitest';
import { loadHomeReel, resolveHomeReel } from './home-reel';
import { GALLERY_ALT_FALLBACK } from './viewer';

const hero = {
  id: 'built-in-hero',
  src: '/photos/cover_photo.jpg',
  alt: 'Photographer holding a Canon DSLR by the studio window (the studio’s own photo)',
};

let n = 0;
function frame(overrides: Partial<HomeReel['frames'][number]> = {}): HomeReel['frames'][number] {
  n += 1;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    photoUrl: `https://pub-test.r2.dev/gallery/${String(n).padStart(12, '0')}.jpg`,
    title: `Photo ${n}`,
    ...overrides,
  };
}

describe('resolveHomeReel (#381 slice 2: ordered reel)', () => {
  it('null reel (failed read) resolves statically to the built-in hero', () => {
    expect(resolveHomeReel(null, hero)).toEqual({ mode: 'static', lead: hero });
  });

  it('no eligible frames resolves statically to the built-in hero for both flags', () => {
    expect(resolveHomeReel({ rotationEnabled: false, frames: [] }, hero)).toEqual({
      mode: 'static',
      lead: hero,
    });
    expect(resolveHomeReel({ rotationEnabled: true, frames: [] }, hero)).toEqual({
      mode: 'static',
      lead: hero,
    });
  });

  it('On with one eligible frame resolves statically to that frame', () => {
    const f = frame({ title: 'The only frame' });
    const reel: HomeReel = { rotationEnabled: true, frames: [f] };
    expect(resolveHomeReel(reel, hero)).toEqual({
      mode: 'static',
      lead: { id: f.id, src: f.photoUrl, alt: 'The only frame' },
    });
  });

  it('single uploaded reel-only frame resolves statically to itself for both flags (#382)', () => {
    const photo = {
      id: '00000000-0000-4000-8000-000000000382',
      photoUrl: 'https://pub-test.r2.dev/home-reel/000000000382.jpg',
      title: 'Studio portrait',
    };
    const expected = {
      mode: 'static',
      lead: { id: photo.id, src: photo.photoUrl, alt: 'Studio portrait' },
    } as const;
    expect(resolveHomeReel({ rotationEnabled: false, frames: [photo] }, hero)).toEqual(expected);
    expect(resolveHomeReel({ rotationEnabled: true, frames: [photo] }, hero)).toEqual(expected);
  });

  it('Off with multiple eligible frames resolves statically to the first frame', () => {
    const first = frame({ title: 'First chosen' });
    const second = frame({ title: 'Second chosen' });
    const reel: HomeReel = { rotationEnabled: false, frames: [first, second] };
    expect(resolveHomeReel(reel, hero)).toEqual({
      mode: 'static',
      lead: { id: first.id, src: first.photoUrl, alt: 'First chosen' },
    });
  });

  it('On with two or more resolves rotating in response order, title verbatim then fallback alt', () => {
    const first = frame({ title: 'First chosen' });
    const second = frame({ title: null });
    const third = frame({ title: 'Third chosen' });
    const reel: HomeReel = { rotationEnabled: true, frames: [first, second, third] };
    expect(resolveHomeReel(reel, hero)).toEqual({
      mode: 'rotating',
      frames: [
        { id: first.id, src: first.photoUrl, alt: 'First chosen' },
        { id: second.id, src: second.photoUrl, alt: 'Studio gallery photograph' },
        { id: third.id, src: third.photoUrl, alt: 'Third chosen' },
      ],
    });
    expect(GALLERY_ALT_FALLBACK).toBe('Studio gallery photograph');
  });

  it('nonconsecutive eligibility (API served [A, C]) neither pads nor sorts, and source frames are untouched', () => {
    const a = frame({ title: 'A' });
    const c = frame({ title: 'C' });
    const frames = [a, c];
    const reel: HomeReel = { rotationEnabled: true, frames };
    const snapshot = frames.map((f) => ({ ...f }));
    expect(resolveHomeReel(reel, hero)).toEqual({
      mode: 'rotating',
      frames: [
        { id: a.id, src: a.photoUrl, alt: 'A' },
        { id: c.id, src: c.photoUrl, alt: 'C' },
      ],
    });
    expect(frames).toEqual(snapshot);
    expect(reel.frames).toBe(frames);
  });

  it('preserves framing in static and rotating resolution', async () => {
    const a: HomeReelFraming = { x: 0.9, y: 0.2, zoom: 1.25 };
    const b: HomeReelFraming = { x: 0, y: 1, zoom: 3 };
    const photoA = {
      id: '00000000-0000-4000-8000-000000000383',
      photoUrl: 'https://pub-test.r2.dev/gallery/framed-a.jpg',
      title: 'Studio',
      framing: a,
    };
    const photoB = {
      id: '00000000-0000-4000-8000-000000000384',
      photoUrl: 'https://pub-test.r2.dev/gallery/framed-b.jpg',
      title: 'Studio two',
      framing: b,
    };
    const expectedA = { id: photoA.id, src: photoA.photoUrl, alt: 'Studio', framing: a };

    // Off or On with one eligible photo leads statically with that photo's framing.
    for (const rotationEnabled of [false, true]) {
      expect(resolveHomeReel({ rotationEnabled, frames: [photoA] }, hero)).toEqual({
        mode: 'static',
        lead: expectedA,
      });
    }

    // On with two photos rotates in order, each carrying its own framing.
    const rotating = resolveHomeReel({ rotationEnabled: true, frames: [photoA, photoB] }, hero);
    expect(rotating.mode).toBe('rotating');
    if (rotating.mode === 'rotating') {
      expect(rotating.frames.map((p) => p.framing)).toEqual([a, b]);
    }

    // Missing framing adds no field (not `framing: undefined`).
    const unframed = {
      id: '00000000-0000-4000-8000-000000000385',
      photoUrl: 'https://pub-test.r2.dev/gallery/unframed.jpg',
      title: 'Studio',
    };
    const plain = resolveHomeReel({ rotationEnabled: false, frames: [unframed] }, hero);
    expect(plain).toEqual({
      mode: 'static',
      lead: { id: unframed.id, src: unframed.photoUrl, alt: 'Studio' },
    });
    expect(plain.mode === 'static' && plain.lead).not.toHaveProperty('framing');

    // Null, empty and failed reads use the untouched built-in.
    expect(resolveHomeReel(null, hero)).toEqual({ mode: 'static', lead: hero });
    expect(resolveHomeReel({ rotationEnabled: false, frames: [] }, hero)).toEqual({
      mode: 'static',
      lead: hero,
    });
    expect(resolveHomeReel({ rotationEnabled: true, frames: [] }, hero)).toEqual({
      mode: 'static',
      lead: hero,
    });
    const rejectedRead = () => Promise.reject(new Error('transport failure'));
    const failed = resolveHomeReel(await loadHomeReel(rejectedRead), hero);
    expect(failed).toEqual({ mode: 'static', lead: hero });
    expect(failed.mode === 'static' && failed.lead).not.toHaveProperty('framing');

    // The source frames are never mutated.
    const frames = [photoA, photoB];
    const snapshot = frames.map((f) => ({ ...f, framing: { ...f.framing } }));
    const reel: HomeReel = { rotationEnabled: true, frames };
    resolveHomeReel(reel, hero);
    expect(frames).toEqual(snapshot);
    expect(reel.frames).toBe(frames);
  });
});

describe('loadHomeReel (#381: tolerant read)', () => {
  it('resolves the reel on a successful read', async () => {
    const reel: HomeReel = { rotationEnabled: true, frames: [frame()] };
    await expect(loadHomeReel(() => Promise.resolve(reel))).resolves.toEqual(reel);
  });

  it('resolves null on a rejected transport read, and the reel falls back to the hero', async () => {
    const rejectedRead = () => Promise.reject(new Error('transport failure'));
    await expect(loadHomeReel(rejectedRead)).resolves.toBeNull();
    expect(resolveHomeReel(await loadHomeReel(rejectedRead), hero)).toEqual({
      mode: 'static',
      lead: hero,
    });
  });

  it('resolves null on a synthetic parse-style rejection (catch-all contract)', async () => {
    const parseRejection = () => Promise.reject(new Error('ZodError: invalid url'));
    await expect(loadHomeReel(parseRejection)).resolves.toBeNull();
    expect(resolveHomeReel(await loadHomeReel(parseRejection), hero)).toEqual({
      mode: 'static',
      lead: hero,
    });
  });
});
