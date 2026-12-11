import { describe, it, expect } from "vitest";
import { getPortalInfo, getPortalFallbackLabel } from "@/lib/platforms";

describe("getPortalInfo", () => {
  it("mapeia hostnames conhecidos", () => {
    expect(getPortalInfo("https://www.bbmnet.com.br/edital/123")?.key).toBe("bbmnet");
    expect(getPortalInfo("http://www.bllcompras.com/abc")?.key).toBe("bll");
    expect(getPortalInfo("https://licitanet.com.br/x")?.key).toBe("licitanet");
    expect(getPortalInfo("https://www.compras.gov.br/acao")?.key).toBe("compras-gov");
    expect(getPortalInfo("https://comprasnet.gov.br/x")?.key).toBe("comprasnet");
    expect(getPortalInfo("https://compras.mg.gov.br/x")?.key).toBe("compras-mg");
    expect(getPortalInfo("https://pncp.gov.br/app/editais/x")?.key).toBe("pncp");
    expect(getPortalInfo("https://www.licitardigital.com.br/x")?.key).toBe("licitar-digital");
    expect(getPortalInfo("https://portaldecompraspublicas.com.br/x")?.key).toBe("portal-compras-publicas");
    expect(getPortalInfo("https://licitacoes-e.bb.com.br/x")?.key).toBe("licitacoes-e-bb");
  });

  it("mapeia enum PortalPlataforma", () => {
    expect(getPortalInfo("BLL")?.key).toBe("bll");
    expect(getPortalInfo("LICITANET")?.key).toBe("licitanet");
    expect(getPortalInfo("LICITAR_DIGITAL")?.key).toBe("licitar-digital");
    expect(getPortalInfo("COMPRASNET_SP")?.key).toBe("comprasnet");
    expect(getPortalInfo("BBMNET")?.key).toBe("bbmnet");
    expect(getPortalInfo("LICITACOES_E")?.key).toBe("licitacoes-e-bb");
  });

  it("retorna null para desconhecidos e tem fallback de label", () => {
    expect(getPortalInfo("https://portaldesconhecido.com.br")).toBeNull();
    expect(getPortalInfo(null)).toBeNull();
    expect(getPortalFallbackLabel("https://www.portalx.com.br/abc")).toBe("PORTALX");
  });
});
