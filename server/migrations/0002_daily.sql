CREATE INDEX installs_seen ON installs(seen);

-- The daily totals change in the same statement as the installation.
CREATE TRIGGER count_new AFTER INSERT ON installs
BEGIN
  INSERT INTO days(day, came, active) VALUES (NEW.seen, 1, 1)
  ON CONFLICT(day) DO UPDATE SET came = came + 1, active = active + 1;
END;

CREATE TRIGGER count_active AFTER UPDATE OF seen ON installs
WHEN NEW.seen > OLD.seen
BEGIN
  INSERT INTO days(day, came, active) VALUES (NEW.seen, 0, 1)
  ON CONFLICT(day) DO UPDATE SET active = active + 1;
END;
