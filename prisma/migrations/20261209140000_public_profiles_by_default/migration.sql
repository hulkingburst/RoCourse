-- Profile pages are public by default again. Anyone with the link can open one;
-- a learner can make it private in Settings at any time, which hides the page
-- and its certificates from everyone but the owner.
ALTER TABLE "User" ALTER COLUMN "publicProfile" SET DEFAULT true;

-- Every existing account becomes reachable again. The earlier migration's
-- default was false and left every row false, so this restores the whole table;
-- learners who later choose the private switch still win, because their choice
-- is stored after this runs.
UPDATE "User" SET "publicProfile" = true;
