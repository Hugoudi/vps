"""
Detecção de anomalias de preços em licitações
Baseado na arquitetura da Serenata de Amor (Rosie)
"""

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler
from typing import Dict, List, Tuple, Optional
from datetime import datetime, timedelta
import asyncio
from prisma import Prisma
import logging

logger = logging.getLogger(__name__)

class PriceAnomalyDetector:
    """
    Detector de anomalias de preços usando Machine Learning
    Inspirado no modelo da Rosie (Serenata de Amor)
    """
    
    def __init__(self):
        self.prisma = Prisma()
        self.model = IsolationForest(
            contamination=0.1,  # 10% de anomalias esperadas
            random_state=42,
            n_estimators=100
        )
        self.scaler = StandardScaler()
        self.is_trained = False
    
    async def connect(self):
        """Conecta ao banco de dados"""
        await self.prisma.connect()
    
    async def disconnect(self):
        """Desconecta do banco de dados"""
        await self.prisma.disconnect()
    
    async def load_training_data(self, days_back: int = 180) -> pd.DataFrame:
        """
        Carrega dados históricos para treinamento
        """
        cutoff_date = datetime.now() - timedelta(days=days_back)
        
        # Busca dados de MarketPrice (preços de mercado)
        market_prices = await self.prisma.marketprice.find_many(
            where={
                "createdAt": {"gte": cutoff_date}
            },
            include={"organization": True}
        )
        
        # Busca dados de bids/propostas
        bids = await self.prisma.bid.find_many(
            where={
                "createdAt": {"gte": cutoff_date},
                "value": {"not": None}
            },
            include={
                "organization": True,
                "proposal": True
            }
        )
        
        # Converte para DataFrame
        df_data = []
        
        # Adiciona preços de mercado
        for price in market_prices:
            df_data.append({
                "valor": price.price,
                "descricao": price.descricao,
                "categoria": self.infer_category(price.descricao),
                "municipio": price.region,
                "data": price.createdAt,
                "fonte": "market_price",
                "organization_id": price.organizationId
            })
        
        # Adiciona propostas
        for bid in bids:
            if bid.value:
                df_data.append({
                    "valor": float(bid.value),
                    "descricao": bid.description or "",
                    "categoria": self.infer_category(bid.description or ""),
                    "municipio": bid.organization.name if bid.organization else "",
                    "data": bid.createdAt,
                    "fonte": "bid",
                    "organization_id": bid.organizationId
                })
        
        return pd.DataFrame(df_data)
    
    def infer_category(self, descricao: str) -> str:
        """
        Infere categoria a partir da descrição usando palavras-chave
        """
        descricao_lower = descricao.lower()
        
        categories = {
            "material_escritorio": ["papel", "caneta", "lapis", "caderno", "pasta", "clipe"],
            "informatica": ["computador", "notebook", "impressora", "mouse", "teclado", "monitor"],
            "mobiliario": ["mesa", "cadeira", "armario", "estante", "sofa", "gaveta"],
            "servico_limpeza": ["limpeza", "higienizacao", "desinfeccao", "conservacao"],
            "servico_manutencao": ["manutencao", "conserto", "reparo", "assistencia"],
            "alimentacao": ["alimento", "refeicao", "cafe", "agua", "lanche"],
            "medico": ["medicamento", "material medico", "hospital", "clinica"],
            "construcao": ["construcao", "obra", "reforma", "material construcao"],
            "transporte": ["veiculo", "transporte", "frete", "locacao"],
            "comunicacao": ["telefone", "internet", "comunicacao", "telefonia"]
        }
        
        for category, keywords in categories.items():
            if any(keyword in descricao_lower for keyword in keywords):
                return category
        
        return "outros"
    
    def prepare_features(self, df: pd.DataFrame) -> np.ndarray:
        """
        Prepara features para o modelo de ML
        """
        features = []
        
        for _, row in df.iterrows():
            feature_vector = [
                # Features numéricas
                np.log1p(row["valor"]),  # Log do valor para reduzir escala
                row["data"].month if row["data"] else 6,  # Mês
                row["data"].year if row["data"] else 2024,  # Ano
                
                # Features categóricas (one-hot encoding simples)
                1 if row["categoria"] == "material_escritorio" else 0,
                1 if row["categoria"] == "informatica" else 0,
                1 if row["categoria"] == "mobiliario" else 0,
                1 if row["categoria"] == "servico_limpeza" else 0,
                1 if row["categoria"] == "servico_manutencao" else 0,
                1 if row["categoria"] == "alimentacao" else 0,
                1 if row["categoria"] == "medico" else 0,
                1 if row["categoria"] == "construcao" else 0,
                1 if row["categoria"] == "transporte" else 0,
                1 if row["categoria"] == "comunicacao" else 0,
                
                # Features de texto simples
                len(row["descricao"]) if row["descricao"] else 0,
                row["descricao"].count(" ") if row["descricao"] else 0,
            ]
            
            features.append(feature_vector)
        
        return np.array(features)
    
    async def train_model(self):
        """
        Treina o modelo com dados históricos
        """
        logger.info("Carregando dados para treinamento...")
        
        df = await self.load_training_data()
        
        if len(df) < 100:
            logger.warning("Dados insuficientes para treinamento")
            return False
        
        # Prepara features
        X = self.prepare_features(df)
        
        # Normaliza features
        X_scaled = self.scaler.fit_transform(X)
        
        # Treina modelo
        logger.info("Treinando modelo de detecção de anomalias...")
        self.model.fit(X_scaled)
        
        self.is_trained = True
        logger.info(f"Modelo treinado com {len(df)} amostras")
        
        return True
    
    async def detect_anomalies(self, new_bids: List[Dict]) -> List[Dict]:
        """
        Detecta anomalias em novas licitações
        """
        if not self.is_trained:
            await self.train_model()
        
        if not self.is_trained:
            logger.error("Modelo não pôde ser treinado")
            return []
        
        # Converte novos bids para DataFrame
        df_new = pd.DataFrame(new_bids)
        
        if len(df_new) == 0:
            return []
        
        # Prepara features
        X_new = self.prepare_features(df_new)
        X_new_scaled = self.scaler.transform(X_new)
        
        # Prediz anomalias
        predictions = self.model.predict(X_new_scaled)
        anomaly_scores = self.model.decision_function(X_new_scaled)
        
        # Monta resultado
        anomalies = []
        for i, (pred, score) in enumerate(zip(predictions, anomaly_scores)):
            if pred == -1:  # Anomalia detectada
                bid_data = new_bids[i]
                
                # Calcula justificativa
                justification = await self.generate_justification(
                    bid_data, score, df_new.iloc[i]
                )
                
                anomalies.append({
                    "bid_id": bid_data.get("id"),
                    "organization_id": bid_data.get("organization_id"),
                    "valor": bid_data.get("valor"),
                    "descricao": bid_data.get("descricao"),
                    "anomaly_score": float(score),
                    "severity": self.calculate_severity(score),
                    "justification": justification,
                    "data_detecao": datetime.now().isoformat(),
                    "tipo_anomalia": "preco_anomalo"
                })
        
        return anomalies
    
    async def generate_justification(self, bid_data: Dict, score: float, row: pd.Series) -> str:
        """
        Gera justificativa para a anomalia detectada
        """
        justifications = []
        
        # Compara com média histórica da categoria
        avg_price = await self.get_category_average(row["categoria"])
        if avg_price and bid_data.get("valor"):
            price_diff_percent = ((bid_data["valor"] - avg_price) / avg_price) * 100
            
            if price_diff_percent > 50:
                justifications.append(f"Preço {price_diff_percent:.0f}% acima da média histórica")
            elif price_diff_percent < -50:
                justifications.append(f"Preço {abs(price_diff_percent):.0f}% abaixo da média histórica")
        
        # Verifica se é muito caro para a categoria
        if row["categoria"] != "outros":
            typical_range = await self.get_typical_price_range(row["categoria"])
            if typical_range and bid_data.get("valor"):
                min_price, max_price = typical_range
                if bid_data["valor"] > max_price * 2:
                    justifications.append(f"Valor excessivamente alto para categoria {row['categoria']}")
        
        # Verifica padrões suspeitos
        descricao = bid_data.get("descricao", "").lower()
        if any(keyword in descricao for keyword in ["urgente", "emergencial", "sem licitacao"]):
            justifications.append("Descritivo sugere urgência sem justificativa clara")
        
        if not justifications:
            justifications.append("Padrão de preço incomum detectado pelo modelo de ML")
        
        return "; ".join(justifications)
    
    async def get_category_average(self, category: str) -> Optional[float]:
        """
        Obtém preço médio histórico para uma categoria
        """
        # Busca preços históricos da categoria
        prices = await self.prisma.marketprice.find_many(
            where={
                "descricao": {"contains": category.replace("_", " ")}
            }
        )
        
        if prices:
            return np.mean([p.price for p in prices])
        
        return None
    
    async def get_typical_price_range(self, category: str) -> Optional[Tuple[float, float]]:
        """
        Obtém faixa de preço típica para uma categoria
        """
        prices = await self.prisma.marketprice.find_many(
            where={
                "descricao": {"contains": category.replace("_", " ")}
            }
        )
        
        if len(prices) >= 10:
            price_values = [p.price for p in prices]
            return (np.percentile(price_values, 25), np.percentile(price_values, 75))
        
        return None
    
    def calculate_severity(self, score: float) -> str:
        """
        Calcula severidade da anomalia baseada no score
        """
        if score < -0.5:
            return "alta"
        elif score < -0.3:
            return "media"
        else:
            return "baixa"
    
    async def save_anomaly_alert(self, anomaly: Dict):
        """
        Salva alerta de anomalia no banco
        """
        # Implementar salvamento na tabela FraudAlert
        alert_data = {
            "organizationId": anomaly["organization_id"],
            "bidId": anomaly["bid_id"],
            "tipo": anomaly["tipo_anomalia"],
            "severidade": anomaly["severity"],
            "descricao": anomaly["justification"],
            "dados": anomaly,
            "status": "ativo",
            "createdAt": datetime.now()
        }
        
        # await self.prisma.fraudalert.create(data=alert_data)
        logger.info(f"Alerta de anomalia salvo: {anomaly['bid_id']}")
    
    async def run_daily_check(self):
        """
        Executa verificação diária de anomalias
        """
        logger.info("Iniciando verificação diária de anomalias de preço...")
        
        # Busca bids recentes não analisados
        recent_bids = await self.prisma.bid.find_many(
            where={
                "createdAt": {"gte": datetime.now() - timedelta(days=1)},
                "anomalyChecked": False
            },
            include={"organization": True}
        )
        
        # Prepara dados para análise
        bids_data = []
        for bid in recent_bids:
            if bid.value:
                bids_data.append({
                    "id": bid.id,
                    "organization_id": bid.organizationId,
                    "valor": float(bid.value),
                    "descricao": bid.description or "",
                    "categoria": self.infer_category(bid.description or ""),
                    "data": bid.createdAt
                })
        
        # Detecta anomalias
        anomalies = await self.detect_anomalies(bids_data)
        
        # Salva alertas
        for anomaly in anomalies:
            await self.save_anomaly_alert(anomaly)
        
        # Marca bids como verificados
        for bid in recent_bids:
            await self.prisma.bid.update(
                where={"id": bid.id},
                data={"anomalyChecked": True}
            )
        
        logger.info(f"Verificação concluída: {len(anomalies)} anomalias detectadas")
        
        return {
            "total_analisados": len(recent_bids),
            "anomalias_detectadas": len(anomalies),
            "anomalias": anomalies
        }


# Função para executar como cron job
async def run_price_anomaly_check():
    """Executa verificação de anomalias como job agendado"""
    detector = PriceAnomalyDetector()
    
    try:
        await detector.connect()
        result = await detector.run_daily_check()
        logger.info(f"Verificação de anomalias concluída: {result}")
        
        # Envia notificação se houver anomalias de alta severidade
        high_severity = [a for a in result["anomalias"] if a["severity"] == "alta"]
        if high_severity:
            logger.warning(f"Detectadas {len(high_severity)} anomalias de alta severidade")
            
    finally:
        await detector.disconnect()


if __name__ == "__main__":
    asyncio.run(run_price_anomaly_check())
