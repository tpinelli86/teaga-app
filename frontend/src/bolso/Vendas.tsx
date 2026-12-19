import { useState } from 'react'
import { Aviso, Bloco, Carregando, Chip, Folha, Kpi, Lista, Mes, Origem, Segmentado, useDeslize } from './Comum'
import { GraficoColunas, Segmentos } from './Graficos'
import { MESES_CURTOS, mesAtual, moeda, moedaCheia, nomeDoMes, num, pct, quando, somarMes, type Valor } from './formato'
import { enderecoDe, useLeitura } from './leitura'
import { useSessao } from './sessao'
import './vendas.css'

// Vendas de bolso: a tela Vendas do financeiro no celular. Quatro medidas que não se misturam (budget de faturamento,
// faturado, S&OP e vendido) mais a carteira. Gestor, S&OP e direção usam a rota da própria tela; o vendedor, a versão
// recortada no que é dele (sem os outros vendedores).

type Item = { nome: string; valor: string }
type Pedido = { numero: string; cliente: string; vendedor: string; saldo: string; previsao: string | null; etapa: string }

type Painel = {
  unidade: { codigo: string; nome: string }
  unidades?: { codigo: string; nome: string }[]
  competencia: string
  modo?: 'vendedor' | 'projeto' | 'produto'
  avisos?: string[]
  previa?: boolean
  lido_em?: string | null
  budget?: string
  faturamento: {
    mes: Valor
    previa?: boolean
    orcamento_do_mes: Valor
    desvio_do_mes: Valor
    saldo_a_faturar?: Valor
    dias_uteis_restantes?: number
    necessario_por_dia?: Valor
    semana: Valor
    semana_de: string
    acumulado_do_ano: Valor
    orcamento_acumulado: Valor
    orcamento_do_ano: Valor
    clientes: number
    por_dia: { dia: number; valor: string }[]
    por_cliente: Item[]
    por_marca: Item[]
    por_vendedor?: Item[]
    por_projeto?: Item[]
    por_prazo?: Item[]
    por_estado?: Item[]
    por_tipo?: Item[]
    evolucao_do_orcamento?: { nome: string; valor: string; vigente: boolean }[]
    fora?: { total: string; notas: { nota: string; data: string; cliente: string; situacao: string; valor: string }[] }
    comissoes?: { por_vendedor: Item[]; sem_percentual: string }
  }
  comissao?: { valor: Valor; sem_percentual: Valor } | null
  vendas?: { mes: Valor; mes_no_sop?: Valor; pedidos: number; planejado: Valor; desvio: Valor; por_cliente: Item[]; por_marca: Item[]; por_vendedor: Item[]; por_projeto: Item[] }
  carteira: {
    total: Valor
    pedidos: number
    por_cliente: Item[]
    por_vendedor?: Item[]
    por_mes?: Item[]
    por_semana?: { de: string; valor: string }[]
    atrasados?: Valor
    sem_previsao?: Valor
    lista: Pedido[]
  }
  ano: { budget: Valor[]; faturado: Valor[]; sop?: Valor[]; vendas?: Valor[] }
}

type Parte = 'resumo' | 'semanas' | 'carteira' | 'cortes' | 'ano'

const data = (iso: string | null) => (iso ? iso.split('-').reverse().slice(0, 2).join('/') : 'sem previsão')

// eixo dos gráficos: curto, sem "R$" (o título do bloco já diz que é dinheiro)
const curto = (n: number) => {
  const a = Math.abs(n)
  const s = n < 0 ? '−' : ''
  const f = (x: number) => x.toLocaleString('pt-BR', { maximumFractionDigits: x < 10 ? 1 : 0 })
  if (a >= 1e9) return `${s}${f(a / 1e9)} bi`
  if (a >= 1e6) return `${s}${f(a / 1e6)} mi`
  if (a >= 1e3) return `${s}${f(a / 1e3)} mil`
  return `${s}${f(a)}`
}

const serie = (valores: Valor[]) => valores.map((v) => num(v))

function Resumo({ d, aoEscolherMes }: { d: Painel; aoEscolherMes: (i: number) => void }) {
  const f = d.faturamento
  const v = d.vendas
  const a = d.ano
  const [verFora, definirVerFora] = useState(false)
  const vendidoNoSop = num(v?.mes_no_sop) ?? num(v?.mes) ?? 0
  const evolucao = f.evolucao_do_orcamento ?? []
  const fracaoMes = num(f.orcamento_do_mes) ? (num(f.mes) ?? 0) / (num(f.orcamento_do_mes) ?? 1) : null
  const fracaoAno = num(f.orcamento_acumulado) ? (num(f.acumulado_do_ano) ?? 0) / (num(f.orcamento_acumulado) ?? 1) : null
  const fracaoSop = v && num(v.planejado) ? vendidoNoSop / (num(v.planejado) ?? 1) : null
  const mesAberto = Number(d.competencia.split('-')[1]) - 1
  const temFora = !!f.fora && !!num(f.fora.total)
  const aoLado = evolucao.length > 1 || temFora || !!d.avisos?.length
  const grafico = (
    <Bloco titulo="Faturamento no ano" sub="Faturado contra o orçamento de cada mês. Toque num mês para abri-lo.">
      <GraficoColunas
        titulo="Faturado e orçamento de faturamento por mês"
        rotulos={MESES_CURTOS}
        series={[
          { nome: 'Faturado', tipo: 'barra', valores: serie(a.faturado) },
          { nome: 'Orçamento', tipo: 'marca', valores: serie(a.budget) },
          ...(a.vendas ? [{ nome: 'Vendido', tipo: 'ponto' as const, valores: serie(a.vendas) }] : []),
        ]}
        formatar={moeda}
        formatarEixo={curto}
        escolhido={mesAberto}
        aoEscolher={aoEscolherMes}
        rotuloEm={[mesAberto]}
        altura={210}
      />
    </Bloco>
  )
  return (
    <>
      <div className="b-kpis vd-kpis">
        <Kpi
          heroi
          rotulo={f.previa || d.previa ? 'Faturado no mês (prévia)' : 'Faturado no mês'}
          valor={moeda(f.mes)}
          medidor={fracaoMes !== null ? { fracao: fracaoMes } : undefined}
          nota={
            fracaoMes !== null ? (
              <>
                {pct(fracaoMes)} do orçamento de {moeda(f.orcamento_do_mes)}
                {num(f.necessario_por_dia) ? ` · precisa ${moeda(f.necessario_por_dia)} por dia útil` : ''}
              </>
            ) : (
              `Orçamento do mês: ${moeda(f.orcamento_do_mes)}`
            )
          }
        />
        {v ? (
          <Kpi
            rotulo="Vendido no mês"
            valor={moeda(v.mes)}
            // % do S&OP só com a venda das empresas que têm S&OP no mês; o valor grande é a venda toda
            medidor={fracaoSop !== null ? { fracao: fracaoSop } : undefined}
            nota={fracaoSop !== null ? `${pct(fracaoSop)} do S&OP` : `${v.pedidos} pedidos`}
            tom={num(v.planejado) ? (vendidoNoSop >= (num(v.planejado) ?? 0) ? 'bom' : 'ruim') : undefined}
          />
        ) : (
          <Kpi rotulo="Clientes no mês" valor={String(f.clientes)} />
        )}
        <Kpi rotulo="Carteira" valor={moeda(d.carteira.total)} nota={`${d.carteira.pedidos} pedidos a faturar`} />
        <Kpi
          rotulo="Faturado no ano"
          valor={moeda(f.acumulado_do_ano)}
          medidor={fracaoAno !== null ? { fracao: fracaoAno } : undefined}
          nota={fracaoAno !== null ? `${pct(fracaoAno)} do orçado até o mês` : undefined}
          tom={fracaoAno === null ? undefined : fracaoAno >= 1 ? 'bom' : 'ruim'}
        >
          <span className="vd-kpi-pe">Orçamento do ano: {moeda(f.orcamento_do_ano)}</span>
        </Kpi>
        {d.comissao && (
          <Kpi
            rotulo="Minha comissão no mês"
            valor={moeda(d.comissao.valor)}
            nota={num(d.comissao.sem_percentual) ? `${moeda(d.comissao.sem_percentual)} faturado sem % no projeto` : 'faturado × % do projeto'}
          />
        )}
      </div>
      {aoLado ? (
        <div className="b-duas">
          {grafico}
          <div className="vd-pilha">
            {evolucao.length > 1 && (
              <Bloco titulo="Orçamento do mês em cada versão">
                <ul className="b-versoes vd-versoes">
                  {evolucao.map((e) => (
                    <li key={e.nome} className={e.vigente ? 'vigente' : ''}>
                      <span>
                        {e.nome}
                        {e.vigente && <em className="b-selo">vale hoje</em>}
                      </span>
                      <span className="b-num">{moeda(e.valor)}</span>
                    </li>
                  ))}
                </ul>
              </Bloco>
            )}
            {temFora && (
              <button className="b-recado b-recado-botao" onClick={() => definirVerFora(true)}>
                {moeda(f.fora!.total)} em notas fora do faturado (canceladas e devoluções) <span aria-hidden="true">›</span>
              </button>
            )}
            {d.avisos?.map((x) => (
              <p key={x} className="v-nota vd-aviso">
                {x}
              </p>
            ))}
          </div>
        </div>
      ) : (
        grafico
      )}
      {verFora && f.fora && (
        <Folha titulo="Notas fora do faturado" aoFechar={() => definirVerFora(false)}>
          <p className="v-nota">Notas do mês que não entram no faturado: canceladas e devoluções (a devolução sai no mês em que ocorreu).</p>
          <ul className="b-pedidos">
            {f.fora.notas.map((n) => (
              <li key={`${n.nota}-${n.data}-${n.situacao}`}>
                <div>
                  <strong>{n.cliente || 'Sem cliente'}</strong>
                  <span>
                    Nota {n.nota} · {data(n.data)} · {n.situacao}
                  </span>
                </div>
                <span className="b-num">{moedaCheia(n.valor)}</span>
              </li>
            ))}
          </ul>
        </Folha>
      )}
    </>
  )
}

function Semanas({ d, corrente }: { d: Painel; corrente: boolean }) {
  const f = d.faturamento
  const semanas = d.carteira.por_semana ?? []
  return (
    <>
      <div className="b-kpis">
        {corrente && <Kpi rotulo="Faturado na semana" valor={moeda(f.semana)} nota={`desde ${data(f.semana_de)}`} />}
        <Kpi rotulo="A faturar em 8 semanas" valor={moeda(semanas.reduce((s, x) => s + Number(x.valor), 0))} nota="carteira de hoje, pela previsão" />
        {num(d.carteira.atrasados) ? <Kpi rotulo="Previsão vencida" valor={moeda(d.carteira.atrasados)} nota="em carteira" tom="ruim" /> : null}
      </div>
      <div className={semanas.length > 0 ? 'vd-grade' : undefined}>
        <Bloco titulo="Faturado por dia" sub="Notas do mês, no dia da emissão.">
          {f.por_dia.length ? (
            <div className="vd-dias">
              <GraficoColunas
                titulo="Faturado por dia do mês"
                rotulos={f.por_dia.map((x) => String(x.dia))}
                series={[{ nome: 'Faturado', tipo: 'barra', valores: f.por_dia.map((x) => Number(x.valor)) }]}
                formatar={moeda}
                formatarEixo={curto}
                altura={220}
              />
            </div>
          ) : (
            <p className="v-nota">Nenhuma nota neste mês ainda.</p>
          )}
        </Bloco>
        {semanas.length > 0 && (
          <Bloco titulo="Carteira por semana de previsão" sub="O que está em carteira hoje, na semana em que deve faturar.">
            <GraficoColunas
              titulo="Carteira de hoje por semana de previsão"
              rotulos={semanas.map((s) => data(s.de))}
              series={[{ nome: 'A faturar', tipo: 'barra', valores: semanas.map((s) => Number(s.valor)) }]}
              formatar={moeda}
              formatarEixo={curto}
              altura={220}
            />
          </Bloco>
        )}
      </div>
    </>
  )
}

function Carteira({ d }: { d: Painel }) {
  const c = d.carteira
  const total = num(c.total) ?? 0
  const vencida = num(c.atrasados) ?? 0
  const semPrevisao = num(c.sem_previsao) ?? 0
  // a barra só aparece quando as partes cabem no total (previsão vencida e sem previsão são pedaços da carteira)
  const emDia = total - vencida - semPrevisao
  const partes =
    c.atrasados !== undefined && total > 0 && emDia >= 0
      ? [
          { nome: 'Com previsão em dia', valor: emDia, tom: 'real' as const },
          { nome: 'Previsão vencida', valor: vencida, tom: 'alerta' as const },
          ...(c.sem_previsao !== undefined ? [{ nome: 'Sem previsão', valor: semPrevisao, tom: 'claro' as const }] : []),
        ]
      : null
  const porMes = (c.por_mes ?? []).map((m) => ({ nome: /^\d{4}-\d{2}$/.test(m.nome) ? nomeDoMes(m.nome) : m.nome, valor: m.valor }))
  return (
    <>
      <Bloco className="vd-carteira">
        <div className="vd-carteira-topo">
          <div>
            <span className="b-rotulo">A faturar hoje</span>
            <b className="vd-numero b-num">{moeda(c.total)}</b>
            <span className="b-kpi-nota">{c.pedidos} pedidos em carteira</span>
          </div>
          {!partes && c.atrasados !== undefined && (
            <div>
              <span className="b-rotulo">Previsão vencida</span>
              <b className={`vd-numero menor b-num${vencida ? ' ruim' : ''}`}>{moeda(c.atrasados)}</b>
            </div>
          )}
        </div>
        {partes && (
          <>
            <Segmentos partes={partes} />
            <ul className="vd-partes">
              {partes.map((p) => (
                <li key={p.nome}>
                  <i className={`vd-chave ${p.tom}`} aria-hidden="true" />
                  <span>{p.nome}</span>
                  <b className="b-num">{moeda(p.valor)}</b>
                  <small className="b-num">{pct(p.valor / total)}</small>
                </li>
              ))}
            </ul>
          </>
        )}
      </Bloco>
      <div className="b-duas">
        <Bloco titulo="Maiores pedidos" sub={c.lista.length > 20 ? 'Os 20 maiores saldos a faturar.' : undefined}>
          {c.lista.length ? (
            <ul className="vd-pedidos">
              <li className="vd-pedidos-cab" aria-hidden="true">
                <span>Cliente</span>
                <span>Pedido</span>
                <span>Etapa</span>
                <span>Previsão</span>
                <span>Saldo</span>
              </li>
              {c.lista.slice(0, 20).map((p) => (
                <li key={`${p.numero}-${p.cliente}`}>
                  <strong>{p.cliente || 'Sem cliente'}</strong>
                  <span className="vd-pedido-dados">
                    <span>
                      <i>Pedido </i>
                      {p.numero}
                    </span>
                    <span>{p.etapa}</span>
                    <span>
                      <i>previsão </i>
                      {data(p.previsao)}
                    </span>
                  </span>
                  <span className="vd-pedido-saldo b-num">{moedaCheia(p.saldo)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="v-nota">Nenhum pedido em carteira.</p>
          )}
        </Bloco>
        <div className="vd-pilha">
          {porMes.length > 0 && (
            <Bloco titulo="Por mês de previsão">
              <Lista itens={porMes} total={total || null} />
            </Bloco>
          )}
          {c.por_cliente.length > 0 && (
            <Bloco titulo="Por cliente">
              <Lista itens={c.por_cliente} total={total || null} />
            </Bloco>
          )}
        </div>
      </div>
    </>
  )
}

function Detalhes({ d }: { d: Painel }) {
  const [qual, definirQual] = useState<'faturado' | 'vendido'>('faturado')
  const fonte = qual === 'faturado' || !d.vendas ? d.faturamento : d.vendas
  const total = num(qual === 'faturado' || !d.vendas ? d.faturamento.mes : d.vendas.mes)
  const porProjeto = d.modo === 'projeto'
  const medida = qual === 'faturado' || !d.vendas ? 'faturado' : 'vendido'
  return (
    <>
      {d.vendas && (
        <Segmentado
          valor={qual}
          aoMudar={definirQual}
          opcoes={[
            { valor: 'faturado', nome: 'Faturado' },
            { valor: 'vendido', nome: 'Vendido' },
          ]}
        />
      )}
      <div className="vd-grade">
        <Bloco titulo="Clientes" sub={`Quanto cada um pesa no ${medida} do mês.`}>
          <Lista itens={fonte.por_cliente} total={total} />
        </Bloco>
        {porProjeto && fonte.por_projeto?.length ? (
          <Bloco titulo="Projetos">
            <Lista itens={fonte.por_projeto} total={total} />
          </Bloco>
        ) : (
          <Bloco titulo="Marcas">
            <Lista itens={fonte.por_marca} total={total} />
          </Bloco>
        )}
        {fonte.por_vendedor && fonte.por_vendedor.length > 0 && (
          <Bloco titulo="Vendedores">
            <Lista itens={fonte.por_vendedor} total={total} />
          </Bloco>
        )}
        {qual === 'faturado' && (
          <>
            {d.faturamento.comissoes && d.faturamento.comissoes.por_vendedor.length > 0 && (
              <Bloco titulo="Comissões do mês">
                <Lista itens={d.faturamento.comissoes.por_vendedor} />
                {num(d.faturamento.comissoes.sem_percentual) ? (
                  <p className="v-nota vd-aviso">{moeda(d.faturamento.comissoes.sem_percentual)} faturado em projeto sem % de comissão no orçamento.</p>
                ) : null}
              </Bloco>
            )}
            {(d.faturamento.por_prazo?.length ?? 0) > 0 && (
              <Bloco titulo="Prazos de pagamento">
                <Lista itens={d.faturamento.por_prazo!} total={total} />
              </Bloco>
            )}
            {(d.faturamento.por_estado?.length ?? 0) > 0 && (
              <Bloco titulo="Estados">
                <Lista itens={d.faturamento.por_estado!} total={total} />
              </Bloco>
            )}
            {(d.faturamento.por_tipo?.length ?? 0) > 1 && (
              <Bloco titulo="Produto e serviço">
                <Lista itens={d.faturamento.por_tipo!} total={total} />
              </Bloco>
            )}
          </>
        )}
      </div>
    </>
  )
}

function Ano({ d, aoEscolherMes }: { d: Painel; aoEscolherMes: (i: number) => void }) {
  const a = d.ano
  const mesAberto = Number(d.competencia.split('-')[1]) - 1
  const vendido = a.vendas || a.sop
  return (
    <>
      <div className={vendido ? 'vd-grade' : undefined}>
        <Bloco titulo="Faturado × orçamento" sub="Barra: faturado no mês. Traço verde: orçamento de faturamento.">
          <GraficoColunas
            titulo="Faturado e orçamento de faturamento por mês"
            rotulos={MESES_CURTOS}
            series={[
              { nome: 'Faturado', tipo: 'barra', valores: serie(a.faturado) },
              { nome: 'Orçamento', tipo: 'marca', valores: serie(a.budget) },
            ]}
            formatar={moeda}
            formatarEixo={curto}
            escolhido={mesAberto}
            aoEscolher={aoEscolherMes}
            rotuloEm={[mesAberto]}
          />
        </Bloco>
        {vendido && (
          <Bloco titulo="Vendido × S&OP" sub="Barra: pedidos vendidos no mês. Traço verde: o planejado no S&OP.">
            <GraficoColunas
              titulo="Vendido e planejado no S&OP por mês"
              rotulos={MESES_CURTOS}
              series={[
                ...(a.vendas ? [{ nome: 'Vendido', tipo: 'barra' as const, valores: serie(a.vendas) }] : []),
                ...(a.sop ? [{ nome: 'S&OP', tipo: 'marca' as const, valores: serie(a.sop) }] : []),
              ]}
              formatar={moeda}
              formatarEixo={curto}
              escolhido={mesAberto}
              aoEscolher={aoEscolherMes}
              rotuloEm={a.vendas ? [mesAberto] : []}
            />
          </Bloco>
        )}
      </div>
      <Bloco titulo="Mês a mês" className="vd-ano-tabela">
        <div className="b-tabela-rolagem">
          <table className="b-tabela vd-tabela">
            <thead>
              <tr>
                <th scope="col">Mês</th>
                <th scope="col">Orçamento</th>
                <th scope="col">Faturado</th>
                {a.sop && <th scope="col">S&amp;OP</th>}
                {a.vendas && <th scope="col">Vendido</th>}
              </tr>
            </thead>
            <tbody>
              {a.budget.map((b, i) => (
                <tr key={i} className={i === mesAberto ? 'g-linha-escolhida' : undefined}>
                  <td>{MESES_CURTOS[i]}</td>
                  <td>{moeda(b)}</td>
                  <td>{moeda(a.faturado[i])}</td>
                  {a.sop && <td>{moeda(a.sop[i])}</td>}
                  {a.vendas && <td>{moeda(a.vendas[i])}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Bloco>
    </>
  )
}

export function TelaVendas() {
  const sessao = useSessao()
  const proprias = sessao.estado === 'dentro' && sessao.perfil.vendas_proprias
  const [mes, definirMes] = useState(mesAtual)
  const [unidade, definirUnidade] = useState<string | undefined>()
  const [parte, definirParte] = useState<Parte>('resumo')
  const [escolher, definirEscolher] = useState(false)
  const unidades = useLeitura<{ unidades: { codigo: string; nome: string }[] }>(proprias ? null : enderecoDe('vendas/unidades/'))
  const lista = proprias ? undefined : unidades.dados?.unidades
  const escolhida = unidade ?? lista?.[0]?.codigo
  const endereco = proprias
    ? enderecoDe(`app/bolso/minhas-vendas/${mes}/`, { unidade })
    : escolhida
      ? enderecoDe(`vendas/${escolhida}/${mes}/`)
      : null
  const { dados, erro, carregando, recarregar } = useLeitura<Painel>(endereco)
  const opcoes = proprias ? dados?.unidades ?? [] : lista ?? []
  const nome = dados?.unidade.nome ?? opcoes.find((u) => u.codigo === escolhida)?.nome ?? '…'
  const podeAvancar = mes < somarMes(mesAtual(), 12) // meses à frente mostram o budget e a carteira prevista
  const deslize = useDeslize(
    () => definirMes(somarMes(mes, -1)),
    podeAvancar ? () => definirMes(somarMes(mes, 1)) : undefined,
  )
  // tocar numa coluna do gráfico do ano abre aquele mês (dentro do mesmo limite das setas)
  const abrirMesDoAno = (i: number) => {
    const alvo = `${(dados?.competencia ?? mes).slice(0, 4)}-${String(i + 1).padStart(2, '0')}`
    if (alvo <= somarMes(mesAtual(), 12)) definirMes(alvo)
  }

  return (
    <main className="v-pagina b-tela vd" {...deslize}>
      <div className="vd-controles">
        <div className="vd-faixa">
          <div className="b-filtros">
            <Chip ativo aoTocar={opcoes.length > 1 ? () => definirEscolher(true) : undefined}>
              {nome}
              {opcoes.length > 1 ? ' ▾' : ''}
            </Chip>
          </div>
          <Mes titulo={nomeDoMes(mes)} anterior={() => definirMes(somarMes(mes, -1))} proximo={podeAvancar ? () => definirMes(somarMes(mes, 1)) : undefined} />
        </div>
        <div className="b-partes" role="tablist">
          {(
            [
              ['resumo', 'Resumo'],
              ['semanas', 'Semanas'],
              ['carteira', 'Carteira'],
              ['cortes', 'Detalhes'],
              ['ano', 'Ano'],
            ] as [Parte, string][]
          ).map(([valor, rotulo]) => (
            <button key={valor} role="tab" aria-selected={parte === valor} className={parte === valor ? 'on' : ''} onClick={() => definirParte(valor)}>
              {rotulo}
            </button>
          ))}
        </div>
      </div>
      {unidades.erro && !proprias && <Aviso texto={unidades.erro} tentar={unidades.recarregar} />}
      {!proprias && lista && lista.length === 0 && <Aviso texto="Seu perfil não acompanha as vendas de nenhuma empresa." />}
      {carregando && !dados && <Carregando />}
      {erro && !dados && <Aviso texto={erro} tentar={recarregar} />}
      {dados && (
        <>
          <Origem
            partes={[
              quando(dados.lido_em) && `Pedidos e notas lidos do Omie ${quando(dados.lido_em)}`,
              dados.budget && `Orçamento: ${dados.budget}`,
            ]}
          />
          {parte === 'resumo' && <Resumo d={dados} aoEscolherMes={abrirMesDoAno} />}
          {parte === 'semanas' && <Semanas d={dados} corrente={mes === mesAtual()} />}
          {parte === 'carteira' && <Carteira d={dados} />}
          {parte === 'cortes' && <Detalhes d={dados} />}
          {parte === 'ano' && <Ano d={dados} aoEscolherMes={abrirMesDoAno} />}
          {carregando && <p className="v-nota vd-aviso">Atualizando…</p>}
        </>
      )}
      {escolher && (
        <Folha titulo="Empresa" aoFechar={() => definirEscolher(false)}>
          <div className="b-opcoes">
            {opcoes.map((u) => (
              <Chip key={u.codigo} ativo={u.codigo === escolhida} aoTocar={() => (definirUnidade(u.codigo), definirEscolher(false))}>
                {u.nome}
              </Chip>
            ))}
          </div>
        </Folha>
      )}
    </main>
  )
}
