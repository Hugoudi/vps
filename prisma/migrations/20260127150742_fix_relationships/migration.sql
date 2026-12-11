/*
  Warnings:

  - You are about to drop the column `bidId` on the `ImportJob` table. All the data in the column will be lost.
  - You are about to drop the column `bidId` on the `Licitacoes` table. All the data in the column will be lost.
  - A unique constraint covering the columns `[licicitacaoId]` on the table `Bid` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[licicitacaoId]` on the table `ImportJob` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `licicitacaoId` to the `Bid` table without a default value. This is not possible if the table is not empty.

*/
-- DropForeignKey
ALTER TABLE "ImportJob" DROP CONSTRAINT "ImportJob_bidId_fkey";

-- DropForeignKey
ALTER TABLE "Licitacoes" DROP CONSTRAINT "Licitacoes_bidId_fkey";

-- DropIndex
DROP INDEX "Licitacoes_bidId_key";

-- AlterTable
ALTER TABLE "Bid" ADD COLUMN     "licicitacaoId" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "ImportJob" DROP COLUMN "bidId",
ADD COLUMN     "licicitacaoId" TEXT;

-- AlterTable
ALTER TABLE "Licitacoes" DROP COLUMN "bidId";

-- CreateIndex
CREATE UNIQUE INDEX "Bid_licicitacaoId_key" ON "Bid"("licicitacaoId");

-- CreateIndex
CREATE UNIQUE INDEX "ImportJob_licicitacaoId_key" ON "ImportJob"("licicitacaoId");

-- AddForeignKey
ALTER TABLE "Bid" ADD CONSTRAINT "Bid_licicitacaoId_fkey" FOREIGN KEY ("licicitacaoId") REFERENCES "Licitacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
