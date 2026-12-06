import { useState } from 'react'
import { Aviso, Carregando, Chip, Folha, Kpi, Lista, Mes, Origem, Secao, Segmentado, useDeslize } from './Comum'
import { MESES_CURTOS, mesAtual, moeda, moedaCheia, nomeDoMes, num, pct, quando, somarMes, type Valor } from './formato'
import { enderecoDe, useLeitura } from './leitura'
import { useSessao } from './sessao'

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

function Resumo({ d }: { d: Painel }) {
  const f = d.faturamento
  const v = d.vendas
  const [verFora, definirVerFora] = useState(false)
  const vendidoNoSop = num(v?.mes_no_sop) ?? num(v?.mes) ?? 0
  const evolucao = f.evolucao_do_orcamento ?? []
  const fracaoMes = num(f.orcamento_do_mes) ? (num(f.mes) ?? 0) / (num(f.orcamento_do_mes) ?? 1) : null
  const fracaoAno = num(f.orcamento_acumulado) ? (num(f.acumulado_do_ano) ?? 0) / (num(f.orcamento_acumulado) ?? 1) : null
  return (
    <>
      <div className="b-kpis">
        <Kpi
          rotulo={f.previa || d.previa ? 'Faturado (prévia)' : 'Faturado'}
          valor={moeda(f.mes)}
          nota={fracaoMes !== null ? `${pct(fracaoMes)} do orçamento` : undefined}
        />
        {v ? (
          <Kpi
            rotulo="Vendido"
            valor={moeda(v.mes)}
            // % do S&OP só com a venda das empresas que têm S&OP no mês; o valor grande é a venda toda
            nota={num(v.planejado) ? `${pct(vendidoNoSop / (num(v.planejado) ?? 1))} do S&OP` : `${v.pedidos} pedidos`}
            tom={num(v.planejado) ? (vendidoNoSop >= (num(v.planejado) ?? 0) ? 'bom' : 'ruim') : undefined}
          />
        ) : (
          <Kpi rotulo="Clientes no mês" valor={String(f.clientes)} />
        )}
        <Kpi rotulo="Carteira" valor={moeda(d.carteira.total)} nota={`${d.carteira.pedidos} pedidos a faturar`} />
        <Kpi rotulo="Orçamento do mês" valor={moeda(f.orcamento_do_mes)} nota={num(f.necessario_por_dia) ? `${moeda(f.necessario_por_dia)} por dia útil` : undefined} />
      </div>
      <Secao>No ano</Secao>
      <div className="b-kpis">
        <Kpi rotulo="Faturado no ano" valor={moeda(f.acumulado_do_ano)} nota={fracaoAno !== null ? `${pct(fracaoAno)} do orçado até o mês` : undefined} tom={fracaoAno === null ? undefined : fracaoAno >= 1 ? 'bom' : 'ruim'} />
        <Kpi rotulo="Orçamento do ano" valor={moeda(f.orcamento_do_ano)} />
        {d.comissao && (
          <Kpi
            rotulo="Minha comissão no mês"
            valor={moeda(d.comissao.valor)}
            nota={num(d.comissao.sem_percentual) ? `${moeda(d.comissao.sem_percentual)} faturado sem % no projeto` : 'faturado × % do projeto'}
          />
        )}
      </div>
      {evolucao.length > 1 && (
        <>
          <Secao>Orçamento do mês em cada versão</Secao>
          <ul className="b-versoes">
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
        </>
      )}
      {f.fora && num(f.fora.total) ? (
        <button className="b-recado b-recado-botao" onClick={() => definirVerFora(true)}>
          {moeda(f.fora.total)} em notas fora do faturado (canceladas e devoluções) <span aria-hidden="true">›</span>
        </button>
      ) : null}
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
      {d.avisos?.map((a) => (
        <p key={a} className="v-nota">
          {a}
        </p>
      ))}
    </>
  )
}

function Semanas({ d, corrente }: { d: Painel; corrente: boolean }) {
  const f = d.faturamento
  const maior = Math.max(...f.por_dia.map((x) => Number(x.valor)), 1)
  const semanas = d.carteira.por_semana ?? []
  const maiorSemana = Math.max(...semanas.map((s) => Number(s.valor)), 1)
  return (
    <>
      <div className="b-kpis">
        {corrente && <Kpi rotulo="Faturado na semana" valor={moeda(f.semana)} nota={`desde ${data(f.semana_de)}`} />}
        <Kpi rotulo="A faturar em 8 semanas" valor={moeda(semanas.reduce((s, x) => s + Number(x.valor), 0))} />
      </div>
      <Secao>Faturado por dia</Secao>
      {f.por_dia.length ? (
        <div className="b-colunas dias">
          {f.por_dia.map((x) => (
            <div key={x.dia} className="b-coluna">
              <div className="b-coluna-area">
                <i className="real" style={{ height: `${(Number(x.valor) / maior) * 100}%` }} />
              </div>
              <span>{x.dia}</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="v-nota">Nenhuma nota neste mês ainda.</p>
      )}
      {semanas.length > 0 && (
        <>
          <Secao>Carteira de hoje por semana de previsão</Secao>
          <ul className="b-lista">
            {semanas.map((s) => (
              <li key={s.de}>
                <div className="b-lista-cab">
                  <span>Semana de {data(s.de)}</span>
                  <span className="b-num">{moeda(s.valor)}</span>
                </div>
                <div className="b-barra">
                  <i style={{ width: `${(Number(s.valor) / maiorSemana) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
          {num(d.carteira.atrasados) ? <p className="b-recado ruim">{moeda(d.carteira.atrasados)} com previsão vencida.</p> : null}
        </>
      )}
    </>
  )
}

function Carteira({ d }: { d: Painel }) {
  const c = d.carteira
  return (
    <>
      <div className="b-kpis">
        <Kpi rotulo="A faturar hoje" valor={moeda(c.total)} nota={`${c.pedidos} pedidos`} />
        {c.atrasados !== undefined && <Kpi rotulo="Previsão vencida" valor={moeda(c.atrasados)} tom={num(c.atrasados) ? 'ruim' : undefined} />}
      </div>
      {c.por_mes && c.por_mes.length > 0 && (
        <>
          <Secao>Por mês de previsão</Secao>
          <Lista itens={c.por_mes.map((m) => ({ nome: /^\d{4}-\d{2}$/.test(m.nome) ? nomeDoMes(m.nome) : m.nome, valor: m.valor }))} />
        </>
      )}
      <Secao>Maiores pedidos</Secao>
      {c.lista.length ? (
        <ul className="b-pedidos">
          {c.lista.slice(0, 20).map((p) => (
            <li key={`${p.numero}-${p.cliente}`}>
              <div>
                <strong>{p.cliente || 'Sem cliente'}</strong>
                <span>
                  Pedido {p.numero} · {p.etapa} · previsão {data(p.previsao)}
                </span>
              </div>
              <span className="b-num">{moedaCheia(p.saldo)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="v-nota">Nenhum pedido em carteira.</p>
      )}
    </>
  )
}

function Detalhes({ d }: { d: Painel }) {
  const [qual, definirQual] = useState<'faturado' | 'vendido'>('faturado')
  const fonte = qual === 'faturado' || !d.vendas ? d.faturamento : d.vendas
  const total = num(qual === 'faturado' || !d.vendas ? d.faturamento.mes : d.vendas.mes)
  const porProjeto = d.modo === 'projeto'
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
      <Secao>Clientes</Secao>
      <Lista itens={fonte.por_cliente} total={total} />
      {porProjeto && fonte.por_projeto?.length ? (
        <>
          <Secao>Projetos</Secao>
          <Lista itens={fonte.por_projeto} total={total} />
        </>
      ) : (
        <>
          <Secao>Marcas</Secao>
          <Lista itens={fonte.por_marca} total={total} />
        </>
      )}
      {fonte.por_vendedor && fonte.por_vendedor.length > 0 && (
        <>
          <Secao>Vendedores</Secao>
          <Lista itens={fonte.por_vendedor} total={total} />
        </>
      )}
      {qual === 'faturado' && (
        <>
          {d.faturamento.comissoes && d.faturamento.comissoes.por_vendedor.length > 0 && (
            <>
              <Secao>Comissões do mês</Secao>
              <Lista itens={d.faturamento.comissoes.por_vendedor} />
              {num(d.faturamento.comissoes.sem_percentual) ? (
                <p className="v-nota">{moeda(d.faturamento.comissoes.sem_percentual)} faturado em projeto sem % de comissão no orçamento.</p>
              ) : null}
            </>
          )}
          {(d.faturamento.por_prazo?.length ?? 0) > 0 && (
            <>
              <Secao>Prazos de pagamento</Secao>
              <Lista itens={d.faturamento.por_prazo!} total={total} />
            </>
          )}
          {(d.faturamento.por_estado?.length ?? 0) > 0 && (
            <>
              <Secao>Estados</Secao>
              <Lista itens={d.faturamento.por_estado!} total={total} />
            </>
          )}
          {(d.faturamento.por_tipo?.length ?? 0) > 1 && (
            <>
              <Secao>Produto e serviço</Secao>
              <Lista itens={d.faturamento.por_tipo!} total={total} />
            </>
          )}
        </>
      )}
    </>
  )
}

function Ano({ d }: { d: Painel }) {
  const a = d.ano
  const maior = Math.max(...[...a.budget, ...a.faturado].map((v) => num(v) ?? 0), 1)
  return (
    <>
      <div className="b-colunas" aria-label="Orçamento e faturado por mês">
        {a.budget.map((b, i) => (
          <div key={i} className="b-coluna">
            <div className="b-coluna-area">
              <i className="orcado" style={{ height: `${((num(b) ?? 0) / maior) * 100}%` }} />
              <i className="real" style={{ height: `${((num(a.faturado[i]) ?? 0) / maior) * 100}%` }} />
            </div>
            <span>{MESES_CURTOS[i]}</span>
          </div>
        ))}
      </div>
      <p className="v-nota">Barra clara: orçamento de faturamento. Barra escura: faturado.</p>
      <div className="b-tabela-rolagem">
        <table className="b-tabela">
          <thead>
            <tr>
              <th>Mês</th>
              <th>Orçamento</th>
              <th>Faturado</th>
              {a.sop && <th>S&amp;OP</th>}
              {a.vendas && <th>Vendido</th>}
            </tr>
          </thead>
          <tbody>
            {a.budget.map((b, i) => (
              <tr key={i}>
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

  return (
    <main className="v-pagina b-tela" {...deslize}>
      <div className="b-filtros">
        <Chip ativo aoTocar={opcoes.length > 1 ? () => definirEscolher(true) : undefined}>
          {proprias ? `Minhas vendas · ${nome}` : nome}
          {opcoes.length > 1 ? ' ▾' : ''}
        </Chip>
      </div>
      <Mes titulo={nomeDoMes(mes)} anterior={() => definirMes(somarMes(mes, -1))} proximo={podeAvancar ? () => definirMes(somarMes(mes, 1)) : undefined} />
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
          {parte === 'resumo' && <Resumo d={dados} />}
          {parte === 'semanas' && <Semanas d={dados} corrente={mes === mesAtual()} />}
          {parte === 'carteira' && <Carteira d={dados} />}
          {parte === 'cortes' && <Detalhes d={dados} />}
          {parte === 'ano' && <Ano d={dados} />}
          {carregando && <p className="v-nota">Atualizando…</p>}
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
