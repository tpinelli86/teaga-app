import { useState } from 'react'
import { Aviso, Barra, Carregando, Chip, Folha, Kpi, Origem, Secao } from './Comum'
import { MESES, moeda, num, pct, type Valor } from './formato'
import { enderecoDe, useLeitura } from './leitura'
import { useSessao } from './sessao'

// Projetos de bolso (B&S, Multh, Vallenge…): realizado × budget de cada projeto no ano, como a aba Projetos do
// financeiro. Receita, custo incorrido (o que entrou no projeto) e descarga (o CMV que foi para a DRE no fechamento)
// ficam sempre separados: custo incorrido não é descarga.

type Serie = {
  mes: { realizado: Valor; orcado: Valor }
  ytd: { realizado: Valor; orcado: Valor }
  anual: Valor
  componentes: { nome: string; ytd: Valor; orcado_ytd: Valor; anual: Valor }[]
}
type Projeto = { codigo: string; nome: string; receita: Serie | null; incorrido: Serie | null; descarga: Serie | null }
type Dados = {
  ano: number
  empresa: { codigo: string; nome: string }
  empresas: { codigo: string; nome: string }[]
  disponivel: boolean
  motivo?: string
  mes?: number
  budget?: string
  totais?: Record<'receita' | 'incorrido' | 'descarga', { realizado: Valor; orcado: Valor }>
  projetos?: Projeto[]
}

// fração para a barra: contra o orçado até o mês; sem ele, contra o ano
const uso = (s: Serie | null) => {
  if (!s) return null
  const base = num(s.ytd.orcado) || num(s.anual)
  return base ? (num(s.ytd.realizado) ?? 0) / base : null
}

function Medida({ rotulo, serie, custo }: { rotulo: string; serie: Serie | null; custo?: boolean }) {
  if (!serie || (num(serie.ytd.realizado) === null && num(serie.anual) === null)) return null
  const f = uso(serie)
  const contraAno = !num(serie.ytd.orcado)
  return (
    <div className="b-medida">
      <div className="b-lista-pe">
        <span>{rotulo}</span>
        <span className="b-num">
          {moeda(serie.ytd.realizado)} <small>de {moeda(contraAno ? serie.anual : serie.ytd.orcado)}{contraAno ? ' no ano' : ''}</small>
        </span>
      </div>
      <Barra fracao={f} estouro={!!custo && f !== null && f > 1 && !contraAno} />
    </div>
  )
}

function DetalheDoProjeto({ p, mes, aoFechar }: { p: Projeto; mes: number; aoFechar: () => void }) {
  const ate = `até ${MESES[mes - 1].toLowerCase()}`
  const tabela = (titulo: string, s: Serie | null) =>
    s && (
      <>
        <Secao>{titulo}</Secao>
        <div className="b-tabela-rolagem">
          <table className="b-tabela">
            <thead>
              <tr>
                <th></th>
                <th>Real</th>
                <th>Budget</th>
                <th>Ano</th>
              </tr>
            </thead>
            <tbody>
              {s.componentes.map((c) => (
                <tr key={c.nome}>
                  <td>{c.nome.startsWith('Receita') ? 'Faturado' : c.nome.charAt(0).toUpperCase() + c.nome.slice(1)}</td>
                  <td>{moeda(c.ytd)}</td>
                  <td>{moeda(c.orcado_ytd)}</td>
                  <td>{moeda(c.anual)}</td>
                </tr>
              ))}
              {s.componentes.length > 1 && (
                <tr className="b-total">
                  <td>Total</td>
                  <td>{moeda(s.ytd.realizado)}</td>
                  <td>{moeda(s.ytd.orcado)}</td>
                  <td>{moeda(s.anual)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </>
    )
  return (
    <Folha titulo={p.nome} aoFechar={aoFechar}>
      <span className="b-rotulo">{p.codigo}</span>
      <div className="b-kpis">
        <Kpi rotulo={`Receita ${ate}`} valor={moeda(p.receita?.ytd.realizado)} nota={p.receita && num(p.receita.anual) ? `${pct(uso({ ...p.receita, ytd: { ...p.receita.ytd, orcado: null } }))} do ano` : undefined} />
        <Kpi rotulo={`Custo incorrido ${ate}`} valor={moeda(p.incorrido?.ytd.realizado)} nota={p.incorrido && num(p.incorrido.ytd.orcado) ? `${pct(uso(p.incorrido))} do budget ${ate}` : undefined} tom={p.incorrido && (uso(p.incorrido) ?? 0) > 1 ? 'ruim' : undefined} />
      </div>
      <p className="b-origem">Nas tabelas: real e budget {ate}; "ano" é o budget do ano inteiro.</p>
      {tabela('Receita', p.receita)}
      {tabela('Custo incorrido', p.incorrido)}
      {tabela('Descarga (CMV na DRE)', p.descarga)}
      <p className="v-nota">Custo incorrido é o que entrou no projeto; descarga é o CMV que foi para a DRE no fechamento.</p>
    </Folha>
  )
}

export function TelaProjetos() {
  const sessao = useSessao()
  const ano0 = sessao.estado === 'dentro' ? sessao.perfil.ano_padrao : new Date().getFullYear()
  const anos = sessao.estado === 'dentro' ? sessao.perfil.anos : [ano0]
  const [ano, definirAno] = useState(ano0)
  const [empresa, definirEmpresa] = useState<string | undefined>()
  const [escolher, definirEscolher] = useState(false)
  const [aberto, definirAberto] = useState<Projeto | null>(null)
  const { dados, erro, carregando, recarregar } = useLeitura<Dados>(enderecoDe(`app/bolso/projetos/${ano}/`, { empresa }))
  const t = dados?.totais
  const comReceita = (dados?.projetos ?? []).filter((p) => num(p.receita?.ytd.realizado) || num(p.incorrido?.ytd.realizado) || num(p.receita?.anual))

  return (
    <main className="v-pagina b-tela">
      <div className="b-filtros">
        <Chip ativo aoTocar={() => definirEscolher(true)}>
          {dados?.empresa.nome ?? '…'} · {ano} ▾
        </Chip>
      </div>
      {carregando && !dados && <Carregando />}
      {erro && !dados && <Aviso texto={erro} tentar={recarregar} />}
      {dados && !dados.disponivel && <Aviso texto={dados.motivo || 'Sem dados.'} />}
      {dados?.disponivel && t && dados.mes && (
        <>
          <Origem partes={[`Realizado até ${MESES[dados.mes - 1].toLowerCase()}`, dados.budget && `Budget: ${dados.budget}`]} />
          <div className="b-kpis">
            <Kpi rotulo="Receita no ano" valor={moeda(t.receita.realizado)} nota={num(t.receita.orcado) ? `${pct((num(t.receita.realizado) ?? 0) / (num(t.receita.orcado) ?? 1))} do budget até o mês` : undefined} />
            <Kpi
              rotulo="Custo incorrido"
              valor={moeda(t.incorrido.realizado)}
              nota={num(t.incorrido.orcado) ? `${pct((num(t.incorrido.realizado) ?? 0) / (num(t.incorrido.orcado) ?? 1))} do budget até o mês` : undefined}
              tom={num(t.incorrido.orcado) && (num(t.incorrido.realizado) ?? 0) > (num(t.incorrido.orcado) ?? 0) ? 'ruim' : undefined}
            />
            <Kpi rotulo="Descarga (CMV na DRE)" valor={moeda(t.descarga.realizado)} />
            <Kpi rotulo="Projetos" valor={String(comReceita.length)} nota="com receita, custo ou budget no ano" />
          </div>
          <Secao>Projetos</Secao>
          {comReceita.length ? (
            <ul className="b-lista">
              {comReceita.map((p) => (
                <li key={p.codigo}>
                  <button className="b-lista-botao b-projeto" onClick={() => definirAberto(p)}>
                    <div className="b-lista-cab">
                      <span>
                        <strong>{p.nome}</strong> <small className="b-fraco">{p.codigo}</small>
                      </span>
                      <span aria-hidden="true" className="b-fraco">›</span>
                    </div>
                    <Medida rotulo="Receita" serie={p.receita} />
                    <Medida rotulo="Custo incorrido" serie={p.incorrido} custo />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="v-nota">Nenhum projeto com movimento neste ano.</p>
          )}
          {carregando && <p className="v-nota">Atualizando…</p>}
        </>
      )}
      {aberto && dados?.mes && <DetalheDoProjeto p={aberto} mes={dados.mes} aoFechar={() => definirAberto(null)} />}
      {escolher && dados && (
        <Folha titulo="Projetos de" aoFechar={() => definirEscolher(false)}>
          <div className="b-opcoes">
            {dados.empresas.map((e) => (
              <Chip key={e.codigo} ativo={e.codigo === dados.empresa.codigo} aoTocar={() => (definirEmpresa(e.codigo), definirEscolher(false))}>
                {e.nome}
              </Chip>
            ))}
          </div>
          {anos.length > 1 && (
            <>
              <span className="b-rotulo">Ano</span>
              <div className="b-opcoes">
                {anos.map((a) => (
                  <Chip key={a} ativo={a === ano} aoTocar={() => (definirAno(a), definirEscolher(false))}>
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
