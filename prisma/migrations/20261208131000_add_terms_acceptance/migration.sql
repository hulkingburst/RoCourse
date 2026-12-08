-- Record which terms version an account accepted, and when. Existing rows stay
-- null: their acceptance was never recorded and is not guessed retroactively.
ALTER TABLE "User" ADD COLUMN "termsAcceptedAt" TIMESTAMP(3),
ADD COLUMN "termsVersion" TEXT;