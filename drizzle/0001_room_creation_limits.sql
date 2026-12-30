CREATE TABLE room_creation_limits (
  bucket TEXT PRIMARY KEY NOT NULL,
  expires_at INTEGER NOT NULL,
  creations INTEGER NOT NULL
);

--> statement-breakpoint
CREATE INDEX room_creation_expiry ON room_creation_limits (expires_at);
