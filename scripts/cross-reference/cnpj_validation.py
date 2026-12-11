"""
Validação e cruzamento de CNPJs com Receita Federal
Baseado na arquitetura da Base dos Dados
"""

import requests
import asyncio
import aiohttp
import re
from typing import Dict, List, Optional
from datetime import datetime
import logging
from prisma import Prisma

logger = logging.getLogger(__name__)

class CNPJValidator:
    """
    Serviço para validação de CNPJs e cruzamento de dados
    """
    
    def __init__(self):
        self.prisma = Prisma()
        self.receita_api_base = "https://www.receitaws.com.br/v1/cnpj"
        self.brasil_api_base = "https://brasilapi.com.br/api/cnpj/v1"
        
    async def connect(self):
        """Conecta ao banco de dados"""
        await self.prisma.connect()
    
    async def disconnect(self):
        """Desconecta do banco de dados"""
        await self.prisma.disconnect()
    
    async def validate_cnpj_batch(self, cnpjs: List[str]) -> Dict[str, Dict]:
        """
        Valida um lote de CNPJs em paralelo
        """
        results = {}
        
        async with aiohttp.ClientSession() as session:
            tasks = []
            for cnpj in cnpjs:
                # Limpa o CNPJ (remove caracteres especiais)
                clean_cnpj = self.clean_cnpj(cnpj)
                if clean_cnpj:
                    tasks.append(self.validate_single_cnpj(session, clean_cnpj))
            
            # Executa todas as requisições em paralelo
            responses = await asyncio.gather(*tasks, return_exceptions=True)
            
            for i, response in enumerate(responses):
                if not isinstance(response, Exception):
                    clean_cnpj = self.clean_cnpj(cnpjs[i])
                    results[clean_cnpj] = response
        
        return results
    
    async def validate_single_cnpj(self, session: aiohttp.ClientSession, cnpj: str) -> Optional[Dict]:
        """
        Valida um único CNPJ usando múltiplas fontes
        """
        try:
            # Tenta Brasil API primeiro (mais rápida e gratuita)
            brasil_data = await self.query_brasil_api(session, cnpj)
            if brasil_data:
                return self.format_cnpj_data(brasil_data, "brasil_api")
            
            # Se falhar, tenta ReceitaWS
            receita_data = await self.query_receita_ws(session, cnpj)
            if receita_data:
                return self.format_cnpj_data(receita_data, "receita_ws")
            
            return None
            
        except Exception as e:
            logger.error(f"Erro ao validar CNPJ {cnpj}: {e}")
            return None
    
    async def query_brasil_api(self, session: aiohttp.ClientSession, cnpj: str) -> Optional[Dict]:
        """Consulta Brasil API"""
        try:
            url = f"{self.brasil_api_base}/{cnpj}"
            async with session.get(url, timeout=10) as response:
                if response.status == 200:
                    return await response.json()
                return None
        except Exception as e:
            logger.error(f"Erro na Brasil API: {e}")
            return None
    
    async def query_receita_ws(self, session: aiohttp.ClientSession, cnpj: str) -> Optional[Dict]:
        """Consulta ReceitaWS"""
        try:
            url = f"{self.receita_api_base}/{cnpj}"
            async with session.get(url, timeout=15) as response:
                if response.status == 200:
                    return await response.json()
                return None
        except Exception as e:
            logger.error(f"Erro na ReceitaWS: {e}")
            return None
    
    def clean_cnpj(self, cnpj: str) -> Optional[str]:
        """Limpa e formata CNPJ"""
        if not cnpj:
            return None
        
        # Remove todos os caracteres não numéricos
        numbers_only = re.sub(r'\D', '', cnpj)
        
        # Verifica se tem 14 dígitos
        if len(numbers_only) != 14:
            return None
        
        # Valida dígito verificador
        if self.validate_cnpj_digits(numbers_only):
            return numbers_only
        
        return None
    
    def validate_cnpj_digits(self, cnpj: str) -> bool:
        """Valida dígitos verificadores do CNPJ"""
        # Implementação da validação de CNPJ
        try:
            # Primeiro dígito verificador
            weights = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
            sum_products = sum(int(cnpj[i]) * weights[i] for i in range(12))
            remainder = sum_products % 11
            first_digit = 0 if remainder < 2 else 11 - remainder
            
            if int(cnpj[12]) != first_digit:
                return False
            
            # Segundo dígito verificador
            weights = [6] + weights
            sum_products = sum(int(cnpj[i]) * weights[i] for i in range(13))
            remainder = sum_products % 11
            second_digit = 0 if remainder < 2 else 11 - remainder
            
            return int(cnpj[13]) == second_digit
            
        except:
            return False
    
    def format_cnpj_data(self, data: Dict, source: str) -> Dict:
        """Formata dados do CNPJ para padrão do sistema"""
        if source == "brasil_api":
            return {
                "cnpj": data.get("cnpj"),
                "razao_social": data.get("razao_social"),
                "nome_fantasia": data.get("nome_fantasia"),
                "situacao": data.get("descricao_situacao_cadastral"),
                "data_abertura": data.get("data_inicio_atividade"),
                "cnae_principal": data.get("cnae_fiscal_descricao"),
                "endereco": {
                    "logradouro": data.get("logradouro"),
                    "numero": data.get("numero"),
                    "complemento": data.get("complemento"),
                    "bairro": data.get("bairro"),
                    "municipio": data.get("municipio"),
                    "uf": data.get("uf"),
                    "cep": data.get("cep")
                },
                "capital_social": data.get("capital_social"),
                "porte": data.get("porte"),
                "natureza_juridica": data.get("natureza_juridica"),
                "fonte": source,
                "data_consulta": datetime.now().isoformat()
            }
        else:  # receita_ws
            return {
                "cnpj": data.get("cnpj"),
                "razao_social": data.get("nome"),
                "nome_fantasia": data.get("fantasia"),
                "situacao": data.get("situacao"),
                "data_abertura": data.get("abertura"),
                "cnae_principal": data.get("atividade_principal", [{}])[0].get("text"),
                "endereco": {
                    "logradouro": data.get("logradouro"),
                    "numero": data.get("numero"),
                    "complemento": data.get("complemento"),
                    "bairro": data.get("bairro"),
                    "municipio": data.get("municipio"),
                    "uf": data.get("uf"),
                    "cep": data.get("cep")
                },
                "capital_social": data.get("capital_social"),
                "porte": data.get("porte"),
                "natureza_juridica": data.get("natureza_juridica"),
                "fonte": source,
                "data_consulta": datetime.now().isoformat()
            }
    
    async def cross_reference_bids(self, limit: int = 100) -> Dict:
        """
        Cruzar propostas/bids com dados da Receita Federal
        """
        # Busca bids recentes sem validação de CNPJ
        bids = await self.prisma.bid.find_many(
            where={"cnpjValidated": False},
            take=limit,
            include={"organization": True}
        )
        
        results = {
            "total_processados": len(bids),
            "validados": 0,
            "invalidos": 0,
            "erros": 0,
            "detalhes": []
        }
        
        # Extrai CNPJs únicos
        unique_cnpjs = list(set([bid.cnpj for bid in bids if bid.cnpj]))
        
        if unique_cnpjs:
            # Valida CNPJs em lote
            validation_results = await self.validate_cnpj_batch(unique_cnpjs)
            
            # Atualiza cada bid com os dados validados
            for bid in bids:
                clean_cnpj = self.clean_cnpj(bid.cnpj)
                
                if clean_cnpj and clean_cnpj in validation_results:
                    cnpj_data = validation_results[clean_cnpj]
                    
                    # Salva dados validados
                    await self.save_validated_cnpj(bid.organizationId, cnpj_data)
                    
                    # Marca CNPJ como validado
                    await self.prisma.bid.update(
                        where={"id": bid.id},
                        data={"cnpjValidated": True}
                    )
                    
                    results["validados"] += 1
                    results["detalhes"].append({
                        "bid_id": bid.id,
                        "cnpj": clean_cnpj,
                        "razao_social": cnpj_data.get("razao_social"),
                        "situacao": cnpj_data.get("situacao"),
                        "valido": True
                    })
                else:
                    # CNPJ inválido
                    await self.prisma.bid.update(
                        where={"id": bid.id},
                        data={"cnpjValidated": True, "cnpjInvalid": True}
                    )
                    
                    results["invalidos"] += 1
                    results["detalhes"].append({
                        "bid_id": bid.id,
                        "cnpj": bid.cnpj,
                        "valido": False
                    })
        
        return results
    
    async def save_validated_cnpj(self, organization_id: str, cnpj_data: Dict):
        """Salva dados validados do CNPJ"""
        # Implementar salvamento em tabela específica
        # Pode ser uma nova tabela ou campo JSON na organização
        pass
    
    async def check_company_situation(self, cnpj: str) -> Dict:
        """
        Verifica situação cadastral da empresa
        Retorna alertas se houver problemas
        """
        validation = await self.validate_single_cnpj(None, cnpj)
        
        if not validation:
            return {"status": "not_found", "alerts": ["CNPJ não encontrado na base da Receita Federal"]}
        
        alerts = []
        
        # Verifica situação cadastral
        situacao = validation.get("situacao", "").upper()
        if "BAIXADA" in situacao:
            alerts.append("Empresa baixada da Receita Federal")
        elif "INAPTA" in situacao:
            alerts.append("Empresa inapta")
        elif "SUSPENSA" in situacao:
            alerts.append("Empresa com situação suspensa")
        
        # Verifica data de abertura muito recente
        data_abertura = validation.get("data_abertura")
        if data_abertura:
            try:
                # Converte string para data
                if len(data_abertura) == 10:  # Formato DD/MM/AAAA
                    day, month, year = map(int, data_abertura.split("/"))
                    abertura_date = datetime(year, month, day)
                    days_since_open = (datetime.now() - abertura_date).days
                    
                    if days_since_open < 30:
                        alerts.append("Empresa aberta há menos de 30 dias")
                    elif days_since_open < 90:
                        alerts.append("Empresa aberta há menos de 90 dias")
                        
            except:
                pass
        
        return {
            "status": "active" if not alerts else "warning",
            "data": validation,
            "alerts": alerts
        }


# Função para executar como cron job
async def run_cnpj_validation():
    """Executa validação de CNPJs como job agendado"""
    validator = CNPJValidator()
    
    try:
        await validator.connect()
        result = await validator.cross_reference_bids(limit=500)
        logger.info(f"Validação CNPJ concluída: {result}")
        
        # Envia alertas se houver muitos CNPJs inválidos
        if result["invalidos"] > result["validados"] * 0.1:
            logger.warning(f"Alta taxa de CNPJs inválidos: {result['invalidos']}/{result['total_processados']}")
        
    finally:
        await validator.disconnect()


if __name__ == "__main__":
    asyncio.run(run_cnpj_validation())
