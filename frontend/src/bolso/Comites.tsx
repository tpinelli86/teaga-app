import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { Aviso, Bloco, Carregando, Chip, Folha, Kpi, Mes, Origem, Segmentado, useDeslize } from './Comum'
import { GraficoColunas, Legenda, Medidor } from './Graficos'
import { MESES_CURTOS, moeda, nomeDoMes, num, pctSinal, quando, type Valor } from './formato'
import { enderecoDe, ler, useLeitura } from './leitura'
import { useSessao } from './sessao'
import './comites.css'
// Comitês de Projetos e de S&OP (Etapa 4, desenho aprovado pelo Thomaz em 29/11/2026). Só leitura e só o que foi
// fechado no financeiro: a reunião de projetos fechada (a foto que a reunião seguinte congelou) e o comitê de S&OP que
// o responsável fechou. Caminhos: #/comites/projetos[/<reunião>[/<projeto>]] e #/comites/sop[/<AAAA-MM>].

const ir = (destino: string) => (window.location.hash = destino)
const data = (iso: string | null | undefined) =>
  iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('pt-BR') : ''
const negativo = (v: Valor) => (num(v) ?? 0) < 0
const percentual = (v: Valor) => (num(v) === null ? '—' : `${Math.round(Number(v))}%`)

// ======================================================================================================
// Projetos
// ======================================================================================================

type ProjetoNaReuniao = {
  id: number
  codigo: string
  nome: string
  empresa: string
  empresa_codigo: string
  cliente: string
  modo_efetivo: 'detalhado' | 'consolidado'
  faturamento_mes: Valor
  gasto_mes: Valor
  contrato_atual: Valor
  cmv_mais_provisao: Valor
  a_investir: Valor
  total: Valor
  base_zero: Valor
  desvio: Valor
  avanco_pct: Valor
  tem_alerta: boolean
}

type Reuniao = { id: number; numero: number; data: string; fechada_em?: string }

type DadosProjetos = {
  reunioes: Reuniao[]
  reuniao: {
    reuniao: Reuniao
    projetos: ProjetoNaReuniao[]
    totais: { faturamento_mes: Valor; gasto_mes: Valor; a_investir: Valor; desvio: Valor; total: Valor; base_zero: Valor }
  } | null
}

type LinhaDeCusto = {
  componente: string
  nome: string
  cmv: Valor
  provisao: Valor
  cmv_nao_planejado: Valor
  pedido_a_aprovar: Valor
  rcs_emitidas: Valor
  saldo: Valor
  total: Valor
  budget: Valor
  base_zero: Valor
  desvio: Valor
}

type Painel = {
  reuniao: Reuniao
  projeto: { id: number; codigo: string; nome: string; empresa: string; empresa_codigo: string; cliente: string }
  configuracao: { status: string; tipo: string; informacao: string }
  dados: {
    avanco_pct: Valor
    cronograma: string
    tem_imagem_do_cronograma: boolean
    alertas: string
    observacao: string
  }
  custos: { linhas: LinhaDeCusto[]; total: LinhaDeCusto }
  variacoes: {
    reuniao: number
    linhas: { nome: string; cmv: Valor; provisao: Valor; pedido_a_aprovar: Valor; rcs_emitidas: Valor }[]
  } | null
  pedidos: {
    itens: { tipo: string; numero: string; descricao: string; valor_total: Valor; faturado: Valor; a_faturar: Valor }[]
    valor_total: Valor
    faturado: Valor
    a_faturar: Valor
  }
  grafico_de_faturamento: { mes: string; previsto: Valor; realizado: Valor }[]
}

const SITUACAO: Record<string, string> = { ativo: 'ativo', on_hold: 'on hold', finalizado: 'finalizado' }
const TIPO: Record<string, string> = { produto: 'produto', servico: 'serviço' }

// ---------- Peças de desenho dos comitês (estilo em comites.css) ----------

// eixo dos gráficos: "300 mil", "1,20 mi"
const curto = (n: number) => moeda(n).replace('R$ ', '')
const mesCurto = (m: string) => (/^\d{4}-\d{2}/.test(m) ? `${MESES_CURTOS[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}` : 's/ prev.')

function IconeAlerta() {
  return (
    <svg className="cm-icone-alerta" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3.5 2.5 20h19L12 3.5zM12 10v4.5M12 17.5v.01" />
    </svg>
  )
}

// Barra divergente: do meio para a esquerda (vermelho) quando o custo passou da base 0, para a direita (azul) quando há
// folga. Todas as linhas da lista usam a mesma escala.
function Divergente({ valor, escala }: { valor: number | null; escala: number }) {
  if (valor === null) return <span className="cm-div vazio" aria-hidden="true" />
  const largura = escala ? Math.min(1, Math.abs(valor) / escala) * 50 : 0
  return (
    <span className={`cm-div ${valor < 0 ? 'neg' : 'pos'}`} aria-hidden="true">
      {valor !== 0 && <i style={{ width: `max(2px, ${largura}%)` }} />}
    </span>
  )
}

// Desvio (ou saldo) com sinal, seta e cor: negativo é custo acima da base 0. Nunca só cor.
function ValorDoDesvio({ valor, semBase = 'sem base 0' }: { valor: Valor; semBase?: string }) {
  if (num(valor) === null) return <span className="cm-desvio cm-sem-base">{semBase}</span>
  const ruim = negativo(valor)
  return (
    <span className={`cm-desvio b-num ${ruim ? 'ruim b-seta-ruim' : 'b-seta-bom'}`}>
      {moeda(valor)}
      <span className="g-sr">{ruim ? ' acima da base 0' : ' abaixo da base 0'}</span>
    </span>
  )
}

// Custo total contra a base 0 numa barra só (o traço verde é a base 0; em vermelho quando passou).
function medidorDaBase(total: Valor, base: Valor) {
  const t = num(total)
  const b = num(base)
  if (t === null || b === null) return undefined
  const escala = Math.max(t, b, 1)
  return { fracao: t / escala, marca: b / escala, estouro: t > b }
}

function ListaDeProjetos({ itens, reuniao }: { itens: ProjetoNaReuniao[]; reuniao: number }) {
  // quem mais passou da base 0 primeiro; sem base 0 no fim
  const ordenados = [...itens].sort((a, b) => (num(a.desvio) ?? Infinity) - (num(b.desvio) ?? Infinity))
  const escala = Math.max(1, ...itens.map((p) => Math.abs(num(p.desvio) ?? 0)))
  return (
    <div className="cm-projetos">
      <Legenda series={[]} alerta="Custo acima da base 0">
        <span>
          <i className="g-chave" aria-hidden="true" />
          Abaixo da base 0 (folga)
        </span>
      </Legenda>
      <div className="cm-proj cm-proj-cab" aria-hidden="true">
        <span>Projeto</span>
        <span className="cm-cab-desvio">Desvio da base 0</span>
        <span>Avanço</span>
        <span className="cm-direita">Faturado no mês</span>
        <span className="cm-direita">Gasto no mês</span>
      </div>
      <ul>
        {ordenados.map((p) => (
          <li key={p.id}>
            <a className="b-lista-botao cm-proj" href={`#/comites/projetos/${reuniao}/${p.id}`}>
              <span className="cm-proj-nome">
                <span>
                  <strong>{p.nome}</strong> <small>{p.codigo}</small>
                </span>
                <small>
                  {[p.empresa, p.cliente].filter(Boolean).join(' · ')}
                  {p.tem_alerta && (
                    <span className="cm-selo-alerta">
                      <IconeAlerta />
                      alerta
                    </span>
                  )}
                </small>
              </span>
              <Divergente valor={num(p.desvio)} escala={escala} />
              <ValorDoDesvio valor={p.desvio} />
              <span className="cm-proj-medidas">
                <span className={`cm-avanco${num(p.avanco_pct) === null ? ' vazio' : ''}`}>
                  <small>Avanço</small>
                  {num(p.avanco_pct) !== null ? (
                    <>
                      <Medidor fracao={(num(p.avanco_pct) ?? 0) / 100} />
                      <b className="b-num">{percentual(p.avanco_pct)}</b>
                    </>
                  ) : (
                    <b className="b-num">—</b>
                  )}
                </span>
                <span className="cm-medida">
                  <small>Faturado no mês</small>
                  <b className="b-num">{moeda(p.faturamento_mes)}</b>
                </span>
                <span className="cm-medida">
                  <small>Gasto no mês</small>
                  <b className="b-num">{moeda(p.gasto_mes)}</b>
                </span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}

function ReunioesDeProjetos({ reuniaoId, troca }: { reuniaoId?: number; troca?: ReactNode }) {
  const [pequenos, definirPequenos] = useState(false)
  const { dados, erro, carregando, recarregar } = useLeitura<DadosProjetos>(
    enderecoDe('app/bolso/comites/projetos/', { reuniao: reuniaoId }),
  )
  const r = dados?.reuniao
  const lista = dados?.reunioes ?? []
  const posicao = r ? lista.findIndex((x) => x.id === r.reuniao.id) : -1
  // a lista vem da mais recente para a mais antiga
  const anterior = posicao >= 0 && posicao < lista.length - 1 ? () => ir(`#/comites/projetos/${lista[posicao + 1].id}`) : undefined
  const proxima = posicao > 0 ? () => ir(`#/comites/projetos/${lista[posicao - 1].id}`) : undefined
  const deslize = useDeslize(anterior, proxima)

  if (carregando && !dados) return <ComTroca troca={troca}><Carregando /></ComTroca>
  if (erro && !dados) return <ComTroca troca={troca}><Aviso texto={erro} tentar={recarregar} /></ComTroca>
  if (!dados || !r)
    return (
      <ComTroca troca={troca}>
        <Aviso texto="Ainda não há reunião de projetos fechada no financeiro. A reunião aparece aqui quando a seguinte é aberta." />
      </ComTroca>
    )

  const detalhados = r.projetos.filter((p) => p.modo_efetivo === 'detalhado')
  const consolidados = r.projetos.filter((p) => p.modo_efetivo !== 'detalhado')
  const acima = r.projetos.filter((p) => negativo(p.desvio)).length
  const fechada = lista[posicao]?.fechada_em
  const temBase = num(r.totais.base_zero) !== null
  return (
    <div className="b-pilha cm-pilha" {...deslize}>
      <div className="cm-faixa">
        {troca}
        <Mes titulo={`Reunião ${r.reuniao.numero} · ${data(r.reuniao.data)}`} anterior={anterior} proximo={proxima} />
        <Origem partes={[fechada && `Fechada ${quando(fechada)}`, 'números do dia do fechamento']} />
      </div>
      <div className="b-kpis cm-kpis">
        <Kpi
          heroi
          rotulo="Desvio da base 0"
          valor={moeda(r.totais.desvio)}
          medidor={medidorDaBase(r.totais.total, r.totais.base_zero)}
          nota={acima ? `${acima} ${acima === 1 ? 'projeto acima' : 'projetos acima'} da base 0` : 'nenhum projeto acima'}
          tom={negativo(r.totais.desvio) ? 'ruim' : undefined}
        >
          {temBase && (
            <span className="b-kpi-nota">
              custo total {moeda(r.totais.total)} · base 0 {moeda(r.totais.base_zero)}
            </span>
          )}
        </Kpi>
        <Kpi rotulo="Faturado no mês" valor={moeda(r.totais.faturamento_mes)} nota={`${r.projetos.length} projetos na reunião`} />
        <Kpi rotulo="Gasto no mês" valor={moeda(r.totais.gasto_mes)} nota="centro de custo dos projetos" />
        <Kpi rotulo="A investir" valor={moeda(r.totais.a_investir)} nota="pedidos a aprovar + RCs" />
      </div>
      {detalhados.length > 0 && (
        <Bloco titulo={`Projetos detalhados · ${detalhados.length}`} sub="Do que mais passou da base 0 ao que tem mais folga. Toque num projeto para abrir.">
          <ListaDeProjetos itens={detalhados} reuniao={r.reuniao.id} />
        </Bloco>
      )}
      {consolidados.length > 0 && (
        <button className="b-recado b-recado-botao" onClick={() => definirPequenos(true)}>
          <span>
            <strong>Pequenos projetos · {consolidados.length}</strong>
            <br />
            <small className="b-fraco">até R$ 50 mil no mês, consolidados na reunião</small>
          </span>
          <span aria-hidden="true">›</span>
        </button>
      )}
      {!r.projetos.length && <p className="v-nota">Nenhum projeto com faturamento ou gasto no mês desta reunião.</p>}
      {pequenos && (
        <Folha titulo="Pequenos projetos" aoFechar={() => definirPequenos(false)}>
          <ListaDeProjetos itens={consolidados} reuniao={r.reuniao.id} />
        </Folha>
      )}
    </div>
  )
}

// A troca Projetos | S&OP continua na tela enquanto carrega ou quando não há o que mostrar.
function ComTroca({ troca, children }: { troca?: ReactNode; children: ReactNode }) {
  return (
    <>
      {troca && <div className="cm-faixa">{troca}</div>}
      {children}
    </>
  )
}

function Cronograma({ reuniao, projeto }: { reuniao: number; projeto: number }) {
  const [imagem, definirImagem] = useState<string | null>(null)
  const [estado, definirEstado] = useState<'parado' | 'lendo' | 'erro'>('parado')
  if (imagem) return <img className="b-cronograma" src={imagem} alt="Cronograma do projeto" />
  return (
    <button
      className="v-botao secundario cm-botao-cronograma"
      disabled={estado === 'lendo'}
      onClick={() => {
        definirEstado('lendo')
        ler<{ imagem: string }>(enderecoDe(`app/bolso/comites/projetos/${reuniao}/${projeto}/cronograma/`))
          .then((r) => (r.imagem ? definirImagem(r.imagem) : definirEstado('erro')))
          .catch(() => definirEstado('erro'))
      }}
    >
      {estado === 'lendo' ? 'Abrindo…' : estado === 'erro' ? 'Não abriu. Tentar de novo' : 'Ver a imagem do cronograma'}
    </button>
  )
}

function Par({ rotulo, valor, tom }: { rotulo: string; valor: string; tom?: 'ruim' }) {
  return (
    <div className="b-par-linha">
      <span>{rotulo}</span>
      <b className={`b-num${tom ? ` ${tom}` : ''}`}>{valor}</b>
    </div>
  )
}

const comSinal = (v: Valor) => (num(v) ? `${(num(v) ?? 0) > 0 ? '+' : ''}${moeda(v)}` : '—')

function ProjetoNoComite({ reuniao, projeto }: { reuniao: number; projeto: number }) {
  const sessao = useSessao()
  const [linha, definirLinha] = useState<LinhaDeCusto | null>(null)
  const { dados: p, erro, carregando, recarregar } = useLeitura<Painel>(
    enderecoDe(`app/bolso/comites/projetos/${reuniao}/${projeto}/`),
  )
  if (carregando && !p) return <Carregando />
  if (erro && !p) return <Aviso texto={erro} tentar={recarregar} />
  if (!p) return null
  const t = p.custos.total
  const variacaoTotal = p.variacoes?.linhas.reduce(
    (soma, l) => soma + (num(l.cmv) ?? 0) + (num(l.provisao) ?? 0) + (num(l.pedido_a_aprovar) ?? 0) + (num(l.rcs_emitidas) ?? 0),
    0,
  )
  const veAcumulado = sessao.estado === 'dentro' && sessao.perfil.projetos && sessao.perfil.abas.includes('orcamento')
  const meses = p.grafico_de_faturamento
  // meses depois da reunião (e o que está sem previsão) ainda não têm realizado: só o traço do previsto
  const mesDaReuniao = p.reuniao.data.slice(0, 7)
  const semRealizado = (m: Painel['grafico_de_faturamento'][number]) => (m.mes === 'sem previsão' || m.mes > mesDaReuniao) && !num(m.realizado)
  const aberto = meses.findIndex((m) => m.mes === mesDaReuniao)
  const escalaDosCustos = Math.max(1, ...p.custos.linhas.flatMap((l) => [num(l.total) ?? 0, num(l.base_zero) ?? 0]))
  const avanco = num(p.dados.avanco_pct)
  const contrato = num(p.pedidos.valor_total) ?? 0
  const temTexto = p.dados.observacao.trim() || p.configuracao.informacao.trim()
  const abrir = (l: LinhaDeCusto) => ({
    onClick: () => definirLinha(l),
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') return
      e.preventDefault()
      definirLinha(l)
    },
    tabIndex: 0,
  })
  return (
    <>
      <div className="b-cab-projeto">
        <span className="b-rotulo">
          {p.projeto.codigo} · Reunião {p.reuniao.numero} · {data(p.reuniao.data)}
        </span>
        <h1>{p.projeto.nome}</h1>
        <p className="b-fraco">
          {[p.projeto.empresa, p.projeto.cliente, SITUACAO[p.configuracao.status], TIPO[p.configuracao.tipo]].filter(Boolean).join(' · ')}
        </p>
      </div>
      <div className="b-kpis cm-kpis">
        <Kpi
          heroi
          rotulo="Desvio da base 0"
          valor={num(t.desvio) === null ? '—' : moeda(t.desvio)}
          medidor={medidorDaBase(t.total, t.base_zero)}
          nota={
            num(t.desvio) === null
              ? 'sem base 0'
              : negativo(t.desvio)
                ? 'custo acima da base 0'
                : 'custo dentro da base 0'
          }
          tom={num(t.desvio) === null ? undefined : negativo(t.desvio) ? 'ruim' : 'bom'}
        >
          <span className="b-kpi-nota">
            total do projeto {moeda(t.total)}
            {num(t.base_zero) !== null ? ` · base 0 ${moeda(t.base_zero)}` : ''}
            {variacaoTotal ? ` · ${variacaoTotal > 0 ? '+' : ''}${moeda(variacaoTotal)} desde a R${p.variacoes?.reuniao}` : ''}
          </span>
        </Kpi>
        <Kpi rotulo="Contrato" valor={moeda(p.pedidos.valor_total)} nota={`${p.pedidos.itens.length} ${p.pedidos.itens.length === 1 ? 'pedido' : 'pedidos'}`} />
        <Kpi
          rotulo="A faturar"
          valor={moeda(p.pedidos.a_faturar)}
          medidor={contrato > 0 ? { fracao: (num(p.pedidos.faturado) ?? 0) / contrato } : undefined}
          nota={`faturado ${moeda(p.pedidos.faturado)}`}
        />
        {avanco !== null ? (
          <Kpi rotulo="Avanço" valor={percentual(p.dados.avanco_pct)} medidor={{ fracao: avanco / 100 }} nota="informado na reunião" />
        ) : (
          <Kpi rotulo="Total do projeto" valor={moeda(t.total)} nota={num(t.base_zero) !== null ? `base 0 ${moeda(t.base_zero)}` : 'sem base 0'} />
        )}
      </div>
      {p.dados.alertas.trim() && (
        <div className="cm-alerta" role="note">
          <IconeAlerta />
          <div>
            <strong>Alerta</strong>
            <p className="b-texto-livre">{p.dados.alertas}</p>
          </div>
        </div>
      )}

      <div className="b-duas cm-duas">
        <div className="cm-coluna">
          <Bloco titulo="Custos por componente" sub="Toque numa linha para ver CMV, provisão, pedido a aprovar, RCs e CMV não planejado.">
            <Legenda
              series={[
                { nome: 'Total', tipo: 'barra' },
                { nome: 'Base 0', tipo: 'marca' },
              ]}
              alerta="Passou da base 0"
            />
            <div className="b-tabela-rolagem">
              <table className="b-tabela cm-compacta cm-custos">
                <thead>
                  <tr>
                    <th scope="col">Componente</th>
                    <th scope="col">Base 0</th>
                    <th scope="col">Total</th>
                    <th scope="col" className="cm-so-largo cm-cel-barra">
                      Total × base 0
                    </th>
                    <th scope="col">Saldo</th>
                  </tr>
                </thead>
                <tbody>
                  {[...p.custos.linhas, t].map((l) => {
                    const total = l.componente === 'total'
                    const barra = total ? null : (
                      <Medidor
                        fracao={(num(l.total) ?? 0) / escalaDosCustos}
                        marca={num(l.base_zero) !== null ? (num(l.base_zero) ?? 0) / escalaDosCustos : null}
                        estouro={num(l.base_zero) !== null && (num(l.total) ?? 0) > (num(l.base_zero) ?? 0)}
                      />
                    )
                    return (
                      <tr key={l.componente} className={total ? 'b-total b-tocavel' : 'b-tocavel'} {...abrir(l)}>
                        <td className="cm-cel-nome">
                          {l.nome}
                          {barra && <span className="cm-so-estreito">{barra}</span>}
                        </td>
                        <td>{moeda(l.base_zero)}</td>
                        <td>{moeda(l.total)}</td>
                        <td className="cm-so-largo cm-cel-barra">{barra}</td>
                        <td>
                          <ValorDoDesvio valor={l.saldo} semBase="—" />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Bloco>

          {p.variacoes && (
            <Bloco
              titulo={`Desde a reunião ${p.variacoes.reuniao}`}
              sub="O que entrou em cada componente depois da reunião anterior."
              acoes={variacaoTotal ? <span className="cm-etiqueta b-num">total {variacaoTotal > 0 ? '+' : ''}{moeda(variacaoTotal)}</span> : undefined}
            >
              {p.variacoes.linhas.length ? (
                <div className="b-tabela-rolagem">
                  <table className="b-tabela cm-compacta">
                    <thead>
                      <tr>
                        <th scope="col">Componente</th>
                        <th scope="col">CMV</th>
                        <th scope="col">Provisão</th>
                        <th scope="col">A aprovar</th>
                        <th scope="col">RCs</th>
                      </tr>
                    </thead>
                    <tbody>
                      {p.variacoes.linhas.map((l) => (
                        <tr key={l.nome}>
                          <td>{l.nome}</td>
                          {[l.cmv, l.provisao, l.pedido_a_aprovar, l.rcs_emitidas].map((v, i) => (
                            <td key={i} className={num(v) ? undefined : 'cm-nada'}>
                              {comSinal(v)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="v-nota">Nada mudou desde a reunião anterior.</p>
              )}
            </Bloco>
          )}
        </div>

        <div className="cm-coluna">
          {meses.length > 0 && (
            <Bloco titulo="Faturamento previsto × realizado" sub="Meses à frente aparecem só com o traço do previsto.">
              <GraficoColunas
                titulo="Faturamento previsto e realizado por mês"
                rotulos={meses.map((m) => mesCurto(m.mes))}
                series={[
                  { nome: 'Realizado', tipo: 'barra', valores: meses.map((m) => (semRealizado(m) ? null : num(m.realizado))) },
                  { nome: 'Previsto', tipo: 'marca', valores: meses.map((m) => num(m.previsto)) },
                ]}
                formatar={moeda}
                formatarEixo={curto}
                escolhido={aberto >= 0 ? aberto : null}
                rotuloEm={aberto >= 0 ? [aberto] : []}
                altura={220}
              />
            </Bloco>
          )}

          {p.pedidos.itens.length > 0 && (
            <Bloco titulo="Pedidos do projeto" sub="A barra mostra quanto de cada pedido já foi faturado.">
              <div className="b-tabela-rolagem">
                <table className="b-tabela cm-compacta cm-pedidos">
                  <thead>
                    <tr>
                      <th scope="col">Pedido</th>
                      <th scope="col">Valor</th>
                      <th scope="col">Faturado</th>
                      <th scope="col">A faturar</th>
                    </tr>
                  </thead>
                  <tbody>
                    {p.pedidos.itens.map((x) => (
                      <tr key={`${x.tipo}${x.numero}`}>
                        <td className="cm-cel-nome">
                          <span>
                            {x.descricao || `Pedido ${x.numero}`} <small className="b-fraco">{x.numero}</small>
                          </span>
                          {(num(x.valor_total) ?? 0) > 0 && <Medidor fracao={(num(x.faturado) ?? 0) / (num(x.valor_total) ?? 1)} />}
                        </td>
                        <td>{moeda(x.valor_total)}</td>
                        <td>{moeda(x.faturado)}</td>
                        <td>{moeda(x.a_faturar)}</td>
                      </tr>
                    ))}
                    {p.pedidos.itens.length > 1 && (
                      <tr className="b-total">
                        <td>Total</td>
                        <td>{moeda(p.pedidos.valor_total)}</td>
                        <td>{moeda(p.pedidos.faturado)}</td>
                        <td>{moeda(p.pedidos.a_faturar)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Bloco>
          )}

          {temTexto && (
            <Bloco className="cm-textos">
              {p.dados.observacao.trim() && (
                <div>
                  <h2>Observações</h2>
                  <p className="b-texto-livre">{p.dados.observacao}</p>
                </div>
              )}
              {p.configuracao.informacao.trim() && (
                <div>
                  <h2>Sobre o projeto</h2>
                  <p className="b-texto-livre">{p.configuracao.informacao}</p>
                </div>
              )}
            </Bloco>
          )}
        </div>
      </div>

      {(p.dados.cronograma.trim() || p.dados.tem_imagem_do_cronograma) && (
        <Bloco titulo="Cronograma" className="cm-cronograma">
          {p.dados.cronograma.trim() && <p className="b-texto-livre">{p.dados.cronograma}</p>}
          {p.dados.tem_imagem_do_cronograma && <Cronograma reuniao={reuniao} projeto={projeto} />}
        </Bloco>
      )}
      {veAcumulado && (
        <a className="b-recado b-recado-botao" href={`#/orcamento/projetos/${p.projeto.empresa_codigo}/${p.projeto.codigo}`}>
          <span>
            <strong>Acumulado de hoje</strong>
            <br />
            <small className="b-fraco">gasto e faturado por ano, na tela Projetos</small>
          </span>
          <span aria-hidden="true">›</span>
        </a>
      )}

      {linha && (
        <Folha titulo={`${linha.nome} · Reunião ${p.reuniao.numero}`} aoFechar={() => definirLinha(null)}>
          <Par rotulo="CMV recebido" valor={moeda(linha.cmv)} />
          <Par rotulo="Provisão (pedidos de compra)" valor={moeda(linha.provisao)} />
          <Par rotulo="Pedido a aprovar" valor={moeda(linha.pedido_a_aprovar)} />
          <Par rotulo="RCs emitidas" valor={moeda(linha.rcs_emitidas)} />
          <Par rotulo="Total" valor={moeda(linha.total)} />
          <Par rotulo="Base 0" valor={moeda(linha.base_zero)} />
          <Par rotulo="Saldo" valor={moeda(linha.saldo)} tom={negativo(linha.saldo) ? 'ruim' : undefined} />
          <Par rotulo="Budget" valor={moeda(linha.budget)} />
          <Par rotulo="CMV não planejado (informativo)" valor={moeda(linha.cmv_nao_planejado)} />
        </Folha>
      )}
    </>
  )
}

// ======================================================================================================
// S&OP
// ======================================================================================================

type NomeValor = { nome: string; valor: string }
type Unidade = {
  tipo: 'unidade' | 'consolidado' | 'equipe' | 'vendedor'
  codigo: string
  nome: string
  orcamento_por_marca: { versao: string; vigente: boolean; por_marca: NomeValor[] }[]
  faturamento_do_mes: Valor
  vendas_do_mes: Valor
  planejado_total: Valor
  carteira_total: Valor
  faturamento_por_marca: NomeValor[]
  vendas_por_marca: NomeValor[]
  planejado_por_marca: NomeValor[]
  carteira_por_marca: NomeValor[]
  previsto_ate_o_fim_do_mes_por_marca: NomeValor[]
  previsao_por_marca_e_mes: { marca: string; meses: Record<string, string> }[]
  em_atraso_e_a_faturar: { marca: string; atrasado: string; a_faturar: string }[]
}
type Comite = {
  competencia: string
  unidades: Unidade[]
  dados: { tabelas: Record<string, Record<string, string>[]>; comentarios: Record<string, string> }
  fechado_em: string | null
  fechado_por: string | null
}
type DadosSop = { meses: { competencia: string; fechado_em: string; fechado_por: string | null }[]; comite: Comite | null }

const porNome = (lista: NomeValor[]) => Object.fromEntries(lista.map((i) => [i.nome, Number(i.valor)]))
const soma = (lista: NomeValor[]) => lista.reduce((a, i) => a + Number(i.valor), 0)
const TIPOS_DE_RECORTE: [Unidade['tipo'], string][] = [
  ['consolidado', 'Consolidado'],
  ['unidade', 'Unidades'],
  ['equipe', 'Equipes'],
  ['vendedor', 'Vendedores'],
]

type Coluna = { chave: string; nome: string; valor?: boolean }
const TABELAS: { chave: string; titulo: string; colunas: Coluna[] }[] = [
  {
    chave: 'refaturamentos',
    titulo: 'Notas canceladas e refaturadas',
    colunas: [
      { chave: 'cliente', nome: 'Cliente' },
      { chave: 'valor', nome: 'Valor de venda', valor: true },
      { chave: 'data', nome: 'Data' },
      { chave: 'nf', nome: 'NF (nova/antiga)' },
      { chave: 'tratativa', nome: 'Tratativa' },
      { chave: 'motivo', nome: 'Motivo' },
      { chave: 'vendedor', nome: 'Vendedor' },
    ],
  },
  {
    chave: 'devolucoes',
    titulo: 'Devoluções',
    colunas: [
      { chave: 'cliente', nome: 'Cliente' },
      { chave: 'valor', nome: 'Valor', valor: true },
      { chave: 'unidade', nome: 'Unidade' },
      { chave: 'nf', nome: 'NF' },
      { chave: 'motivo', nome: 'Motivo' },
    ],
  },
  {
    chave: 'fornecedores',
    titulo: 'Pedidos de fornecedores atrasados',
    colunas: [
      { chave: 'cliente', nome: 'Cliente' },
      { chave: 'valor', nome: 'Valor de venda', valor: true },
      { chave: 'unidade', nome: 'Unidade' },
      { chave: 'marca', nome: 'Marca' },
      { chave: 'pedido', nome: 'Pedido de venda' },
      { chave: 'entrega', nome: 'Data de entrega' },
      { chave: 'situacao', nome: 'Situação com o fornecedor' },
    ],
  },
  {
    chave: 'lead_time',
    titulo: 'Lead time médio (dias)',
    colunas: [
      { chave: 'marca', nome: 'Marca' },
      { chave: 'fornecedor_teaga', nome: 'Fornecedor × Teagá' },
      { chave: 'fornecedor_teaga_real', nome: 'Fornecedor × Teagá (real)' },
      { chave: 'entrada_saida', nome: 'Entrada × Saída' },
      { chave: 'saida_entrega', nome: 'Saída Teagá × entrega no cliente' },
      { chave: 'venda_entrega', nome: 'Venda × entrega no cliente' },
    ],
  },
]

function Comentario({ texto }: { texto?: string }) {
  if (!texto?.trim()) return null
  return (
    <blockquote className="b-comentario">
      {texto}
      <small> · comentário do comitê</small>
    </blockquote>
  )
}

const dataBr = (texto: string) => (/^\d{4}-\d{2}-\d{2}$/.test(texto) ? data(texto) : texto)

// Tabelas digitadas no comitê: um cartão por linha, com o que identifica em cima e os campos em grade embaixo.
function TabelaDigitada({ linhas, colunas }: { linhas: Record<string, string>[]; colunas: Coluna[] }) {
  if (!linhas.length) return <p className="v-nota">Nada informado neste mês.</p>
  const [titulo, valor, ...resto] = colunas
  const campos = valor?.valor ? resto : [valor, ...resto].filter(Boolean)
  return (
    <ul className="cm-digitada">
      {linhas.map((l, i) => (
        <li key={i}>
          <div className="b-lista-cab">
            <strong>{l[titulo.chave] || '—'}</strong>
            {valor?.valor && <span className="b-num">{moeda(l[valor.chave] || null)}</span>}
          </div>
          <dl className="cm-campos">
            {campos
              .filter((c) => l[c.chave]?.trim())
              .map((c) => (
                <div key={c.chave}>
                  <dt>{c.nome}</dt>
                  <dd>{dataBr(l[c.chave])}</dd>
                </div>
              ))}
          </dl>
        </li>
      ))}
    </ul>
  )
}

function TabelaPorMarca({ cabecalho, linhas, total }: { cabecalho: string[]; linhas: (string | ReactNode)[][]; total?: (string | ReactNode)[] }) {
  return (
    <div className="b-tabela-rolagem">
      <table className="b-tabela cm-compacta">
        <thead>
          <tr>
            {cabecalho.map((c, i) => (
              <th key={i} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map((l, i) => (
            <tr key={i}>
              {l.map((c, j) => (
                <td key={j} className={j === 0 ? 'cm-cel-nome' : undefined}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
          {total && (
            <tr className="b-total">
              {total.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

// Ranking com alvo: a barra é o realizado, o traço verde é o alvo (orçamento, planejado), todas na mesma escala.
// À direita, o valor, o alvo e o quanto ficou acima ou abaixo (seta + sinal, nunca só cor).
type LinhaComAlvo = { nome: string; valor: number; alvo: number }

function Atingido({ valor, alvo, modo }: { valor: number; alvo: number; modo: 'atingido' | 'desvio' }) {
  if (!alvo) return <small className="cm-pct">—</small>
  const bom = valor >= alvo
  return (
    <small className={`cm-pct ${bom ? 'b-seta-bom' : 'ruim b-seta-ruim'}`}>
      {modo === 'atingido' ? `${Math.round((valor / alvo) * 100)}%` : pctSinal((valor - alvo) / alvo)}
    </small>
  )
}

function RankComAlvo({
  linhas,
  modo,
  nomeDoAlvo,
  total,
}: {
  linhas: LinhaComAlvo[]
  modo: 'atingido' | 'desvio'
  nomeDoAlvo: string
  total?: LinhaComAlvo
}) {
  const escala = Math.max(1, ...linhas.flatMap((l) => [l.valor, l.alvo]))
  return (
    <div className="cm-rank-caixa">
      <ul className="b-rank cm-rank">
        {linhas.map((l) => (
          <li key={l.nome}>
            <span className="b-rank-nome">{l.nome}</span>
            <Medidor fracao={l.valor / escala} marca={l.alvo ? l.alvo / escala : null} />
            <span className="cm-rank-valor b-num">
              <b>{moeda(l.valor)}</b>
              <span className="cm-de">
                <span className="g-sr">{nomeDoAlvo} </span>de {moeda(l.alvo)}
              </span>
              <Atingido valor={l.valor} alvo={l.alvo} modo={modo} />
            </span>
          </li>
        ))}
      </ul>
      {total && (
        <div className="cm-rank-total">
          <span>{total.nome}</span>
          <span className="cm-rank-valor b-num">
            <b>{moeda(total.valor)}</b>
            <span className="cm-de">de {moeda(total.alvo)}</span>
            <Atingido valor={total.valor} alvo={total.alvo} modo={modo} />
          </span>
        </div>
      )}
    </div>
  )
}

// Barra de duas partes na mesma escala das outras linhas (ex.: faturado + previsto; em atraso + a faturar).
function Partes({ partes, escala }: { partes: { valor: number; tom: 'real' | 'claro' | 'alerta' }[]; escala: number }) {
  const total = partes.reduce((a, p) => a + Math.max(0, p.valor), 0)
  if (!total) return <span className="cm-partes vazio" aria-hidden="true" />
  return (
    <span className="cm-partes" aria-hidden="true">
      <span style={{ width: `${Math.min(1, total / (escala || 1)) * 100}%` }}>
        {partes
          .filter((p) => p.valor > 0)
          .map((p) => (
            <i key={p.tom} className={p.tom} style={{ flexGrow: p.valor }} />
          ))}
      </span>
    </span>
  )
}

function ChavesDasPartes({ chaves }: { chaves: { nome: string; tom: 'real' | 'claro' | 'alerta' }[] }) {
  return (
    <div className="g-legenda">
      {chaves.map((c) => (
        <span key={c.nome}>
          <i className={`g-chave cm-chave-${c.tom}`} aria-hidden="true" />
          {c.nome}
        </span>
      ))}
    </div>
  )
}

type Parte = 'vendas' | 'projecao' | 'previsao' | string

function ParteDoSop({ parte, u, comite }: { parte: Parte; u: Unidade; comite: Comite }) {
  const c = comite.dados.comentarios
  if (parte === 'vendas') {
    const pla = porNome(u.planejado_por_marca)
    const ven = porNome(u.vendas_por_marca)
    const marcas = [...new Set([...Object.keys(pla), ...Object.keys(ven)])].sort((a, b) => (ven[b] ?? 0) - (ven[a] ?? 0))
    return (
      <>
        <Legenda
          series={[
            { nome: 'Vendido', tipo: 'barra' },
            { nome: 'Planejado', tipo: 'marca' },
          ]}
        />
        <RankComAlvo
          modo="desvio"
          nomeDoAlvo="planejado"
          linhas={marcas.map((m) => ({ nome: m, valor: ven[m] ?? 0, alvo: pla[m] ?? 0 }))}
          total={{ nome: 'Total', valor: num(u.vendas_do_mes) ?? 0, alvo: num(u.planejado_total) ?? 0 }}
        />
        <Comentario texto={c[`desempenho_${u.codigo}`]} />
      </>
    )
  }
  if (parte === 'projecao') {
    const fat = porNome(u.faturamento_por_marca)
    const prev = porNome(u.previsto_ate_o_fim_do_mes_por_marca)
    const car = porNome(u.carteira_por_marca)
    const marcas = [...new Set([...Object.keys(fat), ...Object.keys(prev), ...Object.keys(car)])].sort(
      (a, b) => (fat[b] ?? 0) + (prev[b] ?? 0) - (fat[a] ?? 0) - (prev[a] ?? 0),
    )
    const previsto = soma(u.previsto_ate_o_fim_do_mes_por_marca)
    const escala = Math.max(1, ...marcas.map((m) => (fat[m] ?? 0) + (prev[m] ?? 0)))
    return (
      <>
        <p className="v-nota">Faturado no mês + previsto (carteira com entrega até o fim do mês) = projetado.</p>
        <ChavesDasPartes
          chaves={[
            { nome: 'Faturado', tom: 'real' },
            { nome: 'Previsto até o fim do mês', tom: 'claro' },
          ]}
        />
        <TabelaPorMarca
          cabecalho={['Marca', 'Faturado', 'Previsto', 'Projetado', 'Carteira']}
          linhas={marcas.map((m) => [
            <>
              {m}
              <Partes
                escala={escala}
                partes={[
                  { valor: fat[m] ?? 0, tom: 'real' },
                  { valor: prev[m] ?? 0, tom: 'claro' },
                ]}
              />
            </>,
            moeda(fat[m] ?? 0),
            moeda(prev[m] ?? 0),
            moeda((fat[m] ?? 0) + (prev[m] ?? 0)),
            moeda(car[m] ?? 0),
          ])}
          total={['Total', moeda(u.faturamento_do_mes), moeda(previsto), moeda((num(u.faturamento_do_mes) ?? 0) + previsto), moeda(u.carteira_total)]}
        />
        <Comentario texto={c[`projecao_${u.codigo}`]} />
      </>
    )
  }
  if (parte === 'previsao') {
    const meses = [...new Set(u.previsao_por_marca_e_mes.flatMap((p) => Object.keys(p.meses)))].sort()
    const nomeCurto = (m: string) => (m === 'sem previsão' ? 'Sem prev.' : `${m.slice(5)}/${m.slice(2, 4)}`)
    const escala = Math.max(1, ...u.em_atraso_e_a_faturar.map((a) => Number(a.atrasado) + Number(a.a_faturar)))
    return (
      <>
        <h3 className="cm-sub">Em atraso e a faturar</h3>
        <ChavesDasPartes
          chaves={[
            { nome: 'Em atraso', tom: 'alerta' },
            { nome: 'A faturar', tom: 'real' },
          ]}
        />
        <TabelaPorMarca
          cabecalho={['Marca', 'Em atraso', 'A faturar', 'Total']}
          linhas={u.em_atraso_e_a_faturar.map((a) => [
            <>
              {a.marca}
              <Partes
                escala={escala}
                partes={[
                  { valor: Number(a.atrasado), tom: 'alerta' },
                  { valor: Number(a.a_faturar), tom: 'real' },
                ]}
              />
            </>,
            <span className={Number(a.atrasado) ? 'ruim' : undefined}>{moeda(a.atrasado)}</span>,
            moeda(a.a_faturar),
            moeda(Number(a.atrasado) + Number(a.a_faturar)),
          ])}
        />
        <h3 className="cm-sub">Previsão de faturamento por mês</h3>
        {meses.length > 0 && (
          <GraficoColunas
            titulo="Previsão de faturamento por mês, soma das marcas"
            rotulos={meses.map(nomeCurto)}
            series={[
              {
                nome: 'Previsão (todas as marcas)',
                tipo: 'barra',
                valores: meses.map((m) => u.previsao_por_marca_e_mes.reduce((a, p) => a + (Number(p.meses[m]) || 0), 0)),
              },
            ]}
            formatar={moeda}
            formatarEixo={curto}
            altura={170}
            semTabela
          />
        )}
        <TabelaPorMarca
          cabecalho={['Marca', ...meses.map(nomeCurto)]}
          linhas={u.previsao_por_marca_e_mes.map((p) => [p.marca, ...meses.map((m) => (p.meses[m] ? moeda(p.meses[m]) : '—'))])}
        />
        <Comentario texto={c[`previsao_${u.codigo}`]} />
      </>
    )
  }
  const tabela = TABELAS.find((t) => t.chave === parte)
  if (!tabela) return null
  return (
    <>
      <TabelaDigitada linhas={comite.dados.tabelas[tabela.chave] ?? []} colunas={tabela.colunas} />
      <Comentario texto={c[tabela.chave]} />
    </>
  )
}

function ComiteDeSop({ mes, troca }: { mes?: string; troca?: ReactNode }) {
  const [recorte, definirRecorte] = useState<string | null>(null)
  const [escolher, definirEscolher] = useState(false)
  const [parte, definirParte] = useState<{ chave: Parte; titulo: string } | null>(null)
  const { dados, erro, carregando, recarregar } = useLeitura<DadosSop>(enderecoDe('app/bolso/comites/sop/', { mes }))
  const comite = dados?.comite
  const meses = dados?.meses ?? []
  const posicao = comite ? meses.findIndex((m) => m.competencia === comite.competencia) : -1
  const anterior = posicao >= 0 && posicao < meses.length - 1 ? () => ir(`#/comites/sop/${meses[posicao + 1].competencia}`) : undefined
  const proximo = posicao > 0 ? () => ir(`#/comites/sop/${meses[posicao - 1].competencia}`) : undefined
  const deslize = useDeslize(anterior, proximo)

  if (carregando && !dados) return <ComTroca troca={troca}><Carregando /></ComTroca>
  if (erro && !dados) return <ComTroca troca={troca}><Aviso texto={erro} tentar={recarregar} /></ComTroca>
  if (!dados || !comite)
    return (
      <ComTroca troca={troca}>
        <Aviso texto="Ainda não há comitê de S&OP fechado no financeiro. O mês aparece aqui quando o responsável fechar o comitê." />
      </ComTroca>
    )

  const padrao = comite.unidades.find((u) => u.tipo === 'consolidado') ?? comite.unidades[0]
  const u = comite.unidades.find((x) => x.codigo === recorte) ?? padrao
  if (!u) return <ComTroca troca={troca}><Aviso texto="O comitê deste mês não tem nenhuma unidade." /></ComTroca>
  const vigente = u.orcamento_por_marca.find((v) => v.vigente) ?? u.orcamento_por_marca.at(-1)
  const orcado = vigente ? soma(vigente.por_marca) : 0
  const faturado = num(u.faturamento_do_mes) ?? 0
  const vendido = num(u.vendas_do_mes) ?? 0
  const planejado = num(u.planejado_total) ?? 0
  const atrasado = u.em_atraso_e_a_faturar.reduce((a, x) => a + Number(x.atrasado), 0)
  const carteira = num(u.carteira_total) ?? 0
  const previstoNoMes = soma(u.previsto_ate_o_fim_do_mes_por_marca)
  const fat = porNome(u.faturamento_por_marca)
  const orc = vigente ? porNome(vigente.por_marca) : {}
  const marcas = [...new Set([...Object.keys(fat), ...Object.keys(orc)])]
    .filter((m) => fat[m] || orc[m])
    .sort((a, b) => Math.max(fat[b] ?? 0, orc[b] ?? 0) - Math.max(fat[a] ?? 0, orc[a] ?? 0))
  const c = comite.dados.comentarios
  const quantas = (chave: string) => (comite.dados.tabelas[chave] ?? []).length
  const partes: { chave: Parte; titulo: string; nota?: string }[] = [
    { chave: 'vendas', titulo: 'Vendas × planejamento', nota: planejado ? `${pctSinal((vendido - planejado) / planejado)} sobre o planejado` : undefined },
    { chave: 'projecao', titulo: 'Projeção do mês' },
    { chave: 'previsao', titulo: 'Previsão de faturamento e atrasos', nota: atrasado ? `${moeda(atrasado)} em atraso` : undefined },
    ...TABELAS.map((t) => ({ chave: t.chave, titulo: t.titulo, nota: quantas(t.chave) ? `${quantas(t.chave)} ${quantas(t.chave) === 1 ? 'linha' : 'linhas'}` : 'nada informado' })),
  ]
  // barra = realizado, traço = alvo, na escala do maior dos dois
  const contra = (valor: number, alvo: number) => (alvo ? { fracao: valor / Math.max(valor, alvo), marca: alvo / Math.max(valor, alvo) } : undefined)

  return (
    <div className="b-pilha cm-pilha" {...deslize}>
      <div className="cm-faixa">
        {troca}
        <Mes titulo={nomeDoMes(comite.competencia)} anterior={anterior} proximo={proximo} />
        <div className="b-filtros">
          <Chip ativo aoTocar={comite.unidades.length > 1 ? () => definirEscolher(true) : undefined}>
            {u.nome}
            {comite.unidades.length > 1 ? ' ▾' : ''}
          </Chip>
        </div>
        <Origem partes={[comite.fechado_em && `Fechado ${quando(comite.fechado_em)}`, comite.fechado_por && `por ${comite.fechado_por}`, 'números do dia do fechamento']} />
      </div>
      <div className="b-kpis cm-kpis">
        <Kpi
          heroi
          rotulo="Faturado"
          valor={moeda(faturado)}
          medidor={contra(faturado, orcado)}
          nota={orcado ? `${Math.round((faturado / orcado) * 100)}% do orçamento de ${moeda(orcado)}` : 'sem orçamento'}
          tom={orcado ? (faturado >= orcado ? 'bom' : 'ruim') : undefined}
        />
        <Kpi
          rotulo="Vendido"
          valor={moeda(vendido)}
          medidor={contra(vendido, planejado)}
          nota={planejado ? `${pctSinal((vendido - planejado) / planejado)} sobre o planejado` : 'sem planejamento'}
          tom={planejado ? (vendido >= planejado ? 'bom' : 'ruim') : undefined}
        />
        <Kpi
          rotulo="Carteira"
          valor={moeda(carteira)}
          medidor={carteira > 0 ? { fracao: previstoNoMes / carteira } : undefined}
          nota={`previsto no mês ${moeda(previstoNoMes)}`}
        />
        <Kpi
          rotulo="Em atraso"
          valor={moeda(atrasado)}
          medidor={carteira > 0 ? { fracao: atrasado / carteira, estouro: true } : undefined}
          nota={carteira ? `${Math.round((atrasado / carteira) * 100)}% da carteira` : undefined}
          tom={atrasado ? 'ruim' : undefined}
        />
      </div>

      <div className="b-duas cm-duas">
        <Bloco titulo="Faturado × orçamento por marca" sub={vigente ? `Orçamento: ${vigente.versao}` : undefined}>
          {marcas.length ? (
            <>
              <Legenda
                series={[
                  { nome: 'Faturado', tipo: 'barra' },
                  { nome: 'Orçamento', tipo: 'marca' },
                ]}
              >
                <span className="cm-legenda-fim">% do orçamento</span>
              </Legenda>
              <RankComAlvo modo="atingido" nomeDoAlvo="orçamento" linhas={marcas.map((m) => ({ nome: m, valor: fat[m] ?? 0, alvo: orc[m] ?? 0 }))} />
            </>
          ) : (
            <p className="v-nota">Sem faturamento nem orçamento neste recorte.</p>
          )}
          <Comentario texto={c[`fat_${u.codigo}`]} />
        </Bloco>

        <Bloco titulo="Mais do comitê" sub="Toque para abrir cada parte.">
          <ul className="b-lista cm-mais">
            {partes.map((p) => (
              <li key={p.chave}>
                <button className="b-lista-botao" onClick={() => definirParte(p)}>
                  <span className="cm-mais-titulo">{p.titulo}</span>
                  {p.nota && <span className="cm-mais-nota b-num">{p.nota}</span>}
                  <span aria-hidden="true" className="b-fraco">
                    ›
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Bloco>
      </div>

      {parte && (
        <Folha titulo={['vendas', 'projecao', 'previsao'].includes(parte.chave) ? `${parte.titulo} · ${u.nome}` : parte.titulo} aoFechar={() => definirParte(null)}>
          <ParteDoSop parte={parte.chave} u={u} comite={comite} />
        </Folha>
      )}
      {escolher && (
        <Folha titulo="Recorte" aoFechar={() => definirEscolher(false)}>
          {TIPOS_DE_RECORTE.map(([tipo, nome]) => {
            const desse = comite.unidades.filter((x) => x.tipo === tipo)
            if (!desse.length) return null
            return (
              <div key={tipo} className="b-grupo">
                <span className="b-rotulo">{nome}</span>
                <div className="b-opcoes">
                  {desse.map((x) => (
                    <Chip key={x.codigo} ativo={x.codigo === u.codigo} aoTocar={() => (definirRecorte(x.codigo), definirEscolher(false))}>
                      {x.nome}
                    </Chip>
                  ))}
                </div>
              </div>
            )
          })}
        </Folha>
      )}
    </div>
  )
}

// ======================================================================================================
// A aba
// ======================================================================================================

export function TelaComites({ caminho }: { caminho?: string }) {
  const sessao = useSessao()
  const ve = sessao.estado === 'dentro' ? (sessao.perfil.comites ?? { projetos: false, sop: false }) : { projetos: false, sop: false }
  const [qual, a, b] = (caminho ?? '').split('/')
  const comite: 'projetos' | 'sop' = qual === 'sop' || qual === 'projetos' ? qual : ve.projetos ? 'projetos' : 'sop'
  const reuniao = Number(a) || undefined
  const projeto = Number(b) || undefined

  if (comite === 'projetos' && reuniao && projeto && ve.projetos)
    return (
      <main className="v-pagina b-tela cm-tela">
        <ProjetoNoComite key={`${reuniao}-${projeto}`} reuniao={reuniao} projeto={projeto} />
      </main>
    )
  const pode = comite === 'projetos' ? ve.projetos : ve.sop
  // a troca entre os comitês vai na mesma faixa da reunião (ou do mês) e do recorte
  const troca =
    ve.projetos && ve.sop ? (
      <Segmentado
        valor={comite}
        aoMudar={(v) => ir(`#/comites/${v}`)}
        opcoes={[
          { valor: 'projetos', nome: 'Projetos' },
          { valor: 'sop', nome: 'S&OP' },
        ]}
      />
    ) : undefined
  return (
    <main className="v-pagina b-tela cm-tela">
      {!pode ? (
        <ComTroca troca={troca}>
          <Aviso texto="Seu perfil no financeiro não vê este comitê." />
        </ComTroca>
      ) : comite === 'projetos' ? (
        <ReunioesDeProjetos key={reuniao ?? 'ultima'} reuniaoId={reuniao} troca={troca} />
      ) : (
        <ComiteDeSop key={a || 'ultimo'} mes={/^\d{4}-\d{2}$/.test(a ?? '') ? a : undefined} troca={troca} />
      )}
    </main>
  )
}
