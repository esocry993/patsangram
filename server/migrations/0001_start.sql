-- One row for an installation: the last day it was heard, without any history of it.
CREATE TABLE installs (
  id TEXT PRIMARY KEY,
  seen INTEGER NOT NULL,
  version TEXT NOT NULL
) WITHOUT ROWID;
-- Only counts, they stay when the installations are forgotten.
CREATE TABLE days (
  day INTEGER PRIMARY KEY,
  came INTEGER NOT NULL,
  active INTEGER NOT NULL
);
