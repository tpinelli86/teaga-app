import { useMemo, useState } from 'react'
import { Aviso, Carregando, Chip, Folha, Kpi, Lista, Origem, Secao } from './Comum'
import { moeda, moedaCheia, num, quando, type Valor } from './formato'
import { enderecoDe, useLeitura } from './leitura'
import { useSessao } from './sessao'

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

function DetalheDoProjeto({ p, aoFechar }: { p: Projeto; aoFechar: () => void }) {
  const sessao = useSessao()
  const veComite = sessao.estado === 'dentro' && !!sessao.perfil.comites?.projetos
  return (
    <Folha titulo={p.nome} aoFechar={aoFechar}>
      <span className="b-rotulo">{p.codigo} · acumulado</span>
      {veComite && <UltimaReuniao codigo={p.codigo} />}
      <div className="b-kpis">
        <Kpi rotulo="Faturado" valor={moeda(p.faturado)} nota="notas ligadas ao projeto" />
        <Kpi rotulo="Gasto" valor={moeda(p.gasto)} nota="lançado no centro de custo" />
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
          {moedaCheia(p.sem_de_para)} do gasto e do comprometido estão em categoria sem de-para (Fora do orçamento ou
          fora do cadastro), como no Painel de custos.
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
            <Kpi rotulo="Faturado" valor={moeda(t.faturado)} nota="notas ligadas a projeto" />
            <Kpi rotulo="Gasto" valor={moeda(t.gasto)} nota="lançado no centro de custo" />
            <Kpi rotulo="Comprometido" valor={moeda(t.comprometido)} nota="pedidos de compra em aberto" />
            <Kpi rotulo="Projetos" valor={String(dados.projetos?.length ?? 0)} nota="com gasto ou faturado" />
          </div>
          <label className="b-busca">
            <span className="b-rotulo">Buscar projeto</span>
            <input
              type="search"
              value={busca}
              onChange={(e) => {
                definirBusca(e.target.value)
                definirQuantos(PASSO)
              }}
              placeholder="Código ou nome, ex.: 1925"
              enterKeyHint="search"
              autoComplete="off"
            />
          </label>
          {filtrados.length ? (
            <ul className="b-lista">
              {filtrados.slice(0, quantos).map((p) => (
                <li key={p.codigo}>
                  <button className="b-lista-botao b-projeto" onClick={() => definirAberto(p)}>
                    <div className="b-lista-cab">
                      <span>
                        <strong>{p.nome}</strong> <small className="b-fraco">{p.codigo}</small>
                      </span>
                      <span aria-hidden="true" className="b-fraco">
                        ›
                      </span>
                    </div>
                    <div className="b-par">
                      <span>
                        <small>Faturado</small>
                        <b className="b-num">{moeda(p.faturado)}</b>
                      </span>
                      <span>
                        <small>Gasto</small>
                        <b className="b-num">{moeda(p.gasto)}</b>
                      </span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="v-nota">{busca ? 'Nenhum projeto com esse código ou nome.' : 'Nenhum projeto com gasto ou faturado.'}</p>
          )}
          {filtrados.length > quantos && (
            <button className="v-botao secundario" onClick={() => definirQuantos((q) => q + PASSO)}>
              Mostrar mais {Math.min(PASSO, filtrados.length - quantos)} de {filtrados.length - quantos}
            </button>
          )}
          {num(t.faturado_sem_projeto) ? (
            <p className="v-nota">{moeda(t.faturado_sem_projeto)} faturado em notas sem projeto não entra em nenhum projeto.</p>
          ) : null}
          {carregando && <p className="v-nota">Atualizando…</p>}
        </>
      )}
      {exibido && (
        <DetalheDoProjeto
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
