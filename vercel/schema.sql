-- The test project starts empty. Never copy room data from the live Site.
CREATE SCHEMA IF NOT EXISTS between_turns_dev;

CREATE TABLE IF NOT EXISTS between_turns_dev.rooms (
  id text PRIMARY KEY,
  revision integer NOT NULL,
  expires_at bigint NOT NULL,
  payload text NOT NULL
);

CREATE INDEX IF NOT EXISTS rooms_expiry ON between_turns_dev.rooms (expires_at);

CREATE TABLE IF NOT EXISTS between_turns_dev.room_creation_limits (
  bucket text PRIMARY KEY,
  expires_at bigint NOT NULL,
  creations integer NOT NULL
);

CREATE INDEX IF NOT EXISTS room_creation_expiry ON between_turns_dev.room_creation_limits (expires_at);
