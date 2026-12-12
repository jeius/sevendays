import type { HomeReel } from '@sevendays/types';
import { describe, expect, it } from 'vitest';
import { loadHomeReel, resolveHomeReelLead } from './home-reel';
import { GALLERY_ALT_FALLBACK } from './viewer';

const hero = {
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

describe('resolveHomeReelLead (#380 slice 1: static lead)', () => {
  it('the curated first frame leads, src = photoUrl, title → alt verbatim', () => {
    const f = frame({ title: 'The curated lead' });
    const curated: HomeReel = { rotationEnabled: false, frames: [f] };
    expect(resolveHomeReelLead(curated, hero)).toEqual({ src: f.photoUrl, alt: f.title });
  });

  it('a null title falls back to the shared gallery alt law', () => {
    const f = frame({ title: null });
    const untitled: HomeReel = { rotationEnabled: false, frames: [f] };
    expect(resolveHomeReelLead(untitled, hero)).toEqual({
      src: f.photoUrl,
      alt: 'Studio gallery photograph',
    });
    expect(GALLERY_ALT_FALLBACK).toBe('Studio gallery photograph');
  });

  it('an empty reel resolves to the built-in hero fallback', () => {
    expect(resolveHomeReelLead({ rotationEnabled: false, frames: [] }, hero)).toEqual(hero);
  });

  it('a null reel (failed read) resolves to the built-in hero fallback', () => {
    expect(resolveHomeReelLead(null, hero)).toEqual(hero);
  });

  it('with two eligible frames in order, only the first leads (static)', () => {
    const first = frame({ title: 'First chosen' });
    const second = frame({ title: 'Second chosen' });
    const twoEligibleInOrder: HomeReel = { rotationEnabled: false, frames: [first, second] };
    expect(resolveHomeReelLead(twoEligibleInOrder, hero)).toEqual({
      src: first.photoUrl,
      alt: first.title,
    });
  });
});

describe('loadHomeReel (#380 slice 1: tolerant read)', () => {
  it('resolves the reel on a successful read', async () => {
    const reel: HomeReel = { rotationEnabled: false, frames: [frame()] };
    await expect(loadHomeReel(() => Promise.resolve(reel))).resolves.toEqual(reel);
  });

  it('resolves null on a rejected transport read, and the lead falls back to the hero', async () => {
    const rejectedRead = () => Promise.reject(new Error('transport failure'));
    await expect(loadHomeReel(rejectedRead)).resolves.toBeNull();
    expect(resolveHomeReelLead(await loadHomeReel(rejectedRead), hero)).toEqual(hero);
  });

  it('resolves null on an API-client parse rejection', async () => {
    const parseRejection = () => Promise.reject(new Error('ZodError: invalid url'));
    await expect(loadHomeReel(parseRejection)).resolves.toBeNull();
    expect(resolveHomeReelLead(await loadHomeReel(parseRejection), hero)).toEqual(hero);
  });
});
