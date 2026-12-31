import { cp, mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
// Build only the retirement page for the old ChatGPT Site.
const files = [
  ['index.html', 'text/html; charset=utf-8', 'retired/index.html'],
  ['move.css', 'text/css; charset=utf-8', 'retired/move.css'],
  ['move.js', 'text/javascript; charset=utf-8'],
  ['wordmark.css', 'text/css; charset=utf-8'],
  ['favicon.svg', 'image/svg+xml'],
  ['fraunces.woff2', 'font/woff2'],
  ['dm-sans.woff2', 'font/woff2'],
];

const root = new URL('.', import.meta.url);
const folder = (path) => fileURLToPath(new URL(path, root));

const client = await build({
  entryPoints: [folder('retired/move.js')], bundle: true, write: false, target: 'es2022',
});
const assets = await Promise.all(
  files.map(async ([path, type, source]) => {
    const file = path === 'move.js' ? Buffer.from(client.outputFiles[0].contents) : await readFile(folder(source ?? path));
    return ['/' + path, type, file.toString('base64')];
  }),
);

await mkdir(folder('dist/.openai/'), { recursive: true });
await cp(folder('.openai/hosting.json'), folder('dist/.openai/hosting.json'));
await cp(folder('drizzle/'), folder('dist/drizzle/'), { recursive: true });
await build({
  stdin: {
    contents: `
      import { retiredSite } from './retired/worker.mjs';
      const assets = new Map(${JSON.stringify(assets)}.map(([path, type, base64]) => [
        path, { type, body: Uint8Array.from(atob(base64), (character) => character.charCodeAt(0)) },
      ]));
      export default retiredSite(assets);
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
