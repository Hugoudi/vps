/**
 * Validador de CNPJ - Validação e cruzamento com APIs governamentais
 * Baseado na arquitetura da Base dos Dados, implementado em Node.js
 */

import { NextRequest } from 'next/server'

export interface CNPJData {
  cnpj: string
  razao_social: string
  nome_fantasia?: string
  situacao: string
  data_abertura?: string
  cnae_principal?: string
  endereco?: {
    logradouro?: string
    numero?: string
    complemento?: string
    bairro?: string
    municipio?: string
    uf?: string
    cep?: string
  }
  capital_social?: string
  porte?: string
  natureza_juridica?: string
  fonte: string
  data_consulta: string
}

export interface ValidationResult {
  cnpj: string
  valid: boolean
  data?: CNPJData
  source?: string
  error?: string
}

export class CNPJValidator {
  private readonly BRASIL_API_URL = 'https://brasilapi.com.br/api/cnpj/v1'
  private readonly RECEITA_WS_URL = 'https://www.receitaws.com.br/v1/cnpj'

  /**
   * Valida um único CNPJ
   */
  async validateCNPJ(cnpj: string): Promise<ValidationResult> {
    try {
      const cleanCNPJ = this.cleanCNPJ(cnpj)
      
      if (!cleanCNPJ) {
        return {
          cnpj,
          valid: false,
          error: 'CNPJ inválido - formato incorreto'
        }
      }

      if (!this.validateDigits(cleanCNPJ)) {
        return {
          cnpj,
          valid: false,
          error: 'CNPJ inválido - dígitos verificadores'
        }
      }

      // Tenta Brasil API primeiro (gratuita e rápida)
      const brasilData = await this.queryBrasilAPI(cleanCNPJ)
      if (brasilData) {
        return {
          cnpj: cleanCNPJ,
          valid: true,
          data: brasilData,
          source: 'brasil_api'
        }
      }

      // Fallback para ReceitaWS
      const receitaData = await this.queryReceitaWS(cleanCNPJ)
      if (receitaData) {
        return {
          cnpj: cleanCNPJ,
          valid: true,
          data: receitaData,
          source: 'receita_ws'
        }
      }

      return {
        cnpj: cleanCNPJ,
        valid: false,
        error: 'CNPJ não encontrado nas bases de dados'
      }

    } catch (error) {
      return {
        cnpj,
        valid: false,
        error: error instanceof Error ? error.message : 'Erro desconhecido'
      }
    }
  }

  /**
   * Valida múltiplos CNPJs em lote
   */
  async validateBatch(cnpjs: string[]): Promise<ValidationResult[]> {
    const results: ValidationResult[] = []
    
    // Processa em paralelo com limite de 10 requisições simultâneas
    const batchSize = 10
    
    for (let i = 0; i < cnpjs.length; i += batchSize) {
      const batch = cnpjs.slice(i, i + batchSize)
      const batchResults = await Promise.allSettled(
        batch.map(cnpj => this.validateCNPJ(cnpj))
      )
      
      batchResults.forEach((result, index) => {
        if (result.status === 'fulfilled') {
          results.push(result.value)
        } else {
          results.push({
            cnpj: batch[index],
            valid: false,
            error: 'Falha na validação'
          })
        }
      })
      
      // Pequeno delay entre batches
      if (i + batchSize < cnpjs.length) {
        await new Promise(resolve => setTimeout(resolve, 1000))
      }
    }
    
    return results
  }

  /**
   * Consulta Brasil API
   */
  private async queryBrasilAPI(cnpj: string): Promise<CNPJData | null> {
    try {
      const response = await fetch(`${this.BRASIL_API_URL}/${cnpj}`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'LiciteAgora-Intelligence/1.0'
        },
        signal: AbortSignal.timeout(10000)
      })

      if (!response.ok) {
        return null
      }

      const data = await response.json()
      
      return this.formatBrasilAPIData(data)
      
    } catch (error) {
      console.error('Erro na Brasil API:', error)
      return null
    }
  }

  /**
   * Consulta ReceitaWS
   */
  private async queryReceitaWS(cnpj: string): Promise<CNPJData | null> {
    try {
      const response = await fetch(`${this.RECEITA_WS_URL}/${cnpj}`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'LiciteAgora-Intelligence/1.0'
        },
        signal: AbortSignal.timeout(15000)
      })

      if (!response.ok) {
        return null
      }

      const data = await response.json()
      
      if (data.status === 'ERROR') {
        return null
      }
      
      return this.formatReceitaWSData(data)
      
    } catch (error) {
      console.error('Erro na ReceitaWS:', error)
      return null
    }
  }

  /**
   * Formata dados da Brasil API
   */
  private formatBrasilAPIData(data: any): CNPJData {
    return {
      cnpj: data.cnpj || '',
      razao_social: data.razao_social || '',
      nome_fantasia: data.nome_fantasia || '',
      situacao: data.descricao_situacao_cadastral || '',
      data_abertura: data.data_inicio_atividade || '',
      cnae_principal: data.cnae_fiscal_descricao || '',
      endereco: {
        logradouro: data.logradouro || '',
        numero: data.numero || '',
        complemento: data.complemento || '',
        bairro: data.bairro || '',
        municipio: data.municipio || '',
        uf: data.uf || '',
        cep: data.cep || ''
      },
      capital_social: data.capital_social || '',
      porte: data.porte || '',
      natureza_juridica: data.natureza_juridica || '',
      fonte: 'brasil_api',
      data_consulta: new Date().toISOString()
    }
  }

  /**
   * Formata dados da ReceitaWS
   */
  private formatReceitaWSData(data: any): CNPJData {
    const atividadePrincipal = data.atividade_principal?.[0] || {}
    
    return {
      cnpj: data.cnpj || '',
      razao_social: data.nome || '',
      nome_fantasia: data.fantasia || '',
      situacao: data.situacao || '',
      data_abertura: data.abertura || '',
      cnae_principal: atividadePrincipal.text || '',
      endereco: {
        logradouro: data.logradouro || '',
        numero: data.numero || '',
        complemento: data.complemento || '',
        bairro: data.bairro || '',
        municipio: data.municipio || '',
        uf: data.uf || '',
        cep: data.cep || ''
      },
      capital_social: data.capital_social || '',
      porte: data.porte || '',
      natureza_juridica: data.natureza_juridica || '',
      fonte: 'receita_ws',
      data_consulta: new Date().toISOString()
    }
  }

  /**
   * Limpa e formata CNPJ
   */
  private cleanCNPJ(cnpj: string): string | null {
    if (!cnpj) return null
    
    // Remove todos os caracteres não numéricos
    const numbersOnly = cnpj.replace(/\D/g, '')
    
    // Verifica se tem 14 dígitos
    if (numbersOnly.length !== 14) {
      return null
    }
    
    return numbersOnly
  }

  /**
   * Valida dígitos verificadores do CNPJ
   */
  private validateDigits(cnpj: string): boolean {
    try {
      // Primeiro dígito verificador
      const weights1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
      let sum = 0
      
      for (let i = 0; i < 12; i++) {
        sum += parseInt(cnpj[i]) * weights1[i]
      }
      
      let remainder = sum % 11
      const firstDigit = remainder < 2 ? 0 : 11 - remainder
      
      if (parseInt(cnpj[12]) !== firstDigit) {
        return false
      }
      
      // Segundo dígito verificador
      const weights2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
      sum = 0
      
      for (let i = 0; i < 13; i++) {
        sum += parseInt(cnpj[i]) * weights2[i]
      }
      
      remainder = sum % 11
      const secondDigit = remainder < 2 ? 0 : 11 - remainder
      
      return parseInt(cnpj[13]) === secondDigit
      
    } catch {
      return false
    }
  }

  /**
   * Verifica situação cadastral e gera alertas
   */
  async checkCompanySituation(cnpj: string): Promise<{
    status: 'active' | 'warning' | 'error'
    data?: CNPJData
    alerts: string[]
  }> {
    const validation = await this.validateCNPJ(cnpj)
    
    if (!validation.valid || !validation.data) {
      return {
        status: 'error',
        alerts: ['CNPJ não encontrado ou inválido']
      }
    }
    
    const alerts: string[] = []
    const situacao = validation.data.situacao?.toUpperCase() || ''
    
    // Verifica situação cadastral
    if (situacao.includes('BAIXADA')) {
      alerts.push('Empresa baixada da Receita Federal')
    } else if (situacao.includes('INAPTA')) {
      alerts.push('Empresa inapta')
    } else if (situacao.includes('SUSPENSA')) {
      alerts.push('Empresa com situação suspensa')
    } else if (situacao.includes('NULA')) {
      alerts.push('Empresa com inscrição nula')
    }
    
    // Verifica data de abertura muito recente
    if (validation.data.data_abertura) {
      const dateStr = validation.data.data_abertura
      let day = 1, month = 1, year = 1900
      
      if (dateStr.length === 10) { // Formato DD/MM/AAAA
        const parts = dateStr.split('/')
        day = parseInt(parts[0])
        month = parseInt(parts[1])
        year = parseInt(parts[2])
      } else if (dateStr.length === 8) { // Formato AAAAMMDD
        year = parseInt(dateStr.substring(0, 4))
        month = parseInt(dateStr.substring(4, 6))
        day = parseInt(dateStr.substring(6, 8))
      }
      
      const openDate = new Date(year, month - 1, day)
      const daysSinceOpen = Math.floor((Date.now() - openDate.getTime()) / (1000 * 60 * 60 * 24))
      
      if (daysSinceOpen < 30) {
        alerts.push('Empresa aberta há menos de 30 dias')
      } else if (daysSinceOpen < 90) {
        alerts.push('Empresa aberta há menos de 90 dias')
      }
    }
    
    return {
      status: alerts.length > 0 ? 'warning' : 'active',
      data: validation.data,
      alerts
    }
  }
}

export default CNPJValidator
