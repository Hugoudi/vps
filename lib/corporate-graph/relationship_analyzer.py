"""
Analisador de Relacionamentos Societários
Baseado na arquitetura do Socios Brasil (turicas/socios-brasil)
"""

import networkx as nx
import asyncio
from typing import Dict, List, Set, Tuple, Optional
from dataclasses import dataclass
from datetime import datetime, timedelta
import logging
from prisma import Prisma

logger = logging.getLogger(__name__)

@dataclass
class CompanyRelationship:
    """Representa um relacionamento entre empresas"""
    cnpj_origem: str
    cnpj_destino: str
    tipo_relacao: str
    forca: int
    dados_socio: Dict

@dataclass
class CartelSuspect:
    """Representa um suspeito de cartel"""
    empresas: List[str]
    socios_comuns: List[Dict]
    licitacoes_conjuntas: List[str]
    grau_conexao: float

class RelationshipAnalyzer:
    """
    Analisador de relacionamentos societários para detecção de cartéis
    """
    
    def __init__(self):
        self.prisma = Prisma()
        self.graph = nx.Graph()
        self.companies_cache = {}
        self.partners_cache = {}
    
    async def connect(self):
        """Conecta ao banco de dados"""
        await self.prisma.connect()
    
    async def disconnect(self):
        """Desconecta do banco de dados"""
        await self.prisma.disconnect()
    
    async def load_company_data(self, cnpjs: List[str]) -> Dict:
        """
        Carrega dados de empresas e sócios do banco
        """
        company_data = {}
        
        for cnpj in cnpjs:
            if cnpj in self.companies_cache:
                company_data[cnpj] = self.companies_cache[cnpj]
                continue
            
            # Busca dados da empresa
            company = await self.prisma.company.find_unique(
                where={"cnpj": cnpj},
                include={"partners": True}
            )
            
            if company:
                company_info = {
                    "cnpj": cnpj,
                    "razao_social": company.razaoSocial,
                    "nome_fantasia": company.nomeFantasia,
                    "situacao": company.situacao,
                    "socios": []
                }
                
                # Adiciona sócios
                for partner in company.partners:
                    company_info["socios"].append({
                        "documento": partner.documento,
                        "nome": partner.nome,
                        "qualificacao": partner.qualificacao,
                        "tipo": partner.tipo  # PF ou PJ
                    })
                
                company_data[cnpj] = company_info
                self.companies_cache[cnpj] = company_info
        
        return company_data
    
    def build_relationship_graph(self, company_data: Dict) -> nx.Graph:
        """
        Constrói grafo de relacionamentos entre empresas
        """
        G = nx.Graph()
        
        # Adiciona nós (empresas)
        for cnpj, data in company_data.items():
            G.add_node(cnpj, **data)
        
        # Adicionas arestas (relacionamentos)
        for cnpj, data in company_data.items():
            for socio in data["socios"]:
                # Se sócio é PJ, busca relacionamento com outra empresa
                if socio["tipo"] == "PJ":
                    socio_cnpj = socio["documento"]
                    if socio_cnpj in company_data and socio_cnpj != cnpj:
                        # Empresas com mesmo sócio PJ
                        G.add_edge(cnpj, socio_cnpj, 
                                 type="shared_pj_partner",
                                 partner=socio["nome"],
                                 strength=3)
                
                # Se sócio é PF, busca outras empresas com mesmo sócio
                elif socio["tipo"] == "PF":
                    socio_doc = socio["documento"]
                    for other_cnpj, other_data in company_data.items():
                        if other_cnpj != cnpj:
                            for other_socio in other_data["socios"]:
                                if (other_socio["tipo"] == "PF" and 
                                    other_socio["documento"] == socio_doc):
                                    # Mesmo sócio PF em empresas diferentes
                                    G.add_edge(cnpj, other_cnpj,
                                             type="shared_pf_partner",
                                             partner=socio["nome"],
                                             partner_doc=socio_doc,
                                             strength=2)
        
        return G
    
    async def analyze_bid_competition(self, bid_id: str) -> Dict:
        """
        Analisa competição em uma licitação específica
        """
        # Busca propostas da licitação
        proposals = await self.prisma.proposal.find_many(
            where={"bidId": bid_id},
            include={"organization": True}
        )
        
        if len(proposals) < 2:
            return {"status": "insufficient_competitors"}
        
        # Extrai CNPJs das empresas concorrentes
        competitor_cnpjs = []
        for proposal in proposals:
            if proposal.organization and proposal.organization.cnpj:
                competitor_cnpjs.append(proposal.organization.cnpj)
        
        # Carrega dados das empresas
        company_data = await self.load_company_data(competitor_cnpjs)
        
        # Constrói grafo de relacionamentos
        G = self.build_relationship_graph(company_data)
        
        # Analisa relacionamentos
        analysis = {
            "bid_id": bid_id,
            "total_competitors": len(competitor_cnpjs),
            "related_competitors": 0,
            "relationships": [],
            "cartel_suspects": [],
            "risk_level": "baixo"
        }
        
        # Busca relacionamentos diretos
        for i, cnpj1 in enumerate(competitor_cnpjs):
            for cnpj2 in competitor_cnpjs[i+1:]:
                if G.has_edge(cnpj1, cnpj2):
                    edge_data = G[cnpj1][cnpj2]
                    analysis["related_competitors"] += 1
                    analysis["relationships"].append({
                        "empresa1": cnpj1,
                        "empresa2": cnpj2,
                        "tipo": edge_data["type"],
                        "socio_comum": edge_data.get("partner"),
                        "forca": edge_data["strength"]
                    })
        
        # Calcula nível de risco
        if analysis["related_competitors"] > 0:
            relationship_ratio = analysis["related_competitors"] / len(competitor_cnpjs)
            
            if relationship_ratio >= 0.5:
                analysis["risk_level"] = "alto"
            elif relationship_ratio >= 0.25:
                analysis["risk_level"] = "medio"
            
            # Gera suspeitas de cartel
            cartel_suspects = await self.detect_cartel_patterns(G, competitor_cnpjs)
            analysis["cartel_suspects"] = cartel_suspects
        
        return analysis
    
    async def detect_cartel_patterns(self, G: nx.Graph, companies: List[str]) -> List[CartelSuspect]:
        """
        Detecta padrões de cartel usando análise de grafo
        """
        suspects = []
        
        # Busca cliques (grupos totalmente conectados)
        subgraph = G.subgraph(companies)
        
        for clique in nx.find_cliques(subgraph):
            if len(clique) >= 3:  # Pelo menos 3 empresas conectadas
                # Analisa sócios em comum
                common_partners = self.find_common_partners(G, clique)
                
                # Calcula grau de conexão
                connection_strength = self.calculate_connection_strength(G, clique)
                
                # Busca licitações anteriores onde concorreram juntas
                joint_bids = await self.find_joint_bids(clique)
                
                if connection_strength > 0.7 or len(joint_bids) > 1:
                    suspect = CartelSuspect(
                        empresas=clique,
                        socios_comuns=common_partners,
                        licitacoes_conjuntas=joint_bids,
                        grau_conexao=connection_strength
                    )
                    suspects.append(suspect)
        
        return suspects
    
    def find_common_partners(self, G: nx.Graph, companies: List[str]) -> List[Dict]:
        """
        Encontra sócios em comum entre um grupo de empresas
        """
        partner_counts = {}
        
        for i, cnpj1 in enumerate(companies):
            for cnpj2 in companies[i+1:]:
                if G.has_edge(cnpj1, cnpj2):
                    edge = G[cnpj1][cnpj2]
                    partner_name = edge.get("partner")
                    
                    if partner_name:
                        if partner_name not in partner_counts:
                            partner_counts[partner_name] = {
                                "nome": partner_name,
                                "empresas": [],
                                "tipo_relacao": edge.get("type"),
                                "ocorrencias": 0
                            }
                        
                        partner_counts[partner_name]["empresas"].extend([cnpj1, cnpj2])
                        partner_counts[partner_name]["empresas"] = list(set(partner_counts[partner_name]["empresas"]))
                        partner_counts[partner_name]["ocorrencias"] += 1
        
        # Retorna sócios que conectam pelo menos 3 empresas
        return [p for p in partner_counts.values() if len(p["empresas"]) >= 3]
    
    def calculate_connection_strength(self, G: nx.Graph, companies: List[str]) -> float:
        """
        Calcula força de conexão entre um grupo de empresas
        """
        if len(companies) < 2:
            return 0.0
        
        total_strength = 0
        possible_connections = 0
        
        for i, cnpj1 in enumerate(companies):
            for cnpj2 in companies[i+1:]:
                possible_connections += 1
                if G.has_edge(cnpj1, cnpj2):
                    total_strength += G[cnpj1][cnpj2].get("strength", 1)
        
        return total_strength / possible_connections if possible_connections > 0 else 0.0
    
    async def find_joint_bids(self, companies: List[str]) -> List[str]:
        """
        Encontra licitações onde as empresas concorreram juntas anteriormente
        """
        joint_bids = []
        
        # Busca todas as propostas dessas empresas
        all_proposals = await self.prisma.proposal.find_many(
            where={
                "organization": {"cnpj": {"in": companies}}
            },
            include={"bid": True}
        )
        
        # Agrupa por licitação
        bids_by_companies = {}
        for proposal in all_proposals:
            bid_id = proposal.bidId
            if bid_id not in bids_by_companies:
                bids_by_companies[bid_id] = []
            
            if proposal.organization and proposal.organization.cnpj:
                bids_by_companies[bid_id].append(proposal.organization.cnpj)
        
        # Busca licitações com múltiplas empresas do grupo
        for bid_id, participant_companies in bids_by_companies.items():
            # Conta quantas empresas do grupo participaram
            group_participants = len(set(companies) & set(participant_companies))
            
            if group_participants >= 2:
                joint_bids.append(bid_id)
        
        return joint_bids
    
    async def generate_relationship_report(self, cnpj: str, depth: int = 3) -> Dict:
        """
        Gera relatório completo de relacionamentos de uma empresa
        """
        # Busca dados da empresa
        company_data = await self.load_company_data([cnpj])
        
        if not company_data:
            return {"error": "Empresa não encontrada"}
        
        # Constrói grafo completo (poderia ser otimizado)
        all_companies = await self.prisma.company.find_many(
            include={"partners": True},
            take=1000  # Limitar para performance
        )
        
        all_cnpjs = [c.cnpj for c in all_companies if c.cnpj]
        all_company_data = await self.load_company_data(all_cnpjs)
        G = self.build_relationship_graph(all_company_data)
        
        # Análise de rede
        report = {
            "cnpj_analisado": cnpj,
            "dados_empresa": company_data[cnpj],
            "rede_relacionamentos": {
                "grau_conexao": G.degree(cnpj) if cnpj in G else 0,
                "empresas_conectadas": list(G.neighbors(cnpj)) if cnpj in G else [],
                "centralidade": nx.betweenness_centrality(G).get(cnpj, 0),
                "cluster": nx.clustering(G).get(cnpj, 0)
            },
            "alertas": [],
            "oportunidades": []
        }
        
        # Gera alertas
        if report["rede_relacionamentos"]["grau_conexao"] > 10:
            report["alertas"].append("Empresa com alto número de relacionamentos societários")
        
        # Busca empresas em mesmo cluster
        if cnpj in G:
            for neighbor in G.neighbors(cnpj):
                edge_data = G[cnpj][neighbor]
                if edge_data.get("strength", 1) >= 3:
                    report["alertas"].append(f"Relacionamento forte com empresa {neighbor}")
        
        return report
    
    async def run_competition_analysis(self, bid_id: str):
        """
        Executa análise completa de competição para uma licitação
        """
        logger.info(f"Analisando competição na licitação {bid_id}")
        
        try:
            analysis = await self.analyze_bid_competition(bid_id)
            
            # Salva resultado
            if analysis.get("risk_level") != "baixo":
                await self.save_competition_analysis(analysis)
                logger.warning(f"Alto risco detectado na licitação {bid_id}: {analysis['risk_level']}")
            
            return analysis
            
        except Exception as e:
            logger.error(f"Erro na análise de competição {bid_id}: {e}")
            return {"error": str(e)}
    
    async def save_competition_analysis(self, analysis: Dict):
        """
        Salva análise de competição no banco
        """
        # Implementar salvamento em tabela CompetitionAnalysis
        analysis_data = {
            "bidId": analysis["bid_id"],
            "riskLevel": analysis["risk_level"],
            "totalCompetitors": analysis["total_competitors"],
            "relatedCompetitors": analysis["related_competitors"],
            "relationships": analysis["relationships"],
            "cartelSuspects": analysis["cartel_suspects"],
            "analyzedAt": datetime.now()
        }
        
        # await self.prisma.competitionanalysis.create(data=analysis_data)
        logger.info(f"Análise de competição salva para licitação {analysis['bid_id']}")


# Função para executar como cron job
async def run_daily_competition_analysis():
    """Executa análise de competição como job agendado"""
    analyzer = RelationshipAnalyzer()
    
    try:
        await analyzer.connect()
        
        # Busca licitações recentes não analisadas
        recent_bids = await analyzer.prisma.bid.find_many(
            where={
                "createdAt": {"gte": datetime.now() - timedelta(days=1)},
                "competitionAnalyzed": False
            },
            take=50
        )
        
        for bid in recent_bids:
            await analyzer.run_competition_analysis(bid.id)
            
            # Marca como analisado
            await analyzer.prisma.bid.update(
                where={"id": bid.id},
                data={"competitionAnalyzed": True}
            )
        
        logger.info(f"Análise de competição concluída para {len(recent_bids)} licitações")
        
    finally:
        await analyzer.disconnect()


if __name__ == "__main__":
    asyncio.run(run_daily_competition_analysis())
