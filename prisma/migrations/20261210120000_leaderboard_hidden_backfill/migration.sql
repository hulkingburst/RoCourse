-- The public board filters on the denormalized WeeklyXp.hidden column, which
-- mirrors User.hideFromLeaderboard. The December 8 leaderboard migrations reset
-- every account's stored choice, and a row whose copy drifted from the choice
-- stays listed even though the learner opted out. Re-copy the stored choice
-- onto every row it owns. This is the data repair the earlier default-only
-- migration did not do.
--
-- Rows with no userId (guests) have no account choice and are untouched.
UPDATE "WeeklyXp"
SET "hidden" = true
WHERE "userId" IN (
  SELECT "id" FROM "User" WHERE "hideFromLeaderboard" = true
);
