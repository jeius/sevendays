import { describe, expect, it } from 'vitest';
import type { EntryChunk, EntryGraph } from '../../entry-budget';
import { measureEntry } from '../../entry-budget';

const EAGER_HOME_MODULE = '/repo/apps/landing/src/routes/index.tsx';
const SPLIT_HOME_MODULE = '/repo/apps/landing/src/routes/index.tsx?tsr-split=component';

function chunk(overrides: Partial<EntryChunk> & Pick<EntryChunk, 'file' | 'bytes'>): EntryChunk {
  return {
    isEntry: false,
    moduleIds: [],
    imports: [],
    css: [],
    ...overrides,
  };
}

function graphWith(files: {
  entry: string;
  home: string;
  shared: string;
  about: string;
  rootCss: string;
  homeCss: string;
  aboutCss: string;
}): EntryGraph {
  return {
    chunks: [
      chunk({
        file: files.entry,
        bytes: 100,
        isEntry: true,
        moduleIds: ['/repo/apps/landing/src/router.tsx', EAGER_HOME_MODULE],
        imports: [files.shared],
        css: [files.rootCss],
      }),
      chunk({
        file: files.home,
        bytes: 20,
        moduleIds: [SPLIT_HOME_MODULE],
        imports: [files.shared],
        css: [files.homeCss],
      }),
      chunk({
        file: files.shared,
        bytes: 30,
        moduleIds: ['/repo/packages/ui/src/components/button.tsx'],
      }),
      chunk({
        file: files.about,
        bytes: 500,
        moduleIds: ['/repo/apps/landing/src/routes/about.tsx?tsr-split=component'],
        css: [files.aboutCss],
      }),
    ],
    styles: {
      [files.rootCss]: 11,
      [files.homeCss]: 4,
      [files.aboutCss]: 50,
    },
  };
}

const graph = graphWith({
  entry: 'assets/entry.js',
  home: 'assets/home.js',
  shared: 'assets/shared.js',
  about: 'assets/about.js',
  rootCss: 'assets/root.css',
  homeCss: 'assets/home.css',
  aboutCss: 'assets/about.css',
});

describe('measureEntry', () => {
  it('counts the entry and home union once', () => {
    expect(measureEntry(graph)).toMatchObject({ jsBytes: 150, cssBytes: 15 });
    expect(measureEntry(graph)).toEqual({
      jsBytes: 150,
      cssBytes: 15,
      jsFiles: ['assets/entry.js', 'assets/home.js', 'assets/shared.js'],
      cssFiles: ['assets/home.css', 'assets/root.css'],
    });

    const renamedFiles = graphWith({
      entry: 'assets/entry-renamed.js',
      home: 'assets/home-renamed.js',
      shared: 'assets/shared-renamed.js',
      about: 'assets/about-renamed.js',
      rootCss: 'assets/root-renamed.css',
      homeCss: 'assets/home-renamed.css',
      aboutCss: 'assets/about-renamed.css',
    });
    expect(measureEntry(renamedFiles)).toMatchObject({ jsBytes: 150, cssBytes: 15 });
  });

  it('fails on incomplete or ambiguous graphs', () => {
    const missingTarget: EntryGraph = {
      chunks: graph.chunks.filter((entry) => entry.file !== 'assets/shared.js'),
      styles: graph.styles,
    };
    expect(() => measureEntry(missingTarget)).toThrow(/missing static import/i);

    const ambiguousHome: EntryGraph = {
      chunks: [
        ...graph.chunks,
        chunk({
          file: 'assets/home-second.js',
          bytes: 1,
          moduleIds: ['/repo/apps/landing/src/routes/index.tsx?tsr-split=component'],
        }),
      ],
      styles: graph.styles,
    };
    expect(() => measureEntry(ambiguousHome)).toThrow(/home/i);

    const missingStyle: EntryGraph = {
      chunks: graph.chunks,
      styles: { 'assets/home.css': 4, 'assets/about.css': 50 },
    };
    expect(() => measureEntry(missingStyle)).toThrow(/css/i);

    const missingRootLink: EntryGraph = {
      chunks: graph.chunks.map((entry) => (entry.isEntry ? { ...entry, css: [] } : entry)),
      styles: graph.styles,
    };
    expect(() => measureEntry(missingRootLink)).toThrow(/css/i);

    const unrecognizedSplit: EntryGraph = {
      chunks: graph.chunks.map((entry) =>
        entry.file === 'assets/home.js'
          ? { ...entry, moduleIds: ['/repo/apps/landing/src/routes/index.tsx'] }
          : entry
      ),
      styles: graph.styles,
    };
    expect(() => measureEntry(unrecognizedSplit)).toThrow(/home/i);

    const missingEntry: EntryGraph = {
      chunks: graph.chunks.map((entry) => ({ ...entry, isEntry: false })),
      styles: graph.styles,
    };
    expect(() => measureEntry(missingEntry)).toThrow(/entry/i);
  });
});
