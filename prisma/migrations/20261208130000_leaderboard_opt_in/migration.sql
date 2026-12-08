-- Leaderboard participation is now opt-in. Existing accounts never made this
-- choice (the old column was an opt-out), so hide every existing account and
-- its denormalized board rows. Guest rows have no userId and stay visible.
UPDATE "User" SET "hideFromLeaderboard" = true;
UPDATE "WeeklyXp" SET "hidden" = true WHERE "userId" IS NOT NULL;

-- AlterTable
ALTER TABLE "User" ALTER COLUMN "hideFromLeaderboard" SET DEFAULT true;