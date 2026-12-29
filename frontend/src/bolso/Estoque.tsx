import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Aviso, Bloco, Carregando, Chip, Folha, Kpi, Origem, Secao, Segmentado } from './Comum'
import { quando } from './formato'
import { Medidor } from './Graficos'
import { enderecoDe, useLeitura } from './leitura'
import './estoque.css'

// Estoque e "a chegar" (Etapa 3): saldo do Omie nas bases da Autho e o que está a caminho, com a data e o cliente do
// follow-up de Compras. Só quantidades: nenhum valor em reais passa por aqui. O financeiro decide quem vê e se o nome
// do cliente aparece (o vendedor só vê os dele).

type Situacao = 'livre' | 'vendido' | 'sem_followup'

export type Chegada = {
  unidade: string
  base: string
  pedido: string
  codigo: string
  descricao: string
  fornecedor: string
  etapa: string
  quantidade: number
  pedida: number
  recebida: number
  data: string | null
  fonte_da_data: 'followup' | 'omie' | null
  situacao: Situacao
  livre: boolean
  cliente: string
  vendedor: string
  cotacao: string
  status: string
  atrasado: boolean
  comprado_como?: string
  fator?: number
}

type Followup = {
  data: string
  dias: number
  velha: boolean
  origem: string
} | null

type Cabecalho = {
  unidades: { codigo: string; nome: string }[]
  omie_lido_em: string | null
  followup: Followup
  dias_para_velho: number
}

type Resumo = Cabecalho & {
  numeros: {
    codigos_com_saldo: number
    itens_a_chegar: number
    pedidos_a_chegar: number
    chegam_em_7_dias: number
    ate: string
    atrasados: number
    nao_aprovadas?: number
  }
  chegadas: Chegada[]
  nao_aprovadas?: NaoAprovada[] // desde 02/12/2026 (D145 no financeiro); ausente na versão anterior
}

// Item de revenda em pedido de compra ainda não aprovado (em aprovação ou reprovado: o Omie não separa) ou em
// requisição: não tem data, não chega nem atrasa. Cliente e cotação vêm do follow-up quando a planilha liga o pedido.
type NaoAprovada = {
  unidade: string
  empresa: string
  base: string
  pedido: string
  etapa: string
  requisicao: boolean
  codigo: string
  descricao: string
  fornecedor: string
  quantidade: number
  previsao_omie: string | null
  cliente: string
  vendedor: string
  cotacao: string
}

type Numeros = {
  codigo: string
  descricao: string
  fisico: number
  reservado: number
  disponivel: number
  chega_livre: number
  chega_vendido: number
  proxima_livre: string | null
}

type Busca = { produtos: Numeros[]; mais: number }

type Produto = Cabecalho & {
  produto: Numeros
  por_base: {
    base: string
    unidade: string
    fisico: number
    reservado: number
    disponivel: number
  }[]
  chegadas: Chegada[]
  nao_aprovadas?: NaoAprovada[]
}

type PedidosDoCodigo = { numero: string; cliente: string; situacao: string; data: string | null }[]
type Fichas = { pedidos?: Record<string, PedidosDoCodigo> }

// ---------- Formatos ----------

const qtd = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })
export const quantidade = (n: number) => qtd.format(n)

// "2026-12-02" → "02/12" (ou "02/12/27" fora deste ano)
export function dia(iso: string | null) {
  if (!iso) return 'sem data'
  const [a, m, d] = iso.split('-')
  return a === String(new Date().getFullYear()) ? `${d}/${m}` : `${d}/${m}/${a.slice(2)}`
}

function semanaDe(iso: string) {
  const d = new Date(`${iso}T12:00:00`)
  const segunda = new Date(d)
  segunda.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return segunda.toISOString().slice(0, 10)
}

// ---------- Peças da tela (estoque.css) ----------

// Estado sempre com palavra: um marcador de cor e o nome. Verde é só o marcador (nunca texto verde sobre branco).
type TomDoEstado = 'verde' | 'azul' | 'vermelho' | 'ambar' | 'escuro' | 'vazio'

function Estado({ tom, children }: { tom: TomDoEstado; children: ReactNode }) {
  return (
    <span className={`e-estado ${tom}`}>
      <i aria-hidden="true" />
      {children}
    </span>
  )
}

// Composição numa barra só, com a legenda e os números (ex.: pedidos por situação, saldo do produto).
type ParteDaComposicao = { nome: string; valor: number; tom: TomDoEstado | 'azul-claro' | 'cinza' }

function Composicao({ partes, titulo }: { partes: ParteDaComposicao[]; titulo: string }) {
  const total = partes.reduce((s, p) => s + Math.max(0, p.valor), 0)
  return (
    <div className="e-comp">
      {total > 0 && (
        <div className="e-comp-barra" role="img" aria-label={`${titulo}: ${partes.map((p) => `${p.nome} ${quantidade(p.valor)}`).join(', ')}`}>
          {partes
            .filter((p) => p.valor > 0)
            .map((p) => (
              <i key={p.nome} className={p.tom} style={{ flexGrow: p.valor }} title={`${p.nome}: ${quantidade(p.valor)}`} />
            ))}
        </div>
      )}
      <ul className="e-comp-legenda">
        {partes.map((p) => (
          <li key={p.nome} className={p.valor > 0 ? undefined : 'zero'}>
            <i className={p.tom} aria-hidden="true" />
            <span>{p.nome}</span>
            <b>{quantidade(p.valor)}</b>
          </li>
        ))}
      </ul>
    </div>
  )
}

// Explicação recolhida: não ocupa a tela de quem já sabe.
function Ajuda({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <details className="e-ajuda">
      <summary>{titulo}</summary>
      <p>{children}</p>
    </details>
  )
}

const ROTULO: Record<Situacao, string> = {
  livre: 'Livre',
  vendido: 'Vendido',
  sem_followup: 'Sem follow-up',
}

const TOM_DA_CHEGADA: Record<Situacao, TomDoEstado> = { livre: 'verde', vendido: 'azul', sem_followup: 'vazio' }

function Etiqueta({ c }: { c: Chegada }) {
  if (c.atrasado) return <Estado tom="vermelho">Atrasado</Estado>
  return <Estado tom={TOM_DA_CHEGADA[c.situacao]}>{ROTULO[c.situacao]}</Estado>
}

function quem(c: Chegada) {
  if (c.situacao === 'livre') return 'Estoque'
  if (c.situacao === 'sem_followup') return 'Sem follow-up'
  return c.cliente || 'Já vendido'
}

// Aviso de quando é o dado: amarelo quando o follow-up passou do limite.
function DeQuando({ c }: { c: Cabecalho }) {
  const omie = quando(c.omie_lido_em)
  const f = c.followup
  if (!f) return <p className="b-recado alerta">Sem a planilha de follow-up de Compras no financeiro: as datas são as previsões do Omie.</p>
  if (f.velha)
    return (
      <p className="b-recado alerta" role="status">
        Follow-up de Compras de <b>{dia(f.data)}</b>, há {f.dias} dias. As datas podem ter mudado.
        {omie && ` Saldo do Omie ${omie}.`}
      </p>
    )
  return <Origem partes={[`Follow-up de Compras de ${dia(f.data)}`, omie && `Omie ${omie}`]} />
}

// Cabeçalho das colunas: só aparece no computador, quando a lista vira tabela (.e-larga).
function Colunas({ nomes }: { nomes: [string, string][] }) {
  return (
    <div className="e-cab" aria-hidden="true">
      {nomes.map(([classe, nome]) => (
        <span key={classe} className={`e-c-${classe}`}>
          {nome}
        </span>
      ))}
    </div>
  )
}

// Uma chegada. No celular são dois níveis (código e quantidade; destino, estado e data); no computador, dentro de
// .e-larga, as mesmas células viram colunas de tabela.
function LinhaChegada({ c, aoTocar, mostrarCodigo }: { c: Chegada; aoTocar: () => void; mostrarCodigo: boolean }) {
  return (
    <li>
      <button className="b-chegada e-linha" onClick={aoTocar}>
        <span className="e-c-cod">{mostrarCodigo ? <code>{c.codigo}</code> : <b>{dia(c.data)}</b>}</span>
        <span className="e-c-quem">
          {mostrarCodigo ? quem(c) : `${quem(c)} · ${c.unidade}`}
          <span className="e-so-celular"> · PC {c.pedido}</span>
        </span>
        <span className="e-c-pc">PC {c.pedido}</span>
        <span className="e-c-estado">
          <Etiqueta c={c} />
        </span>
        <span className="e-c-qtd">{quantidade(c.quantidade)}</span>
        {mostrarCodigo && <span className="e-c-data">{dia(c.data)}</span>}
      </button>
    </li>
  )
}

function LinhaNaoAprovada({ c, mostrarCodigo }: { c: NaoAprovada; mostrarCodigo: boolean }) {
  const para = c.cliente || (c.cotacao ? 'Já vendido' : '')
  return (
    <li>
      <div className="b-chegada b-sem-toque e-linha">
        <span className="e-c-cod">{mostrarCodigo ? <code>{c.codigo}</code> : <b>{c.requisicao ? 'Requisição' : `PC ${c.pedido}`}</b>}</span>
        <span className="e-c-quem">
          {[mostrarCodigo && (c.requisicao ? 'Requisição' : `PC ${c.pedido}`), para, c.unidade].filter(Boolean).join(' · ')}
        </span>
        <span className="e-c-estado">
          <Estado tom="ambar">{c.requisicao ? 'Requisição' : 'Não aprovada'}</Estado>
        </span>
        <span className="e-c-qtd">{quantidade(c.quantidade)}</span>
        <span className="e-c-data">sem data</span>
      </div>
    </li>
  )
}

// Compras ainda não aprovadas: à parte das chegadas, sem data (só o pedido aprovado no Omie chega).
function NaoAprovadas({
  lista,
  mostrarCodigo,
  primeiros,
  className,
}: {
  lista: NaoAprovada[]
  mostrarCodigo: boolean
  primeiros?: number
  className?: string
}) {
  const [todas, definirTodas] = useState(false)
  if (!lista.length) return null
  const resumir = !!primeiros && !todas && lista.length > primeiros
  return (
    <Bloco
      className={className}
      titulo={`Compras ainda não aprovadas · ${quantidade(lista.length)}`}
      sub="Em aprovação, reprovadas ou em requisição: sem data, não contam como a caminho."
    >
      <ul className="b-chegadas e-linhas">
        {(resumir ? lista.slice(0, primeiros) : lista).map((c, i) => (
          <LinhaNaoAprovada key={`${c.base}-${c.pedido}-${c.codigo}-${i}`} c={c} mostrarCodigo={mostrarCodigo} />
        ))}
      </ul>
      {resumir && (
        <button className="e-ver-mais" onClick={() => definirTodas(true)}>
          Ver todas as {quantidade(lista.length)}
        </button>
      )}
    </Bloco>
  )
}

function DetalheChegada({ c, aoFechar }: { c: Chegada; aoFechar: () => void }) {
  const linhas: [string, string][] = [
    [
      'Chega',
      `${dia(c.data)}${c.fonte_da_data === 'omie' ? ' (previsão do Omie)' : c.fonte_da_data === 'followup' ? ' (follow-up de Compras)' : ''}`,
    ],
    [
      'Para',
      c.situacao === 'vendido'
        ? c.cliente || 'Já vendido (cliente de outro vendedor)'
        : c.situacao === 'livre'
          ? 'Estoque (livre)'
          : 'Sem linha no follow-up: conta como livre',
    ],
    ['Quantidade', quantidade(c.quantidade)],
    ['Pedido de compra', `${c.pedido} · ${c.unidade}`],
    ['No pedido', `${quantidade(c.pedida)} pedidas, ${quantidade(c.recebida)} recebidas`],
  ]
  if (c.comprado_como) linhas.push(['Comprado como', `${c.comprado_como} (× ${quantidade(c.fator ?? 1)})`])
  if (c.fornecedor) linhas.push(['Fornecedor', c.fornecedor])
  if (c.status) linhas.push(['Status no follow-up', c.status])
  if (c.etapa) linhas.push(['Etapa no Omie', c.etapa])
  if (c.cotacao) linhas.push(['Cotação', c.cotacao])
  if (c.vendedor && c.situacao === 'vendido') linhas.push(['Vendedor', c.vendedor])
  return (
    <Folha titulo={c.codigo} aoFechar={aoFechar}>
      <p className="v-nota">{c.descricao}</p>
      <dl className="b-ficha">
        {linhas.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <a className="v-botao secundario" href={`#/estoque/${encodeURIComponent(c.codigo)}`} onClick={aoFechar}>
        Ver o produto
      </a>
    </Folha>
  )
}

// ---------- Abertura: busca, números e o que chega ----------

type Filtro = 'tudo' | 'livre' | 'vendido' | 'atrasado'

function useAtrasado<T>(valor: T, ms: number) {
  const [v, definir] = useState(valor)
  useEffect(() => {
    const t = setTimeout(() => definir(valor), ms)
    return () => clearTimeout(t)
  }, [valor, ms])
  return v
}

// Número de pedido ou cotação: só dígitos, com "/" opcional ("10534", "671/1")
const pareceNumeroDePedido = (q: string) => /^\d{3,}(\/\d*)?$/.test(q.replace(/\s/g, ''))

function PedidosDaBusca({ q, unidade }: { q: string; unidade: string }) {
  const { dados } = useLeitura<ListaDePedidos>(enderecoDe('app/bolso/estoque/pedidos/', { q, unidade }))
  if (!dados?.pedidos.length) return null
  return (
    <Bloco titulo="Pedidos de venda">
      <ul className="b-produtos e-linhas e-em-duas">
        {dados.pedidos.slice(0, 8).map((p) => (
          <LinhaPedido key={`${p.empresa}-${p.numero}`} p={p} />
        ))}
      </ul>
    </Bloco>
  )
}

function Resultados({ q, unidade }: { q: string; unidade: string }) {
  const { dados, erro, carregando, recarregar } = useLeitura<Busca>(enderecoDe('app/bolso/estoque/busca/', { q, unidade }))
  const numero = pareceNumeroDePedido(q)
  const pedidosDaBusca = numero ? <PedidosDaBusca q={q} unidade={unidade} /> : null
  if (carregando && !dados)
    return (
      <>
        {pedidosDaBusca}
        <Carregando />
      </>
    )
  if (erro && !dados) return <Aviso texto={erro} tentar={recarregar} />
  if (!dados) return null
  if (!dados.produtos.length)
    return (
      <>
        {pedidosDaBusca}
        {!numero && <Aviso texto={`Nada com "${q}" no estoque nem a caminho.`} />}
      </>
    )
  return (
    <>
      {pedidosDaBusca}
      <Bloco
        titulo={`Produtos · ${quantidade(dados.produtos.length)}${dados.mais > 0 ? '+' : ''}`}
        sub={dados.mais > 0 ? `Mais ${dados.mais} produtos: digite mais do código.` : undefined}
      >
        <ul className="b-produtos e-linhas e-em-duas">
          {dados.produtos.map((p) => (
            <li key={p.codigo}>
              <a href={`#/estoque/${encodeURIComponent(p.codigo)}`} className="b-produto e-achado">
                <span className="e-achado-txt">
                  <code>{p.codigo}</code>
                  <small>{p.descricao || '—'}</small>
                  {(p.chega_livre > 0 || p.chega_vendido > 0) && (
                    <small className="e-achado-chega">
                      {p.chega_livre > 0 && `+${quantidade(p.chega_livre)} livre${p.proxima_livre ? ` em ${dia(p.proxima_livre)}` : ''}`}
                      {p.chega_livre > 0 && p.chega_vendido > 0 && ' · '}
                      {p.chega_vendido > 0 && `${quantidade(p.chega_vendido)} já vendido a caminho`}
                    </small>
                  )}
                </span>
                <span className={`e-achado-qtd${p.disponivel > 0 ? '' : ' zero'}`}>
                  {quantidade(p.disponivel)}
                  <small>disponível</small>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </Bloco>
    </>
  )
}

// O que chega em cada semana, numa linha por semana: barra com o livre e o já vendido, atrasados em vermelho com a
// palavra. Conta itens de pedido de compra (a mesma conta dos números de cima) e leva à semana na lista.
function PorSemana({ grupos }: { grupos: { chave: string; nome: string; itens: number; livres: number }[] }) {
  const maior = Math.max(1, ...grupos.map((g) => g.itens))
  return (
    <div className="e-semanas">
      <div className="e-semanas-legenda" aria-hidden="true">
        <span>
          <i className="azul" />
          Livre
        </span>
        <span>
          <i className="azul-claro" />
          Já vendido
        </span>
        {grupos.some((g) => g.chave === 'atrasado') && (
          <span>
            <i className="vermelho" />
            Atrasado
          </span>
        )}
      </div>
      <ul>
        {grupos.map((g) => {
          const vendidos = Math.max(0, g.itens - g.livres)
          const atrasado = g.chave === 'atrasado'
          return (
            <li key={g.chave}>
              <button
                type="button"
                className={atrasado ? 'atrasado' : undefined}
                onClick={() => document.getElementById(`e-grupo-${g.chave}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                aria-label={`${g.nome}: ${g.itens} ${g.itens === 1 ? 'item' : 'itens'}, ${g.livres} livre e ${vendidos} já vendido. Ir para a lista.`}
                title={`${g.livres} livre · ${vendidos} já vendido`}
              >
                <span className="e-semana-nome">{g.nome}</span>
                <span className="e-semana-trilho" aria-hidden="true">
                  <span className="e-semana-barra" style={{ width: `${(g.itens / maior) * 100}%` }}>
                    {atrasado ? (
                      <i className="vermelho" style={{ flexGrow: 1 }} />
                    ) : (
                      <>
                        {g.livres > 0 && <i className="azul" style={{ flexGrow: g.livres }} />}
                        {vendidos > 0 && <i className="azul-claro" style={{ flexGrow: vendidos }} />}
                      </>
                    )}
                  </span>
                </span>
                <b className="e-semana-n">{quantidade(g.itens)}</b>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function Abertura({ fixa }: { fixa?: 'chegar' | 'pedidos' }) {
  const [texto, definirTexto] = useState('')
  const [unidade, definirUnidade] = useState('')
  const [filtro, definirFiltro] = useState<Filtro>('tudo')
  const [aberta, definirAberta] = useState<Chegada | null>(null)
  const [todosAtrasados, definirTodosAtrasados] = useState(false)
  const [escolhida, definirVista] = useState<'chegar' | 'pedidos'>('chegar')
  const vista = fixa ?? escolhida
  const q = useAtrasado(texto.trim(), 300)
  const buscando = q.replace(/[^0-9a-z]/gi, '').length >= 2 || q.length >= 3
  const { dados, erro, carregando, recarregar } = useLeitura<Resumo>(enderecoDe('app/bolso/estoque/', { unidade }))

  const grupos = useMemo(() => {
    const lista = (dados?.chegadas ?? []).filter((c) =>
      filtro === 'tudo' ? true : filtro === 'atrasado' ? c.atrasado : filtro === 'livre' ? c.livre : c.situacao === 'vendido',
    )
    const porGrupo = new Map<string, Chegada[]>()
    for (const c of lista) {
      const chave = c.atrasado ? 'atrasado' : c.data ? semanaDe(c.data) : 'sem-data'
      porGrupo.set(chave, [...(porGrupo.get(chave) ?? []), c])
    }
    return [...porGrupo.entries()]
  }, [dados, filtro])

  // o número do grupo conta itens de pedido (como os números de cima), não linhas: um item pode chegar em partes
  const itens = (lista: Chegada[]) => new Set(lista.map((c) => `${c.base}|${c.pedido}|${c.codigo}`)).size
  const nomeDoGrupo = (chave: string) => (chave === 'atrasado' ? 'Atrasados' : chave === 'sem-data' ? 'Sem data' : `Semana de ${dia(chave)}`)
  const PRIMEIROS_ATRASADOS = 5

  return (
    <main className="v-pagina b-tela">
      <div className="e-controles">
        <form className="v-busca b-campo" role="search" onSubmit={(e) => e.preventDefault()}>
          <input
            id="estoque-busca"
            type="search"
            inputMode="search"
            autoComplete="off"
            placeholder="Produto, código ou nº do pedido"
            aria-label="Buscar produto no estoque"
            value={texto}
            onChange={(e) => definirTexto(e.target.value)}
          />
          {texto && (
            <button type="button" onClick={() => definirTexto('')} aria-label="Limpar a busca">
              ×
            </button>
          )}
        </form>
        {dados && dados.unidades.length > 1 && (
          <div className="b-filtros" aria-label="Unidade">
            <Chip ativo={!unidade} aoTocar={() => definirUnidade('')}>
              Toda a Autho
            </Chip>
            {dados.unidades.map((u) => (
              <Chip key={u.codigo} ativo={unidade === u.codigo} aoTocar={() => definirUnidade(u.codigo)}>
                {u.nome}
              </Chip>
            ))}
          </div>
        )}
        {!buscando && !fixa && (
          <Segmentado
            opcoes={[
              { valor: 'chegar', nome: 'Estoque e a chegar' },
              { valor: 'pedidos', nome: 'Pedidos de venda' },
            ]}
            valor={vista}
            aoMudar={definirVista}
          />
        )}
      </div>
      {buscando ? (
        <Resultados q={q} unidade={unidade} />
      ) : vista === 'pedidos' ? (
        <Pedidos unidade={unidade} />
      ) : (
        <>
          {carregando && !dados && <Carregando />}
          {erro && !dados && <Aviso texto={erro} tentar={recarregar} />}
          {dados && (
            <>
              <div className="b-kpis">
                <Kpi
                  rotulo="Atrasados"
                  valor={quantidade(dados.numeros.atrasados)}
                  nota="previsão vencida"
                  tom={dados.numeros.atrasados ? 'ruim' : undefined}
                />
                <Kpi rotulo="Chegam em 7 dias" valor={quantidade(dados.numeros.chegam_em_7_dias)} nota={`até ${dia(dados.numeros.ate)}`} />
                <Kpi
                  rotulo="A chegar"
                  valor={quantidade(dados.numeros.itens_a_chegar)}
                  nota={`itens em ${quantidade(dados.numeros.pedidos_a_chegar)} pedidos`}
                />
                <Kpi
                  rotulo="Códigos com saldo"
                  valor={quantidade(dados.numeros.codigos_com_saldo)}
                  nota={unidade ? undefined : 'em todas as bases'}
                />
              </div>
              <DeQuando c={dados} />
              <div className="e-faixa">
                <h2>A chegar</h2>
                <div className="b-filtros" aria-label="Filtrar o que chega">
                  {(
                    [
                      ['tudo', 'Tudo'],
                      ['livre', 'Livre'],
                      ['vendido', 'Já vendido'],
                      ['atrasado', 'Atrasado'],
                    ] as [Filtro, string][]
                  ).map(([v, nome]) => (
                    <Chip key={v} ativo={filtro === v} aoTocar={() => definirFiltro(v)}>
                      {nome}
                    </Chip>
                  ))}
                </div>
              </div>
              <div className="e-lado">
                {grupos.length > 1 && (
                  <Bloco className="e-lateral" titulo="Por semana" sub="Itens de pedido de compra. Toque numa semana para ir até ela.">
                    <PorSemana
                      grupos={grupos.map(([chave, lista]) => ({
                        chave,
                        nome: nomeDoGrupo(chave),
                        itens: itens(lista),
                        livres: itens(lista.filter((c) => c.livre)),
                      }))}
                    />
                  </Bloco>
                )}
                <Bloco className="e-principal">
                  {!grupos.length && <Aviso texto="Nada a chegar neste recorte." />}
                  {grupos.length > 0 && (
                    <div className="e-larga">
                      <Colunas
                        nomes={[
                          ['cod', 'Código'],
                          ['quem', 'Cliente ou destino'],
                          ['pc', 'Compra'],
                          ['estado', 'Estado'],
                          ['qtd', 'Qtd.'],
                          ['data', 'Chega em'],
                        ]}
                      />
                      {grupos.map(([chave, lista]) => {
                        // muitos atrasados empurram o que chega para longe: no filtro "Tudo", só os primeiros
                        const resumir =
                          chave === 'atrasado' && filtro !== 'atrasado' && !todosAtrasados && lista.length > PRIMEIROS_ATRASADOS
                        const visiveis = resumir ? lista.slice(0, PRIMEIROS_ATRASADOS) : lista
                        const n = itens(lista)
                        return (
                          <section key={chave} id={`e-grupo-${chave}`} className="e-grupo">
                            <h3 className={chave === 'atrasado' ? 'atrasado' : undefined}>
                              {nomeDoGrupo(chave)}
                              <small>
                                {quantidade(n)} {n === 1 ? 'item' : 'itens'}
                              </small>
                            </h3>
                            <ul className="b-chegadas e-linhas">
                              {visiveis.map((c, i) => (
                                <LinhaChegada key={`${c.base}-${c.pedido}-${c.codigo}-${i}`} c={c} mostrarCodigo aoTocar={() => definirAberta(c)} />
                              ))}
                            </ul>
                            {resumir && (
                              <button className="e-ver-mais" onClick={() => definirTodosAtrasados(true)}>
                                Ver todos os atrasados ({quantidade(lista.length)})
                              </button>
                            )}
                          </section>
                        )
                      })}
                    </div>
                  )}
                  <Ajuda titulo="O que é livre e sem follow-up?">
                    Livre: compra para estoque (cliente "ESTOQUE" no follow-up). Sem follow-up: o Omie tem a compra e a planilha não; conta
                    como livre, com a previsão do Omie.
                  </Ajuda>
                </Bloco>
                <NaoAprovadas className="e-lateral" lista={dados.nao_aprovadas ?? []} mostrarCodigo primeiros={5} />
              </div>
            </>
          )}
        </>
      )}
      {aberta && <DetalheChegada c={aberta} aoFechar={() => definirAberta(null)} />}
    </main>
  )
}

// ---------- Um produto ----------

function TelaProduto({ codigo }: { codigo: string }) {
  const [aberta, definirAberta] = useState<Chegada | null>(null)
  const { dados, erro, carregando, recarregar } = useLeitura<Produto>(enderecoDe('app/bolso/estoque/produto/', { codigo }))
  useEffect(() => {
    window.scrollTo(0, 0) // sem devolver nada: no Chrome novo o scrollTo devolve uma promessa
  }, [codigo])
  if (carregando && !dados)
    return (
      <main className="v-pagina b-tela">
        <Carregando />
      </main>
    )
  if (erro && !dados)
    return (
      <main className="v-pagina b-tela">
        <Aviso texto={erro} tentar={recarregar} />
      </main>
    )
  if (!dados) return null
  const p = dados.produto
  const clientes = new Set(dados.chegadas.filter((c) => c.situacao === 'vendido').map((c) => c.cliente || c.pedido)).size
  return (
    <main className="v-pagina b-tela">
      <div className="e-cabeca">
        <code>{p.codigo}</code>
        <h1>{p.descricao || 'Produto'}</h1>
        <a href={`#/busca?q=${encodeURIComponent(p.codigo)}`}>Ver no portfólio ›</a>
      </div>
      <div className="b-kpis e-kpis-heroi">
        <Kpi heroi rotulo="Disponível agora" valor={quantidade(p.disponivel)} nota={`físico ${quantidade(p.fisico)}`} />
        <Kpi rotulo="Reservado" valor={quantidade(p.reservado)} nota="pedidos de venda" />
        <Kpi rotulo="Chega livre" valor={quantidade(p.chega_livre)} nota={p.proxima_livre ? `1ª em ${dia(p.proxima_livre)}` : undefined} />
        <Kpi
          rotulo="Chega vendido"
          valor={quantidade(p.chega_vendido)}
          nota={p.chega_vendido ? `${clientes} ${clientes === 1 ? 'cliente' : 'clientes'}` : undefined}
        />
      </div>
      <DeQuando c={dados} />
      <div className="e-lado">
        <Bloco className="e-lateral" titulo="Saldo e o que chega" sub="O que já está na casa e o que está a caminho, livre ou comprometido.">
          <Composicao
            titulo="Saldo e o que chega"
            partes={[
              { nome: 'Disponível', valor: p.disponivel, tom: 'azul' },
              { nome: 'Reservado', valor: p.reservado, tom: 'escuro' },
              { nome: 'Chega livre', valor: p.chega_livre, tom: 'azul-claro' },
              { nome: 'Chega vendido', valor: p.chega_vendido, tom: 'cinza' },
            ]}
          />
          {dados.por_base.length > 0 && (
            <>
              <h3 className="e-subtitulo">Disponível por base</h3>
              <ul className="e-bases">
                {dados.por_base.map((b) => (
                  <li key={b.base}>
                    <span className="e-base-nome">{b.unidade}</span>
                    <Medidor fracao={b.fisico > 0 ? b.disponivel / b.fisico : 0} />
                    <span className="e-base-num">
                      <b>{quantidade(b.disponivel)}</b>
                      <small>
                        físico {quantidade(b.fisico)}
                        {b.reservado > 0 && ` · res. ${quantidade(b.reservado)}`}
                      </small>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Bloco>
        <div className="e-principal e-pilha">
          <Bloco titulo={`A chegar${dados.chegadas.length ? ` · ${quantidade(dados.chegadas.length)}` : ''}`}>
            {dados.chegadas.length ? (
              <div className="e-larga e-do-produto">
                <Colunas
                  nomes={[
                    ['cod', 'Chega em'],
                    ['quem', 'Cliente ou destino'],
                    ['pc', 'Compra'],
                    ['estado', 'Estado'],
                    ['qtd', 'Qtd.'],
                  ]}
                />
                <ul className="b-chegadas e-linhas">
                  {dados.chegadas.map((c, i) => (
                    <LinhaChegada key={`${c.base}-${c.pedido}-${i}`} c={c} mostrarCodigo={false} aoTocar={() => definirAberta(c)} />
                  ))}
                </ul>
              </div>
            ) : (
              <p className="e-vazio">Nenhum pedido de compra aprovado a caminho deste produto.</p>
            )}
          </Bloco>
          <NaoAprovadas lista={dados.nao_aprovadas ?? []} mostrarCodigo={false} />
          <PedidosDoProduto codigo={p.codigo} />
        </div>
      </div>
      {aberta && <DetalheChegada c={aberta} aoFechar={() => definirAberta(null)} />}
    </main>
  )
}

// Pedidos de venda em carteira com este produto (até 5; o vendedor vê os dele), como na ficha do portfólio.
function PedidosDoProduto({ codigo }: { codigo: string }) {
  const { dados } = useLeitura<Fichas>(enderecoDe('app/bolso/estoque/fichas/', { codigos: codigo }))
  const lista = Object.values(dados?.pedidos ?? {})[0] ?? []
  if (!dados) return null
  return (
    <Bloco titulo="Pedidos de venda com este produto">
      {lista.length ? (
        <ul className="b-produtos e-linhas">
          {lista.map((p) => (
            <li key={p.numero}>
              <a href={`#/estoque/pedido/${encodeURIComponent(p.numero)}`} className="b-produto e-pedido-linha">
                <code>{p.numero}</code>
                <EtiquetaDoPedido s={p.situacao as SituacaoDoItem} />
                <span className="e-pedido-cliente">{p.cliente || '—'}</span>
                <span className="e-pedido-quando">{p.situacao === 'em_estoque' ? 'pronto' : p.data ? dia(p.data) : 'sem data'}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="e-vazio">Nenhum pedido em carteira com este produto.</p>
      )}
    </Bloco>
  )
}

// vista fixa: com a aba Pedidos à parte, o Estoque abre só no "a chegar" e a aba Pedidos só nos pedidos de venda
export function TelaEstoque({ codigo, vista }: { codigo?: string; vista?: 'chegar' | 'pedidos' }) {
  if (codigo?.startsWith('pedido/')) {
    const numero = codigo.slice('pedido/'.length)
    return <TelaPedido key={numero} numero={numero} />
  }
  return codigo ? <TelaProduto key={codigo} codigo={codigo} /> : <Abertura key={vista} fixa={vista} />
}

// ---------- Pedidos de venda: quando cada um fica pronto ----------
// A carteira do financeiro cruzada pela cotação com o follow-up: cada item chega por um pedido de compra, já está na
// Teagá (estoque, recebido ou separado) ou ainda não tem compra. O pedido fica pronto quando chega o último item.

type SituacaoDoItem = 'sem_compra' | 'nao_aprovada' | 'parte' | 'atrasado' | 'chega' | 'em_estoque'

type ItemDoPedido = {
  codigo: string
  descricao: string
  marca: string
  quantidade: number
  em_estoque: number
  situacao: SituacaoDoItem
  data: string | null
  chega: number
  na_casa?: string
  compras: {
    pedido: string
    unidade: string
    quantidade: number
    data: string | null
    status: string
    fornecedor: string
    fonte_da_data: string | null
  }[]
}

type PedidoDeVenda = {
  numero: string
  empresa: string
  unidade: string
  cliente: string
  previsao_omie: string | null
  data_venda: string | null
  situacao: SituacaoDoItem
  pronto_em: string | null
  faltam: number
  n_itens?: number
  itens?: ItemDoPedido[]
}

type ListaDePedidos = Cabecalho & {
  proprios: boolean
  numeros: Record<SituacaoDoItem | 'pedidos', number>
  pedidos: PedidoDeVenda[]
}

type UmPedido = Cabecalho & {
  pedidos: (PedidoDeVenda & { itens: ItemDoPedido[] })[]
}

const NOME_DA_SITUACAO: Record<SituacaoDoItem, string> = {
  sem_compra: 'sem compra',
  nao_aprovada: 'compra não aprovada',
  parte: 'falta parte',
  atrasado: 'atrasado',
  chega: 'a caminho',
  em_estoque: 'na Teagá',
}

const TOM_DA_SITUACAO: Record<SituacaoDoItem, TomDoEstado> = {
  sem_compra: 'escuro',
  nao_aprovada: 'ambar',
  parte: 'escuro',
  atrasado: 'vermelho',
  chega: 'azul',
  em_estoque: 'verde',
}

const emFrase = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)

function EtiquetaDoPedido({ s }: { s: SituacaoDoItem }) {
  return <Estado tom={TOM_DA_SITUACAO[s] ?? 'vazio'}>{emFrase(NOME_DA_SITUACAO[s] ?? String(s))}</Estado>
}

const hojeIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// "Pronto em 09/12" · "Pronto: tudo na Teagá" · "Sem data: 1 item sem compra"
function quandoFicaPronto(p: PedidoDeVenda) {
  if (p.situacao === 'nao_aprovada') return 'Sem data: compra ainda não aprovada'
  if (p.situacao === 'sem_compra' || p.situacao === 'parte')
    return `Sem data: ${p.faltam} ${p.faltam === 1 ? 'item sem compra' : 'itens sem compra'}`
  if (!p.pronto_em) return 'Sem data no follow-up'
  if (p.pronto_em <= hojeIso() && p.situacao === 'em_estoque') return 'Pronto: tudo na Teagá'
  return `${p.situacao === 'atrasado' ? 'Atrasado, previsto' : 'Pronto'} em ${dia(p.pronto_em)}`
}

// O mesmo que quandoFicaPronto, em partes, para o número grande do pedido: rótulo, valor curto e a explicação.
function prontoEmPartes(p: PedidoDeVenda): { rotulo: string; valor: string; nota?: string } {
  if (p.situacao === 'nao_aprovada') return { rotulo: 'Fica pronto em', valor: 'Sem data', nota: 'Compra ainda não aprovada' }
  if (p.situacao === 'sem_compra' || p.situacao === 'parte')
    return { rotulo: 'Fica pronto em', valor: 'Sem data', nota: `${p.faltam} ${p.faltam === 1 ? 'item sem compra' : 'itens sem compra'}` }
  if (!p.pronto_em) return { rotulo: 'Fica pronto em', valor: 'Sem data', nota: 'Sem data no follow-up' }
  if (p.pronto_em <= hojeIso() && p.situacao === 'em_estoque') return { rotulo: 'Situação', valor: 'Pronto', nota: 'Tudo na Teagá' }
  if (p.situacao === 'atrasado') return { rotulo: 'Atrasado, previsto para', valor: dia(p.pronto_em), nota: 'Compra com previsão vencida' }
  return { rotulo: 'Fica pronto em', valor: dia(p.pronto_em) }
}

function LinhaPedido({ p }: { p: PedidoDeVenda }) {
  return (
    <li>
      <a href={`#/estoque/pedido/${encodeURIComponent(p.numero)}`} className="b-produto e-pedido-linha">
        <code>{p.numero}</code>
        <EtiquetaDoPedido s={p.situacao} />
        <span className="e-pedido-cliente">
          {p.cliente || '—'} · {p.unidade}
        </span>
        <span className="e-pedido-quando">{quandoFicaPronto(p)}</span>
      </a>
    </li>
  )
}

function Pedidos({ unidade }: { unidade: string }) {
  const { dados, erro, carregando, recarregar } = useLeitura<ListaDePedidos>(enderecoDe('app/bolso/estoque/pedidos/', { unidade }))
  if (carregando && !dados) return <Carregando />
  if (erro && !dados) return <Aviso texto={erro} tentar={recarregar} />
  if (!dados) return null
  const n = dados.numeros
  const grupos: [string, PedidoDeVenda[], TomDoEstado][] = [
    ['Sem estoque nem compra', dados.pedidos.filter((p) => p.situacao === 'sem_compra' || p.situacao === 'parte'), 'escuro'],
    ['Compra ainda não aprovada', dados.pedidos.filter((p) => p.situacao === 'nao_aprovada'), 'ambar'],
    ['Atrasados', dados.pedidos.filter((p) => p.situacao === 'atrasado'), 'vermelho'],
    ['A caminho', dados.pedidos.filter((p) => p.situacao === 'chega'), 'azul'],
    ['Prontos: tudo na Teagá', dados.pedidos.filter((p) => p.situacao === 'em_estoque'), 'verde'],
  ]
  return (
    <>
      <div className="b-kpis">
        <Kpi
          rotulo={dados.proprios ? 'Meus pedidos' : 'Pedidos em carteira'}
          valor={quantidade(n.pedidos)}
          nota="vendidos, não faturados"
        />
        <Kpi rotulo="Prontos" valor={quantidade(n.em_estoque)} nota="tudo na Teagá" />
        <Kpi rotulo="Atrasados" valor={quantidade(n.atrasado)} nota="compra com previsão vencida" tom={n.atrasado ? 'ruim' : undefined} />
        <Kpi
          rotulo="Sem data"
          valor={quantidade(n.sem_compra + n.parte + (n.nao_aprovada ?? 0))}
          nota="sem compra ou compra não aprovada"
          tom={n.sem_compra + n.parte + (n.nao_aprovada ?? 0) ? 'ruim' : undefined}
        />
      </div>
      <DeQuando c={dados} />
      {!dados.pedidos.length && <Aviso texto="Nenhum pedido em carteira neste recorte." />}
      {dados.pedidos.length > 0 && (
        <Bloco titulo="Como está a carteira" sub="Pedidos por situação do material.">
          <Composicao
            titulo="Pedidos por situação"
            partes={[
              { nome: 'Sem compra', valor: n.sem_compra + n.parte, tom: 'escuro' },
              { nome: 'Compra não aprovada', valor: n.nao_aprovada ?? 0, tom: 'ambar' },
              { nome: 'Atrasados', valor: n.atrasado, tom: 'vermelho' },
              { nome: 'A caminho', valor: n.chega, tom: 'azul' },
              { nome: 'Prontos', valor: n.em_estoque, tom: 'verde' },
            ]}
          />
          <Ajuda titulo="Como a data de pronto é calculada?">
            Pronto é quando o último item está na Teagá: pela data do follow-up de Compras de cada item, ou já em estoque. A entrega ao
            cliente vem depois (separação e transporte).
          </Ajuda>
        </Bloco>
      )}
      <div className="e-grupos">
        {grupos
          .filter(([, lista]) => lista.length)
          .map(([nome, lista, tom]) => (
            <Bloco
              key={nome}
              titulo={
                <span className={`e-grupo-nome ${tom}`}>
                  <i aria-hidden="true" />
                  {nome} · {quantidade(lista.length)}
                </span>
              }
            >
              <ul className="b-produtos e-linhas">
                {lista.map((p) => (
                  <LinhaPedido key={`${p.empresa}-${p.numero}`} p={p} />
                ))}
              </ul>
            </Bloco>
          ))}
      </div>
    </>
  )
}

function DetalheDoItem({ i, aoFechar }: { i: ItemDoPedido; aoFechar: () => void }) {
  return (
    <Folha titulo={i.codigo} aoFechar={aoFechar}>
      <p className="v-nota">{i.descricao}</p>
      <dl className="b-ficha">
        <div>
          <dt>Situação</dt>
          <dd>
            {i.situacao === 'em_estoque'
              ? i.na_casa
                ? `Na Teagá (follow-up: ${i.na_casa})`
                : 'Na Teagá (saldo no Omie)'
              : i.situacao === 'nao_aprovada'
                ? 'Depende de pedido de compra ainda não aprovado (em aprovação ou reprovado): sem data'
                : i.situacao === 'sem_compra'
                  ? 'Sem estoque e sem pedido de compra no follow-up'
                  : i.situacao === 'parte'
                    ? 'Parte em estoque; o resto sem pedido de compra'
                    : `${NOME_DA_SITUACAO[i.situacao]}, ${dia(i.data)}`}
          </dd>
        </div>
        <div>
          <dt>Quantidade no pedido</dt>
          <dd>{quantidade(i.quantidade)}</dd>
        </div>
        <div>
          <dt>Em estoque (físico)</dt>
          <dd>{quantidade(i.em_estoque)}</dd>
        </div>
      </dl>
      {i.compras.length > 0 && (
        <>
          <Secao>Pedidos de compra</Secao>
          <dl className="b-ficha">
            {i.compras.map((c, n) => (
              <div key={`${c.pedido}-${n}`}>
                <dt>
                  PC {c.pedido}
                  {c.fornecedor && ` · ${c.fornecedor}`}
                  <br />
                  <small>{c.status || (c.fonte_da_data === 'omie' ? 'previsão do Omie' : '')}</small>
                </dt>
                <dd>{c.data ? `${quantidade(c.quantidade)} em ${dia(c.data)}` : `${quantidade(c.quantidade)}, sem data`}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      <a className="v-botao secundario" href={`#/estoque/${encodeURIComponent(i.codigo)}`} onClick={aoFechar}>
        Ver o produto
      </a>
    </Folha>
  )
}

function TelaPedido({ numero }: { numero: string }) {
  const [aberto, definirAberto] = useState<ItemDoPedido | null>(null)
  const { dados, erro, carregando, recarregar } = useLeitura<UmPedido>(enderecoDe('app/bolso/estoque/pedido/', { numero }))
  useEffect(() => {
    window.scrollTo(0, 0) // sem devolver nada: no Chrome novo o scrollTo devolve uma promessa
  }, [numero])
  if (carregando && !dados)
    return (
      <main className="v-pagina b-tela">
        <Carregando />
      </main>
    )
  if (erro && !dados)
    return (
      <main className="v-pagina b-tela">
        <Aviso texto={erro} tentar={recarregar} />
      </main>
    )
  if (!dados) return null
  return (
    <main className="v-pagina b-tela">
      {dados.pedidos.map((p) => {
        const conta = (s: SituacaoDoItem[]) => p.itens.filter((i) => s.includes(i.situacao)).length
        const depoisDoOmie = p.pronto_em && p.previsao_omie && p.pronto_em > p.previsao_omie
        const pronto = prontoEmPartes(p)
        return (
          <section key={`${p.empresa}-${p.numero}`} className="e-pedido">
            <div className="e-cabeca">
              <code>Pedido {p.numero}</code>
              <h1>{p.cliente || 'Cliente'}</h1>
              <span>{p.unidade}</span>
            </div>
            <div className="b-kpis e-kpis-heroi">
              <Kpi heroi rotulo={pronto.rotulo} valor={pronto.valor} nota={pronto.nota}>
                {p.previsao_omie && (
                  <span className="b-kpi-nota">
                    Previsão de faturamento no Omie: {dia(p.previsao_omie)}
                    {depoisDoOmie && ' (o material chega depois dela)'}
                  </span>
                )}
              </Kpi>
              <Kpi
                rotulo="Na Teagá"
                valor={quantidade(conta(['em_estoque']))}
                nota={`de ${quantidade(p.itens.length)} ${p.itens.length === 1 ? 'item' : 'itens'}`}
              />
              <Kpi
                rotulo="A caminho"
                valor={quantidade(conta(['chega', 'atrasado']))}
                nota={conta(['atrasado']) ? `${conta(['atrasado'])} ${conta(['atrasado']) === 1 ? 'atrasado' : 'atrasados'}` : undefined}
                tom={conta(['atrasado']) ? 'ruim' : undefined}
              />
              <Kpi
                rotulo="Sem data"
                valor={quantidade(conta(['sem_compra', 'parte', 'nao_aprovada']))}
                nota={conta(['nao_aprovada']) ? `${conta(['nao_aprovada'])} em compra não aprovada` : 'sem compra'}
                tom={conta(['sem_compra', 'parte', 'nao_aprovada']) ? 'ruim' : undefined}
              />
            </div>
            <Bloco titulo={`Itens do pedido · ${quantidade(p.itens.length)}`}>
              <Composicao
                titulo="Itens por situação"
                partes={[
                  { nome: 'Sem compra', valor: conta(['sem_compra', 'parte']), tom: 'escuro' },
                  { nome: 'Compra não aprovada', valor: conta(['nao_aprovada']), tom: 'ambar' },
                  { nome: 'Atrasados', valor: conta(['atrasado']), tom: 'vermelho' },
                  { nome: 'A caminho', valor: conta(['chega']), tom: 'azul' },
                  { nome: 'Na Teagá', valor: conta(['em_estoque']), tom: 'verde' },
                ]}
              />
              <div className="e-larga e-itens">
                <Colunas
                  nomes={[
                    ['cod', 'Código'],
                    ['quem', 'Descrição'],
                    ['estado', 'Estado'],
                    ['qtd', 'Qtd.'],
                    ['data', 'Chega em'],
                  ]}
                />
                <ul className="b-chegadas e-linhas">
                  {p.itens.map((i, n) => (
                    <li key={`${i.codigo}-${n}`}>
                      <button className="b-chegada e-linha" onClick={() => definirAberto(i)}>
                        <span className="e-c-cod">
                          <code>{i.codigo}</code>
                        </span>
                        <span className="e-c-quem">{i.descricao || '—'}</span>
                        <span className="e-c-estado">
                          <EtiquetaDoPedido s={i.situacao} />
                        </span>
                        <span className="e-c-qtd">{quantidade(i.quantidade)}</span>
                        <span className="e-c-data">{i.situacao === 'em_estoque' ? 'pronto' : i.data ? dia(i.data) : 'sem data'}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </Bloco>
          </section>
        )
      })}
      <DeQuando c={dados} />
      {aberto && <DetalheDoItem i={aberto} aoFechar={() => definirAberto(null)} />}
    </main>
  )
}
