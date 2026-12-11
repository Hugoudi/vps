-- AlterTable
ALTER TABLE "Commitment" ADD COLUMN     "dataColeta" TIMESTAMP(3),
ADD COLUMN     "dataEntrega" TIMESTAMP(3),
ADD COLUMN     "responsavelRecebimento" TEXT,
ADD COLUMN     "transporte" TEXT;
