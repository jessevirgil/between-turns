// Vercel calls the stable targets of BOTH projects "production". Select the
// database and interface together, using a project-scoped variable instead.
export function siteTarget(value = process.env.BETWEEN_TURNS_ENV) {
  if (value === 'production') return { live: true, schema: 'between_turns' };
  if (value === 'development' || value === undefined) return { live: false, schema: 'between_turns_dev' };
  throw new Error('Unknown Between Turns environment.');
}

// The canonical SQL is production SQL. Allow just the two fixed identifiers.
export function schemaSql(sql, target) {
  return sql.replace(/\bbetween_turns\b/g, siteTarget(target).schema);
}
