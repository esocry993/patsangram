BEGIN IMMEDIATE;
-- Deleted messages now stay in the chat, so saving is on unless switched off again.
ALTER TABLE settings ADD COLUMN media INTEGER NOT NULL DEFAULT 20971520;
UPDATE settings SET enabled=1;
CREATE TABLE files (
 chat INTEGER NOT NULL, mid INTEGER NOT NULL, name TEXT NOT NULL,
 PRIMARY KEY(chat,mid),
 FOREIGN KEY(chat,mid) REFERENCES messages(chat,mid) ON DELETE CASCADE
);
PRAGMA user_version=2;
COMMIT;
