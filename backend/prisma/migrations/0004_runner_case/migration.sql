-- CreateTable
CREATE TABLE "RunnerCase" (
    "id" TEXT NOT NULL,
    "resolver" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "openBlock" INTEGER NOT NULL,
    "openTx" TEXT NOT NULL,
    "opener" TEXT NOT NULL,
    "caseType" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "bountyTinybar" BIGINT NOT NULL,
    "commitDeadline" TIMESTAMP(3) NOT NULL,
    "resolutionTime" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'opened',
    "finished" BOOLEAN NOT NULL DEFAULT false,
    "historical" BOOLEAN NOT NULL DEFAULT false,
    "steps" JSONB,
    "lastError" TEXT,
    "lastErrorAt" TIMESTAMP(3),
    "errorCount" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RunnerCase_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RunnerCase_resolver_caseId_key" ON "RunnerCase"("resolver", "caseId");

-- CreateIndex
CREATE INDEX "RunnerCase_finished_idx" ON "RunnerCase"("finished");
