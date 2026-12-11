"""
Template para raspador de Diários Oficiais Municipais
Baseado no Querido Diário (okfn-brasil/querido-diario)
Adaptado para extração de licitações
"""

import scrapy
import re
from datetime import datetime
from typing import Optional, Dict, List

class GazetteSpider(scrapy.Spider):
    """
    Spider template para extração de licitações de Diários Oficiais
    """
    
    name = "gazette_template"
    allowed_domains = ["prefeitura.gov.br"]  # Substituir pelo domínio real
    
    # Configurações específicas do município
    municipality_config = {
        "uf": "SP",
        "municipio": "SAO_PAULO",
        "portal_url": "https://diariooficial.prefeitura.sp.gov.br",
        "base_url": "https://diariooficial.prefeitura.sp.gov.br/api/diarios"
    }
    
    def start_requests(self):
        """Inicia a busca pelos diários mais recentes"""
        yield scrapy.Request(
            url=f"{self.municipality_config['base_url']}/recentes",
            callback=self.parse_gazette_list
        )
    
    def parse_gazette_list(self, response):
        """Parse da lista de diários disponíveis"""
        try:
            # Adaptar conforme o formato da API do município
            gazettes = response.json().get("diarios", [])
            
            for gazette in gazettes:
                gazette_data = {
                    "date": gazette.get("data"),
                    "edition": gazette.get("edicao"),
                    "url": gazette.get("url_pdf"),
                    "municipio": self.municipality_config["municipio"],
                    "uf": self.municipality_config["uf"]
                }
                
                # Requisita o PDF para extração
                yield scrapy.Request(
                    url=gazette_data["url"],
                    callback=self.parse_gazette_pdf,
                    meta=gazette_data
                )
                
        except Exception as e:
            self.logger.error(f"Erro ao parsear lista de diários: {e}")
    
    def parse_gazette_pdf(self, response):
        """Parse do PDF do diário oficial"""
        try:
            # Extrai texto do PDF (usando pdfminer ou similar)
            pdf_text = self.extract_text_from_pdf(response)
            
            # Procura por seções de licitações
            licitacoes = self.extract_licitacoes(pdf_text, response.meta)
            
            for licitacao in licitacoes:
                yield {
                    "data_publicacao": response.meta["date"],
                    "edicao": response.meta["edition"],
                    "municipio": response.meta["municipio"],
                    "uf": response.meta["uf"],
                    "url_diario": response.url,
                    "licitacao": licitacao
                }
                
        except Exception as e:
            self.logger.error(f"Erro ao processar PDF: {e}")
    
    def extract_text_from_pdf(self, response) -> str:
        """Extrai texto do PDF response"""
        # Implementar extração de PDF
        # Pode usar pdfminer.six, PyPDF2 ou similar
        return response.text
    
    def extract_licitacoes(self, text: str, meta: Dict) -> List[Dict]:
        """
        Extrai informações de licitações do texto do diário
        """
        licitacoes = []
        
        # Padrões regex para encontrar licitações
        patterns = {
            "pregao": r"PREGÃO.*?Nº\s*(\d+/\d+).*?OBJETO:\s*(.*?)(?=PREGAO|$)",
            "concorrencia": r"CONCORRÊNCIA.*?Nº\s*(\d+/\d+).*?OBJETO:\s*(.*?)(?=CONCORRÊNCIA|$)",
            "tomada_preco": r"TOMADA DE PREÇOS.*?Nº\s*(\d+/\d+).*?OBJETO:\s*(.*?)(?=TOMADA|$)",
            "cnpj": r"CNPJ:\s*(\d{2}\.\d{3}\.\d{3}/\d{4}-\d{2})",
            "valor": r"VALOR:\s*R?\$\s*([\d\.]+,\d{2})",
            "data_abertura": r"DATA:\s*(\d{2}/\d{2}/\d{4})"
        }
        
        # Procura por diferentes tipos de licitação
        for tipo, pattern in patterns.items():
            if tipo in ["pregao", "concorrencia", "tomada_preco"]:
                matches = re.finditer(pattern, text, re.IGNORECASE | re.DOTALL)
                
                for match in matches:
                    licitacao = {
                        "tipo": tipo.upper(),
                        "numero": match.group(1),
                        "objeto": match.group(2).strip(),
                        "data_extracao": datetime.now().isoformat(),
                        "fonte": "DIARIO_OFICIAL"
                    }
                    
                    # Extrai informações adicionais do contexto
                    context_start = max(0, match.start() - 500)
                    context_end = min(len(text), match.end() + 500)
                    context = text[context_start:context_end]
                    
                    # Procura por CNPJs no contexto
                    cnpj_matches = re.findall(patterns["cnpj"], context)
                    if cnpj_matches:
                        licitacao["cnpjs"] = cnpj_matches
                    
                    # Procura por valor no contexto
                    valor_match = re.search(patterns["valor"], context)
                    if valor_match:
                        valor_str = valor_match.group(1).replace(".", "").replace(",", ".")
                        try:
                            licitacao["valor_estimado"] = float(valor_str)
                        except ValueError:
                            pass
                    
                    # Procura por data de abertura
                    data_match = re.search(patterns["data_abertura"], context)
                    if data_match:
                        licitacao["data_abertura"] = data_match.group(1)
                    
                    licitacoes.append(licitacao)
        
        return licitacoes
    
    def parse_specific_municipality(self, response):
        """
        Método para customizações específicas de cada município
        Sobrescrever nas classes filhas
        """
        pass


class SaoPauloGazetteSpider(GazetteSpider):
    """
    Exemplo: Spider específico para São Paulo
    """
    name = "sp_sao_paulo"
    allowed_domains = ["diariooficial.prefeitura.sp.gov.br"]
    
    municipality_config = {
        "uf": "SP",
        "municipio": "SAO_PAULO",
        "portal_url": "https://diariooficial.prefeitura.sp.gov.br",
        "base_url": "https://diariooficial.prefeitura.sp.gov.br/api"
    }
    
    def parse_specific_municipality(self, response):
        """Customizações para São Paulo"""
        # Lógica específica para o formato de São Paulo
        pass


# Como usar:
# 1. Copie este template
# 2. Renomeie para [uf]_[municipio].py
# 3. Configure municipality_config
# 4. Implemente parse_specific_municipality se necessário
# 5. Execute: scrapy crawl sp_sao_paulo
