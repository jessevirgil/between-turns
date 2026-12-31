import { readFile } from 'node:fs/promises';
import { schemaSql } from './environment.mjs';
import { transaction } from './postgres.mjs';

export async function migrate(pool, target) {
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  await transaction(pool, async client => {
    // Concurrent local test runners can initialize the same isolated database.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('between_turns.schema'))");
    await client.query(schemaSql(schema, target));
  });
}
