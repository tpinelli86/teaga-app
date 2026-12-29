import type { SupabaseClient } from '@supabase/supabase-js'
import { useSyncExternalStore } from 'react'

// Login Microsoft do "Financeiro no bolso": o mesmo Supabase do financeiro (provedor Microsoft, contas da empresa).
// O endereço e a chave pública vêm do servidor do app (/api/bolso/configuracao/) e são feitos para ficar no navegador.
// O token da pessoa vai junto em cada leitura; quem decide o que ela vê é o financeiro (abas em /app/bolso/eu/).

export type Aba = 'dre' | 'orcamento' | 'metas' | 'vendas' | 'estoque' | 'comites' | 'inventario'

export type Perfil = {
  nome: string
  email: string
  abas: Aba[]
  vendas_proprias: boolean
  projetos: boolean // vê a aba Projetos do financeiro (empresas por projeto)
  comites?: { projetos: boolean; sop: boolean } // quais comitês fechados vê (Etapa 4)
  assistente?: { ligado: boolean; so_tecnico: boolean } // aba Assistente (18/12/2026): quem o financeiro libera
  anos: number[] // anos orçamentários do financeiro, do mais recente
  ano_padrao: number
  inventario?: { responsavel: boolean; nome: string | null } // inventário de estoque (temporário): lista própria do app
}

export type Sessao =
  | { estado: 'carregando' }
  | { estado: 'desligado' } // login não configurado neste ambiente: o app é só o portfólio
  | { estado: 'fora' }
  | { estado: 'sem_acesso'; mensagem: string; email?: string }
  | { estado: 'dentro'; perfil: Perfil }

let sessao: Sessao = { estado: 'carregando' }
let cliente: SupabaseClient | null = null
let token: string | null = null
const ouvintes = new Set<() => void>()
const VOLTAR = 'bolso-voltar-para'

function mudar(nova: Sessao) {
  sessao = nova
  ouvintes.forEach((f) => f())
}

export const tokenAtual = () => token

export function useSessao(): Sessao {
  return useSyncExternalStore(
    (f) => {
      ouvintes.add(f)
      return () => ouvintes.delete(f)
    },
    () => sessao,
  )
}

// O inventário tem lista própria de liberados: quem conta pode não ter cadastro no financeiro.
async function lerInventario(): Promise<Perfil | null> {
  try {
    const r = await fetch('/api/inventario/eu/', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
    if (!r.ok) return null
    const eu = await r.json()
    if (!eu.liberado) return null
    return {
      nome: eu.nome || eu.email,
      email: eu.email,
      abas: ['inventario'],
      vendas_proprias: false,
      projetos: false,
      anos: [],
      ano_padrao: new Date().getFullYear(),
      inventario: { responsavel: eu.responsavel, nome: eu.inventario },
    }
  } catch {
    return null
  }
}

async function carregarPerfil() {
  const lendo = lerInventario()
  // na tela do inventário, não espera o financeiro (que pode estar acordando) para deixar a pessoa contar
  if (window.location.hash.startsWith('#/inventario')) {
    const so = await lendo
    if (so) mudar({ estado: 'dentro', perfil: so })
  }
  await carregarDoFinanceiro(lendo)
}

async function carregarDoFinanceiro(lendo: Promise<Perfil | null>) {
  const recusar = async (nova: Sessao) => {
    const so = await lendo
    mudar(so ? { estado: 'dentro', perfil: so } : nova)
  }
  try {
    const r = await fetch('/api/financeiro/app/bolso/eu/', {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    })
    const corpo = await r.json().catch(() => ({}))
    if (r.ok) {
      const perfil = corpo as Perfil
      const so = await lendo
      if (so) perfil.inventario = so.inventario
      if (so) perfil.abas = [...perfil.abas, 'inventario']
      if (perfil.abas.length) mudar({ estado: 'dentro', perfil })
      else await recusar({ estado: 'sem_acesso', email: perfil.email, mensagem: 'Seu perfil no financeiro ainda não tem nenhuma destas telas.' })
    } else if (r.status === 401 || r.status === 403) {
      await recusar({ estado: 'sem_acesso', mensagem: corpo.detail || 'Você entrou com a Microsoft, mas ainda não tem acesso ao financeiro.' })
    } else {
      await recusar({ estado: 'sem_acesso', mensagem: corpo.detail || 'O financeiro não respondeu. Tente de novo em instantes.' })
    }
  } catch {
    await recusar({ estado: 'sem_acesso', mensagem: 'Sem conexão com o financeiro. Confira o sinal e tente de novo.' })
  }
}

export async function iniciarSessao() {
  try {
    const config = await fetch('/api/bolso/configuracao/', { cache: 'no-store' }).then((r) => r.json())
    if (!config.ligado) return mudar({ estado: 'desligado' })
    // a biblioteca do login só é baixada onde o login está ligado (o portfólio aberto continua leve)
    const { createClient } = await import('@supabase/supabase-js')
    // PKCE: a volta do login traz ?code= (não mexe no #/ das telas) e o Supabase troca pelo token aqui no aparelho
    cliente = createClient(config.supabase_url, config.supabase_chave_publica, {
      auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  } catch {
    return mudar({ estado: 'desligado' })
  }
  const { data } = await cliente.auth.getSession()
  token = data.session?.access_token ?? null
  cliente.auth.onAuthStateChange((evento, nova) => {
    const antes = token
    token = nova?.access_token ?? null
    if (evento === 'SIGNED_OUT') mudar({ estado: 'fora' })
    else if (token && !antes) carregarPerfil()
  })
  limparEndereco()
  if (token) await carregarPerfil()
  else mudar({ estado: 'fora' })
}

// Depois do login: tira o ?code= do endereço e volta para a tela de onde a pessoa saiu.
function limparEndereco() {
  const url = new URL(window.location.href)
  if (!url.searchParams.has('code') && !url.searchParams.has('error')) return
  let voltar = '#/'
  try {
    voltar = sessionStorage.getItem(VOLTAR) || '#/'
    sessionStorage.removeItem(VOLTAR)
  } catch {
    /* sem armazenamento: volta para o início */
  }
  window.history.replaceState(null, '', `${url.pathname}${voltar}`)
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}

export async function entrar(voltarPara = '#/') {
  if (!cliente) return
  try {
    sessionStorage.setItem(VOLTAR, voltarPara)
  } catch {
    /* segue sem lembrar a tela */
  }
  await cliente.auth.signInWithOAuth({
    provider: 'azure',
    options: { scopes: 'email', redirectTo: `${window.location.origin}/portfolio/` },
  })
}

export async function sair() {
  esquecerLeituras()
  token = null
  // encerra no Supabase; sem resposta de lá, apaga ao menos a sessão guardada neste aparelho
  const resultado = await cliente?.auth.signOut().catch((erro: Error) => ({ error: erro }))
  if (resultado?.error) await cliente?.auth.signOut({ scope: 'local' })
  mudar({ estado: 'fora' })
}

// Leituras guardadas só na memória, enquanto o app está aberto (trocar de mês e voltar fica instantâneo).
// Nada vai para o disco: fechou o app ou saiu, sumiu.
const memoria = new Map<string, unknown>()
export const lembrar = (chave: string, valor: unknown) => memoria.set(chave, valor)
export const lembrado = (chave: string) => memoria.get(chave)
export const esquecerLeituras = () => memoria.clear()
