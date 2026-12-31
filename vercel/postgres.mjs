import pg from 'pg';
import { siteTarget } from './environment.mjs';

// Build the connection options explicitly. URL options must never turn off
// certificate checks or redirect a connection to another host or a socket.
export function neonOptions(connectionString, target) {
  const { schema } = siteTarget(target);
  try {
    const url = new URL(connectionString);
    if (['postgres:', 'postgresql:'].includes(url.protocol)
      && /^[a-z0-9-]+-pooler(?:\.[a-z0-9-]+)*\.neon\.tech$/i.test(url.hostname)
      && (!url.port || url.port === '5432') && url.password
      && url.username === 'between_turns_app' && url.pathname === '/' + schema
      && ['require', 'verify-full'].includes(url.searchParams.get('sslmode'))) {
      return {
        host: url.hostname, port: 5432,
        user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
        database: decodeURIComponent(url.pathname.slice(1)),
        ssl: { rejectUnauthorized: true },
        enableChannelBinding: true,
        max: 3, idleTimeoutMillis: 5000, connectionTimeoutMillis: 8000,
      };
    }
  } catch {
    // URL parsing errors may contain the entire connection string.
  }
  throw new Error('Use the pooled Neon TLS URL for between_turns_app on ' + schema + '.');
}

export function neonPool(connectionString) {
  const pool = new pg.Pool(neonOptions(connectionString));
  pool.on('error', () => console.error('Database connection closed.'));
  return pool;
}

export async function transaction(pool, run) {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { discard = true; }
    throw error;
  } finally {
    client.release(discard);
  }
}

const changed = result => ({ meta: { changes: result.rowCount } });

// Only the fixed, parameterized room statements in rooms.mjs and
// room-limits.mjs use this adapter. Qualify both tables on every request
// because Neon pooler connections don't retain a session search_path.
export function postgresDatabase(pool, target) {
  const { schema } = siteTarget(target);
  return {
    prepare(sql) {
      let index = 0;
      const text = sql.replace(/\b(rooms|room_creation_limits)\b/g, schema + '.$1')
        .replace(/\?/g, () => '$' + ++index);
      return {
        bind(...values) {
          if (index !== values.length) throw new Error('Invalid room statement parameters.');
          const query = client => client.query(text, values);
          return {
            async first() {
              const [row] = (await query(pool)).rows;
              // Epoch milliseconds use bigint, which node-postgres returns as text.
              if (row) row.expires_at = Number(row.expires_at);
              return row;
            },
            async run(client = pool) { return changed(await query(client)); },
          };
        },
      };
    },
    async batch(statements) {
      return transaction(pool, async client => {
        const results = [];
        for (const statement of statements) results.push(await statement.run(client));
        return results;
      });
    },
  };
}
