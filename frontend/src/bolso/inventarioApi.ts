import { useCallback, useEffect, useRef, useState } from 'react'
import { ErroDeLeitura } from './leitura'
import { tokenAtual } from './sessao'

// API do inventário (/api/inventario/...), com o token da pessoa. Diferente das telas do financeiro, aqui se grava,
// e só no banco do app.

export type EstadoRodada = 'livre' | 'minha' | 'minha_concluida' | 'ocupada' | 'concluida' | 'bloqueada'
export type Rodada = 1 | 2 | 3
export type Local = {
  id: number
  nome: string
  area: string
  posicao: string
  itens: number
  rodadas: Partial<Record<Rodada, EstadoRodada>>
  minhas: Partial<Record<Rodada, number>>
}
export type ItemContado = {
  id: number
  codigo: string
  descricao: string
  fornecedor: string
  fora_da_lista: boolean
  quantidade: number | null
}
export type Contagem = { id: number; local: string; rodada: Rodada; concluida: boolean; itens: ItemContado[] }
export type Situacao = 'andamento' | 'bateu' | 'conferir' | 'conferido' | 'tres_diferentes'
export type Resultado = {
  inventario: { nome: string; aberto: boolean; saldo_periodo: string; saldo_em: string | null }
  locais: number
  locais_prontos: number
  itens: {
    id: number
    local: string
    codigo: string
    descricao: string
    fora_da_lista: boolean
    contagens: (number | null)[]
    final: number | null
    situacao: Situacao
    situacao_nome: string
  }[]
  produtos: {
    codigo: string
    descricao: string
    contado: number | null
    saldo: number | null
    desvio: number | null
    sem_omie: boolean
    locais: string[]
  }[]
  nao_contados: { codigo: string; descricao: string; saldo: number }[]
  contagens: { id: number; local: string; rodada: Rodada; pessoa: string; concluida: boolean }[]
}
export type PessoaLiberada = { email: string; nome: string; responsavel: boolean; ativo: boolean }

export const NOME_DA_RODADA: Record<Rodada, string> = { 1: '1ª contagem', 2: '2ª contagem', 3: 'Conferência' }

async function chamar(caminho: string, metodo = 'GET', corpo?: unknown) {
  const arquivo = corpo instanceof FormData
  let r: Response
  try {
    r = await fetch(`/api/inventario/${caminho}`, {
      method: metodo,
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${tokenAtual()}`,
        ...(corpo !== undefined && !arquivo ? { 'Content-Type': 'application/json' } : {}),
      },
      body: corpo === undefined ? undefined : arquivo ? corpo : JSON.stringify(corpo),
    })
  } catch {
    throw new ErroDeLeitura('Sem conexão. Confira o sinal e tente de novo.', 0)
  }
  if (!r.ok) {
    const erro = await r.json().catch(() => ({}))
    throw new ErroDeLeitura(erro.detail || 'O app não respondeu. Tente de novo.', r.status)
  }
  return r
}

export const pedir = async <T>(caminho: string, metodo = 'GET', corpo?: unknown): Promise<T> =>
  (await chamar(caminho, metodo, corpo)).json()

export async function baixarPlanilha() {
  const blob = await (await chamar('resultado/planilha/')).blob()
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = `inventario-${new Date().toLocaleDateString('sv')}.xlsx`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}

export function useInventario<T>(caminho: string) {
  const [estado, definir] = useState<{ dados?: T; erro?: string }>({})
  const recarregar = useCallback(
    () =>
      pedir<T>(caminho)
        .then((dados) => definir({ dados }))
        .catch((e: Error) => definir((a) => ({ dados: a.dados, erro: e.message }))),
    [caminho],
  )
  useEffect(() => {
    recarregar()
  }, [recarregar])
  return { ...estado, recarregar, definir }
}

// ---------- O que foi digitado e ainda não chegou ao servidor ----------
// Fica guardado no aparelho até o servidor confirmar: sinal ruim no estoque não perde contagem.

const lerPendentes = (chave: string): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(chave) || '{}')
  } catch {
    return {}
  }
}

export function useGravacao(contagem: number) {
  const chave = `inventario-pendente-${contagem}`
  const pendentes = useRef<Record<string, string>>(lerPendentes(chave))
  const enviando = useRef<Promise<void> | null>(null)
  const espera = useRef(0)
  const [quantos, definirQuantos] = useState(Object.keys(pendentes.current).length)
  const [erro, definirErro] = useState('')

  const guardar = useCallback(() => {
    definirQuantos(Object.keys(pendentes.current).length)
    try {
      if (Object.keys(pendentes.current).length) localStorage.setItem(chave, JSON.stringify(pendentes.current))
      else localStorage.removeItem(chave)
    } catch {
      /* sem armazenamento: vale o que está na memória */
    }
  }, [chave])

  // envia tudo o que falta; quem chama de novo durante o envio espera o mesmo e depois manda o que sobrou
  const enviar = useCallback(async (): Promise<void> => {
    clearTimeout(espera.current)
    if (enviando.current) await enviando.current.catch(() => {})
    const lote = { ...pendentes.current }
    if (!Object.keys(lote).length) return
    enviando.current = pedir(`contagens/${contagem}/quantidades/`, 'PUT', { quantidades: lote })
      .then(() => {
        for (const [id, valor] of Object.entries(lote)) if (pendentes.current[id] === valor) delete pendentes.current[id]
        definirErro('')
        guardar()
      })
      .catch((e: Error) => {
        definirErro(e.message)
        throw e
      })
      .finally(() => {
        enviando.current = null
      })
    return enviando.current
  }, [contagem, guardar])

  const mudar = useCallback(
    (itens: Record<string, string>) => {
      Object.assign(pendentes.current, itens)
      guardar()
      clearTimeout(espera.current)
      espera.current = window.setTimeout(() => enviar().catch(() => {}), 700)
    },
    [enviar, guardar],
  )

  useEffect(() => {
    const tentar = () => enviar().catch(() => {})
    const relogio = window.setInterval(tentar, 10_000)
    window.addEventListener('online', tentar)
    document.addEventListener('visibilitychange', tentar)
    tentar()
    return () => {
      clearInterval(relogio)
      window.removeEventListener('online', tentar)
      document.removeEventListener('visibilitychange', tentar)
      tentar() // saiu da tela antes do tempo de espera
    }
  }, [enviar])

  return { quantos, erro, mudar, enviar, iniciais: pendentes }
}
