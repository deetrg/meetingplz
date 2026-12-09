-- Self-hosted crash / error reports (web app, extension, desktop, iOS, server, cron). No user id, no IP, no cookie.
-- Same error (client + kind + message + source) on the same UTC day is one row with a count.
CREATE TABLE client_errors (
  day TEXT NOT NULL,
  client TEXT NOT NULL,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  source TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT '',
  stack TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT '',
  count INTEGER NOT NULL DEFAULT 0,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  PRIMARY KEY (day, client, kind, message, source)
);
