-- Additive only: bind a handoff row to the signed-in account it came from.
-- Existing tables are untouched and existing rows (none yet) keep NULL.
ALTER TABLE "ProgressHandoff" ADD COLUMN "userId" TEXT;
