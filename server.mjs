import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { ASSET_TYPES } from './assets.mjs';
import { createHandler } from './rooms.mjs';

const args = parseArgs({
  options: {
    host: { type: 'string' },
    port: { type: 'string' },
    strictPort: { type: 'boolean' },
  },
});
const port = Number(args.values.port || process.env.PORT || 3000);
const host = args.values.host || process.env.HOST || '0.0.0.0';
const database = new DatabaseSync(':memory:');
database.exec(await readFile(new URL('./drizzle/0000_rooms.sql', import.meta.url), 'utf8'));
const DB = {
  prepare(query) {
    const statement = database.prepare(query);
    return {
      bind(...args) {
        return {
          first: async () => statement.get(...args),
          run: async () => ({ meta: { changes: statement.run(...args).changes } }),
        };
      },
    };
  },
};

const assets = new Map();
const handler = createHandler(assets);

createServer(async (incoming, outgoing) => {
  try {
    const path = incoming.url.split('?')[0];
    const assetPath = path === '/' ? '/index.html' : path.startsWith('/room/') ? '/room.html' : path;
    if (ASSET_TYPES.has(assetPath)) {
      const body = await readFile(new URL('.' + assetPath, import.meta.url));
      assets.set(assetPath, { type: ASSET_TYPES.get(assetPath), body });
    }

    const url = new URL(incoming.url, 'http://' + incoming.headers.host);
    const options = { method: incoming.method, headers: incoming.headers };
    if (incoming.method !== 'GET' && incoming.method !== 'HEAD') {
      options.body = Readable.toWeb(incoming);
      options.duplex = 'half';
    }
    const response = await handler(new Request(url, options), { DB });
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) await pipeline(Readable.fromWeb(response.body), outgoing);
    else outgoing.end();
  } catch (error) {
    if (!outgoing.headersSent) outgoing.writeHead(500);
    console.error('Local request failed', error.message);
    outgoing.end();
  }
}).listen(port, host, () => {
  console.log('Between Turns is listening at http://' + host + ':' + port);
});
