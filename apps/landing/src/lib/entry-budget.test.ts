import { describe, expect, it } from 'vitest';
import type { EntryBytes, EntryChunk, EntryGraph } from '../../entry-budget';
import {
  assertEntryBudget,
  budgetFor,
  ENTRY_BUDGET_CALIBRATION,
  ENTRY_BUDGET_LIMITS,
  landingEntryBudget,
  measureEntry,
} from '../../entry-budget';

const EAGER_HOME_MODULE = '/repo/apps/landing/src/routes/index.tsx';
const SPLIT_HOME_MODULE = '/repo/apps/landing/src/routes/index.tsx?tsr-split=component';

function chunk(overrides: Partial<EntryChunk> & Pick<EntryChunk, 'file' | 'bytes'>): EntryChunk {
  return {
    isEntry: false,
    moduleIds: [],
    imports: [],
    css: [],
    linkedCss: [],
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
        moduleIds: [
          '/repo/apps/landing/src/router.tsx',
          EAGER_HOME_MODULE,
          '/repo/apps/landing/src/styles.css?url',
        ],
        imports: [files.shared],
        css: [files.rootCss],
        linkedCss: [{ source: '/repo/apps/landing/src/styles.css', file: files.rootCss }],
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

    const unrelatedEntryCss: EntryGraph = {
      chunks: graph.chunks.map((entry) =>
        entry.isEntry
          ? {
              ...entry,
              moduleIds: ['/repo/apps/landing/src/router.tsx', EAGER_HOME_MODULE],
              css: ['assets/unrelated.css'],
              linkedCss: [],
            }
          : entry
      ),
      styles: { ...graph.styles, 'assets/unrelated.css': 1 },
    };
    expect(() => measureEntry(unrelatedEntryCss)).toThrow(/root.*stylesheet/i);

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

function clientBundle(actual: EntryBytes): Record<string, unknown> {
  return {
    'assets/root.css': {
      type: 'asset',
      fileName: 'assets/root.css',
      source: 'c'.repeat(actual.cssBytes),
      originalFileNames: ['/repo/apps/landing/src/styles.css'],
    },
    'assets/entry.js': {
      type: 'chunk',
      fileName: 'assets/entry.js',
      code: 'j'.repeat(actual.jsBytes),
      isEntry: true,
      moduleIds: ['/repo/apps/landing/src/router.tsx', '/repo/apps/landing/src/styles.css?url'],
      imports: [],
      viteMetadata: {
        importedCss: new Set(['assets/root.css']),
        importedAssets: new Set(['assets/root.css']),
      },
    },
    'assets/home.js': {
      type: 'chunk',
      fileName: 'assets/home.js',
      code: '',
      isEntry: false,
      moduleIds: ['/repo/apps/landing/src/routes/index.tsx?tsr-split=component'],
      imports: [],
      viteMetadata: { importedCss: new Set() },
    },
  };
}

function unrelatedEntryCssBundle(actual: EntryBytes): Record<string, unknown> {
  return {
    'assets/unrelated.css': {
      type: 'asset',
      fileName: 'assets/unrelated.css',
      source: 'c'.repeat(actual.cssBytes),
      originalFileNames: ['/repo/apps/landing/src/unrelated.css'],
    },
    'assets/entry.js': {
      type: 'chunk',
      fileName: 'assets/entry.js',
      code: 'j'.repeat(actual.jsBytes),
      isEntry: true,
      moduleIds: ['/repo/apps/landing/src/router.tsx'],
      imports: [],
      viteMetadata: {
        importedCss: new Set(['assets/unrelated.css']),
        importedAssets: new Set(['assets/unrelated.css']),
      },
    },
    'assets/home.js': {
      type: 'chunk',
      fileName: 'assets/home.js',
      code: '',
      isEntry: false,
      moduleIds: ['/repo/apps/landing/src/routes/index.tsx?tsr-split=component'],
      imports: [],
      viteMetadata: { importedCss: new Set() },
    },
  };
}

function runClientBuild(
  plugin: ReturnType<typeof landingEntryBudget>,
  actual: EntryBytes,
  makeBundle: (actual: EntryBytes) => Record<string, unknown> = clientBundle
): string[] {
  const messages: string[] = [];
  const hook = plugin.generateBundle as unknown as {
    handler: (
      this: {
        environment: {
          config: { consumer: string; root: string };
          logger: { info: (message: string) => void };
        };
      },
      options: unknown,
      bundle: Record<string, unknown>
    ) => void;
  };
  hook.handler.call(
    {
      environment: {
        config: { consumer: 'client', root: '/repo/apps/landing' },
        logger: { info: (message: string) => messages.push(message) },
      },
    },
    {},
    makeBundle(actual)
  );
  return messages;
}

describe('entry budget', () => {
  it('retains at least three quarters of every saving', () => {
    const before = { jsBytes: 109, cssBytes: 27 };
    const after = { jsBytes: 100, cssBytes: 20 };
    const limits = budgetFor(before, after);
    expect(limits).toEqual({ jsBytes: 102, cssBytes: 21 });
  });

  it('equality passes', () => {
    const before = { jsBytes: 109, cssBytes: 27 };
    const after = { jsBytes: 100, cssBytes: 20 };
    const limits = budgetFor(before, after);
    expect(() => assertEntryBudget(limits, limits)).not.toThrow();
  });

  it('one byte over either limit fails', () => {
    const before = { jsBytes: 109, cssBytes: 27 };
    const after = { jsBytes: 100, cssBytes: 20 };
    const limits = budgetFor(before, after);
    expect(() => assertEntryBudget({ jsBytes: 103, cssBytes: 10 }, limits)).toThrow(
      /JS.*103.*102.*excess 1 B/i
    );
    expect(() => assertEntryBudget({ jsBytes: 90, cssBytes: 22 }, limits)).toThrow(
      /CSS.*22.*21.*excess 1 B/i
    );
    expect(() => assertEntryBudget({ jsBytes: 103, cssBytes: 22 }, limits)).toThrow(
      /JS.*103.*102.*CSS.*22.*21/i
    );
    expect(() => assertEntryBudget({ jsBytes: 102.5, cssBytes: 21 }, limits)).toThrow(
      /nonnegative integer/i
    );
  });

  it('no saving cannot be calibrated', () => {
    const before = { jsBytes: 109, cssBytes: 27 };
    const after = { jsBytes: 100, cssBytes: 20 };
    expect(() => budgetFor(before, { ...after, cssBytes: 27 })).toThrow(/CSS.*positive saving/i);
    expect(() => budgetFor({ ...before, jsBytes: 100 }, after)).toThrow(/JS.*positive saving/i);
    expect(() => budgetFor(before, { ...after, jsBytes: 110 })).toThrow(/JS.*positive saving/i);
    expect(() => budgetFor(before, { ...after, jsBytes: 99.5 })).toThrow(/nonnegative integer/i);
    expect(() => budgetFor(before, { ...after, cssBytes: -1 })).toThrow(/nonnegative integer/i);
  });

  it('rebuilding never resets the limit', () => {
    const limits = { ...ENTRY_BUDGET_LIMITS };
    expect(limits).toEqual(
      budgetFor(ENTRY_BUDGET_CALIBRATION.before, ENTRY_BUDGET_CALIBRATION.after)
    );
    expect(Object.isFrozen(ENTRY_BUDGET_LIMITS)).toBe(true);

    const messages = runClientBuild(landingEntryBudget(), limits);
    const log = messages.join('\n');
    expect(log).toMatch(
      new RegExp(`JS actual ${limits.jsBytes} B, budget ${limits.jsBytes} B`, 'i')
    );
    expect(log).toMatch(
      new RegExp(`CSS actual ${limits.cssBytes} B, budget ${limits.cssBytes} B`, 'i')
    );
    expect(log).toMatch(/largest JS contributors:.*assets\/entry\.js/);
    expect(log).toMatch(/largest CSS contributors:.*assets\/root\.css/);

    expect(() =>
      runClientBuild(landingEntryBudget(), {
        jsBytes: limits.jsBytes + 1,
        cssBytes: limits.cssBytes,
      })
    ).toThrow(new RegExp(`JS.*${limits.jsBytes + 1}.*${limits.jsBytes}`, 'i'));
    expect(() =>
      runClientBuild(landingEntryBudget(), {
        jsBytes: limits.jsBytes,
        cssBytes: limits.cssBytes + 1,
      })
    ).toThrow(new RegExp(`CSS.*${limits.cssBytes + 1}.*${limits.cssBytes}`, 'i'));
    expect(ENTRY_BUDGET_LIMITS).toEqual(limits);
    expect(() => runClientBuild(landingEntryBudget(), limits)).not.toThrow();
  });

  it('rejects unrelated entry CSS without the linked root stylesheet', () => {
    const underBudget = { jsBytes: 10, cssBytes: 10 };
    expect(() =>
      runClientBuild(landingEntryBudget(), underBudget, unrelatedEntryCssBundle)
    ).toThrow(/root.*stylesheet/i);
  });
});
