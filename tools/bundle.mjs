// Builds the web extension into dist/: our four scripts (each bundled with the
// parts of Dark Reader's engine it imports), the static files, and Dark
// Reader's site config files.
//   node tools/bundle.mjs
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import rollupPluginNodeResolve from '@rollup/plugin-node-resolve';
import rollupPluginReplace from '@rollup/plugin-replace';
import rollupPluginTypescript from '@rollup/plugin-typescript';
import * as rollup from 'rollup';
import typescript from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (...parts) => path.join(root, ...parts);
const dist = at('dist');

const entries = [
    ['src/content/index.ts', 'content.js'],
    ['src/content/proxy.ts', 'proxy.js'],
    ['src/background/index.ts', 'background.js'],
    ['src/popup/index.ts', 'popup/index.js'],
    ['src/options/index.ts', 'options/index.js'],
];

const staticFiles = [
    ['src/manifest.json', 'manifest.json'],
    ['src/ui.css', 'ui.css'],
    ['src/popup/index.html', 'popup/index.html'],
    ['src/popup/popup.css', 'popup/popup.css'],
    ['src/options/index.html', 'options/index.html'],
    ['src/options/options.css', 'options/options.css'],
    ['upstream/src/config/dynamic-theme-fixes.config', 'config/dynamic-theme-fixes.config'],
    ['upstream/src/config/detector-hints.config', 'config/detector-hints.config'],
    ['upstream/src/config/dark-sites.config', 'config/dark-sites.config'],
    ['upstream/LICENSE', 'LICENSE-darkreader.txt'],
];

async function bundle(src, dest) {
    const build = await rollup.rollup({
        input: at(src),
        onwarn: (warning) => {
            throw new Error(`${src}: ${warning.message}`);
        },
        plugins: [
            rollupPluginNodeResolve(),
            rollupPluginTypescript({
                typescript,
                tsconfig: at('tsconfig.json'),
                rootDir: root,
                outDir: dist,
                noEmit: false,
                noEmitOnError: true,
                removeComments: true,
                sourceMap: false,
            }),
            // Dark Reader's platform switches. All off: the engine then detects
            // Safari itself and takes its Safari code paths.
            rollupPluginReplace({
                preventAssignment: true,
                __DEBUG__: false,
                __CHROMIUM_MV2__: false,
                __CHROMIUM_MV3__: false,
                __FIREFOX_MV2__: false,
                __THUNDERBIRD__: false,
                __PLUS__: false,
                __TEST__: false,
                __WATCH__: false,
                __LOG__: false,
                __PORT__: '-1',
            }),
        ],
    });
    await build.write({file: path.join(dist, dest), format: 'iife', strict: true, sourcemap: false});
    await build.close();
}

fs.rmSync(dist, {recursive: true, force: true});
for (const [src, dest] of entries) {
    await bundle(src, dest);
}
for (const [src, dest] of staticFiles) {
    fs.mkdirSync(path.dirname(path.join(dist, dest)), {recursive: true});
    fs.copyFileSync(at(src), path.join(dist, dest));
}
fs.cpSync(at('src/icons'), path.join(dist, 'icons'), {recursive: true});

const upstream = JSON.parse(fs.readFileSync(at('upstream/package.json'), 'utf8')).version;
const sizes = entries.map(([, dest]) => `${dest} ${(fs.statSync(path.join(dist, dest)).size / 1024).toFixed(0)} KB`).join(', ');
console.log(`Built dist/ with Dark Reader engine ${upstream}: ${sizes}`);
