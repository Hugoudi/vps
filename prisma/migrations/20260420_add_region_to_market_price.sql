-- AddColumn uf to MarketPrice
ALTER TABLE "MarketPrice" ADD COLUMN "uf" TEXT;

-- Create index for region queries
CREATE INDEX "MarketPrice_uf_idx" ON "MarketPrice"("uf");
CREATE INDEX "MarketPrice_uf_ano_idx" ON "MarketPrice"("uf", "ano");
