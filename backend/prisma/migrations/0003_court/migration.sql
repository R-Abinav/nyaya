-- CreateEnum
CREATE TYPE "CourtQuoteStatus" AS ENUM ('OPEN', 'PAYING', 'USED');

-- CreateTable
CREATE TABLE "CourtQuote" (
    "id" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "caseType" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "params" JSONB NOT NULL,
    "resolutionSource" TEXT NOT NULL,
    "commitDeadline" TIMESTAMP(3) NOT NULL,
    "resolutionTime" TIMESTAMP(3) NOT NULL,
    "feeTinybar" BIGINT NOT NULL,
    "bountyTinybar" BIGINT NOT NULL,
    "marginTinybar" BIGINT NOT NULL,
    "pricingMode" TEXT NOT NULL,
    "llmProvider" TEXT,
    "llmModel" TEXT,
    "status" "CourtQuoteStatus" NOT NULL DEFAULT 'OPEN',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourtQuote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourtLedgerEntry" (
    "id" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "sequenceNumber" BIGINT NOT NULL,
    "consensusTimestamp" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "kind" TEXT,
    "caseId" TEXT,
    "amountTinybar" BIGINT NOT NULL,
    "txId" TEXT,
    "payer" TEXT,
    "juror" TEXT,
    "tool" TEXT,
    "provider" TEXT,
    "model" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourtLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourtCase" (
    "id" TEXT NOT NULL,
    "caseId" TEXT,
    "quoteId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "caseType" TEXT NOT NULL,
    "params" JSONB NOT NULL,
    "payer" TEXT NOT NULL,
    "paymentTxId" TEXT NOT NULL,
    "paymentTinybar" BIGINT NOT NULL,
    "bountyTinybar" BIGINT NOT NULL,
    "openTx" TEXT,
    "status" TEXT NOT NULL DEFAULT 'paid',
    "revenueSeq" BIGINT,
    "bountySeq" BIGINT,
    "ledgerErrors" JSONB,
    "lastError" TEXT,
    "steps" JSONB,
    "commitDeadline" TIMESTAMP(3) NOT NULL,
    "resolutionTime" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourtCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RunnerState" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "lastScanBlock" BIGINT NOT NULL DEFAULT 0,
    "lastTickAt" TIMESTAMP(3),
    "data" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RunnerState_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CourtQuote_status_expiresAt_idx" ON "CourtQuote"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "CourtLedgerEntry_caseId_idx" ON "CourtLedgerEntry"("caseId");

-- CreateIndex
CREATE UNIQUE INDEX "CourtLedgerEntry_topicId_sequenceNumber_key" ON "CourtLedgerEntry"("topicId", "sequenceNumber");

-- CreateIndex
CREATE UNIQUE INDEX "CourtCase_caseId_key" ON "CourtCase"("caseId");

-- CreateIndex
CREATE UNIQUE INDEX "CourtCase_quoteId_key" ON "CourtCase"("quoteId");

-- CreateIndex
CREATE INDEX "CourtCase_status_idx" ON "CourtCase"("status");

-- AddForeignKey
ALTER TABLE "CourtCase" ADD CONSTRAINT "CourtCase_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "CourtQuote"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

