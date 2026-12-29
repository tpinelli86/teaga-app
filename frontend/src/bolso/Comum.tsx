import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from 'react'
import './inventario.css'
import { iniciais } from './formato'
import { Medidor } from './Graficos'
import { entrar, sair, useSessao, type Aba, type Perfil } from './sessao'

// ---------- Abas embaixo (só para quem entrou) ----------

const ICONES: Record<Aba | 'portfolio', ReactNode> = {
  portfolio: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  dre: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  orcamento: (
    <>
      <rect x="3" y="5" width="18" height="15" rx="2" />
      <path d="M3 10h18M8 15h3" />
    </>
  ),
  metas: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.5" />
    </>
  ),
  vendas: <path d="M3 17l6-6 4 4 8-8M15 7h6v6" />,
  estoque: (
    <>
      <path d="M3 8l9-5 9 5v8l-9 5-9-5z" />
      <path d="M3 8l9 5 9-5M12 13v8" />
    </>
  ),
  comites: (
    <>
      <circle cx="8" cy="8" r="3" />
      <circle cx="16" cy="8" r="3" />
      <path d="M2 20c0-3.3 2.7-6 6-6s6 2.7 6 6M12 15.5A6 6 0 0 1 22 20" />
    </>
  ),
  inventario: (
    <>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 2.5h6v3H9zM8.5 13l2.5 2.5 4.5-5" />
    </>
  ),
}

export const NOMES_DAS_ABAS: Record<Aba | 'portfolio', string> = {
  portfolio: 'Portfólio',
  dre: 'DRE',
  orcamento: 'Orçamento',
  metas: 'Metas',
  vendas: 'Vendas',
  estoque: 'Estoque',
  comites: 'Comitês',
  inventario: 'Inventário',
}

// ---------- Abas por perfil (desenho aprovado em 18/12/2026) ----------
// As telas continuam as mesmas (as do financeiro, liberadas por /app/bolso/eu/); as abas de baixo as agrupam:
// - quem vê o financeiro (visão completa): Portfólio · Estoque · Vendas (+ Metas) · Resultado (DRE, Orçamento,
//   Projetos) · Comitês; os pedidos de venda ficam dentro do Estoque, como antes;
// - os demais: os pedidos de venda ganham a aba Pedidos; o vendedor tem "Minha meta" (meta e as vendas dele).

export type Grupo = 'portfolio' | 'estoque' | 'assistente' | 'pedidos' | 'meta' | 'vendas' | 'resultado' | 'comites' | 'inventario'

export const NOMES_DOS_GRUPOS: Record<Grupo, string> = {
  portfolio: 'Portfólio',
  estoque: 'Estoque',
  assistente: 'Assistente',
  pedidos: 'Pedidos',
  meta: 'Minha meta',
  vendas: 'Vendas',
  resultado: 'Resultado',
  comites: 'Comitês',
  inventario: 'Inventário',
}

const ICONES_DOS_GRUPOS: Record<Grupo, ReactNode> = {
  portfolio: ICONES.portfolio,
  estoque: ICONES.estoque,
  assistente: <path d="M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15.5l-1.9-4.6L5.5 9l4.6-1.4zM19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" />,
  pedidos: (
    <>
      <path d="M6 3h9l4 4v14H6z" />
      <path d="M15 3v4h4M9 12h7M9 16h5" />
    </>
  ),
  meta: ICONES.metas,
  vendas: ICONES.vendas,
  resultado: ICONES.dre,
  comites: ICONES.comites,
  inventario: ICONES.inventario,
}

type PerfilDasAbas = Pick<Perfil, 'abas' | 'vendas_proprias' | 'projetos' | 'assistente'>

// Assistente numa aba para quem vende ou atende (vendedor, assistente de vendas, técnico); quem vê o Resultado
// (Direção, gestor comercial) abre pelo botão do topo, para não passar de 5 abas.
export function assistenteNaAba(perfil: PerfilDasAbas) {
  return !!perfil.assistente?.ligado && !perfil.abas.includes('dre') && !perfil.abas.includes('orcamento')
}

export const RASCUNHO_DO_ASSISTENTE = 'assistente-pergunta'

// Atalho da ficha do produto: abre o assistente já com a pergunta escrita
export function perguntarAoAssistente(pergunta: string) {
  try {
    sessionStorage.setItem(RASCUNHO_DO_ASSISTENTE, pergunta)
  } catch {
    /* sem armazenamento: abre vazio */
  }
  window.location.hash = '#/assistente'
}

// pedidos de venda numa aba própria para quem não tem a visão completa (a DRE só vai para ela)
export function pedidosAParte(perfil: PerfilDasAbas) {
  // o técnico (só a parte técnica) não vê pedido de ninguém: a aba ficaria vazia
  return perfil.abas.includes('estoque') && !perfil.abas.includes('dre') && !perfil.assistente?.so_tecnico
}

export function gruposDe(perfil: PerfilDasAbas): Grupo[] {
  const tem = (a: Aba) => perfil.abas.includes(a)
  const grupos: Grupo[] = ['portfolio']
  if (tem('estoque')) grupos.push('estoque')
  if (assistenteNaAba(perfil)) grupos.push('assistente')
  if (pedidosAParte(perfil)) grupos.push('pedidos')
  if (tem('metas') || tem('vendas')) grupos.push(perfil.vendas_proprias ? 'meta' : 'vendas')
  if (tem('dre') || tem('orcamento')) grupos.push('resultado')
  if (tem('comites')) grupos.push('comites')
  if (tem('inventario')) grupos.push('inventario') // temporário
  return grupos
}

// As partes de cada grupo, na ordem da troca no topo; só as que a pessoa vê
export type Parte = { nome: string; link: string; aba: Aba; caminho?: (c?: string) => boolean }

export function partesDe(grupo: Grupo, perfil: PerfilDasAbas): Parte[] {
  const tem = (a: Aba) => perfil.abas.includes(a)
  const projetos = (c?: string) => !!c?.startsWith('projetos')
  const lista: Record<Grupo, (Parte | false)[]> = {
    portfolio: [],
    estoque: [tem('estoque') && { nome: 'Estoque', link: '#/estoque', aba: 'estoque' }],
    assistente: [],
    pedidos: [tem('estoque') && { nome: 'Pedidos', link: '#/pedidos', aba: 'estoque' }],
    meta: [
      tem('metas') && { nome: 'Meta', link: '#/metas', aba: 'metas' },
      tem('vendas') && { nome: 'Minhas vendas', link: '#/vendas', aba: 'vendas' },
    ],
    vendas: [
      tem('vendas') && { nome: 'Vendas', link: '#/vendas', aba: 'vendas' },
      tem('metas') && { nome: 'Metas', link: '#/metas', aba: 'metas' },
    ],
    resultado: [
      tem('dre') && { nome: 'DRE', link: '#/dre', aba: 'dre' },
      tem('orcamento') && { nome: 'Orçamento', link: '#/orcamento', aba: 'orcamento', caminho: (c) => !projetos(c) },
      tem('orcamento') && perfil.projetos && { nome: 'Projetos', link: '#/orcamento/projetos', aba: 'orcamento', caminho: projetos },
    ],
    comites: [tem('comites') && { nome: 'Comitês', link: '#/comites', aba: 'comites' }],
    inventario: [tem('inventario') && { nome: 'Inventário', link: '#/inventario', aba: 'inventario' }],
  }
  return lista[grupo].filter((p): p is Parte => !!p)
}

// Em que grupo está a tela aberta (para acender a aba e escrever o título)
export function grupoDaTela(
  tela: Aba | 'pedidos' | 'assistente',
  caminho: string | undefined,
  perfil: PerfilDasAbas | null,
): Grupo {
  if (tela === 'pedidos' || tela === 'assistente') return tela
  if (tela === 'estoque') return perfil && pedidosAParte(perfil) && caminho?.startsWith('pedido/') ? 'pedidos' : 'estoque'
  if (tela === 'dre' || tela === 'orcamento') return 'resultado'
  if (tela === 'metas' || tela === 'vendas') return perfil?.vendas_proprias ? 'meta' : 'vendas'
  return tela === 'inventario' ? 'inventario' : 'comites'
}

export function Abas({ atual }: { atual: Grupo }) {
  const sessao = useSessao()
  if (sessao.estado !== 'dentro') return null
  const grupos = gruposDe(sessao.perfil)
  return (
    <nav className="b-abas" aria-label="Partes do app" style={{ gridTemplateColumns: `repeat(${grupos.length}, 1fr)` }}>
      {grupos.map((g) => {
        const destino =
          g === 'portfolio' ? '#/' : g === 'assistente' ? '#/assistente' : (partesDe(g, sessao.perfil)[0]?.link ?? '#/')
        return (
          <a
            key={g}
            href={destino}
            className={`b-aba${g === atual ? ' ativa' : ''}`}
            aria-current={g === atual ? 'page' : undefined}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {ICONES_DOS_GRUPOS[g]}
            </svg>
            {NOMES_DOS_GRUPOS[g]}
          </a>
        )
      })}
    </nav>
  )
}

// Troca entre as partes do grupo, no topo da tela (só quando o grupo tem mais de uma parte para a pessoa)
export function TrocaDoGrupo({ grupo, aba, caminho }: { grupo: Grupo; aba: Aba; caminho?: string }) {
  const sessao = useSessao()
  if (sessao.estado !== 'dentro') return null
  const partes = partesDe(grupo, sessao.perfil)
  if (partes.length < 2) return null
  const atual = partes.find((p) => p.aba === aba && (!p.caminho || p.caminho(caminho))) ?? partes[0]
  return (
    <div className="v-pagina b-tela b-tela-topo">
      <Segmentado
        valor={atual.link}
        aoMudar={(link) => {
          window.location.hash = link
        }}
        opcoes={partes.map((p) => ({ valor: p.link, nome: p.nome }))}
      />
    </div>
  )
}

// ---------- Entrar / conta no topo ----------

// Botão do assistente no topo, para quem o tem liberado mas sem aba (Direção, gestor comercial)
export function BotaoAssistente() {
  const sessao = useSessao()
  if (sessao.estado !== 'dentro' || !sessao.perfil.assistente?.ligado || assistenteNaAba(sessao.perfil)) return null
  return (
    <a className="b-topo-assistente" href="#/assistente" aria-label="Assistente">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {ICONES_DOS_GRUPOS.assistente}
      </svg>
    </a>
  )
}

export function BotaoConta() {
  const sessao = useSessao()
  const [aberto, definirAberto] = useState(false)
  if (sessao.estado === 'carregando' || sessao.estado === 'desligado') return null
  if (sessao.estado !== 'dentro') {
    return (
      <a className="b-entrar" href="#/entrar">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
        </svg>
        Entrar
      </a>
    )
  }
  return (
    <div className="b-conta">
      <button className="b-avatar" onClick={() => definirAberto((a) => !a)} aria-expanded={aberto} aria-label="Sua conta">
        {iniciais(sessao.perfil.nome) || '•'}
      </button>
      {aberto && (
        <div className="b-conta-menu" role="menu">
          <strong>{sessao.perfil.nome}</strong>
          <span>{sessao.perfil.email}</span>
          {sessao.perfil.abas.includes('inventario') && (
            <a role="menuitem" className="v-botao secundario" href="#/inventario" onClick={() => definirAberto(false)}>
              Inventário
            </a>
          )}
          <button
            role="menuitem"
            className="v-botao secundario"
            onClick={() => {
              definirAberto(false)
              sair().then(() => (window.location.hash = '#/'))
            }}
          >
            Sair
          </button>
        </div>
      )}
    </div>
  )
}

export function TelaEntrar() {
  const sessao = useSessao()
  const [indo, definirIndo] = useState(false)
  useEffect(() => {
    if (sessao.estado === 'dentro') window.location.hash = `#/${sessao.perfil.abas[0]}`
  }, [sessao])
  // volta para a tela que pediu o login (DRE, Metas…); do "Entrar" do topo, para o portfólio
  const voltarPara = window.location.hash.startsWith('#/entrar') ? '#/' : window.location.hash || '#/'
  return (
    <main className="b-entrada">
      <img src="/marca/teaga-horizontal-fundo-escuro.png" alt="Grupo Teagá" />
      {sessao.estado === 'sem_acesso' ? (
        <>
          <p>{sessao.mensagem}</p>
          <p className="b-entrada-nota">Peça acesso à Controladoria. O portfólio continua aberto sem login.</p>
          <button className="v-botao secundario" onClick={() => sair()}>
            Entrar com outra conta
          </button>
        </>
      ) : sessao.estado === 'desligado' ? (
        <p>O login ainda não está ligado neste endereço.</p>
      ) : (
        <>
          <p>Entre com a conta da empresa para ver os números a que você tem acesso no financeiro.</p>
          <button
            className="b-ms"
            disabled={indo || sessao.estado === 'carregando'}
            onClick={() => {
              definirIndo(true)
              entrar(voltarPara).catch(() => definirIndo(false))
            }}
          >
            <span className="b-ms-logo" aria-hidden="true">
              <i style={{ background: '#f25022' }} />
              <i style={{ background: '#7fba00' }} />
              <i style={{ background: '#00a4ef' }} />
              <i style={{ background: '#ffb900' }} />
            </span>
            {indo ? 'Abrindo a Microsoft…' : 'Entrar com Microsoft'}
          </button>
          <p className="b-entrada-nota">O portfólio continua aberto sem login.</p>
        </>
      )}
      <a href="#/" className="b-entrada-voltar">
        Voltar ao portfólio
      </a>
    </main>
  )
}

// Cartão do inventário na abertura do portfólio: só para quem está liberado.
export function CartaoInventario() {
  const sessao = useSessao()
  if (sessao.estado !== 'dentro' || !sessao.perfil.abas.includes('inventario')) return null
  return (
    <a className="b-inv-cartao" href="#/inventario">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {ICONES.inventario}
      </svg>
      <span>
        <strong>Inventário</strong>
        <small>{sessao.perfil.inventario?.nome ?? 'Ainda sem lista carregada'}</small>
      </span>
      <span aria-hidden="true">›</span>
    </a>
  )
}

// Telas com login: sem sessão, leva para o "Entrar"; sem a aba no perfil, explica.
export function ComLogin({ aba, children }: { aba: Aba; children: ReactNode }) {
  const sessao = useSessao()
  if (sessao.estado === 'carregando') return <Carregando />
  if (sessao.estado !== 'dentro') return <TelaEntrar />
  if (!sessao.perfil.abas.includes(aba)) return <Aviso texto={aba === 'inventario' ? 'Sua conta não está liberada para o inventário. Peça ao responsável.' : 'Seu perfil no financeiro não tem acesso a esta tela.'} />
  return <>{children}</>
}

// A aba Assistente não é uma leitura do financeiro: quem a libera é o campo `assistente` do /eu (papel no financeiro);
// o Vendas confere de novo a cada mensagem.
export function ComLoginDoAssistente({ children }: { children: ReactNode }) {
  const sessao = useSessao()
  if (sessao.estado === 'carregando') return <Carregando />
  if (sessao.estado !== 'dentro') return <TelaEntrar />
  if (!sessao.perfil.assistente?.ligado) return <Aviso texto="Seu perfil no financeiro não tem acesso ao assistente." />
  return <>{children}</>
}

// "Perguntar ao assistente" na ficha do produto, para quem tem o assistente
export function AtalhoDoAssistente({ codigo, nome }: { codigo?: string; nome: string }) {
  const sessao = useSessao()
  if (sessao.estado !== 'dentro' || !sessao.perfil.assistente?.ligado) return null
  const produto = codigo ? `${codigo} (${nome})` : nome
  const pergunta = sessao.perfil.assistente.so_tecnico
    ? `Sobre o ${produto}: `
    : `Preço, estoque e prazo do ${produto} para o cliente `
  return (
    <button type="button" className="b-faixa-link b-atalho-assistente" onClick={() => perguntarAoAssistente(pergunta)}>
      Perguntar ao assistente ›
    </button>
  )
}

// ---------- Peças das telas ----------

export function Carregando() {
  return (
    <div className="b-carregando" role="status" aria-label="Carregando">
      <div className="b-kpis">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="b-kpi b-pulsa" />
        ))}
      </div>
      <div className="b-pulsa b-bloco" />
    </div>
  )
}

export function Aviso({ texto, tentar }: { texto: string; tentar?: () => void }) {
  return (
    <div className="b-aviso">
      <p>{texto}</p>
      {tentar && (
        <button className="v-botao secundario" onClick={tentar}>
          Tentar de novo
        </button>
      )}
    </div>
  )
}

export type Tom = 'bom' | 'ruim' | undefined

// Cartão de número (guia de UX, igual ao Vendas): rótulo pequeno, número grande, linha de contexto e, quando há
// meta, o medidor fino (barra = quanto foi, traço verde = onde deveria estar). "heroi": o número da tela, em azul.
export function Kpi({
  rotulo,
  valor,
  nota,
  tom,
  medidor,
  heroi,
  children,
}: {
  rotulo: string
  valor: string
  nota?: ReactNode
  tom?: Tom
  medidor?: { fracao: number | null; marca?: number | null; estouro?: boolean }
  heroi?: boolean
  children?: ReactNode
}) {
  return (
    <div className={`b-kpi${heroi ? ' heroi' : ''}`}>
      <span className="b-rotulo">{rotulo}</span>
      <b>{valor}</b>
      {medidor && <Medidor {...medidor} claro={heroi} />}
      {nota && <span className={`b-kpi-nota${tom ? ` ${tom}` : ''}`}>{nota}</span>}
      {children}
    </div>
  )
}

// Bloco branco com título (h2) e, opcional, uma linha de explicação e ações à direita.
export function Bloco({
  titulo,
  sub,
  acoes,
  className,
  children,
}: {
  titulo?: ReactNode
  sub?: ReactNode
  acoes?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <section className={`b-cartao${className ? ` ${className}` : ''}`}>
      {(titulo || acoes) && (
        <header className="b-cartao-cab">
          <div>
            {titulo && <h2>{titulo}</h2>}
            {sub && <p>{sub}</p>}
          </div>
          {acoes}
        </header>
      )}
      {children}
    </section>
  )
}

export function Segmentado<T extends string>({
  opcoes,
  valor,
  aoMudar,
}: {
  opcoes: { valor: T; nome: string; desligado?: boolean }[]
  valor: T
  aoMudar: (v: T) => void
}) {
  return (
    <div className="b-seg" role="tablist" style={{ gridTemplateColumns: `repeat(${opcoes.length}, 1fr)` }}>
      {opcoes.map((o) => (
        <button
          key={o.valor}
          role="tab"
          aria-selected={o.valor === valor}
          className={o.valor === valor ? 'on' : ''}
          disabled={o.desligado}
          onClick={() => aoMudar(o.valor)}
        >
          {o.nome}
        </button>
      ))}
    </div>
  )
}

// Troca de mês: setas e deslizar o dedo para o lado.
export function useDeslize(anterior?: () => void, proximo?: () => void) {
  const inicio = useRef<{ x: number; y: number } | null>(null)
  return {
    onTouchStart: (e: TouchEvent) => (inicio.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }),
    onTouchEnd: (e: TouchEvent) => {
      if (!inicio.current) return
      const dx = e.changedTouches[0].clientX - inicio.current.x
      const dy = e.changedTouches[0].clientY - inicio.current.y
      inicio.current = null
      if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return
      if (dx > 0) anterior?.()
      else proximo?.()
    },
  }
}

export function Mes({ titulo, anterior, proximo }: { titulo: string; anterior?: () => void; proximo?: () => void }) {
  return (
    <div className="b-mes">
      <button onClick={anterior} disabled={!anterior} aria-label="Mês anterior">
        ‹
      </button>
      <strong>{titulo}</strong>
      <button onClick={proximo} disabled={!proximo} aria-label="Próximo mês">
        ›
      </button>
    </div>
  )
}

// Menu que sobe de baixo.
export function Folha({ titulo, aoFechar, children }: { titulo: string; aoFechar: () => void; children: ReactNode }) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && aoFechar()
    document.addEventListener('keydown', tecla)
    document.body.classList.add('b-sem-rolagem')
    return () => {
      document.removeEventListener('keydown', tecla)
      document.body.classList.remove('b-sem-rolagem')
    }
  }, [aoFechar])
  return (
    <div className="b-folha-fundo" onClick={aoFechar}>
      <div className="b-folha" role="dialog" aria-modal="true" aria-label={titulo} onClick={(e) => e.stopPropagation()}>
        <div className="b-folha-pega" aria-hidden="true" />
        <div className="b-folha-topo">
          <strong>{titulo}</strong>
          <button onClick={aoFechar} aria-label="Fechar">
            ×
          </button>
        </div>
        <div className="b-folha-corpo">{children}</div>
      </div>
    </div>
  )
}

export function Chip({
  children,
  ativo,
  aoTocar,
  aoRemover,
}: {
  children: ReactNode
  ativo?: boolean
  aoTocar?: () => void
  aoRemover?: () => void
}) {
  return (
    <span className={`b-chip${ativo ? ' ativo' : ''}`}>
      <button onClick={aoTocar} disabled={!aoTocar}>
        {children}
      </button>
      {aoRemover && (
        <button className="b-chip-x" onClick={aoRemover} aria-label={`Tirar ${String(children)}`}>
          ×
        </button>
      )}
    </span>
  )
}

// De quando é o dado e qual budget vale: uma linha pequena, sem tirar espaço dos números.
export function Origem({ partes }: { partes: (string | null | undefined | false)[] }) {
  const texto = partes.filter(Boolean).join(' · ')
  return texto ? <p className="b-origem">{texto}</p> : null
}

export function Secao({ children }: { children: ReactNode }) {
  return <h2 className="v-secao">{children}</h2>
}

export function Lista({ itens, total }: { itens: { nome: string; valor: string }[]; total?: number | null }) {
  if (!itens.length) return <p className="v-nota">Nada neste recorte.</p>
  const maior = Math.max(...itens.map((i) => Math.abs(Number(i.valor))), 1)
  return (
    <ul className="b-rank">
      {itens.map((i) => (
        <li key={i.nome}>
          <span className="b-rank-nome">{i.nome}</span>
          <Medidor fracao={Math.abs(Number(i.valor)) / maior} />
          <span className="b-rank-valor b-num">
            {Number(i.valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })}
            {total ? <small>{Math.round((Number(i.valor) / total) * 100)}%</small> : null}
          </span>
        </li>
      ))}
    </ul>
  )
}
