-- Check effective access using the app's connection, without reading room data.
SELECT
  has_schema_privilege('between_turns_dev', 'USAGE')
  AND NOT has_schema_privilege('between_turns_dev', 'CREATE')
  AND NOT has_database_privilege(current_database(), 'CREATE')
  AND bool_and(has_table_privilege(target, operation)) AS ready
FROM (VALUES ('between_turns_dev.rooms'), ('between_turns_dev.room_creation_limits')) AS tables(target)
CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) AS actions(operation);
