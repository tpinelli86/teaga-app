import { useEffect, useMemo, useState } from 'react'
import { Aviso, Carregando, Chip, Folha, Kpi, Origem, Secao } from './Comum'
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

type Followup = { data: string; dias: number; velha: boolean; origem: string } | null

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
  }
  chegadas: Chegada[]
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
  por_base: { base: string; unidade: string; fisico: number; reservado: number; disponivel: number }[]
  chegadas: Chegada[]
}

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

const ROTULO: Record<Situacao, string> = { livre: 'livre', vendido: 'vendido', sem_followup: 'sem follow-up' }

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

function DetalheChegada({ c, aoFechar }: { c: Chegada; aoFechar: () => void }) {
  const linhas: [string, string][] = [
    ['Chega', `${dia(c.data)}${c.fonte_da_data === 'omie' ? ' (previsão do Omie)' : c.fonte_da_data === 'followup' ? ' (follow-up de Compras)' : ''}`],
    ['Para', c.situacao === 'vendido' ? c.cliente || 'Já vendido (cliente de outro vendedor)' : c.situacao === 'livre' ? 'Estoque (livre)' : 'Sem linha no follow-up: conta como livre'],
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

function Resultados({ q, unidade }: { q: string; unidade: string }) {
  const { dados, erro, carregando, recarregar } = useLeitura<Busca>(
    enderecoDe('app/bolso/estoque/busca/', { q, unidade }),
  )
  if (carregando && !dados) return <Carregando />
  if (erro && !dados) return <Aviso texto={erro} tentar={recarregar} />
  if (!dados) return null
  if (!dados.produtos.length) return <Aviso texto={`Nada com "${q}" no estoque nem a caminho.`} />
  return (
    <>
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

function Abertura() {
  const [texto, definirTexto] = useState('')
  const [unidade, definirUnidade] = useState('')
  const [filtro, definirFiltro] = useState<Filtro>('tudo')
  const [aberta, definirAberta] = useState<Chegada | null>(null)
  const [todosAtrasados, definirTodosAtrasados] = useState(false)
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
          placeholder="Código ou nome do produto"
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
      {buscando ? (
        <Resultados q={q} unidade={unidade} />
      ) : (
        <>
          {carregando && !dados && <Carregando />}
          {erro && !dados && <Aviso texto={erro} tentar={recarregar} />}
          {dados && (
            <>
              <div className="b-kpis">
                <Kpi rotulo="Códigos com saldo" valor={quantidade(dados.numeros.codigos_com_saldo)} nota={unidade ? undefined : 'em todas as bases'} />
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
              <p className="v-nota">
                Livre: compra para estoque (cliente "ESTOQUE" no follow-up). Sem follow-up: o Omie tem a compra e a planilha não;
                conta como livre, com a previsão do Omie.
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
  if (carregando && !dados) return <main className="v-pagina b-tela"><Carregando /></main>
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
        <p className="v-nota">Nenhum pedido de compra em aberto deste produto.</p>
      )}
      {aberta && <DetalheChegada c={aberta} aoFechar={() => definirAberta(null)} />}
    </main>
  )
}

export function TelaEstoque({ codigo }: { codigo?: string }) {
  return codigo ? <TelaProduto key={codigo} codigo={codigo} /> : <Abertura />
}
