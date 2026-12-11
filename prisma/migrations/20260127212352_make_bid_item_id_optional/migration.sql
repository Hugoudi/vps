-- DropForeignKey
ALTER TABLE "ProposalItem" DROP CONSTRAINT "ProposalItem_bidItemId_fkey";

-- AlterTable
ALTER TABLE "ProposalItem" ALTER COLUMN "bidItemId" DROP NOT NULL;

-- AddForeignKey
ALTER TABLE "ProposalItem" ADD CONSTRAINT "ProposalItem_bidItemId_fkey" FOREIGN KEY ("bidItemId") REFERENCES "BidItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
