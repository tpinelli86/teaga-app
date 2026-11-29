import { useState } from 'react'
import { Aviso, Carregando, Chip, Folha, Kpi, Mes, Origem, Secao, Segmentado, useDeslize, type Tom } from './Comum'
import { MESES, mil, moeda, num, pct, pctSinal, pp, quando, type Valor } from './formato'
import { enderecoDe, useLeitura } from './leitura'

// DRE de bolso: realizado × budget vigente, por competência, em três colunas (mês, acumulado do ano, 12 meses).
// Os números e os percentuais (sobre a ROB antes da ROL, sobre a ROL da coluna dali para baixo) vêm prontos do
// financeiro: aqui só se mostra.

type Linha = {
  codigo: string
  nome: string
  subtotal: boolean
  real: Valor
  orcado: Valor
  pct_real: Valor
  pct_orcado: Valor
  diferenca: Valor
  variacao_relativa: Valor
  pontos_percentuais: Valor
  categorias?: Categoria[] | null
}

type Coluna = 'mes' | 'acumulado' | 'doze_meses'

type Dre = {
  ano: number
  anos: number[]
  visao: string
  visoes: { codigo: string; nome: string }[]
  disponivel: boolean
  motivo?: string
  mes?: number
  meses?: number[]
  colunas?: Record<Coluna, Linha[] | null>
  indicadores?: Record<Coluna, Linha[] | null>
  motivo_doze_meses?: string | null
  budget?: string | null
  realizado_lido_em?: string | null
  fora_da_dre?: ForaDaDre | null
}

type ForaDaDre = {
  total: string
  grupos: { codigo: string; nome: string; explicacao: string; valor: string; itens: Record<string, string>[] }[]
}

// custo, despesa e dedução: valor maior que o budget é ruim
const RECEITAS = new Set(['ROB', 'RECEITA_RATEIO'])
const tomDoDesvio = (linha: Linha): Tom => {
  const d = num(linha.diferenca)
  if (!d) return undefined
  const ehReceita = linha.subtotal || RECEITAS.has(linha.codigo)
  return (d > 0) === ehReceita ? 'bom' : 'ruim'
}

function Indicadores({ linhas, coluna }: { linhas: Linha[]; coluna: Coluna }) {
  const por = Object.fromEntries(linhas.map((l) => [l.codigo, l]))
  const rol = por.ROL
  const bruto = por.LUCRO_BRUTO
  const ebitda = por.EBITDA
  const comBudget = coluna !== 'doze_meses'
  const nota = (l?: Linha) => (comBudget && l ? `${pctSinal(l.variacao_relativa)} vs budget` : undefined)
  const notaPp = (l?: Linha) => (comBudget && l ? `${pp(l.pontos_percentuais)} vs budget` : undefined)
  return (
    <div className="b-kpis">
      <Kpi rotulo="Receita líquida" valor={moeda(rol?.real)} nota={nota(rol)} tom={rol && comBudget ? tomDoDesvio(rol) : undefined} />
      <Kpi rotulo="Margem bruta" valor={pct(bruto?.pct_real)} nota={notaPp(bruto)} tom={bruto && comBudget ? tomDoDesvio(bruto) : undefined} />
      <Kpi rotulo="EBITDA" valor={moeda(ebitda?.real)} nota={nota(ebitda)} tom={ebitda && comBudget ? tomDoDesvio(ebitda) : undefined} />
      <Kpi rotulo="Margem EBITDA" valor={pct(ebitda?.pct_real)} nota={notaPp(ebitda)} tom={ebitda && comBudget ? tomDoDesvio(ebitda) : undefined} />
    </div>
  )
}

type Categoria = Omit<Linha, 'subtotal' | 'categorias'>

// Detalhe de uma linha: o budget e as categorias que formam o valor (a soma bate com a linha).
function DetalheDaLinha({ linha, comBudget, periodo, base, aoFechar }: { linha: Linha; comBudget: boolean; periodo: string; base: string; aoFechar: () => void }) {
  const [todas, definirTodas] = useState(false)
  const categorias = linha.categorias ?? []
  const visiveis = todas ? categorias : categorias.slice(0, 10)
  return (
    <Folha titulo={linha.nome} aoFechar={aoFechar}>
      <span className="b-rotulo">{periodo}</span>
      <div className="b-destaque">
        <b className="b-num">{moeda(linha.real)}</b>
        {linha.pct_real !== null && !['ROB', 'ROL'].includes(linha.codigo) && <span>{pct(linha.pct_real)} da {base}</span>}
      </div>
      {comBudget && (
        <dl className="b-dre-detalhe">
          <div>
            <dt>Budget</dt>
            <dd className="b-num">
              {moeda(linha.orcado)} {linha.pct_orcado !== null && <small>({pct(linha.pct_orcado)})</small>}
            </dd>
          </div>
          <div>
            <dt>Diferença</dt>
            <dd className={`b-num ${tomDoDesvio(linha) ?? ''}`}>{moeda(linha.diferenca)}</dd>
          </div>
          <div>
            <dt>Variação</dt>
            <dd className="b-num">{pctSinal(linha.variacao_relativa)}</dd>
          </div>
          <div>
            <dt>Participação</dt>
            <dd className="b-num">{pp(linha.pontos_percentuais)}</dd>
          </div>
        </dl>
      )}
      {linha.subtotal ? (
        <p className="v-nota">Subtotal: é a soma das linhas acima dele na DRE.</p>
      ) : linha.categorias === null ? (
        <p className="v-nota">As categorias aparecem no mês e no acumulado.</p>
      ) : categorias.length ? (
        <>
          <Secao>Categorias</Secao>
          <ul className="b-categorias">
            {visiveis.map((c: Categoria) => (
              <li key={`${c.codigo}-${c.nome}`}>
                <div className="b-lista-cab">
                  <span>{c.nome}</span>
                  <span className="b-num">{moeda(c.real)}</span>
                </div>
                {comBudget && (
                  <div className="b-lista-pe">
                    <span>budget {moeda(c.orcado)}</span>
                    {num(c.diferenca) ? (
                      <span className={tomDoDesvio({ ...c, subtotal: false, categorias: null }) ?? ''}>
                        {num(c.diferenca)! > 0 ? '+' : ''}
                        {moeda(c.diferenca)}
                      </span>
                    ) : null}
                  </div>
                )}
              </li>
            ))}
          </ul>
          {categorias.length > visiveis.length && (
            <button className="v-botao secundario" onClick={() => definirTodas(true)}>
              Ver as {categorias.length} categorias
            </button>
          )}
        </>
      ) : (
        <p className="v-nota">Sem categorias com valor neste período.</p>
      )}
    </Folha>
  )
}

function Tabela({ linhas, comBudget, periodo }: { linhas: Linha[]; comBudget: boolean; periodo: string }) {
  const [aberta, definirAberta] = useState<Linha | null>(null)
  const visiveis = linhas.filter((l) => l.subtotal || num(l.real) || num(l.orcado))
  const posRol = linhas.findIndex((l) => l.codigo === 'ROL')
  return (
    <div className="b-dre">
      <div className="b-dre-cab">
        <span>R$ mil</span>
        <span>Real</span>
        <span>%</span>
      </div>
      {visiveis.map((l) => (
        <div key={l.codigo} className={`b-dre-linha${l.subtotal ? ' forte' : ''}`}>
          <button onClick={() => definirAberta(l)} aria-haspopup="dialog">
            <span>
              {l.nome}
              {comBudget && tomDoDesvio(l) && <i className={`b-ponto ${tomDoDesvio(l)}`} aria-label={tomDoDesvio(l) === 'ruim' ? 'pior que o budget' : 'melhor que o budget'} />}
            </span>
            <span className="b-num">{mil(l.real)}</span>
            <span className="b-num b-fraco">{l.pct_real === null ? '' : pct(l.pct_real)}</span>
          </button>
        </div>
      ))}
      <p className="v-nota">Toque numa linha para ver o budget e as categorias. Custos aparecem positivos, como no financeiro.</p>
      {aberta && (
        <DetalheDaLinha
          linha={aberta}
          comBudget={comBudget}
          periodo={periodo}
          base={linhas.indexOf(aberta) < posRol ? 'receita bruta' : 'receita líquida'}
          aoFechar={() => definirAberta(null)}
        />
      )}
    </div>
  )
}

// "Fora da DRE ou sem de-para" não é linha da DRE: é uma nota do mês que abre o que ela soma, como no financeiro.
function NotaForaDaDre({ fora, mes }: { fora: ForaDaDre; mes: string }) {
  const [aberta, definirAberta] = useState(false)
  return (
    <>
      <button className="b-recado b-recado-botao" onClick={() => definirAberta(true)}>
        <span>
          ¹ Fora da DRE em {mes.toLowerCase()}: <strong className="b-num">{moeda(fora.total)}</strong>
        </span>
        <span aria-hidden="true">›</span>
      </button>
      {aberta && (
        <Folha titulo={`Fora da DRE em ${mes.toLowerCase()}`} aoFechar={() => definirAberta(false)}>
          <p className="v-nota">Valores lançados no Omie neste mês que não entram no resultado. Cada grupo explica o motivo.</p>
          {fora.grupos.map((g) => (
            <section key={g.codigo} className="b-grupo-fora">
              <div className="b-lista-cab">
                <strong>{g.nome}</strong>
                <span className="b-num">{moeda(g.valor)}</span>
              </div>
              {g.explicacao && <p className="v-nota">{g.explicacao}</p>}
              {g.itens.length > 0 && (
                <ul className="b-itens">
                  {g.itens.slice(0, 15).map((i, k) => (
                    <li key={k}>
                      <div className="b-lista-cab">
                        <span>{[i.codigo, i.nome ?? i.descricao ?? i.produto].filter(Boolean).join(' · ')}</span>
                        <span className="b-num">{moeda(i.valor)}</span>
                      </div>
                    </li>
                  ))}
                  {g.itens.length > 15 && <li><small>e mais {g.itens.length - 15} no financeiro</small></li>}
                </ul>
              )}
            </section>
          ))}
        </Folha>
      )}
    </>
  )
}

export function TelaDre() {
  const [ano, definirAno] = useState<number | undefined>()
  const [mes, definirMes] = useState<number | undefined>()
  const [visao, definirVisao] = useState<string | undefined>() // vazio: o consolidado
  const [coluna, definirColuna] = useState<Coluna>('mes')
  const [escolher, definirEscolher] = useState(false)
  const { dados, erro, carregando, recarregar } = useLeitura<Dre>(enderecoDe('app/bolso/dre/', { ano, mes, visao }))

  const meses = dados?.meses ?? []
  const atual = dados?.mes
  const i = atual ? meses.indexOf(atual) : -1
  const anterior = i > 0 ? () => definirMes(meses[i - 1]) : undefined
  const proximo = i >= 0 && i < meses.length - 1 ? () => definirMes(meses[i + 1]) : undefined
  const deslize = useDeslize(anterior, proximo)
  const nomeVisao = dados?.visoes.find((v) => v.codigo === dados.visao)?.nome ?? 'Consolidado'

  return (
    <main className="v-pagina b-tela" {...deslize}>
      <div className="b-filtros">
        <Chip ativo aoTocar={() => definirEscolher(true)}>
          {nomeVisao} ▾
        </Chip>
        {dados && dados.anos.length > 1 && (
          <Chip aoTocar={() => definirEscolher(true)}>{dados.ano} ▾</Chip>
        )}
      </div>
      {carregando && !dados && <Carregando />}
      {erro && !dados && <Aviso texto={erro} tentar={recarregar} />}
      {dados && !dados.disponivel && <Aviso texto={dados.motivo || 'Sem realizado neste ano.'} />}
      {dados?.disponivel && dados.colunas && dados.indicadores && atual && (
        <>
          <Origem
            partes={[
              meses.length > 0 && `Realizado até ${MESES[meses[meses.length - 1] - 1].toLowerCase()}`,
              quando(dados.realizado_lido_em) && `lido do Omie ${quando(dados.realizado_lido_em)}`,
              dados.budget && `Budget: ${dados.budget}`,
            ]}
          />
          <Mes titulo={`${MESES[atual - 1]} ${dados.ano}`} anterior={anterior} proximo={proximo} />
          <Segmentado
            valor={coluna}
            aoMudar={definirColuna}
            opcoes={[
              { valor: 'mes', nome: 'Mês' },
              { valor: 'acumulado', nome: 'Acumulado' },
              { valor: 'doze_meses', nome: '12 meses' },
            ]}
          />
          {coluna === 'doze_meses' && !dados.colunas.doze_meses ? (
            <Aviso texto={dados.motivo_doze_meses || 'Sem os 12 meses.'} />
          ) : (
            <>
              <Indicadores linhas={dados.indicadores[coluna] ?? []} coluna={coluna} />
              <Tabela
                linhas={dados.colunas[coluna] ?? []}
                comBudget={coluna !== 'doze_meses'}
                periodo={`${{ mes: MESES[atual - 1], acumulado: `Acumulado até ${MESES[atual - 1].toLowerCase()}`, doze_meses: `12 meses até ${MESES[atual - 1].toLowerCase()}` }[coluna]} ${dados.ano}`}
              />
            </>
          )}
          {dados.fora_da_dre && <NotaForaDaDre fora={dados.fora_da_dre} mes={MESES[atual - 1]} />}
          {erro && <p className="v-nota">Não foi possível atualizar agora: {erro}</p>}
          {carregando && <p className="v-nota">Atualizando…</p>}
        </>
      )}
      {escolher && dados && (
        <Folha titulo="Ver a DRE de" aoFechar={() => definirEscolher(false)}>
          <div className="b-opcoes">
            {dados.visoes.map((v) => (
              <Chip
                key={v.codigo}
                ativo={v.codigo === dados.visao}
                aoTocar={() => {
                  definirVisao(v.codigo)
                  definirMes(undefined)
                  definirEscolher(false)
                }}
              >
                {v.nome}
              </Chip>
            ))}
          </div>
          {dados.anos.length > 1 && (
            <>
              <span className="b-rotulo">Ano</span>
              <div className="b-opcoes">
                {dados.anos.map((a) => (
                  <Chip
                    key={a}
                    ativo={a === dados.ano}
                    aoTocar={() => {
                      definirAno(a)
                      definirMes(undefined)
                      definirEscolher(false)
                    }}
                  >
                    {a}
                  </Chip>
                ))}
              </div>
            </>
          )}
        </Folha>
      )}
    </main>
  )
}
