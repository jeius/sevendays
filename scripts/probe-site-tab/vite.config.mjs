// #377, the local Site-tab fixture's Vite config. Every dependency and
// source path resolves from the repo via `import.meta.url`: plugins,
// React/DOM and React Query from admin, Sonner and `@sevendays/ui/*` from
// the UI source, `@sevendays/types` from its build. `#/lib` server modules
// are replaced by the fixture before `#/` maps to admin source.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const configDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(configDir, '../..');
const adminDir = resolve(repoRoot, 'apps/admin');
const uiDir = resolve(repoRoot, 'packages/ui');
const typesDir = resolve(repoRoot, 'packages/types');
const fixturesPath = resolve(configDir, 'fixtures.js');

const adminRequire = createRequire(resolve(adminDir, 'package.json'));
const uiRequire = createRequire(resolve(uiDir, 'package.json'));

function packageRoot(request, id) {
  let dir = dirname(request.resolve(id));
  while (!existsSync(resolve(dir, 'package.json'))) {
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`Could not find package.json for ${id}`);
    dir = parent;
  }
  return dir;
}

async function loadDefault(request, id) {
  const mod = await import(pathToFileURL(request.resolve(id)).href);
  return mod.default ?? mod;
}

export default async () => {
  const viteReact = await loadDefault(adminRequire, '@vitejs/plugin-react');
  const tailwindcss = await loadDefault(adminRequire, '@tailwindcss/vite');
  const reactDir = packageRoot(adminRequire, 'react');
  const reactDomDir = packageRoot(adminRequire, 'react-dom');
  const reactQueryDir = packageRoot(adminRequire, '@tanstack/react-query');
  const sonnerDir = packageRoot(uiRequire, 'sonner');

  return {
    // Root at the repo so Tailwind's automatic source detection scans the
    // admin source (and CSS resolves from admin) while the fixture HTML stays
    // at scripts/probe-site-tab/index.html.
    root: repoRoot,
    plugins: [viteReact(), tailwindcss()],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: [
        { find: /^#\/lib\/cms-queries$/, replacement: fixturesPath },
        { find: /^#\/lib\/admin\.functions$/, replacement: fixturesPath },
        { find: '#/', replacement: `${adminDir}/src/` },
        { find: /^@sevendays\/ui$/, replacement: `${uiDir}/src` },
        { find: /^@sevendays\/ui\/(.+)$/, replacement: `${uiDir}/src/$1` },
        { find: /^@sevendays\/types$/, replacement: resolve(typesDir, 'dist/index.js') },
        { find: /^sonner$/, replacement: sonnerDir },
        { find: /^react$/, replacement: reactDir },
        { find: /^react\/(.+)$/, replacement: `${reactDir}/$1` },
        { find: /^react-dom$/, replacement: reactDomDir },
        { find: /^react-dom\/(.+)$/, replacement: `${reactDomDir}/$1` },
        { find: /^@tanstack\/react-query$/, replacement: reactQueryDir },
      ],
    },
    server: {
      fs: { allow: [repoRoot] },
    },
  };
};
