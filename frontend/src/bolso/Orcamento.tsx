import { lazy, Suspense, useState } from 'react'
import { Aviso, Bloco, Carregando, Chip, Folha, Kpi, Origem } from './Comum'
import { GraficoColunas } from './Graficos'
import { MESES, MESES_CURTOS, moeda, moedaCheia, num, pct, quando, type Valor } from './formato'
import { enderecoDe, useLeitura } from './leitura'
import { useSessao } from './sessao'
import { carregarParte } from '../vitrine/versao'
import './orcamento.css'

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

// Medidor do orçamento: 100% da trilha = o orçado; azul = gasto (vermelho quando passa do orçado), azul claro = pedidos
// de compra em aberto (comprometido), traço verde = onde o ano deveria estar. Sem orçado, a trilha é o próprio gasto.
function MedidorDoGasto({ gasto, comprometido, orcado, marca }: { gasto: number; comprometido: number; orcado: number; marca: number | null }) {
  const g = Math.max(0, gasto)
  const c = Math.max(0, comprometido)
  const base = orcado > 0 ? orcado : g + c || 1
  const ate = (v: number) => `${Math.min(1, v / base) * 100}%`
  return (
    <span className={`o-medidor${orcado > 0 && g > orcado ? ' estouro' : ''}`} aria-hidden="true">
      {c > 0 && <i className="comprometido" style={{ width: ate(g + c) }} />}
      <i className="gasto" style={{ width: ate(g) }} />
      {marca !== null && orcado > 0 && <b style={{ left: `${Math.max(0, Math.min(1, marca)) * 100}%` }} />}
    </span>
  )
}

function LegendaDoMedidor({ comMarca }: { comMarca: boolean }) {
  return (
    <div className="g-legenda o-legenda">
      <span>
        <i className="g-chave" aria-hidden="true" />
        Gasto
      </span>
      <span>
        <i className="g-chave o-chave-comprometido" aria-hidden="true" />
        Comprometido
      </span>
      <span>
        <i className="g-chave alerta" aria-hidden="true" />
        Acima do orçado
      </span>
      {comMarca && (
        <span>
          <i className="g-chave o-chave-marca" aria-hidden="true" />
          Onde o ano deveria estar
        </span>
      )}
    </div>
  )
}

type Item = Soma & Record<string, Valor>

// quanto do orçado já foi gasto (como o cartão "Gasto" do topo: só o gasto; o comprometido aparece à parte)
const usoDe = (i: Soma) => {
  const orcado = num(i.orcado) ?? 0
  return orcado ? (num(i.realizado) ?? 0) / orcado : null
}

function Linhas({ itens, marca, nome, aoTocar }: {
  itens: Item[]
  marca: number | null
  nome: (i: Item) => string
  aoTocar?: (nome: string) => void
}) {
  if (!itens.length) return <p className="v-nota">Nada neste recorte.</p>
  return (
    <ul className="o-linhas">
      {itens.map((i) => {
        const real = num(i.realizado) ?? 0
        const orcado = num(i.orcado) ?? 0
        const comprometido = num(i.provisao) ?? 0
        const uso = usoDe(i)
        const acima = uso !== null && uso > 1
        const rotulo = nome(i)
        return (
          <li key={rotulo}>
            <button className="b-lista-botao o-linha" onClick={aoTocar ? () => aoTocar(rotulo) : undefined} disabled={!aoTocar}>
              <span className="o-linha-nome">{rotulo}</span>
              <span className={`b-num o-linha-pct${acima ? ' ruim' : ''}`}>
                {acima && <em className="o-acima">acima</em>}
                {uso === null ? moeda(real) : pct(uso)}
              </span>
              <MedidorDoGasto gasto={real} comprometido={comprometido} orcado={orcado} marca={marca} />
              <span className="o-linha-valores">
                {orcado ? `${moeda(real)} de ${moeda(orcado)}` : 'sem orçado'}
              </span>
              <span className="o-linha-valores o-linha-comprometido">{comprometido ? `${moeda(comprometido)} comprometido` : ''}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

// Por área: quem mais usou o orçado primeiro (as estouradas no alto); sem orçado vai para o fim, na ordem em que veio.
const peloUso = <T extends Soma>(itens: T[]) => [...itens].sort((a, b) => (usoDe(b) ?? -1) - (usoDe(a) ?? -1))
const quantasAcima = (itens: Soma[]) => itens.filter((i) => (usoDe(i) ?? 0) > 1).length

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

// eixo do gráfico: curto ("300 mil", "1,2 mi")
function eixo(n: number) {
  const a = Math.abs(n)
  const sinal = n < 0 ? '−' : ''
  if (a >= 1e6) return `${sinal}${(a / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} mi`
  if (a >= 1e3) return `${sinal}${Math.round(a / 1e3)} mil`
  return `${sinal}${Math.round(a)}`
}

// Por mês: coluna = gasto e comprometido do mês, traço verde = orçado; a coluna que passou do orçado fica vermelha e
// a dica diz "acima do orçado".
function Meses({ por_mes, comOrcado }: { por_mes: Painel['por_mes']; comOrcado: boolean }) {
  return (
    <GraficoColunas
      titulo="Gasto e comprometido por mês contra o orçado"
      rotulos={por_mes.map((m) => MESES_CURTOS[m.mes - 1])}
      series={[
        { nome: 'Gasto e comprometido', tipo: 'barra', valores: por_mes.map((m) => num(m.real) ?? 0) },
        ...(comOrcado ? [{ nome: 'Orçado', tipo: 'marca' as const, valores: por_mes.map((m) => num(m.orcado)) }] : []),
      ]}
      formatar={moeda}
      formatarEixo={eixo}
      alerta={comOrcado ? (i) => ((num(por_mes[i].real) ?? 0) > (num(por_mes[i].orcado) ?? 0) ? 'Acima do orçado' : null) : undefined}
      extra={(i) =>
        num(por_mes[i].provisao) ? (
          <span>
            Do total, comprometido
            <em>{moeda(por_mes[i].provisao)}</em>
          </span>
        ) : null
      }
    />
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

// caminho "projetos" abre a parte Projetos (escolhida na troca do Resultado, no topo); "projetos/<empresa>/<código>"
// abre direto o projeto (vindo do comitê de Projetos)
export function TelaOrcamento({ caminho }: { caminho?: string }) {
  const sessao = useSessao()
  const [, empresa, codigo] = caminho?.startsWith('projetos/') ? caminho.split('/') : []
  const comProjetos = sessao.estado === 'dentro' && sessao.perfil.projetos
  if (!comProjetos || !caminho?.startsWith('projetos')) return <Gastos />
  return (
    <Suspense fallback={<Carregando />}>
      <Projetos empresaInicial={empresa} abrir={codigo} />
    </Suspense>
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
            <Kpi
              heroi
              rotulo="Gasto"
              valor={moeda(p.realizado)}
              medidor={
                num(p.orcado)
                  ? { fracao: (num(p.realizado) ?? 0) / (num(p.orcado) ?? 1), marca, estouro: (num(p.realizado) ?? 0) > (num(p.orcado) ?? 0) }
                  : undefined
              }
              nota={num(p.orcado) ? `${pct((num(p.realizado) ?? 0) / (num(p.orcado) ?? 1))} do orçado de ${moeda(p.orcado)}` : undefined}
            />
            <Kpi rotulo={filtros.meses.length ? 'Orçado no período' : 'Orçado no ano'} valor={moeda(p.orcado)} />
            <Kpi rotulo="Comprometido" valor={moeda(p.provisao)} nota="pedidos de compra em aberto" />
            <Kpi
              rotulo="Saldo"
              valor={moeda(saldo)}
              nota={saldo !== null && saldo < 0 ? 'acima do orçado' : 'orçado − gasto − comprometido'}
              tom={saldo !== null && saldo < 0 ? 'ruim' : undefined}
            />
          </div>
          {!dados.com_orcado && <p className="v-nota">Ano anterior ao do budget: aparece o gasto, sem orçado.</p>}
          <Bloco titulo="Por mês" sub={dados.com_orcado ? 'Gasto e comprometido de cada mês contra o orçado do mês.' : 'Gasto e comprometido de cada mês.'}>
            <Meses por_mes={dados.por_mes} comOrcado={dados.com_orcado} />
          </Bloco>
          <div className="b-duas">
            <Bloco
              titulo="Por área"
              sub={
                dados.com_orcado
                  ? `${quantasAcima(dados.por_area)} de ${dados.por_area.length} acima do orçado. Toque para ver fornecedores e pedidos.`
                  : 'Toque para ver fornecedores e pedidos.'
              }
            >
              <LegendaDoMedidor comMarca={marca !== null} />
              <Linhas
                itens={peloUso(dados.por_area)}
                marca={marca}
                nome={(i) => String(i.area)}
                aoTocar={(area) => definirDetalhe({ titulo: area, areas: [area], area })}
              />
            </Bloco>
            <Bloco titulo="Por linha da DRE" sub="Na ordem da DRE. Toque para ver fornecedores e pedidos.">
              <LegendaDoMedidor comMarca={marca !== null} />
              <Linhas
                itens={naOrdemDaDre(dados)}
                marca={marca}
                nome={(i) => String(i.categoria)}
                aoTocar={(nome) => {
                  const linha = dados.matriz.flatMap((g) => g.linhas).find((l) => l.nome === nome)?.linha
                  if (linha !== undefined) definirDetalhe({ titulo: nome, linha })
                }}
              />
            </Bloco>
          </div>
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
