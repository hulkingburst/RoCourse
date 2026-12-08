-- Privacy: profile pages are private by default. A learner must turn the
-- setting on in Settings before /u/<handle> resolves for anyone else.
ALTER TABLE "User" ADD COLUMN "publicProfile" BOOLEAN NOT NULL DEFAULT false;
