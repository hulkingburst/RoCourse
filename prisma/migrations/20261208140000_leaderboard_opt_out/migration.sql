-- The weekly leaderboard is opt-out. The previous migration hid every account
-- and its rows for an opt-in default; restore both so a signed-in learner is
-- visible again. Guests (userId IS NULL) are untouched.
--
-- The earlier migration replaced every account's stored choice, so there is no
-- prior opt-out left to preserve: every existing account is restored visible.
UPDATE "User" SET "hideFromLeaderboard" = false;
UPDATE "WeeklyXp" SET "hidden" = false WHERE "userId" IS NOT NULL;

-- AlterTable
ALTER TABLE "User" ALTER COLUMN "hideFromLeaderboard" SET DEFAULT false;
