#!/usr/bin/env node
/**
 * Build the `@gebeta/react-native` 2.0 beta tarball: one package with our MapLibre fork inside.
 *
 * React Native only links native packages that the app itself lists, so the fork cannot be a
 * dependency of @gebeta/react-native. Its android/ and ios/ folders have to be in this package.
 *
 *   src, dist      packages/client/react-native, importing the copies below
 *   vendor/        @gebeta/api and @gebeta/core as built from this checkout. They are copied in
 *                  because their npm releases (3.3.0) use `export * as`, which React Native's
 *                  default Babel preset cannot read, so a new app would fail to bundle.
 *
 * Run it on the beta/2.0 branch: the last release (4541845) plus the 3D changes only.
 *
 *   maplibre/      the JS of ../gebeta-react-native-core
 *   android, ios   its native code, with the Gebeta builds of MapLibre Native in android/maven and
 *                  ios/MapLibre.xcframework
 *
 * The 1.x line is not affected: packages/client/react-native keeps using stock MapLibre.
 *
 * Usage (from the repo root, with gebeta-react-native-core checked out next to this repo and its
 * dependencies installed):
 *   node scripts/pack-rn-beta.mjs 2.0.0-beta.0 [output dir]
 *
 * Releases run this in the Deploy workflow (target react-native-beta), where NATIVE_CORE_DIR points
 * at the fork as attached to a GitHub release. See "React Native beta" in BUILD.md.
 */

import { execFileSync } from 'child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'fs';
import { dirname, join, relative, resolve } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [version, outArg] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+-beta\.\d+$/.test(version ?? '')) {
  console.error('Usage: node scripts/pack-rn-beta.mjs <x.y.z-beta.n> [output dir]');
  process.exit(1);
}

const sdk = join(root, 'packages/client/react-native');
// In CI: the unpacked native-core release asset, which is already built.
const prebuilt = process.env.NATIVE_CORE_DIR;
const fork = resolve(prebuilt ?? join(root, '../gebeta-react-native-core/package'));
const outDir = resolve(outArg ?? join(root, 'build/beta'));
const stage = join(root, 'build/beta-stage');
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));

if (!prebuilt) run('node', ['scripts/check-native-core.js'], fork);
if (!prebuilt) run(join(fork, 'node_modules/.bin/bob'), ['build'], fork);
run('yarn', ['workspace', '@gebeta/react-native', 'build'], root);

rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
mkdirSync(outDir, { recursive: true });

const skip =
  /(^|\/)(__tests__|__mocks__|__fixtures__|_test_utilities|build|generated|\.cxx|\.DS_Store)(\/|$)|\.map$|\.test\.(js|d\.ts)$/;
const copy = (from, to) => {
  if (!existsSync(from)) throw new Error(`Missing ${from}`);
  cpSync(from, join(stage, to), {
    recursive: true,
    filter: path => !skip.test(relative(from, path)),
  });
};
copy(join(sdk, 'src'), 'src');
copy(join(sdk, 'dist'), 'dist');
copy(join(sdk, 'scripts'), 'scripts');
copy(join(root, 'packages/api/dist'), 'vendor/api');
copy(join(root, 'packages/core/dist'), 'vendor/core');
copy(join(fork, 'src'), 'maplibre/src');
copy(join(fork, 'lib'), 'maplibre/lib');
for (const name of ['android', 'ios', 'licenses', 'NOTICE.md', 'MapLibreReactNative.podspec']) {
  copy(join(fork, name), name);
}
copy(join(fork, prebuilt ? 'LICENSE.md' : '../LICENSE.md'), 'licenses/maplibre-react-native.md');
copy(join(sdk, 'README.beta.md'), 'README.md');

// ---- Point the SDK's imports at the copies ------------------------------------------------------

const TARGETS = {
  '@gebeta/api': { js: 'vendor/api/index.js', types: 'vendor/api/index.js' },
  '@gebeta/core': { js: 'vendor/core/index.js', types: 'vendor/core/index.js' },
  '@maplibre/maplibre-react-native': {
    js: 'maplibre/lib/module/index.js',
    types: 'maplibre/lib/typescript/module/index.js',
  },
};

function walk(dir) {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

for (const dir of ['src', 'dist', 'vendor']) {
  for (const file of walk(join(stage, dir))) {
    if (!/\.(ts|tsx|js)$/.test(file)) continue;
    let code = readFileSync(file, 'utf8').replace(/^\/\/# sourceMappingURL=.*$/gm, '');
    for (const [name, target] of Object.entries(TARGETS)) {
      const to = file.endsWith('.d.ts') ? target.types : target.js;
      let path = relative(dirname(file), join(stage, to));
      if (!path.startsWith('.')) path = `./${path}`;
      code = code.replace(
        new RegExp(`(\\bfrom\\s*|\\bimport\\s*\\(\\s*|\\bimport\\s+)(['"])${name}\\2`, 'g'),
        `$1$2${path}$2`
      );
    }
    // Metro's default preset cannot parse `export * as X from`, so apps would need a Babel plugin.
    if (file.endsWith('.js')) {
      code = code.replace(
        /^export \* as (\w+) from (['"][^'"]+['"]);?/gm,
        'import * as $1 from $2;\nexport { $1 };'
      );
    }
    if (/(\bfrom|\bimport)\s*\(?\s*['"]@(gebeta|maplibre)\//.test(code)) {
      throw new Error(`Import not rewritten in ${relative(stage, file)}`);
    }
    writeFileSync(file, code);
  }
}

// ---- Native build files -------------------------------------------------------------------------

function edit(path, from, to) {
  const code = readFileSync(join(stage, path), 'utf8');
  if (!code.includes(from)) throw new Error(`${path}: cannot find ${from}`);
  writeFileSync(join(stage, path), code.replace(from, to));
}

edit('android/build.gradle', 'file("../src/")', 'file("../maplibre/src/")');
edit(
  'android/build.gradle',
  'buildscript {',
  `if (rootProject.findProject(":maplibre_maplibre-react-native") != null) {
    throw new GradleException("@gebeta/react-native 2.x includes MapLibre. Uninstall @maplibre/maplibre-react-native and import its components from @gebeta/react-native/maplibre instead.")
}

buildscript {`
);
edit(
  'MapLibreReactNative.podspec',
  'https://github.com/maplibre/maplibre-react-native.git',
  'https://github.com/AfriGebeta/Gebeta-SDK-JS.git'
);
edit('NOTICE.md', 'see `LICENSE.md`', 'see `licenses/maplibre-react-native.md`');
writeFileSync(
  join(stage, 'app.plugin.js'),
  "module.exports = require('./maplibre/lib/commonjs/plugin/withMapLibre');\n"
);

// ---- package.json -------------------------------------------------------------------------------

const pkg = readJson(join(sdk, 'package.json'));
const core = readJson(join(root, 'packages/core/package.json'));
const forkPkg = readJson(join(fork, 'package.json'));
const { '@gebeta/api': _api, ...coreDependencies } = core.dependencies;

writeFileSync(
  join(stage, 'package.json'),
  `${JSON.stringify(
    {
      name: pkg.name,
      version,
      description: pkg.description,
      license: pkg.license,
      author: 'Gebeta Maps',
      homepage: pkg.homepage,
      repository: pkg.repository,
      bugs: pkg.bugs,
      keywords: pkg.keywords,
      main: pkg.main,
      module: pkg.module,
      types: pkg.types,
      'react-native': pkg['react-native'],
      exports: {
        '.': {
          types: './dist/index.d.ts',
          'react-native': './src/index.ts',
          import: './dist/index.js',
        },
        './maplibre': {
          types: './maplibre/lib/typescript/module/index.d.ts',
          default: './maplibre/lib/module/index.js',
        },
        './app.plugin.js': './app.plugin.js',
        './package.json': './package.json',
      },
      bin: pkg.bin,
      sideEffects: false,
      publishConfig: { ...pkg.publishConfig, tag: 'beta' },
      codegenConfig: { ...forkPkg.codegenConfig, jsSrcsDir: 'maplibre/src' },
      dependencies: { ...forkPkg.dependencies, ...coreDependencies },
      peerDependencies: forkPkg.peerDependencies,
      peerDependenciesMeta: forkPkg.peerDependenciesMeta,
    },
    null,
    2
  )}\n`
);

run('npm', ['pack', '--pack-destination', outDir], stage);
