import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from 'react'
import { iniciais } from './formato'
import { entrar, sair, useSessao, type Aba } from './sessao'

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

// Ordem das abas embaixo: o Estoque logo depois do Portfólio (é o que o vendedor mais abre na rua); os Comitês no fim
const ORDEM: Aba[] = ['estoque', 'dre', 'orcamento', 'metas', 'vendas', 'comites', 'inventario']

export function Abas({ atual }: { atual: Aba | 'portfolio' }) {
  const sessao = useSessao()
  if (sessao.estado !== 'dentro') return null
  const todas: (Aba | 'portfolio')[] = ['portfolio', ...ORDEM.filter((a) => sessao.perfil.abas.includes(a))]
  // oito abas não cabem em 375 px: para quem já tem sete, o inventário fica no cartão da abertura e no menu da conta
  const abas = todas.length > 7 ? todas.filter((a) => a !== 'inventario') : todas
  return (
    <nav className="b-abas" aria-label="Partes do app" style={{ gridTemplateColumns: `repeat(${abas.length}, 1fr)` }}>
      {abas.map((aba) => (
        <a
          key={aba}
          href={aba === 'portfolio' ? '#/' : `#/${aba}`}
          className={`b-aba${aba === atual ? ' ativa' : ''}`}
          aria-current={aba === atual ? 'page' : undefined}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            {ICONES[aba]}
          </svg>
          {NOMES_DAS_ABAS[aba]}
        </a>
      ))}
    </nav>
  )
}

// ---------- Entrar / conta no topo ----------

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

export function Kpi({ rotulo, valor, nota, tom }: { rotulo: string; valor: string; nota?: string; tom?: Tom }) {
  return (
    <div className="b-kpi">
      <span className="b-rotulo">{rotulo}</span>
      <b>{valor}</b>
      {nota && <span className={`b-kpi-nota${tom ? ` ${tom}` : ''}`}>{nota}</span>}
    </div>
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

// Barra de quanto foi usado; a marca verde é onde deveria estar.
export function Barra({ fracao, marca, estouro }: { fracao: number | null; marca?: number | null; estouro?: boolean }) {
  const largura = Math.max(0, Math.min(1, fracao ?? 0)) * 100
  return (
    <div className={`b-barra${estouro ? ' estouro' : ''}`}>
      <i style={{ width: `${largura}%` }} />
      {marca !== undefined && marca !== null && <span style={{ left: `${Math.min(1, marca) * 100}%` }} />}
    </div>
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
    <ul className="b-lista">
      {itens.map((i) => (
        <li key={i.nome}>
          <div className="b-lista-cab">
            <span>{i.nome}</span>
            <span className="b-num">
              {Number(i.valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })}
              {total ? <small> · {Math.round((Number(i.valor) / total) * 100)}%</small> : null}
            </span>
          </div>
          <Barra fracao={Math.abs(Number(i.valor)) / maior} />
        </li>
      ))}
    </ul>
  )
}
