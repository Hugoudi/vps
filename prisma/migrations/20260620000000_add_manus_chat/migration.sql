-- CreateTable
CREATE TABLE "ManusChat" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "title" TEXT,
    "userId" TEXT NOT NULL,
    "organizationId" TEXT,
    "taskId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',

    CONSTRAINT "ManusChat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManusMessage" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "chatId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "metadata" JSONB,

    CONSTRAINT "ManusMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ManusChat_userId_idx" ON "ManusChat"("userId");

-- CreateIndex
CREATE INDEX "ManusChat_organizationId_idx" ON "ManusChat"("organizationId");

-- CreateIndex
CREATE INDEX "ManusChat_createdAt_idx" ON "ManusChat"("createdAt" DESC);

-- CreateIndex
CREATE INDEX "ManusMessage_chatId_idx" ON "ManusMessage"("chatId");

-- CreateIndex
CREATE INDEX "ManusMessage_createdAt_idx" ON "ManusMessage"("createdAt");

-- AddForeignKey
ALTER TABLE "ManusChat" ADD CONSTRAINT "ManusChat_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManusChat" ADD CONSTRAINT "ManusChat_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManusMessage" ADD CONSTRAINT "ManusMessage_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "ManusChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;
