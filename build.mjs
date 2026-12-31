import { cp, mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { ASSET_TYPES } from './assets.mjs';

const root = new URL('.', import.meta.url);
const folder = (path) => fileURLToPath(new URL(path, root));

const assets = await Promise.all(
  Array.from(ASSET_TYPES, async ([path, type]) => {
    const file = await readFile(folder('.' + path));
    return [path, type, file.toString('base64')];
  }),
);

await mkdir(folder('dist/.openai/'), { recursive: true });
await cp(folder('.openai/hosting.json'), folder('dist/.openai/hosting.json'));
await cp(folder('drizzle/'), folder('dist/drizzle/'), { recursive: true });
await build({
  stdin: {
    contents: `
      import { createHandler } from './rooms.mjs';
      import { scheduledCleanup } from './room-limits.mjs';
      const assets = new Map(${JSON.stringify(assets)}.map(([path, type, base64]) => [
        path, { type, body: Uint8Array.from(atob(base64), (character) => character.charCodeAt(0)) },
      ]));
      export default { fetch: createHandler(assets), scheduled: scheduledCleanup };
    `,
    resolveDir: folder('.'),
    sourcefile: 'sites-worker.mjs',
  },
  bundle: true,
  platform: 'browser',
  target: 'es2022',
  format: 'esm',
  outfile: folder('dist/server/index.js'),
});
