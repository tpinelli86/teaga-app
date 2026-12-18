import { useEffect, useMemo, useState } from 'react'
import { Aviso, Carregando, Chip, Folha, Kpi, Origem, Secao, Segmentado } from './Comum'
import { quando } from './formato'
import { enderecoDe, useLeitura } from './leitura'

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

const ROTULO: Record<Situacao, string> = {
  livre: 'livre',
  vendido: 'vendido',
  sem_followup: 'sem follow-up',
}

function Etiqueta({ c }: { c: Chegada }) {
  if (c.atrasado) return <span className="b-pill atrasado">atrasado</span>
  return <span className={`b-pill ${c.situacao}`}>{ROTULO[c.situacao]}</span>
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

function LinhaChegada({ c, aoTocar, mostrarCodigo }: { c: Chegada; aoTocar: () => void; mostrarCodigo: boolean }) {
  return (
    <li>
      <button className="b-chegada" onClick={aoTocar}>
        <span className="b-chegada-txt">
          {mostrarCodigo ? <code>{c.codigo}</code> : <b>{dia(c.data)}</b>}
          <small>
            {mostrarCodigo ? quem(c) : `${quem(c)} · ${c.unidade}`} · PC {c.pedido}
          </small>
        </span>
        <Etiqueta c={c} />
        <span className="b-chegada-qtd">
          {quantidade(c.quantidade)}
          {mostrarCodigo && <small>{dia(c.data)}</small>}
        </span>
      </button>
    </li>
  )
}

function LinhaNaoAprovada({ c, mostrarCodigo }: { c: NaoAprovada; mostrarCodigo: boolean }) {
  const para = c.cliente || (c.cotacao ? 'Já vendido' : '')
  return (
    <li>
      <div className="b-chegada b-sem-toque">
        <span className="b-chegada-txt">
          {mostrarCodigo ? <code>{c.codigo}</code> : <b>{c.requisicao ? 'Requisição' : `PC ${c.pedido}`}</b>}
          <small>{[mostrarCodigo && (c.requisicao ? 'Requisição' : `PC ${c.pedido}`), para, c.unidade].filter(Boolean).join(' · ')}</small>
        </span>
        <span className="b-pill alerta">{c.requisicao ? 'requisição' : 'não aprovada'}</span>
        <span className="b-chegada-qtd">
          {quantidade(c.quantidade)}
          <small>sem data</small>
        </span>
      </div>
    </li>
  )
}

// Compras ainda não aprovadas: à parte das chegadas, sem data (só o pedido aprovado no Omie chega).
function NaoAprovadas({ lista, mostrarCodigo, primeiros }: { lista: NaoAprovada[]; mostrarCodigo: boolean; primeiros?: number }) {
  const [todas, definirTodas] = useState(false)
  if (!lista.length) return null
  const resumir = !!primeiros && !todas && lista.length > primeiros
  return (
    <section className="b-grupo">
      <Secao>Compras ainda não aprovadas · {quantidade(lista.length)}</Secao>
      <p className="v-nota">Pedido de compra em aprovação ou reprovado, ou requisição: ainda não tem data e não conta como a caminho.</p>
      <ul className="b-chegadas">
        {(resumir ? lista.slice(0, primeiros) : lista).map((c, i) => (
          <LinhaNaoAprovada key={`${c.base}-${c.pedido}-${c.codigo}-${i}`} c={c} mostrarCodigo={mostrarCodigo} />
        ))}
      </ul>
      {resumir && (
        <button className="v-botao secundario b-mais" onClick={() => definirTodas(true)}>
          Ver todas
        </button>
      )}
    </section>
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
    <>
      <Secao>Pedidos de venda</Secao>
      <ul className="b-produtos">
        {dados.pedidos.slice(0, 8).map((p) => (
          <LinhaPedido key={`${p.empresa}-${p.numero}`} p={p} />
        ))}
      </ul>
    </>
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
      {numero && <Secao>Produtos</Secao>}
      <ul className="b-produtos">
        {dados.produtos.map((p) => (
          <li key={p.codigo}>
            <a href={`#/estoque/${encodeURIComponent(p.codigo)}`} className="b-produto">
              <span className="b-chegada-txt">
                <code>{p.codigo}</code>
                <small>{p.descricao || '—'}</small>
                {(p.chega_livre > 0 || p.chega_vendido > 0) && (
                  <small>
                    {p.chega_livre > 0 && `+${quantidade(p.chega_livre)} livre${p.proxima_livre ? ` em ${dia(p.proxima_livre)}` : ''}`}
                    {p.chega_livre > 0 && p.chega_vendido > 0 && ' · '}
                    {p.chega_vendido > 0 && `${quantidade(p.chega_vendido)} já vendido a caminho`}
                  </small>
                )}
              </span>
              <span className={`b-chegada-qtd${p.disponivel > 0 ? '' : ' b-fraco'}`}>
                {quantidade(p.disponivel)}
                <small>disponível</small>
              </span>
            </a>
          </li>
        ))}
      </ul>
      {dados.mais > 0 && <p className="v-nota">Mais {dados.mais} produtos: digite mais do código.</p>}
    </>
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
  const nomeDoGrupo = (chave: string, lista: Chegada[]) => {
    const n = quantidade(itens(lista))
    return chave === 'atrasado' ? `Atrasados · ${n}` : chave === 'sem-data' ? `Sem data · ${n}` : `Semana de ${dia(chave)} · ${n}`
  }
  const PRIMEIROS_ATRASADOS = 5

  return (
    <main className="v-pagina b-tela">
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
                  rotulo="Códigos com saldo"
                  valor={quantidade(dados.numeros.codigos_com_saldo)}
                  nota={unidade ? undefined : 'em todas as bases'}
                />
                <Kpi
                  rotulo="A chegar"
                  valor={quantidade(dados.numeros.itens_a_chegar)}
                  nota={`itens em ${quantidade(dados.numeros.pedidos_a_chegar)} pedidos`}
                />
                <Kpi rotulo="Chegam em 7 dias" valor={quantidade(dados.numeros.chegam_em_7_dias)} nota={`até ${dia(dados.numeros.ate)}`} />
                <Kpi
                  rotulo="Atrasados"
                  valor={quantidade(dados.numeros.atrasados)}
                  nota="previsão vencida"
                  tom={dados.numeros.atrasados ? 'ruim' : undefined}
                />
              </div>
              <DeQuando c={dados} />
              <Secao>A chegar</Secao>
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
              {!grupos.length && <Aviso texto="Nada a chegar neste recorte." />}
              {grupos.map(([chave, lista]) => {
                // muitos atrasados empurram o que chega para longe: no filtro "Tudo", só os primeiros
                const resumir = chave === 'atrasado' && filtro !== 'atrasado' && !todosAtrasados && lista.length > PRIMEIROS_ATRASADOS
                const visiveis = resumir ? lista.slice(0, PRIMEIROS_ATRASADOS) : lista
                return (
                  <section key={chave} className="b-grupo">
                    <h3 className="b-rotulo">{nomeDoGrupo(chave, lista)}</h3>
                    <ul className="b-chegadas">
                      {visiveis.map((c, i) => (
                        <LinhaChegada key={`${c.base}-${c.pedido}-${c.codigo}-${i}`} c={c} mostrarCodigo aoTocar={() => definirAberta(c)} />
                      ))}
                    </ul>
                    {resumir && (
                      <button className="v-botao secundario b-mais" onClick={() => definirTodosAtrasados(true)}>
                        Ver todos os atrasados
                      </button>
                    )}
                  </section>
                )
              })}
              <NaoAprovadas lista={dados.nao_aprovadas ?? []} mostrarCodigo primeiros={5} />
              <p className="v-nota">
                Livre: compra para estoque (cliente "ESTOQUE" no follow-up). Sem follow-up: o Omie tem a compra e a planilha não; conta como
                livre, com a previsão do Omie.
              </p>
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
      <div className="b-cabeca-produto">
        <code>{p.codigo}</code>
        <h1 className="b-titulo">{p.descricao || 'Produto'}</h1>
        <a href={`#/busca?q=${encodeURIComponent(p.codigo)}`}>Ver no portfólio ›</a>
      </div>
      <div className="b-kpis">
        <Kpi rotulo="Disponível" valor={quantidade(p.disponivel)} nota={`físico ${quantidade(p.fisico)}`} />
        <Kpi rotulo="Reservado" valor={quantidade(p.reservado)} nota="pedidos de venda" />
        <Kpi rotulo="Chega livre" valor={quantidade(p.chega_livre)} nota={p.proxima_livre ? `1ª em ${dia(p.proxima_livre)}` : undefined} />
        <Kpi
          rotulo="Chega vendido"
          valor={quantidade(p.chega_vendido)}
          nota={p.chega_vendido ? `${clientes} ${clientes === 1 ? 'cliente' : 'clientes'}` : undefined}
        />
      </div>
      <DeQuando c={dados} />
      {dados.por_base.length > 0 && (
        <>
          <Secao>Por base</Secao>
          <ul className="b-chegadas">
            {dados.por_base.map((b) => (
              <li key={b.base} className="b-base">
                <b>{b.unidade}</b>
                <span className="b-chegada-qtd">
                  {quantidade(b.disponivel)}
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
      <Secao>A chegar</Secao>
      {dados.chegadas.length ? (
        <ul className="b-chegadas">
          {dados.chegadas.map((c, i) => (
            <LinhaChegada key={`${c.base}-${c.pedido}-${i}`} c={c} mostrarCodigo={false} aoTocar={() => definirAberta(c)} />
          ))}
        </ul>
      ) : (
        <p className="v-nota">Nenhum pedido de compra aprovado a caminho deste produto.</p>
      )}
      <NaoAprovadas lista={dados.nao_aprovadas ?? []} mostrarCodigo={false} />
      <PedidosDoProduto codigo={p.codigo} />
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
    <>
      <Secao>Pedidos de venda com este produto</Secao>
      {lista.length ? (
        <ul className="b-produtos">
          {lista.map((p) => (
            <li key={p.numero}>
              <a href={`#/estoque/pedido/${encodeURIComponent(p.numero)}`} className="b-produto">
                <span className="b-chegada-txt">
                  <code>{p.numero}</code>
                  <small>{p.cliente || '—'}</small>
                </span>
                <EtiquetaDoPedido s={p.situacao as SituacaoDoItem} />
                <span className="b-chegada-qtd">
                  <small>{p.situacao === 'em_estoque' ? 'pronto' : p.data ? dia(p.data) : 'sem data'}</small>
                </span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="v-nota">Nenhum pedido em carteira com este produto.</p>
      )}
    </>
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

const TOM_DA_SITUACAO: Record<SituacaoDoItem, string> = {
  sem_compra: 'atrasado',
  nao_aprovada: 'alerta',
  parte: 'atrasado',
  atrasado: 'atrasado',
  chega: 'vendido',
  em_estoque: 'livre',
}

function EtiquetaDoPedido({ s }: { s: SituacaoDoItem }) {
  return <span className={`b-pill ${TOM_DA_SITUACAO[s]}`}>{NOME_DA_SITUACAO[s]}</span>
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

function LinhaPedido({ p }: { p: PedidoDeVenda }) {
  return (
    <li>
      <a href={`#/estoque/pedido/${encodeURIComponent(p.numero)}`} className="b-produto">
        <span className="b-chegada-txt">
          <code>{p.numero}</code>
          <small>
            {p.cliente || '—'} · {p.unidade}
          </small>
          <small>{quandoFicaPronto(p)}</small>
        </span>
        <EtiquetaDoPedido s={p.situacao} />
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
  const grupos: [string, PedidoDeVenda[]][] = [
    ['Sem estoque nem compra', dados.pedidos.filter((p) => p.situacao === 'sem_compra' || p.situacao === 'parte')],
    ['Compra ainda não aprovada', dados.pedidos.filter((p) => p.situacao === 'nao_aprovada')],
    ['Atrasados', dados.pedidos.filter((p) => p.situacao === 'atrasado')],
    ['A caminho', dados.pedidos.filter((p) => p.situacao === 'chega')],
    ['Prontos: tudo na Teagá', dados.pedidos.filter((p) => p.situacao === 'em_estoque')],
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
      {grupos
        .filter(([, lista]) => lista.length)
        .map(([nome, lista]) => (
          <section key={nome} className="b-grupo">
            <h3 className="b-rotulo">
              {nome} · {quantidade(lista.length)}
            </h3>
            <ul className="b-produtos">
              {lista.map((p) => (
                <LinhaPedido key={`${p.empresa}-${p.numero}`} p={p} />
              ))}
            </ul>
          </section>
        ))}
      <p className="v-nota">
        Pronto é quando o último item está na Teagá: pela data do follow-up de Compras de cada item, ou já em estoque. A entrega ao cliente
        vem depois (separação e transporte).
      </p>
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
        return (
          <section key={`${p.empresa}-${p.numero}`} className="b-tela b-sem-folga">
            <div className="b-cabeca-produto">
              <code>Pedido {p.numero}</code>
              <h1 className="b-titulo">{p.cliente || 'Cliente'}</h1>
              <span className="b-fraco">{p.unidade}</span>
            </div>
            <p className={`b-recado ${p.situacao === 'em_estoque' ? 'bom' : p.situacao === 'chega' ? '' : 'ruim'}`}>
              <b>{quandoFicaPronto(p)}</b>
              {p.previsao_omie && (
                <>
                  <br />
                  Previsão de faturamento no Omie: {dia(p.previsao_omie)}
                  {depoisDoOmie && ' (o material chega depois dela)'}
                </>
              )}
            </p>
            <div className="b-kpis">
              <Kpi rotulo="Itens" valor={quantidade(p.itens.length)} />
              <Kpi rotulo="Na Teagá" valor={quantidade(conta(['em_estoque']))} />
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
            <Secao>Itens</Secao>
            <ul className="b-chegadas">
              {p.itens.map((i, n) => (
                <li key={`${i.codigo}-${n}`}>
                  <button className="b-chegada" onClick={() => definirAberto(i)}>
                    <span className="b-chegada-txt">
                      <code>{i.codigo}</code>
                      <small>{i.descricao || '—'}</small>
                    </span>
                    <EtiquetaDoPedido s={i.situacao} />
                    <span className="b-chegada-qtd">
                      {quantidade(i.quantidade)}
                      <small>{i.situacao === 'em_estoque' ? 'pronto' : i.data ? dia(i.data) : 'sem data'}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      <DeQuando c={dados} />
      {aberto && <DetalheDoItem i={aberto} aoFechar={() => definirAberto(null)} />}
    </main>
  )
}
