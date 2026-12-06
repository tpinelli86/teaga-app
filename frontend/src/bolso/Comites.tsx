import { useState, type ReactNode } from 'react'
import { Aviso, Barra, Carregando, Chip, Folha, Kpi, Mes, Origem, Secao, Segmentado, useDeslize } from './Comum'
import { moeda, nomeDoMes, num, pctSinal, quando, type Valor } from './formato'
import { enderecoDe, ler, useLeitura } from './leitura'
import { useSessao } from './sessao'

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

function Desvio({ valor }: { valor: Valor }) {
  if (num(valor) === null) return <span className="b-selo">sem base 0</span>
  return <span className={`b-selo ${negativo(valor) ? 'ruim' : 'bom'}`}>{moeda(valor)}</span>
}

function ListaDeProjetos({ itens, reuniao }: { itens: ProjetoNaReuniao[]; reuniao: number }) {
  return (
    <ul className="b-lista">
      {itens.map((p) => (
        <li key={p.id}>
          <a className="b-lista-botao b-projeto" href={`#/comites/projetos/${reuniao}/${p.id}`}>
            <div className="b-lista-cab">
              <span>
                <strong>{p.nome}</strong> <small className="b-fraco">{p.codigo}</small>
              </span>
              <Desvio valor={p.desvio} />
            </div>
            <div className="b-linha-fraca">
              {[p.empresa, p.cliente, num(p.avanco_pct) !== null && `avanço ${percentual(p.avanco_pct)}`]
                .filter(Boolean)
                .join(' · ')}
              {p.tem_alerta && <span className="b-selo alerta">alerta</span>}
            </div>
            <div className="b-par">
              <span>
                <small>Faturado no mês</small>
                <b className="b-num">{moeda(p.faturamento_mes)}</b>
              </span>
              <span>
                <small>Gasto no mês</small>
                <b className="b-num">{moeda(p.gasto_mes)}</b>
              </span>
            </div>
          </a>
        </li>
      ))}
    </ul>
  )
}

function ReunioesDeProjetos({ reuniaoId }: { reuniaoId?: number }) {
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

  if (carregando && !dados) return <Carregando />
  if (erro && !dados) return <Aviso texto={erro} tentar={recarregar} />
  if (!dados || !r) return <Aviso texto="Ainda não há reunião de projetos fechada no financeiro. A reunião aparece aqui quando a seguinte é aberta." />

  const detalhados = r.projetos.filter((p) => p.modo_efetivo === 'detalhado')
  const consolidados = r.projetos.filter((p) => p.modo_efetivo !== 'detalhado')
  const acima = r.projetos.filter((p) => negativo(p.desvio)).length
  const fechada = lista[posicao]?.fechada_em
  return (
    <div className="b-pilha" {...deslize}>
      <Mes titulo={`Reunião ${r.reuniao.numero} · ${data(r.reuniao.data)}`} anterior={anterior} proximo={proxima} />
      <Origem partes={[fechada && `Fechada ${quando(fechada)}`, 'números do dia do fechamento']} />
      <div className="b-kpis">
        <Kpi rotulo="Faturado no mês" valor={moeda(r.totais.faturamento_mes)} nota={`${r.projetos.length} projetos na reunião`} />
        <Kpi rotulo="Gasto no mês" valor={moeda(r.totais.gasto_mes)} nota="centro de custo dos projetos" />
        <Kpi rotulo="A investir" valor={moeda(r.totais.a_investir)} nota="pedidos a aprovar + RCs" />
        <Kpi
          rotulo="Desvio da base 0"
          valor={moeda(r.totais.desvio)}
          nota={acima ? `${acima} ${acima === 1 ? 'projeto acima' : 'projetos acima'} da base 0` : 'nenhum projeto acima'}
          tom={negativo(r.totais.desvio) ? 'ruim' : undefined}
        />
      </div>
      {detalhados.length > 0 && (
        <>
          <Secao>Projetos detalhados · {detalhados.length}</Secao>
          <ListaDeProjetos itens={detalhados} reuniao={r.reuniao.id} />
        </>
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

function Cronograma({ reuniao, projeto }: { reuniao: number; projeto: number }) {
  const [imagem, definirImagem] = useState<string | null>(null)
  const [estado, definirEstado] = useState<'parado' | 'lendo' | 'erro'>('parado')
  if (imagem) return <img className="b-cronograma" src={imagem} alt="Cronograma do projeto" />
  return (
    <button
      className="v-botao secundario"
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
  const maior = Math.max(1, ...meses.flatMap((m) => [num(m.previsto) ?? 0, num(m.realizado) ?? 0]))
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
      <div className="b-kpis">
        <Kpi rotulo="Contrato" valor={moeda(p.pedidos.valor_total)} nota={`${p.pedidos.itens.length} ${p.pedidos.itens.length === 1 ? 'pedido' : 'pedidos'}`} />
        <Kpi rotulo="A faturar" valor={moeda(p.pedidos.a_faturar)} nota={`faturado ${moeda(p.pedidos.faturado)}`} />
        <Kpi rotulo="Total do projeto" valor={moeda(t.total)} nota={num(t.base_zero) !== null ? `base 0 ${moeda(t.base_zero)}` : 'sem base 0'} />
        <Kpi
          rotulo="Desvio"
          valor={num(t.desvio) === null ? '—' : moeda(t.desvio)}
          nota={variacaoTotal ? `total ${variacaoTotal > 0 ? '+' : ''}${moeda(variacaoTotal)} desde a R${p.variacoes?.reuniao}` : undefined}
          tom={negativo(t.desvio) ? 'ruim' : undefined}
        />
      </div>
      {num(p.dados.avanco_pct) !== null && (
        <div className="b-avanco">
          <div className="b-lista-cab">
            <span>Avanço</span>
            <b className="b-num">{percentual(p.dados.avanco_pct)}</b>
          </div>
          <Barra fracao={(num(p.dados.avanco_pct) ?? 0) / 100} />
        </div>
      )}
      {p.dados.alertas.trim() && (
        <p className="b-recado alerta b-texto-livre">
          <b>Alertas:</b> {p.dados.alertas}
        </p>
      )}

      <Secao>Custos por componente</Secao>
      <div className="b-tabela-rolagem">
        <table className="b-tabela">
          <thead>
            <tr>
              <th />
              <th>Base 0</th>
              <th>Total</th>
              <th>Saldo</th>
            </tr>
          </thead>
          <tbody>
            {[...p.custos.linhas, t].map((l) => (
              <tr key={l.componente} className={l.componente === 'total' ? 'b-total' : 'b-tocavel'} onClick={() => definirLinha(l)}>
                <td>{l.nome}</td>
                <td>{moeda(l.base_zero)}</td>
                <td>{moeda(l.total)}</td>
                <td className={negativo(l.saldo) ? 'ruim' : undefined}>{moeda(l.saldo)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="v-nota">Toque numa linha para ver CMV, provisão, pedido a aprovar, RCs e CMV não planejado.</p>

      {p.variacoes && (
        <>
          <Secao>Desde a reunião {p.variacoes.reuniao}</Secao>
          <div className="b-tabela-rolagem">
            <table className="b-tabela">
              <thead>
                <tr>
                  <th />
                  <th>CMV</th>
                  <th>Provisão</th>
                  <th>A aprovar</th>
                  <th>RCs</th>
                </tr>
              </thead>
              <tbody>
                {p.variacoes.linhas.map((l) => (
                  <tr key={l.nome}>
                    <td>{l.nome}</td>
                    {[l.cmv, l.provisao, l.pedido_a_aprovar, l.rcs_emitidas].map((v, i) => (
                      <td key={i}>{num(v) ? `${(num(v) ?? 0) > 0 ? '+' : ''}${moeda(v)}` : '—'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {meses.length > 0 && (
        <>
          <Secao>Faturamento previsto × realizado</Secao>
          <ul className="b-lista">
            {meses.map((m) => (
              <li key={m.mes}>
                <div className="b-lista-cab">
                  <span>{m.mes === 'sem previsão' ? 'Sem previsão' : nomeDoMes(m.mes)}</span>
                  <span className="b-num">
                    {moeda(m.realizado)} <small className="b-fraco">de {moeda(m.previsto)} previsto</small>
                  </span>
                </div>
                <Barra fracao={(num(m.realizado) ?? 0) / maior} marca={(num(m.previsto) ?? 0) / maior} />
              </li>
            ))}
          </ul>
        </>
      )}

      {p.pedidos.itens.length > 0 && (
        <>
          <Secao>Pedidos do projeto</Secao>
          <ul className="b-lista">
            {p.pedidos.itens.map((x) => (
              <li key={`${x.tipo}${x.numero}`}>
                <div className="b-lista-cab">
                  <span>
                    {x.descricao || `Pedido ${x.numero}`} <small className="b-fraco">{x.numero}</small>
                  </span>
                  <span className="b-num">{moeda(x.valor_total)}</span>
                </div>
                <div className="b-linha-fraca">
                  faturado {moeda(x.faturado)} · a faturar {moeda(x.a_faturar)}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {(p.dados.cronograma.trim() || p.dados.tem_imagem_do_cronograma) && (
        <>
          <Secao>Cronograma</Secao>
          {p.dados.cronograma.trim() && <p className="b-texto-livre">{p.dados.cronograma}</p>}
          {p.dados.tem_imagem_do_cronograma && <Cronograma reuniao={reuniao} projeto={projeto} />}
        </>
      )}
      {p.dados.observacao.trim() && (
        <>
          <Secao>Observações</Secao>
          <p className="b-texto-livre">{p.dados.observacao}</p>
        </>
      )}
      {p.configuracao.informacao.trim() && (
        <>
          <Secao>Sobre o projeto</Secao>
          <p className="b-texto-livre">{p.configuracao.informacao}</p>
        </>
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

function TabelaDigitada({ linhas, colunas }: { linhas: Record<string, string>[]; colunas: Coluna[] }) {
  if (!linhas.length) return <p className="v-nota">Nada informado neste mês.</p>
  const [titulo, valor, ...resto] = colunas
  return (
    <ul className="b-lista">
      {linhas.map((l, i) => (
        <li key={i}>
          <div className="b-lista-cab">
            <strong>{l[titulo.chave] || '—'}</strong>
            {valor && <span className="b-num">{valor.valor ? moeda(l[valor.chave] || null) : l[valor.chave] || '—'}</span>}
          </div>
          <div className="b-linha-fraca">
            {(valor?.valor ? resto : [valor, ...resto].filter(Boolean))
              .filter((c) => l[c.chave]?.trim())
              .map((c) => `${c.nome}: ${dataBr(l[c.chave])}`)
              .join(' · ')}
          </div>
        </li>
      ))}
    </ul>
  )
}

function TabelaPorMarca({ cabecalho, linhas, total }: { cabecalho: string[]; linhas: (string | ReactNode)[][]; total?: (string | ReactNode)[] }) {
  return (
    <div className="b-tabela-rolagem">
      <table className="b-tabela">
        <thead>
          <tr>
            {cabecalho.map((c, i) => (
              <th key={i}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map((l, i) => (
            <tr key={i}>
              {l.map((c, j) => (
                <td key={j}>{c}</td>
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

type Parte = 'vendas' | 'projecao' | 'previsao' | string

function ParteDoSop({ parte, u, comite }: { parte: Parte; u: Unidade; comite: Comite }) {
  const c = comite.dados.comentarios
  if (parte === 'vendas') {
    const pla = porNome(u.planejado_por_marca)
    const ven = porNome(u.vendas_por_marca)
    const marcas = [...new Set([...Object.keys(pla), ...Object.keys(ven)])].sort((a, b) => (ven[b] ?? 0) - (ven[a] ?? 0))
    const desvio = (v: number, p: number) => (p ? pctSinal((v - p) / p) : '—')
    return (
      <>
        <TabelaPorMarca
          cabecalho={['Marca', 'Planejado', 'Vendido', 'Desvio']}
          linhas={marcas.map((m) => [m, moeda(pla[m] ?? 0), moeda(ven[m] ?? 0), desvio(ven[m] ?? 0, pla[m] ?? 0)])}
          total={['Total', moeda(u.planejado_total), moeda(u.vendas_do_mes), desvio(num(u.vendas_do_mes) ?? 0, num(u.planejado_total) ?? 0)]}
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
    return (
      <>
        <p className="v-nota">Faturado no mês + previsto (carteira com entrega até o fim do mês) = projetado.</p>
        <TabelaPorMarca
          cabecalho={['Marca', 'Faturado', 'Previsto', 'Projetado', 'Carteira']}
          linhas={marcas.map((m) => [m, moeda(fat[m] ?? 0), moeda(prev[m] ?? 0), moeda((fat[m] ?? 0) + (prev[m] ?? 0)), moeda(car[m] ?? 0)])}
          total={['Total', moeda(u.faturamento_do_mes), moeda(previsto), moeda((num(u.faturamento_do_mes) ?? 0) + previsto), moeda(u.carteira_total)]}
        />
        <Comentario texto={c[`projecao_${u.codigo}`]} />
      </>
    )
  }
  if (parte === 'previsao') {
    const meses = [...new Set(u.previsao_por_marca_e_mes.flatMap((p) => Object.keys(p.meses)))].sort()
    const nomeCurto = (m: string) => (m === 'sem previsão' ? 'Sem prev.' : `${m.slice(5)}/${m.slice(2, 4)}`)
    return (
      <>
        <Secao>Em atraso e a faturar</Secao>
        <TabelaPorMarca
          cabecalho={['Marca', 'Em atraso', 'A faturar', 'Total']}
          linhas={u.em_atraso_e_a_faturar.map((a) => [
            a.marca,
            <span className={Number(a.atrasado) ? 'ruim' : undefined}>{moeda(a.atrasado)}</span>,
            moeda(a.a_faturar),
            moeda(Number(a.atrasado) + Number(a.a_faturar)),
          ])}
        />
        <Secao>Previsão de faturamento por mês</Secao>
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

function ComiteDeSop({ mes }: { mes?: string }) {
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

  if (carregando && !dados) return <Carregando />
  if (erro && !dados) return <Aviso texto={erro} tentar={recarregar} />
  if (!dados || !comite) return <Aviso texto="Ainda não há comitê de S&OP fechado no financeiro. O mês aparece aqui quando o responsável fechar o comitê." />

  const padrao = comite.unidades.find((u) => u.tipo === 'consolidado') ?? comite.unidades[0]
  const u = comite.unidades.find((x) => x.codigo === recorte) ?? padrao
  if (!u) return <Aviso texto="O comitê deste mês não tem nenhuma unidade." />
  const vigente = u.orcamento_por_marca.find((v) => v.vigente) ?? u.orcamento_por_marca.at(-1)
  const orcado = vigente ? soma(vigente.por_marca) : 0
  const faturado = num(u.faturamento_do_mes) ?? 0
  const vendido = num(u.vendas_do_mes) ?? 0
  const planejado = num(u.planejado_total) ?? 0
  const atrasado = u.em_atraso_e_a_faturar.reduce((a, x) => a + Number(x.atrasado), 0)
  const carteira = num(u.carteira_total) ?? 0
  const fat = porNome(u.faturamento_por_marca)
  const orc = vigente ? porNome(vigente.por_marca) : {}
  const marcas = [...new Set([...Object.keys(fat), ...Object.keys(orc)])]
    .filter((m) => fat[m] || orc[m])
    .sort((a, b) => Math.max(fat[b] ?? 0, orc[b] ?? 0) - Math.max(fat[a] ?? 0, orc[a] ?? 0))
  const escala = Math.max(1, ...marcas.flatMap((m) => [fat[m] ?? 0, orc[m] ?? 0]))
  const c = comite.dados.comentarios
  const quantas = (chave: string) => (comite.dados.tabelas[chave] ?? []).length
  const partes: { chave: Parte; titulo: string; nota?: string }[] = [
    { chave: 'vendas', titulo: 'Vendas × planejamento', nota: planejado ? `${pctSinal((vendido - planejado) / planejado)} sobre o planejado` : undefined },
    { chave: 'projecao', titulo: 'Projeção do mês' },
    { chave: 'previsao', titulo: 'Previsão de faturamento e atrasos', nota: atrasado ? `${moeda(atrasado)} em atraso` : undefined },
    ...TABELAS.map((t) => ({ chave: t.chave, titulo: t.titulo, nota: quantas(t.chave) ? `${quantas(t.chave)} ${quantas(t.chave) === 1 ? 'linha' : 'linhas'}` : 'nada informado' })),
  ]

  return (
    <div className="b-pilha" {...deslize}>
      <Mes titulo={nomeDoMes(comite.competencia)} anterior={anterior} proximo={proximo} />
      <Origem partes={[comite.fechado_em && `Fechado ${quando(comite.fechado_em)}`, comite.fechado_por && `por ${comite.fechado_por}`, 'números do dia do fechamento']} />
      <div className="b-filtros">
        <Chip ativo aoTocar={comite.unidades.length > 1 ? () => definirEscolher(true) : undefined}>
          {u.nome}
          {comite.unidades.length > 1 ? ' ▾' : ''}
        </Chip>
      </div>
      <div className="b-kpis">
        <Kpi
          rotulo="Faturado"
          valor={moeda(faturado)}
          nota={orcado ? `${Math.round((faturado / orcado) * 100)}% do orçamento` : 'sem orçamento'}
          tom={orcado ? (faturado >= orcado ? 'bom' : 'ruim') : undefined}
        />
        <Kpi
          rotulo="Vendido"
          valor={moeda(vendido)}
          nota={planejado ? `${pctSinal((vendido - planejado) / planejado)} sobre o planejado` : 'sem planejamento'}
          tom={planejado ? (vendido >= planejado ? 'bom' : 'ruim') : undefined}
        />
        <Kpi rotulo="Carteira" valor={moeda(carteira)} nota={`previsto no mês ${moeda(soma(u.previsto_ate_o_fim_do_mes_por_marca))}`} />
        <Kpi
          rotulo="Em atraso"
          valor={moeda(atrasado)}
          nota={carteira ? `${Math.round((atrasado / carteira) * 100)}% da carteira` : undefined}
          tom={atrasado ? 'ruim' : undefined}
        />
      </div>

      <Secao>Faturado × orçamento{vigente ? ` (${vigente.versao})` : ''}, por marca</Secao>
      {marcas.length ? (
        <ul className="b-lista">
          {marcas.map((m) => (
            <li key={m}>
              <div className="b-lista-cab">
                <span>{m}</span>
                <span className="b-num">
                  {moeda(fat[m] ?? 0)} <small className="b-fraco">de {moeda(orc[m] ?? 0)}</small>
                </span>
              </div>
              <Barra fracao={(fat[m] ?? 0) / escala} marca={orc[m] ? orc[m] / escala : null} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="v-nota">Sem faturamento nem orçamento neste recorte.</p>
      )}
      <Comentario texto={c[`fat_${u.codigo}`]} />

      <Secao>Mais do comitê</Secao>
      <ul className="b-lista">
        {partes.map((p) => (
          <li key={p.chave}>
            <button className="b-lista-botao" onClick={() => definirParte(p)}>
              <div className="b-lista-cab">
                <span>{p.titulo}</span>
                <span aria-hidden="true" className="b-fraco">
                  ›
                </span>
              </div>
              {p.nota && <div className="b-linha-fraca">{p.nota}</div>}
            </button>
          </li>
        ))}
      </ul>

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
      <main className="v-pagina b-tela">
        <ProjetoNoComite key={`${reuniao}-${projeto}`} reuniao={reuniao} projeto={projeto} />
      </main>
    )
  const pode = comite === 'projetos' ? ve.projetos : ve.sop
  return (
    <main className="v-pagina b-tela">
      {ve.projetos && ve.sop && (
        <Segmentado
          valor={comite}
          aoMudar={(v) => ir(`#/comites/${v}`)}
          opcoes={[
            { valor: 'projetos', nome: 'Projetos' },
            { valor: 'sop', nome: 'S&OP' },
          ]}
        />
      )}
      {!pode ? (
        <Aviso texto="Seu perfil no financeiro não vê este comitê." />
      ) : comite === 'projetos' ? (
        <ReunioesDeProjetos key={reuniao ?? 'ultima'} reuniaoId={reuniao} />
      ) : (
        <ComiteDeSop key={a || 'ultimo'} mes={/^\d{4}-\d{2}$/.test(a ?? '') ? a : undefined} />
      )}
    </main>
  )
}
