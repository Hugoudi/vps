import { describe, expect, it } from "vitest";
import { suggestFromCatalog } from "@/lib/llm";
import { ensureSuggestionUsesCatalog } from "@/lib/ata";

describe("IA Sugestão", () => {
  it("não aceita produto fora do catálogo", () => {
    const res = ensureSuggestionUsesCatalog({ chosenProductId: "x", catalogIds: ["a", "b"] });
    expect(res.ok).toBe(false);
  });

  it("gera NO_MATCH quando não encontra similaridade", () => {
    const suggestion = suggestFromCatalog({ itemDescription: "item desconhecido", catalog: [] });
    expect(suggestion.status).toBe("NO_MATCH");
  });
});
