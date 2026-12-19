import { useState, type ReactNode } from 'react'
import './graficos.css'

// Gráficos comuns do app, no mesmo desenho do Vendas (painel do vendedor): uma escala só, barras finas com ponta de
// 4 px, meta como traço verde, previsão como ponto roxo, grade clara, legenda quando há 2+ séries, dica ao passar o
// mouse (ou tocar) e a tabela em "Ver como tabela". Feitos em HTML/CSS: sem biblioteca.
// Cores (validadas para daltonismo no Vendas): realizado #2E5BDB, meta #73BF02, previsão #8B5CF6.

export type Serie = {
  nome: string
  // barra: a medida principal; marca: traço horizontal (meta, orçamento); ponto: previsão
  tipo: 'barra' | 'marca' | 'ponto'
  valores: (number | null)[]
}

type Props = {
  rotulos: string[] // "jan", "fev"… ou dias
  series: Serie[]
  formatar: (n: number) => string // na dica e na tabela
  formatarEixo?: (n: number) => string // no eixo (curto)
  escolhido?: number | null // coluna em destaque (o mês aberto)
  aoEscolher?: (i: number) => void
  // barra em vermelho quando a coluna passou do limite (ex.: gasto acima do orçado); vai também na dica, em palavras
  alerta?: (i: number) => string | null
  rotuloEm?: number[] // colunas com o valor escrito em cima da barra (só as que importam)
  extra?: (i: number) => ReactNode // linha a mais na dica
  altura?: number
  titulo: string // para leitores de tela e o cabeçalho da tabela
  semTabela?: boolean
}

// Topo do eixo = 4 passos redondos (passo 1, 2, 2,5, 3, 4, 5, 6 ou 8 × 10^n): marcas como 4 · 8 · 12 · 16 mi,
// nunca 3,8 · 7,5 · 11 mi.
function teto(n: number) {
  if (n <= 0) return 1
  const bruto = n / 4
  const p = 10 ** Math.floor(Math.log10(bruto))
  for (const m of [1, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= bruto) return 4 * m * p
  return 40 * p
}

const CLASSE: Record<Serie['tipo'], string> = { barra: 'real', marca: 'meta', ponto: 'previsao' }

// a segunda série de barras é a azul clara (legenda e dica seguem a cor da barra)
function chave(series: Pick<Serie, 'nome' | 'tipo'>[], s: Pick<Serie, 'nome' | 'tipo'>) {
  const barras = series.filter((x) => x.tipo === 'barra')
  return s.tipo === 'barra' && barras.indexOf(s) > 0 ? 'real segunda' : CLASSE[s.tipo]
}

export function Legenda({ series, alerta, children }: { series: Pick<Serie, 'nome' | 'tipo'>[]; alerta?: string; children?: ReactNode }) {
  return (
    <div className="g-legenda">
      {series.map((s) => (
        <span key={s.nome}>
          <i className={`g-chave ${chave(series, s)}`} aria-hidden="true" />
          {s.nome}
        </span>
      ))}
      {alerta && (
        <span>
          <i className="g-chave alerta" aria-hidden="true" />
          {alerta}
        </span>
      )}
      {children}
    </div>
  )
}

export function GraficoColunas({
  rotulos,
  series,
  formatar,
  formatarEixo = formatar,
  escolhido,
  aoEscolher,
  alerta,
  rotuloEm = [],
  extra,
  altura,
  titulo,
  semTabela,
}: Props) {
  const [tabela, definirTabela] = useState(false)
  const todos = series.flatMap((s) => s.valores).filter((v): v is number => v !== null && Number.isFinite(v))
  const maximo = teto(Math.max(0, ...todos))
  const minimo = Math.min(0, ...todos)
  const faixa = maximo - minimo || 1
  const y = (v: number) => ((v - minimo) / faixa) * 100
  const marcas = [0, 0.25, 0.5, 0.75, 1].map((f) => minimo + f * faixa)
  const barras = series.filter((s) => s.tipo === 'barra')
  const temAlerta = !!alerta && rotulos.some((_, i) => alerta(i))
  const nomeDoAlerta = temAlerta ? rotulos.map((_, i) => alerta!(i)).find(Boolean) ?? undefined : undefined

  return (
    <div className="g">
      {(series.length > 1 || temAlerta || !semTabela) && (
        <Legenda series={series.length > 1 ? series : []} alerta={nomeDoAlerta}>
          {!semTabela && (
            <button type="button" className="g-ver-tabela" onClick={() => definirTabela((t) => !t)} aria-pressed={tabela}>
              {tabela ? 'Ver como gráfico' : 'Ver como tabela'}
            </button>
          )}
        </Legenda>
      )}
      {tabela ? (
        <div className="b-tabela-rolagem">
          <table className="b-tabela">
            <caption className="g-sr">{titulo}</caption>
            <thead>
              <tr>
                <th scope="col"> </th>
                {series.map((s) => (
                  <th key={s.nome} scope="col">
                    {s.nome}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rotulos.map((r, i) => (
                <tr key={r} className={i === escolhido ? 'g-linha-escolhida' : undefined} onClick={aoEscolher ? () => aoEscolher(i) : undefined}>
                  <th scope="row">{r}</th>
                  {series.map((s) => (
                    <td key={s.nome}>{s.valores[i] === null || s.valores[i] === undefined ? '—' : formatar(s.valores[i]!)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="g-grafico" style={altura ? { height: altura } : undefined} role="img" aria-label={titulo}>
          <div className="g-eixo" aria-hidden="true">
            {marcas.map((m) => (
              <span key={m} style={{ bottom: `${y(m)}%` }}>
                {formatarEixo(m)}
              </span>
            ))}
          </div>
          <div className="g-area" style={{ gridTemplateColumns: `repeat(${rotulos.length}, minmax(0, 1fr))` }}>
            {marcas.map((m) => (
              <i key={m} className={`g-grade${m === 0 ? ' zero' : ''}`} style={{ bottom: `${y(m)}%` }} />
            ))}
            {rotulos.map((r, i) => {
              const aviso = alerta?.(i)
              const Coluna = aoEscolher ? 'button' : 'div'
              return (
                <Coluna
                  key={r}
                  {...(aoEscolher ? { type: 'button' as const, onClick: () => aoEscolher(i) } : { tabIndex: 0 })}
                  className={`g-coluna${i === escolhido ? ' escolhido' : ''}`}
                  aria-label={`${r}: ${series.map((s) => `${s.nome} ${s.valores[i] === null ? 'sem dado' : formatar(s.valores[i]!)}`).join(', ')}${aviso ? `, ${aviso}` : ''}`}
                >
                  <span className="g-pilar">
                    {barras.map((s, k) => {
                      const v = s.valores[i]
                      if (v === null || v === undefined) return null
                      const largura = barras.length > 1 ? 'estreita' : ''
                      const base = y(Math.min(0, v))
                      const topo = y(Math.max(0, v))
                      return (
                        <i
                          key={s.nome}
                          className={`g-barra ${largura}${aviso ? ' alerta' : ''}${k > 0 ? ' segunda' : ''}`}
                          style={{
                            bottom: `${base}%`,
                            height: `${Math.max(topo - base, v ? 0.6 : 0)}%`,
                            ...(barras.length > 1 ? { left: `calc(50% ${k === 0 ? '-' : '+'} 1px)`, transform: k === 0 ? 'translateX(-100%)' : 'none' } : {}),
                          }}
                        />
                      )
                    })}
                    {series
                      .filter((s) => s.tipo !== 'barra')
                      .map((s) => {
                        const v = s.valores[i]
                        if (v === null || v === undefined) return null
                        return <i key={s.nome} className={s.tipo === 'marca' ? 'g-marca' : 'g-ponto'} style={{ bottom: `${y(v)}%` }} />
                      })}
                    {rotuloEm.includes(i) && barras[0]?.valores[i] !== null && barras[0]?.valores[i] !== undefined && (
                      <b className="g-rotulo" style={{ bottom: `${y(Math.max(0, barras[0].valores[i]!))}%` }}>
                        {formatarEixo(barras[0].valores[i]!)}
                      </b>
                    )}
                  </span>
                  <span className="g-mes">{r}</span>
                  <span className="g-dica" role="tooltip">
                    <b>{r}</b>
                    {series.map((s) => (
                      <span key={s.nome}>
                        <i className={`g-chave ${chave(series, s)}`} aria-hidden="true" />
                        {s.nome}
                        <em>{s.valores[i] === null || s.valores[i] === undefined ? '—' : formatar(s.valores[i]!)}</em>
                      </span>
                    ))}
                    {aviso && <span className="g-dica-aviso">{aviso}</span>}
                    {extra?.(i)}
                  </span>
                </Coluna>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

// Medidor: quanto já foi (barra) contra onde deveria estar (traço verde), numa linha. Para cartões e listas.
export function Medidor({
  fracao,
  marca,
  estouro,
  claro,
}: {
  fracao: number | null
  marca?: number | null
  estouro?: boolean
  claro?: boolean // sobre fundo azul (cartão herói)
}) {
  const largura = Math.max(0, Math.min(1, fracao ?? 0)) * 100
  return (
    <span className={`g-medidor${claro ? ' claro' : ''}${estouro ? ' estouro' : ''}`} aria-hidden="true">
      <i style={{ width: `${largura}%` }} />
      {marca !== undefined && marca !== null && <b style={{ left: `${Math.max(0, Math.min(1, marca)) * 100}%` }} />}
    </span>
  )
}

// Composição em partes de uma barra só (ex.: carteira em dia / vencida / sem previsão).
export function Segmentos({ partes }: { partes: { nome: string; valor: number; tom?: 'real' | 'claro' | 'alerta' | 'previsao' }[] }) {
  const total = partes.reduce((s, p) => s + Math.max(0, p.valor), 0) || 1
  return (
    <span className="g-segmentos" aria-hidden="true">
      {partes
        .filter((p) => p.valor > 0)
        .map((p) => (
          <i key={p.nome} className={p.tom ?? 'real'} style={{ flexGrow: p.valor / total }} title={p.nome} />
        ))}
    </span>
  )
}
