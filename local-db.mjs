import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

// Keep the local server and in-memory request tests on the same migrations.
export function localDatabase() {
  const database = new DatabaseSync(':memory:');
  const read = file => readFileSync(new URL('./drizzle/' + file, import.meta.url), 'utf8');
  for (const { tag } of JSON.parse(read('meta/_journal.json')).entries) database.exec(read(tag + '.sql'));
  const DB = {
    prepare(query) {
      const statement = database.prepare(query);
      return {
        bind(...args) {
          return {
            first: async () => statement.get(...args),
            run: () => ({ meta: { changes: statement.run(...args).changes } }),
          };
        },
      };
    },
    async batch(statements) {
      database.exec('BEGIN');
      try {
        const results = statements.map(statement => statement.run());
        database.exec('COMMIT');
        return results;
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return { DB, database };
}
