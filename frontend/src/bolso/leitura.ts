import { useCallback, useEffect, useState } from 'react'
import { lembrado, lembrar, tokenAtual } from './sessao'

// Leitura do financeiro pelo servidor do app (/api/financeiro/...), com o token da pessoa. Só GET.

export class ErroDeLeitura extends Error {
  status: number
  constructor(mensagem: string, status: number) {
    super(mensagem)
    this.status = status
  }
}

export function enderecoDe(caminho: string, params: Record<string, string | string[] | number | undefined> = {}) {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    // vazio também vai: "linha=" pede a linha sem código no financeiro (sem ele, viria o painel inteiro)
    if (v === undefined) continue
    for (const item of Array.isArray(v) ? v : [v]) p.append(k, String(item))
  }
  const consulta = p.toString()
  return `/api/financeiro/${caminho}${consulta ? `?${consulta}` : ''}`
}

export async function ler<T>(endereco: string): Promise<T> {
  const r = await fetch(endereco, { headers: { Authorization: `Bearer ${tokenAtual()}` }, cache: 'no-store' })
  const corpo = await r.json().catch(() => ({}))
  if (r.status === 404 && /matches the given query/.test(corpo.detail ?? '')) throw new ErroDeLeitura('Sem dados deste período no financeiro.', 404)
  if (!r.ok) throw new ErroDeLeitura(corpo.detail || 'Não foi possível ler do financeiro.', r.status)
  return corpo as T
}

export function useLeitura<T>(endereco: string | null) {
  const [estado, definir] = useState<{ dados?: T; erro?: string; carregando: boolean }>(() => ({
    dados: endereco ? (lembrado(endereco) as T | undefined) : undefined,
    carregando: !!endereco && !lembrado(endereco),
  }))
  const [vez, definirVez] = useState(0)
  useEffect(() => {
    if (!endereco) return
    let ativo = true
    const guardado = lembrado(endereco) as T | undefined
    definir({ dados: guardado, carregando: !guardado })
    ler<T>(endereco)
      .then((dados) => {
        lembrar(endereco, dados)
        if (ativo) definir({ dados, carregando: false })
      })
      .catch((e: Error) => ativo && definir((a) => ({ dados: a.dados, erro: e.message, carregando: false })))
    return () => {
      ativo = false
    }
  }, [endereco, vez])
  const recarregar = useCallback(() => definirVez((v) => v + 1), [])
  return { ...estado, recarregar }
}
