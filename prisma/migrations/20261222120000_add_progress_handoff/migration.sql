-- CreateTable
CREATE TABLE "ProgressHandoff" (
    "id" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProgressHandoff_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProgressHandoff_expiresAt_idx" ON "ProgressHandoff"("expiresAt");
