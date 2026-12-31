import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { ASSET_TYPES } from '../assets.mjs';
import { migrate } from '../vercel/migrate.mjs';
import { neonPool } from '../vercel/postgres.mjs';

const output = new URL('../public-dev/', import.meta.url);
const banner = '<aside class="test-notice" aria-label="Test site">' +
  '<strong>Test site</strong> Use made-up information only.</aside>';
const noticeStyle = `
.test-notice {
  margin: 0;
  background: #f8e4bd;
  color: #402c19;
  padding: .4rem 1rem;
  text-align: center;
  font: 500 .9375rem/1.4 "DM Sans", system-ui, sans-serif;
}
.test-notice strong { margin-right: .4rem; font-weight: 800; }
`;

// Don't let local builds use a developer's ambient database credentials.
// On Vercel the build must finish setting up Neon before a release goes live.
if (process.env.VERCEL === '1' && process.env.VERCEL_ENV !== 'development') {
  const pool = neonPool(process.env.DATABASE_URL);
  try {
    await migrate(pool);
  } catch {
    throw new Error('Could not initialize the test database. Check the Neon connection and role.');
  } finally {
    await pool.end();
  }
}

await rm(output, { recursive: true, force: true });
await mkdir(output);
for (const path of ASSET_TYPES.keys()) {
  let data = await readFile(new URL('..' + path, import.meta.url));
  if (path.endsWith('.html')) {
    data = data.toString().replace('<html ', '<html data-test-site ')
      .replace('<title>', '<title>Test · ').replace('<body>', '<body>\n  ' + banner);
    if (!data.includes(banner) || !data.includes('data-test-site')) throw new Error('Missing test notice.');
  }
  if (path === '/wordmark.css') data = data.toString() + noticeStyle;
  await writeFile(new URL(path.slice(1), output), data);
}
console.log('Built %d public test assets.', ASSET_TYPES.size);
