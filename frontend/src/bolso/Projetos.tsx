import { useMemo, useState } from 'react'
import { Aviso, Bloco, Carregando, Chip, Folha, Kpi, Lista, Origem, Secao } from './Comum'
import { GraficoColunas, Medidor } from './Graficos'
import { moeda, moedaCheia, num, pct, quando, type Valor } from './formato'
import { enderecoDe, useLeitura } from './leitura'
import { useSessao } from './sessao'
import './projetos.css'

// Projetos de bolso (B&S, Multh, Vallenge…): o acumulado de cada projeto, sem budget, decisão do Thomaz (28/11/2026).
// Gasto: o que foi lançado no centro de custo do projeto, a mesma base do Acompanhamento do orçamento, em todos os anos
// que o financeiro tem. Faturado: as notas ligadas ao projeto (líquidas de devoluções), como na tela Vendas.

type Projeto = {
  codigo: string
  nome: string
  faturado: Valor
  gasto: Valor
  comprometido: Valor
  sem_de_para: Valor
  por_ano: { ano: number; faturado: Valor; gasto: Valor }[]
  gasto_por_linha: { nome: string; valor: string }[]
}

type Dados = {
  empresa: { codigo: string; nome: string }
  empresas: { codigo: string; nome: string }[]
  disponivel: boolean
  motivo?: string
  gasto_desde?: number | null
  faturado_desde?: number | null
  totais?: { faturado: Valor; gasto: Valor; comprometido: Valor; faturado_sem_projeto: Valor }
  atualizado?: { realizado: string | null } | null
  vendas_lidas_em?: string | null
  projetos?: Projeto[]
}

const PASSO = 40

// Quanto do faturado já foi gasto: a barra dos cartões e das linhas (vermelha quando o gasto passa do faturado).
// Só compara quando gasto e faturado contam desde o mesmo ano (senão a razão engana).
function gastoSobreFaturado(faturado: Valor, gasto: Valor, comparavel = true) {
  if (!comparavel) return { uso: null, semComparar: true, medidor: { fracao: null, estouro: false } }
  const f = num(faturado) ?? 0
  const g = num(gasto) ?? 0
  const uso = f > 0 ? g / f : null
  return { uso, semComparar: false, medidor: { fracao: uso ?? (g > 0 ? 1 : 0), estouro: uso !== null && uso > 1 } }
}

// eixo do gráfico: curto ("300 mil", "1,2 mi")
function eixo(n: number) {
  const a = Math.abs(n)
  const sinal = n < 0 ? '−' : ''
  if (a >= 1e6) return `${sinal}${(a / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} mi`
  if (a >= 1e3) return `${sinal}${Math.round(a / 1e3)} mil`
  return `${sinal}${Math.round(a)}`
}

// Por ano: coluna = gasto, traço verde = faturado; a coluna fica vermelha no ano em que o gasto passou do faturado.
function PorAno({ anos }: { anos: { ano: number; faturado: number; gasto: number }[] }) {
  return (
    <GraficoColunas
      titulo="Gasto e faturado dos projetos por ano"
      rotulos={anos.map((a) => String(a.ano))}
      series={[
        { nome: 'Gasto', tipo: 'barra', valores: anos.map((a) => a.gasto) },
        { nome: 'Faturado', tipo: 'marca', valores: anos.map((a) => a.faturado) },
      ]}
      formatar={moeda}
      formatarEixo={eixo}
      alerta={(i) => (anos[i].gasto > anos[i].faturado ? 'Gasto acima do faturado' : null)}
      altura={220}
    />
  )
}

const normalizar = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

type DoComite = {
  reunioes: { id: number; numero: number }[]
  reuniao: { reuniao: { id: number; numero: number }; projetos: { id: number; codigo: string; desvio: Valor }[] } | null
}

// Quem vê o comitê de Projetos: o projeto aponta para a última reunião fechada em que apareceu.
function UltimaReuniao({ codigo }: { codigo: string }) {
  const { dados } = useLeitura<DoComite>(enderecoDe('app/bolso/comites/projetos/'))
  const r = dados?.reuniao
  const no = r?.projetos.find((x) => x.codigo === codigo)
  if (!r || !no) return null
  const desvio = num(no.desvio)
  return (
    <a className="b-recado b-recado-botao" href={`#/comites/projetos/${r.reuniao.id}/${no.id}`}>
      Última reunião: R{r.reuniao.numero}
      {desvio !== null ? ` · desvio ${moeda(desvio)}` : ''} ›
    </a>
  )
}

function DetalheDoProjeto({ p, aoFechar, comparavel }: { p: Projeto; aoFechar: () => void; comparavel: boolean }) {
  const sessao = useSessao()
  const veComite = sessao.estado === 'dentro' && !!sessao.perfil.comites?.projetos
  const sobre = gastoSobreFaturado(p.faturado, p.gasto, comparavel)
  return (
    <Folha titulo={p.nome} aoFechar={aoFechar}>
      <span className="b-rotulo">{p.codigo} · acumulado</span>
      {veComite && <UltimaReuniao codigo={p.codigo} />}
      <div className="b-kpis p-kpis-2">
        <Kpi rotulo="Faturado" valor={moeda(p.faturado)} nota="notas ligadas ao projeto" />
        <Kpi
          rotulo="Gasto"
          valor={moeda(p.gasto)}
          medidor={sobre.semComparar ? undefined : sobre.medidor}
          nota={sobre.semComparar ? undefined : sobre.uso === null ? 'lançado no centro de custo' : `${pct(sobre.uso)} do faturado`}
          tom={sobre.medidor.estouro ? 'ruim' : undefined}
        />
      </div>
      {num(p.comprometido) ? (
        <p className="b-recado">Mais {moeda(p.comprometido)} em pedidos de compra em aberto, ainda não gastos.</p>
      ) : null}
      {p.por_ano.length > 0 && (
        <>
          <Secao>Por ano</Secao>
          <div className="b-tabela-rolagem">
            <table className="b-tabela">
              <thead>
                <tr>
                  <th>Ano</th>
                  <th>Faturado</th>
                  <th>Gasto</th>
                </tr>
              </thead>
              <tbody>
                {p.por_ano.map((a) => (
                  <tr key={a.ano}>
                    <td>{a.ano}</td>
                    <td>{moeda(a.faturado)}</td>
                    <td>{moeda(a.gasto)}</td>
                  </tr>
                ))}
                {p.por_ano.length > 1 && (
                  <tr className="b-total">
                    <td>Total</td>
                    <td>{moeda(p.faturado)}</td>
                    <td>{moeda(p.gasto)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
      {p.gasto_por_linha.length > 0 && (
        <>
          <Secao>Gasto por linha</Secao>
          <Lista itens={p.gasto_por_linha} total={num(p.gasto)} />
        </>
      )}
      {num(p.sem_de_para) ? (
        <p className="v-nota">
          {moedaCheia(p.sem_de_para)} do gasto e do comprometido estão em categoria Fora da DRE (sem cadastro ou sem
          de-para), como no Painel de custos.
        </p>
      ) : null}
    </Folha>
  )
}

export function TelaProjetos({ empresaInicial, abrir }: { empresaInicial?: string; abrir?: string }) {
  const [empresa, definirEmpresa] = useState<string | undefined>(empresaInicial)
  const [pedidoAtendido, definirPedidoAtendido] = useState(!abrir)
  const [escolher, definirEscolher] = useState(false)
  const [busca, definirBusca] = useState('')
  const [quantos, definirQuantos] = useState(PASSO)
  const [aberto, definirAberto] = useState<Projeto | null>(null)
  const { dados, erro, carregando, recarregar } = useLeitura<Dados>(enderecoDe('app/bolso/projetos/', { empresa }))
  const t = dados?.totais

  const filtrados = useMemo(() => {
    const termo = normalizar(busca.trim())
    const lista = dados?.projetos ?? []
    return termo ? lista.filter((p) => normalizar(`${p.codigo} ${p.nome}`).includes(termo)) : lista
  }, [dados, busca])

  // a soma dos projetos por ano, para o gráfico (os mesmos números de "Por ano" de cada projeto)
  const porAno = useMemo(() => {
    const soma = new Map<number, { faturado: number; gasto: number }>()
    for (const p of dados?.projetos ?? []) {
      for (const a of p.por_ano) {
        const s = soma.get(a.ano) ?? { faturado: 0, gasto: 0 }
        soma.set(a.ano, { faturado: s.faturado + (num(a.faturado) ?? 0), gasto: s.gasto + (num(a.gasto) ?? 0) })
      }
    }
    return [...soma].sort((a, b) => a[0] - b[0]).map(([ano, v]) => ({ ano, ...v }))
  }, [dados])
  const comparavel = (dados?.gasto_desde ?? null) === (dados?.faturado_desde ?? null)
  const doTotal = gastoSobreFaturado(t?.faturado, t?.gasto, comparavel)

  const desde = (ano?: number | null) => (ano ? `desde ${ano}` : 'sem dados')
  // vindo do comitê: abre o projeto pedido assim que a lista chegar
  const pedido = !pedidoAtendido ? (dados?.projetos?.find((p) => p.codigo === abrir) ?? null) : null
  const exibido = aberto ?? pedido

  return (
    <main className="v-pagina b-tela">
      <div className="b-filtros">
        <Chip ativo aoTocar={dados && dados.empresas.length > 1 ? () => definirEscolher(true) : undefined}>
          {dados?.empresa.nome ?? '…'}
          {dados && dados.empresas.length > 1 ? ' ▾' : ''}
        </Chip>
      </div>
      {carregando && !dados && <Carregando />}
      {erro && !dados && <Aviso texto={erro} tentar={recarregar} />}
      {dados && !dados.disponivel && <Aviso texto={dados.motivo || 'Sem dados.'} />}
      {dados?.disponivel && t && (
        <>
          <Origem
            partes={[
              `Acumulado, sem budget: gasto ${desde(dados.gasto_desde)}, faturado ${desde(dados.faturado_desde)}`,
              quando(dados.atualizado?.realizado) && `gasto lido ${quando(dados.atualizado?.realizado)}`,
            ]}
          />
          <div className="b-kpis">
            <Kpi heroi rotulo="Faturado" valor={moeda(t.faturado)} nota="notas ligadas a projeto" />
            <Kpi
              rotulo="Gasto"
              valor={moeda(t.gasto)}
              medidor={doTotal.semComparar ? undefined : doTotal.medidor}
              nota={doTotal.semComparar ? undefined : doTotal.uso === null ? 'lançado no centro de custo' : `${pct(doTotal.uso)} do faturado`}
              tom={doTotal.medidor.estouro ? 'ruim' : undefined}
            />
            <Kpi rotulo="Comprometido" valor={moeda(t.comprometido)} nota="pedidos de compra em aberto" />
            <Kpi rotulo="Projetos" valor={String(dados.projetos?.length ?? 0)} nota="com gasto ou faturado" />
          </div>
          <div className={`p-duas${porAno.length > 1 ? '' : ' sozinho'}`}>
            <Bloco
              titulo="Projetos"
              sub="Toque num projeto para ver por ano e por linha de gasto."
              acoes={
                <label className="b-busca p-busca">
                  <span className="b-rotulo p-sr">Buscar projeto</span>
                  <input
                    type="search"
                    value={busca}
                    onChange={(e) => {
                      definirBusca(e.target.value)
                      definirQuantos(PASSO)
                    }}
                    placeholder="Buscar por código ou nome, ex.: 1925"
                    enterKeyHint="search"
                    autoComplete="off"
                  />
                </label>
              }
            >
              {filtrados.length ? (
                <>
                  <div className={`p-cab${comparavel ? '' : ' sem-razao'}`} aria-hidden="true">
                    <span>Projeto</span>
                    <span>Faturado</span>
                    <span>Gasto</span>
                    <span className="p-cab-barra">Gasto sobre o faturado</span>
                    <span />
                  </div>
                  <ul className={`p-linhas${comparavel ? '' : ' sem-razao'}`}>
                    {filtrados.slice(0, quantos).map((p) => {
                      const sobre = gastoSobreFaturado(p.faturado, p.gasto, comparavel)
                      return (
                        <li key={p.codigo}>
                          <button className="b-lista-botao b-projeto p-linha" onClick={() => definirAberto(p)}>
                            <span className="p-nome">
                              <strong>{p.nome}</strong> <small className="b-fraco">{p.codigo}</small>
                            </span>
                            <span className="p-valor b-num">
                              <small>Faturado</small>
                              {moeda(p.faturado)}
                            </span>
                            <span className="p-valor b-num">
                              <small>Gasto</small>
                              {moeda(p.gasto)}
                            </span>
                            <Medidor {...sobre.medidor} />
                            <span className={`p-pct b-num${sobre.medidor.estouro ? ' ruim' : ''}`}>
                              {sobre.uso === null ? '—' : pct(sobre.uso)}
                              {sobre.medidor.estouro && <span className="p-sr"> gasto acima do faturado</span>}
                            </span>
                            <span aria-hidden="true" className="b-fraco p-seta">
                              ›
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </>
              ) : (
                <p className="v-nota">{busca ? 'Nenhum projeto com esse código ou nome.' : 'Nenhum projeto com gasto ou faturado.'}</p>
              )}
              {filtrados.length > quantos && (
                <button className="v-botao secundario p-mais" onClick={() => definirQuantos((q) => q + PASSO)}>
                  Mostrar mais {Math.min(PASSO, filtrados.length - quantos)} de {filtrados.length - quantos}
                </button>
              )}
            </Bloco>
            {porAno.length > 1 && (
              <Bloco titulo="Por ano" sub="Gasto de todos os projetos contra o faturado de cada ano.">
                <PorAno anos={porAno} />
              </Bloco>
            )}
          </div>
          {num(t.faturado_sem_projeto) ? (
            <p className="v-nota">{moeda(t.faturado_sem_projeto)} faturado em notas sem projeto não entra em nenhum projeto.</p>
          ) : null}
          {carregando && <p className="v-nota">Atualizando…</p>}
        </>
      )}
      {exibido && (
        <DetalheDoProjeto comparavel={comparavel}
          p={exibido}
          aoFechar={() => {
            definirAberto(null)
            definirPedidoAtendido(true)
          }}
        />
      )}
      {escolher && dados && (
        <Folha titulo="Projetos de" aoFechar={() => definirEscolher(false)}>
          <div className="b-opcoes">
            {dados.empresas.map((e) => (
              <Chip
                key={e.codigo}
                ativo={e.codigo === dados.empresa.codigo}
                aoTocar={() => (definirEmpresa(e.codigo), definirBusca(''), definirEscolher(false))}
              >
                {e.nome}
              </Chip>
            ))}
          </div>
        </Folha>
      )}
    </main>
  )
}
