import { lazy, Suspense, useState } from 'react'
import { Aviso, Barra, Carregando, Chip, Folha, Kpi, Origem, Secao, Segmentado } from './Comum'
import { MESES, MESES_CURTOS, moeda, moedaCheia, num, pct, quando, type Valor } from './formato'
import { enderecoDe, useLeitura } from './leitura'
import { useSessao } from './sessao'
import { carregarParte } from '../vitrine/versao'

// Acompanhamento do orçamento de bolso: gastos realizados + comprometidos × budget vigente. É a rota da própria tela do
// financeiro (Painel de custos), com o escopo de quem pergunta aplicado lá. Filtros num menu que sobe de baixo, cada
// filtro vira etiqueta com ×, e as combinações usadas sempre ficam nos favoritos (guardados só neste aparelho).

type Soma = { real: Valor; realizado: Valor; provisao: Valor; orcado: Valor; desvio: Valor }
type Painel = {
  ano: number
  ano_escolhido: number
  com_orcado: boolean
  fonte_orcado?: string
  atualizado?: { realizado: string | null; provisoes: string | null }
  opcoes: { anos: number[]; empresas: string[]; meses: number[]; areas: string[] }
  indicadores: { periodo: Soma; acumulado: Soma }
  por_mes: (Soma & { mes: number })[]
  por_area: (Soma & { area: string })[]
  por_categoria: (Soma & { categoria: string })[]
  matriz: { grupo: string; linhas: { linha: string; nome: string }[] }[]
  ordem_das_linhas?: string[] // códigos das linhas na ordem da DRE (CMV, Sales, G&A, CapEx, sem de-para, Fora da DRE)
}

type Lancamento = { tipo: string; categoria: string; competencia: string; fornecedor: string; pedido: string; documento: string; observacao: string; valor: string }
type Lancamentos = {
  total: string
  cortado: boolean
  grupos: { empresa: string; mes: string; area: string; fornecedor: string; tipo: string; total: string; itens: Lancamento[] }[]
}

const Projetos = lazy(carregarParte(() => import('./Projetos').then((m) => ({ default: m.TelaProjetos }))))

type Filtros = { empresas: string[]; areas: string[]; meses: number[] }
type Favorito = { nome: string; filtros: Filtros }

const VAZIO: Filtros = { empresas: [], areas: [], meses: [] }
const CHAVE_FAVORITOS = 'bolso-favoritos-orcamento'

function lerFavoritos(): Favorito[] {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_FAVORITOS) || '[]')
  } catch {
    return []
  }
}

function gravarFavoritos(lista: Favorito[]) {
  try {
    localStorage.setItem(CHAVE_FAVORITOS, JSON.stringify(lista))
  } catch {
    /* sem armazenamento: os favoritos valem só agora */
  }
}

const nomeDosFiltros = (f: Filtros) =>
  [...f.empresas, ...f.areas, ...f.meses.map((m) => MESES_CURTOS[m - 1])].join(' · ') || 'Tudo'

const alternar = <T,>(lista: T[], item: T) => (lista.includes(item) ? lista.filter((x) => x !== item) : [...lista, item])

// onde o ano deveria estar: no ano corrente, a fração dos meses já passados
function marcaDoAno(ano: number, meses: number[]) {
  if (meses.length) return null
  const hoje = new Date()
  if (ano < hoje.getFullYear()) return 1
  if (ano > hoje.getFullYear()) return null
  return (hoje.getMonth() + hoje.getDate() / 31) / 12
}

function Linhas({ itens, marca, nome, aoTocar }: {
  itens: (Soma & Record<string, Valor>)[]
  marca: number | null
  nome: (i: Soma & Record<string, Valor>) => string
  aoTocar?: (nome: string) => void
}) {
  if (!itens.length) return <p className="v-nota">Nada neste recorte.</p>
  return (
    <ul className="b-lista">
      {itens.map((i) => {
        // como o cartão "Gasto" do topo: só o gasto; o comprometido aparece à parte, na linha de baixo
        const real = num(i.realizado) ?? 0
        const orcado = num(i.orcado) ?? 0
        const uso = orcado ? real / orcado : null
        const rotulo = nome(i)
        return (
          <li key={rotulo}>
            <button className="b-lista-botao" onClick={aoTocar ? () => aoTocar(rotulo) : undefined} disabled={!aoTocar}>
              <div className="b-lista-cab">
                <span>{rotulo}</span>
                <span className={`b-num${uso !== null && uso > 1 ? ' ruim' : ''}`}>
                  {uso === null ? moeda(real) : pct(uso)}
                </span>
              </div>
              <Barra fracao={uso ?? (real ? 1 : 0)} marca={marca} estouro={uso !== null && uso > 1} />
              <div className="b-lista-pe">
                <span>
                  {moeda(real)} de {moeda(orcado)}
                </span>
                {num(i.provisao) ? <span>{moeda(i.provisao)} comprometido</span> : null}
              </div>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

// Por linha da DRE: na ordem da DRE, não pelo valor; linha fora da lista vai para o fim.
function naOrdemDaDre(dados: Painel) {
  const codigo = new Map(dados.matriz.flatMap((g) => g.linhas).map((l) => [l.nome, l.linha]))
  const ordem = dados.ordem_das_linhas ?? []
  const posicao = (i: Painel['por_categoria'][number]) => {
    const p = ordem.indexOf(codigo.get(i.categoria) ?? '\u0000')
    return p === -1 ? ordem.length : p
  }
  return [...dados.por_categoria].sort((a, b) => posicao(a) - posicao(b))
}

function Meses({ por_mes }: { por_mes: Painel['por_mes'] }) {
  const maior = Math.max(...por_mes.map((m) => Math.max(num(m.real) ?? 0, num(m.orcado) ?? 0)), 1)
  return (
    <div className="b-colunas" aria-label="Gasto por mês contra o orçado">
      {por_mes.map((m) => (
        <div key={m.mes} className="b-coluna">
          <div className="b-coluna-area">
            <i className="orcado" style={{ height: `${((num(m.orcado) ?? 0) / maior) * 100}%` }} />
            <i
              className={(num(m.real) ?? 0) > (num(m.orcado) ?? 0) ? 'real ruim' : 'real'}
              style={{ height: `${((num(m.real) ?? 0) / maior) * 100}%` }}
            />
          </div>
          <span>{MESES_CURTOS[m.mes - 1]}</span>
        </div>
      ))}
    </div>
  )
}

// O que forma um valor do painel: fornecedor, mês e pedido (só o realizado detalhado e as provisões têm esse detalhe).
function DetalheDoGasto({ ano, filtros, recorte, titulo, aoFechar, aoFiltrar }: {
  ano: number
  filtros: Filtros
  recorte: { areas?: string[]; linha?: string }
  titulo: string
  aoFechar: () => void
  aoFiltrar?: () => void
}) {
  const [aberto, definirAberto] = useState<number | null>(null)
  const { dados, erro, carregando, recarregar } = useLeitura<Lancamentos>(
    enderecoDe(`acompanhamento-orcamento/${ano}/lancamentos/`, {
      empresas: filtros.empresas,
      areas: recorte.areas ?? filtros.areas,
      meses: filtros.meses.map(String),
      linha: recorte.linha,
    }),
  )
  return (
    <Folha titulo={titulo} aoFechar={aoFechar}>
      {carregando && !dados && <Carregando />}
      {erro && !dados && <Aviso texto={erro} tentar={recarregar} />}
      {dados && (
        <>
          <div className="b-destaque">
            <b className="b-num">{moeda(dados.total)}</b>
            <span>gasto e comprometido neste recorte</span>
          </div>
          {dados.grupos.length === 0 ? (
            <p className="v-nota">
              Sem lançamentos detalhados neste recorte. O realizado que veio agregado do Omie não tem fornecedor nem pedido.
            </p>
          ) : (
            <ul className="b-fornecedores">
              {dados.grupos.slice(0, 40).map((g, i) => (
                <li key={`${g.fornecedor}-${g.mes}-${g.area}-${g.tipo}`}>
                  <button onClick={() => definirAberto(aberto === i ? null : i)} aria-expanded={aberto === i}>
                    <span className="b-forn-nome">
                      <strong>{g.fornecedor === '—' ? 'Sem fornecedor informado' : g.fornecedor}</strong>
                      <small>
                        {MESES[Number(g.mes.slice(5)) - 1]} · {g.area}
                        {g.tipo === 'Provisão' && <em className="b-selo">pedido em aberto</em>}
                      </small>
                    </span>
                    <span className="b-num">{moeda(g.total)}</span>
                  </button>
                  {aberto === i && (
                    <ul className="b-itens">
                      {g.itens.map((item, j) => (
                        <li key={j}>
                          <div className="b-lista-cab">
                            <span>{item.pedido.startsWith('(') ? 'Sem pedido de compra' : `Pedido ${item.pedido}`}</span>
                            <span className="b-num">{moedaCheia(item.valor)}</span>
                          </div>
                          <small>{[item.categoria, item.documento && `doc. ${item.documento}`, item.observacao].filter(Boolean).join(' · ')}</small>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
          {dados.cortado && <p className="v-nota">Mostrando os maiores lançamentos. A lista completa está no financeiro.</p>}
          <p className="v-nota">Folha, comissões e viagens não mostram fornecedor, como no financeiro.</p>
        </>
      )}
      {aoFiltrar && (
        <button className="v-botao secundario" onClick={aoFiltrar}>
          Filtrar a tela por esta área
        </button>
      )}
    </Folha>
  )
}

// caminho "projetos/<empresa>/<código>": abre direto o projeto (vindo do comitê de Projetos)
export function TelaOrcamento({ caminho }: { caminho?: string }) {
  const sessao = useSessao()
  const [, empresa, codigo] = caminho?.startsWith('projetos/') ? caminho.split('/') : []
  const [parte, definirParte] = useState<'gastos' | 'projetos'>(caminho?.startsWith('projetos') ? 'projetos' : 'gastos')
  const comProjetos = sessao.estado === 'dentro' && sessao.perfil.projetos
  if (!comProjetos) return <Gastos />
  return (
    <>
      <div className="v-pagina b-tela b-tela-topo">
        <Segmentado
          valor={parte}
          aoMudar={definirParte}
          opcoes={[
            { valor: 'gastos', nome: 'Gastos' },
            { valor: 'projetos', nome: 'Projetos' },
          ]}
        />
      </div>
      {parte === 'gastos' ? (
        <Gastos />
      ) : (
        <Suspense fallback={<Carregando />}>
          <Projetos empresaInicial={empresa} abrir={codigo} />
        </Suspense>
      )}
    </>
  )
}

function Gastos() {
  const sessao = useSessao()
  const perfil = sessao.estado === 'dentro' ? sessao.perfil : null
  const [ano, definirAno] = useState(() => perfil?.ano_padrao ?? new Date().getFullYear())
  const [filtros, definirFiltros] = useState<Filtros>(VAZIO)
  const [rascunho, definirRascunho] = useState<Filtros>(VAZIO)
  const [abrir, definirAbrir] = useState(false)
  const [favoritos, definirFavoritos] = useState<Favorito[]>(lerFavoritos)
  const [detalhe, definirDetalhe] = useState<{ titulo: string; areas?: string[]; linha?: string; area?: string } | null>(null)
  const endereco = enderecoDe(`acompanhamento-orcamento/${ano}/`, {
    empresas: filtros.empresas,
    areas: filtros.areas,
    meses: filtros.meses.map(String),
  })
  const { dados, erro, carregando, recarregar } = useLeitura<Painel>(endereco)

  const aplicar = (f: Filtros) => {
    definirFiltros(f)
    definirAbrir(false)
  }
  const salvarFavorito = () => {
    const nome = nomeDosFiltros(rascunho)
    const lista = [{ nome, filtros: rascunho }, ...favoritos.filter((f) => f.nome !== nome)].slice(0, 8)
    definirFavoritos(lista)
    gravarFavoritos(lista)
  }
  const tirarFavorito = (nome: string) => {
    const lista = favoritos.filter((f) => f.nome !== nome)
    definirFavoritos(lista)
    gravarFavoritos(lista)
  }

  const anos = [...new Set([...(perfil?.anos ?? []), ...(dados?.opcoes.anos ?? [])])].sort((a, b) => b - a)
  const p = dados?.indicadores.periodo
  const saldo = p ? (num(p.orcado) ?? 0) - (num(p.real) ?? 0) : null
  const marca = dados ? marcaDoAno(dados.ano_escolhido, filtros.meses) : null
  const etiquetas = [
    ...filtros.empresas.map((v) => ({ v, tirar: () => definirFiltros({ ...filtros, empresas: filtros.empresas.filter((x) => x !== v) }) })),
    ...filtros.areas.map((v) => ({ v, tirar: () => definirFiltros({ ...filtros, areas: filtros.areas.filter((x) => x !== v) }) })),
    ...filtros.meses.map((m) => ({ v: MESES_CURTOS[m - 1], tirar: () => definirFiltros({ ...filtros, meses: filtros.meses.filter((x) => x !== m) }) })),
  ]

  return (
    <main className="v-pagina b-tela">
      <div className="b-filtros">
        <Chip ativo aoTocar={() => (definirRascunho(filtros), definirAbrir(true))}>
          {ano} ▾
        </Chip>
        {etiquetas.map((e) => (
          <Chip key={e.v} ativo aoRemover={e.tirar}>
            {e.v}
          </Chip>
        ))}
        <Chip aoTocar={() => (definirRascunho(filtros), definirAbrir(true))}>+ Filtro</Chip>
      </div>
      {carregando && !dados && <Carregando />}
      {erro && !dados && <Aviso texto={erro} tentar={recarregar} />}
      {dados && p && (
        <>
          <Origem
            partes={[
              quando(dados.atualizado?.realizado) && `Gasto lido ${quando(dados.atualizado?.realizado)}`,
              quando(dados.atualizado?.provisoes) && `pedidos de compra ${quando(dados.atualizado?.provisoes)}`,
              dados.com_orcado && dados.fonte_orcado && `Orçado: ${dados.fonte_orcado}`,
            ]}
          />
          <div className="b-kpis">
            <Kpi rotulo={filtros.meses.length ? 'Orçado no período' : 'Orçado no ano'} valor={moeda(p.orcado)} />
            <Kpi
              rotulo="Gasto"
              valor={moeda(p.realizado)}
              nota={num(p.orcado) ? `${pct((num(p.realizado) ?? 0) / (num(p.orcado) ?? 1))} do orçado` : undefined}
            />
            <Kpi rotulo="Comprometido" valor={moeda(p.provisao)} nota="pedidos de compra em aberto" />
            <Kpi
              rotulo="Saldo"
              valor={moeda(saldo)}
              nota={saldo !== null && saldo < 0 ? 'acima do orçado' : 'orçado − gasto − comprometido'}
              tom={saldo !== null && saldo < 0 ? 'ruim' : undefined}
            />
          </div>
          {!dados.com_orcado && <p className="v-nota">Ano anterior ao do budget: aparece o gasto, sem orçado.</p>}
          <Secao>Por mês</Secao>
          <Meses por_mes={dados.por_mes} />
          <Secao>Por área</Secao>
          <Linhas
            itens={dados.por_area}
            marca={marca}
            nome={(i) => String(i.area)}
            aoTocar={(area) => definirDetalhe({ titulo: area, areas: [area], area })}
          />
          <Secao>Por linha da DRE</Secao>
          <Linhas
            itens={naOrdemDaDre(dados)}
            marca={marca}
            nome={(i) => String(i.categoria)}
            aoTocar={(nome) => {
              const linha = dados.matriz.flatMap((g) => g.linhas).find((l) => l.nome === nome)?.linha
              if (linha !== undefined) definirDetalhe({ titulo: nome, linha })
            }}
          />
          <p className="v-nota">Toque numa área ou linha para ver fornecedores e pedidos.</p>
          {carregando && <p className="v-nota">Atualizando…</p>}
        </>
      )}
      {detalhe && (
        <DetalheDoGasto
          ano={ano}
          filtros={filtros}
          recorte={{ areas: detalhe.areas, linha: detalhe.linha }}
          titulo={detalhe.titulo}
          aoFechar={() => definirDetalhe(null)}
          aoFiltrar={
            detalhe.area && !filtros.areas.includes(detalhe.area)
              ? () => {
                  definirFiltros({ ...filtros, areas: [...filtros.areas, detalhe.area!] })
                  definirDetalhe(null)
                }
              : undefined
          }
        />
      )}
      {abrir && (
        <Folha titulo="Filtros" aoFechar={() => definirAbrir(false)}>
          {favoritos.length > 0 && (
            <>
              <span className="b-rotulo">Favoritos</span>
              <div className="b-opcoes">
                {favoritos.map((f) => (
                  <Chip key={f.nome} aoTocar={() => aplicar(f.filtros)} aoRemover={() => tirarFavorito(f.nome)}>
                    ★ {f.nome}
                  </Chip>
                ))}
              </div>
            </>
          )}
          {anos.length > 1 && (
            <>
              <span className="b-rotulo">Ano</span>
              <div className="b-opcoes">
                {anos.map((a) => (
                  <Chip key={a} ativo={a === ano} aoTocar={() => (definirAno(a), definirAbrir(false))}>
                    {a}
                  </Chip>
                ))}
              </div>
            </>
          )}
          <span className="b-rotulo">Empresa</span>
          <div className="b-opcoes">
            {(dados?.opcoes.empresas ?? []).map((e) => (
              <Chip key={e} ativo={rascunho.empresas.includes(e)} aoTocar={() => definirRascunho({ ...rascunho, empresas: alternar(rascunho.empresas, e) })}>
                {e}
              </Chip>
            ))}
          </div>
          <span className="b-rotulo">Área</span>
          <div className="b-opcoes">
            {(dados?.opcoes.areas ?? []).map((a) => (
              <Chip key={a} ativo={rascunho.areas.includes(a)} aoTocar={() => definirRascunho({ ...rascunho, areas: alternar(rascunho.areas, a) })}>
                {a}
              </Chip>
            ))}
          </div>
          <span className="b-rotulo">Meses</span>
          <div className="b-opcoes">
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <Chip key={m} ativo={rascunho.meses.includes(m)} aoTocar={() => definirRascunho({ ...rascunho, meses: alternar(rascunho.meses, m) })}>
                {MESES_CURTOS[m - 1]}
              </Chip>
            ))}
          </div>
          <div className="b-folha-acoes">
            <button className="v-botao secundario" onClick={salvarFavorito} disabled={nomeDosFiltros(rascunho) === 'Tudo'}>
              ★ Guardar nos favoritos
            </button>
            <button className="v-botao" onClick={() => aplicar(rascunho)}>
              Ver resultado
            </button>
            <button className="b-limpar" onClick={() => definirRascunho(VAZIO)}>
              Limpar filtros
            </button>
          </div>
        </Folha>
      )}
    </main>
  )
}
