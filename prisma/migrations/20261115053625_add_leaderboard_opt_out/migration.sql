-- AlterTable
ALTER TABLE "User" ADD COLUMN     "hideFromLeaderboard" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "WeeklyXp" ADD COLUMN     "hidden" BOOLEAN NOT NULL DEFAULT false;
