import { useState } from 'react'
import { Aviso, Bloco, Carregando, Chip, Folha, Kpi, Lista, Mes, Origem, Secao, Segmentado, useDeslize, type Tom } from './Comum'
import { Medidor } from './Graficos'
import { MESES, mil, moeda, num, pct, pctSinal, pp, quando, type Valor } from './formato'
import { enderecoDe, useLeitura } from './leitura'
import './dre.css'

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

// "14,2% abaixo do budget": a variação em palavras (a seta e a cor vêm do tom, em tema.css)
const semSinal = (texto: string) => texto.replace(/^[+−]/, '')
function contraOBudget(valor: Valor, escrito: string) {
  const d = num(valor)
  if (d === null) return undefined
  if (!d) return 'igual ao budget'
  return `${semSinal(escrito)} ${d > 0 ? 'acima' : 'abaixo'} do budget`
}

// barra = realizado, traço verde = budget, na mesma escala
function medidorContraOBudget(l?: Linha) {
  const real = num(l?.real)
  const orcado = num(l?.orcado)
  if (real === null || orcado === null || orcado <= 0) return undefined
  const maior = Math.max(real, orcado)
  return { fracao: real / maior, marca: orcado / maior }
}

// com sinal, em R$ mil (colunas da tabela)
function milComSinal(v: Valor) {
  const n = num(v)
  if (n === null) return '—'
  const texto = mil(Math.abs(n))
  return texto === '0' ? '0' : `${n > 0 ? '+' : '−'}${texto}`
}

const classeDoTom = (tom: Tom) => (tom ? `b-seta-${tom} ${tom}` : '')
const palavraDoTom = (tom: Tom) => (tom === 'ruim' ? 'pior que o budget' : tom === 'bom' ? 'melhor que o budget' : '')

function Indicadores({ linhas, coluna }: { linhas: Linha[]; coluna: Coluna }) {
  const por = Object.fromEntries(linhas.map((l) => [l.codigo, l]))
  const rol: Linha | undefined = por.ROL
  const bruto: Linha | undefined = por.LUCRO_BRUTO
  const ebitda: Linha | undefined = por.EBITDA
  const comBudget = coluna !== 'doze_meses'
  const tom = (l?: Linha) => (l && comBudget ? tomDoDesvio(l) : undefined)
  // margem: mais pontos que o budget é bom (a cor segue os pontos, não o valor em R$)
  const tomDaMargem = (l?: Linha): Tom => {
    const d = l && comBudget ? num(l.pontos_percentuais) : null
    return d ? (d > 0 ? 'bom' : 'ruim') : undefined
  }
  // valor: "14,2% abaixo do budget de R$ 1,76 mi"
  const nota = (l?: Linha) => {
    if (!comBudget || !l) return undefined
    const texto = contraOBudget(l.variacao_relativa, pctSinal(l.variacao_relativa))
    return texto && num(l.orcado) !== null ? `${texto} de ${moeda(l.orcado)}` : texto
  }
  // margem: "3,4 p.p. abaixo do budget de 42,0%"
  const notaPp = (l?: Linha) => {
    if (!comBudget || !l) return undefined
    const texto = contraOBudget(l.pontos_percentuais, pp(l.pontos_percentuais))
    return texto && num(l.pct_orcado) !== null ? `${texto} de ${pct(l.pct_orcado)}` : texto
  }
  return (
    <div className="b-kpis">
      <Kpi heroi rotulo="EBITDA" valor={moeda(ebitda?.real)} nota={nota(ebitda)} tom={tom(ebitda)} medidor={comBudget ? medidorContraOBudget(ebitda) : undefined} />
      <Kpi rotulo="Receita líquida" valor={moeda(rol?.real)} nota={nota(rol)} tom={tom(rol)} medidor={comBudget ? medidorContraOBudget(rol) : undefined} />
      <Kpi rotulo="Margem bruta" valor={pct(bruto?.pct_real)} nota={notaPp(bruto)} tom={tomDaMargem(bruto)} />
      <Kpi rotulo="Margem EBITDA" valor={pct(ebitda?.pct_real)} nota={notaPp(ebitda)} tom={tomDaMargem(ebitda)} />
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
            <dd className={`b-num ${classeDoTom(tomDoDesvio(linha))}`}>
              {moeda(linha.diferenca)}
              {tomDoDesvio(linha) && <span className="d-sr"> {palavraDoTom(tomDoDesvio(linha))}</span>}
            </dd>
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
                      <span className={classeDoTom(tomDoDesvio({ ...c, subtotal: false, categorias: null }))}>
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
    <section className={`b-cartao d-tabela${comBudget ? ' com-budget' : ''}`}>
      <div className="d-cab">
        <span>{periodo} · R$ mil</span>
        <span>Real</span>
        <span>% da receita</span>
        {comBudget && (
          <>
            <span className="d-orc">Budget</span>
            <span className="d-desvio">Desvio</span>
            <span className="d-var">Variação</span>
          </>
        )}
      </div>
      {visiveis.map((l) => {
        const tom = comBudget ? tomDoDesvio(l) : undefined
        return (
          <div key={l.codigo} className={`b-dre-linha${l.subtotal ? ' forte' : ''}`}>
            <button onClick={() => definirAberta(l)} aria-haspopup="dialog">
              <span className="d-nome">{l.nome}</span>
              <span className="b-num">{mil(l.real)}</span>
              <span className="b-num b-fraco">{l.pct_real === null ? '' : pct(l.pct_real)}</span>
              {comBudget && (
                <>
                  <span className="b-num b-fraco d-orc">{mil(l.orcado)}</span>
                  <span className={`b-num d-desvio ${classeDoTom(tom) || 'b-fraco'}`}>
                    {milComSinal(l.diferenca)}
                    {tom && <span className="d-sr"> {palavraDoTom(tom)}</span>}
                  </span>
                  <span className="b-num b-fraco d-var">{num(l.variacao_relativa) === null ? '' : pctSinal(l.variacao_relativa)}</span>
                </>
              )}
            </button>
          </div>
        )
      })}
      <p className="v-nota d-nota">
        {comBudget && (
          <>
            <span className="b-seta-bom">melhor que o budget</span> · <span className="b-seta-ruim ruim">pior que o budget</span>
            <span className="d-so-celular"> (o desvio fica abaixo do valor)</span>.{' '}
          </>
        )}
        Toque numa linha para ver as categorias. Custos aparecem positivos, como no financeiro.
      </p>
      {aberta && (
        <DetalheDaLinha
          linha={aberta}
          comBudget={comBudget}
          periodo={periodo}
          base={linhas.indexOf(aberta) < posRol ? 'receita bruta' : 'receita líquida'}
          aoFechar={() => definirAberta(null)}
        />
      )}
    </section>
  )
}

// Onde o resultado saiu do budget: as linhas (sem os subtotais) com a maior diferença, da maior para a menor.
function MaioresDesvios({ linhas }: { linhas: Linha[] }) {
  const itens = linhas
    .filter((l) => !l.subtotal && num(l.diferenca))
    .sort((a, b) => Math.abs(num(b.diferenca)!) - Math.abs(num(a.diferenca)!))
    .slice(0, 6)
  if (!itens.length) return null
  const maior = Math.abs(num(itens[0].diferenca)!)
  return (
    <Bloco titulo="Maiores desvios contra o budget" sub="As linhas que mais mexeram no resultado: ▲ a favor, ▼ contra.">
      <ul className="d-desvios">
        {itens.map((l) => {
          const tom = tomDoDesvio(l)
          const d = num(l.diferenca)!
          return (
            <li key={l.codigo}>
              <span className="d-desvios-nome">{l.nome}</span>
              <span className={`b-num ${classeDoTom(tom)}`}>
                {d > 0 ? '+' : ''}
                {moeda(d)}
                <span className="d-sr"> {palavraDoTom(tom)}</span>
              </span>
              <Medidor fracao={Math.abs(d) / maior} estouro={tom === 'ruim'} />
            </li>
          )
        })}
      </ul>
    </Bloco>
  )
}

// Nos 12 meses não há budget: no lugar dos desvios, o peso de cada linha (abaixo da receita líquida) no período.
function PesoDasLinhas({ linhas }: { linhas: Linha[] }) {
  const posRol = linhas.findIndex((l) => l.codigo === 'ROL')
  const itens = linhas.filter((l, i) => i > posRol && !l.subtotal && num(l.real)).map((l) => ({ nome: l.nome, valor: String(num(l.real)) }))
  if (posRol < 0 || !itens.length) return null
  return (
    <Bloco titulo="Peso de cada linha na receita líquida" sub="Custos e despesas do período, na ordem da DRE.">
      <Lista itens={itens} total={num(linhas[posRol].real)} />
    </Bloco>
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

  const colunas = dados?.disponivel ? dados.colunas : undefined
  const indicadores = dados?.disponivel ? dados.indicadores : undefined
  const comBudget = coluna !== 'doze_meses'

  return (
    <main className="v-pagina b-tela d-tela" {...deslize}>
      <div className="d-faixa">
        <div className="b-filtros">
          <Chip ativo aoTocar={() => definirEscolher(true)}>
            {nomeVisao} ▾
          </Chip>
          {dados && dados.anos.length > 1 && (
            <Chip aoTocar={() => definirEscolher(true)}>{dados.ano} ▾</Chip>
          )}
        </div>
        {dados && colunas && indicadores && atual && (
          <>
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
          </>
        )}
      </div>
      {carregando && !dados && <Carregando />}
      {erro && !dados && <Aviso texto={erro} tentar={recarregar} />}
      {dados && !dados.disponivel && <Aviso texto={dados.motivo || 'Sem realizado neste ano.'} />}
      {dados && colunas && indicadores && atual && (
        <>
          <Origem
            partes={[
              meses.length > 0 && `Realizado até ${MESES[meses[meses.length - 1] - 1].toLowerCase()}`,
              quando(dados.realizado_lido_em) && `lido do Omie ${quando(dados.realizado_lido_em)}`,
              dados.budget && `Budget: ${dados.budget}`,
            ]}
          />
          {coluna === 'doze_meses' && !colunas.doze_meses ? (
            <>
              <Aviso texto={dados.motivo_doze_meses || 'Sem os 12 meses.'} />
              {dados.fora_da_dre && <NotaForaDaDre fora={dados.fora_da_dre} mes={MESES[atual - 1]} />}
            </>
          ) : (
            <>
              <Indicadores linhas={indicadores[coluna] ?? []} coluna={coluna} />
              <div className="d-duas">
                <Tabela
                  linhas={colunas[coluna] ?? []}
                  comBudget={comBudget}
                  periodo={`${{ mes: MESES[atual - 1], acumulado: `Acumulado até ${MESES[atual - 1].toLowerCase()}`, doze_meses: `12 meses até ${MESES[atual - 1].toLowerCase()}` }[coluna]} ${dados.ano}`}
                />
                <div className="d-lado">
                  {comBudget ? <MaioresDesvios linhas={colunas[coluna] ?? []} /> : <PesoDasLinhas linhas={colunas[coluna] ?? []} />}
                  {dados.fora_da_dre && <NotaForaDaDre fora={dados.fora_da_dre} mes={MESES[atual - 1]} />}
                </div>
              </div>
            </>
          )}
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
