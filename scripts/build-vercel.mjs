import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { ASSET_TYPES } from '../assets.mjs';
import { neonPool } from '../vercel/postgres.mjs';
import { siteTarget, schemaSql } from '../vercel/environment.mjs';

const { live } = siteTarget();
const output = new URL('../public-vercel/', import.meta.url);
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

// Apply schema.sql separately with the database owner. A deployment only
// checks the restricted app login. Local builds need no database secrets.
if (process.env.VERCEL === '1' && process.env.VERCEL_ENV !== 'development') {
  const check = await readFile(new URL('../vercel/check-access.sql', import.meta.url), 'utf8');
  const pool = neonPool(process.env.DATABASE_URL);
  try {
    const { rows } = await pool.query(schemaSql(check));
    if (rows[0]?.ready !== true) throw new Error('Unexpected database permissions.');
  } catch {
    throw new Error('Database check failed. Verify the Neon connection, schema and app permissions.');
  } finally {
    await pool.end();
  }
}

await rm(output, { recursive: true, force: true });
await mkdir(output);
for (const path of ASSET_TYPES.keys()) {
  let data = await readFile(new URL('..' + path, import.meta.url));
  if (!live && path.endsWith('.html')) {
    data = data.toString().replace('<html ', '<html data-test-site ')
      .replace('<title>', '<title>Test · ').replace('<body>', '<body>\n  ' + banner);
    if (!data.includes(banner) || !data.includes('data-test-site')) throw new Error('Missing test notice.');
  }
  if (!live && path === '/wordmark.css') data = data.toString() + noticeStyle;
  await writeFile(new URL(path.slice(1), output), data);
}
console.log('Built %d public assets for %s.', ASSET_TYPES.size, live ? 'production' : 'development');
