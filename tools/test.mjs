// Bundles the tests with the same settings as the extension and runs them
// with Node's test runner:  node tools/test.mjs
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import rollupPluginReplace from '@rollup/plugin-replace';
import rollupPluginTypescript from '@rollup/plugin-typescript';
import * as rollup from 'rollup';
import typescript from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'build', 'test', 'settings.test.mjs');

const build = await rollup.rollup({
    input: path.join(root, 'test/settings.test.ts'),
    external: [/^node:/],
    plugins: [
        rollupPluginTypescript({typescript, tsconfig: path.join(root, 'tsconfig.test.json'), rootDir: root, outDir: path.dirname(out), noEmit: false, sourceMap: false}),
        rollupPluginReplace({preventAssignment: true, __DEBUG__: false, __CHROMIUM_MV2__: false, __CHROMIUM_MV3__: false, __FIREFOX_MV2__: false, __THUNDERBIRD__: false, __PLUS__: false, __TEST__: false}),
    ],
});
await build.write({file: out, format: 'esm'});
await build.close();
const result = spawnSync(process.execPath, ['--test', out], {stdio: 'inherit'});
fs.rmSync(path.join(root, 'build', 'test'), {recursive: true, force: true});
process.exit(result.status ?? 1);
