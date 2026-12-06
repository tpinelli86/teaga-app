import { useState } from 'react'
import { Aviso, Barra, Carregando, Chip, Folha, Kpi, Origem, Secao } from './Comum'
import { MESES_CURTOS, moeda, num, pct, quando, type Valor } from './formato'
import { enderecoDe, useLeitura } from './leitura'
import { useSessao } from './sessao'

// Metas de bolso: budget de faturamento vigente × faturado (líquido de devoluções), por competência, e quanto falta
// por mês até dezembro. O vendedor vê a dele; gestor e direção, as unidades que acompanham, com os vendedores.

type Meta = {
  nome: string
  unidade?: string
  meta_ano: Valor
  meta_ate_agora: Valor
  faturado: Valor
  pct: Valor
  falta: Valor
  meses_restantes: number
  ritmo_necessario: Valor
  media_mensal: Valor
  mensal: { meta: Valor[]; faturado: Valor[] }
  vendedores?: Meta[]
}

type Metas = {
  ano: number
  minhas: Meta[]
  grupo: Meta | null
  unidades: Meta[]
  budget?: string
  lido_em?: string | null
}

function Frase({ m }: { m: Meta }) {
  const falta = num(m.falta)
  const ritmo = num(m.ritmo_necessario)
  const media = num(m.media_mensal)
  if (num(m.meta_ano) === null) return <p className="v-nota">Sem orçamento de faturamento publicado para este recorte.</p>
  if (falta === 0) return <p className="b-recado bom">Meta do ano batida.</p>
  if (!m.meses_restantes || ritmo === null) return <p className="b-recado ruim">O ano fechou {moeda(falta)} abaixo da meta.</p>
  const meses = m.meses_restantes === 1 ? 'no último mês' : `por mês nos ${m.meses_restantes} meses que restam`
  if (media === null) return <p className="b-recado">Faltam {moeda(falta)}: {moeda(ritmo)} {meses}.</p>
  const acima = media ? ritmo / media - 1 : 0
  const tom = acima > 0.05 ? 'ruim' : acima > 0 ? undefined : 'bom'
  const comparacao =
    acima > 0
      ? `${pct(acima)} acima da média do ano (${moeda(media)})`
      : `abaixo da média do ano (${moeda(media)}): no ritmo atual, a meta sai`
  return (
    <p className={`b-recado ${tom}`}>
      Faltam {moeda(falta)}: {moeda(ritmo)} {meses}, {comparacao}.
    </p>
  )
}

function Painel({ m }: { m: Meta }) {
  const media = num(m.media_mensal)
  const ritmo = num(m.ritmo_necessario)
  return (
    <>
      <div className="b-kpis">
        <Kpi rotulo="Meta do ano" valor={moeda(m.meta_ano)} />
        <Kpi rotulo="Faturado" valor={moeda(m.faturado)} nota={num(m.pct) !== null ? `${pct(m.pct)} da meta` : undefined} />
        <Kpi rotulo="Falta" valor={moeda(m.falta)} />
        <Kpi
          rotulo="Precisa por mês"
          valor={moeda(ritmo)}
          nota={media !== null ? `média: ${moeda(media)}` : undefined}
          tom={ritmo !== null && media !== null ? (ritmo > media * 1.05 ? 'ruim' : 'bom') : undefined}
        />
      </div>
      <Frase m={m} />
      <MesAMes m={m} />
    </>
  )
}

function MesAMes({ m }: { m: Meta }) {
  const valores = [...m.mensal.meta, ...m.mensal.faturado].map((v) => num(v) ?? 0)
  const maior = Math.max(...valores, 1)
  return (
    <div className="b-colunas" aria-label="Meta e faturado por mês">
      {m.mensal.meta.map((meta, i) => (
        <div key={i} className="b-coluna">
          <div className="b-coluna-area">
            <i className="orcado" style={{ height: `${((num(meta) ?? 0) / maior) * 100}%` }} />
            <i className="real" style={{ height: `${((num(m.mensal.faturado[i]) ?? 0) / maior) * 100}%` }} />
          </div>
          <span>{MESES_CURTOS[i]}</span>
        </div>
      ))}
    </div>
  )
}

function Linha({ m, aoTocar }: { m: Meta; aoTocar?: () => void }) {
  const fracao = num(m.pct)
  const esperado = num(m.meta_ate_agora) !== null && num(m.meta_ano) ? (num(m.meta_ate_agora) ?? 0) / (num(m.meta_ano) ?? 1) : null
  return (
    <li>
      <button className="b-lista-botao" onClick={aoTocar} disabled={!aoTocar}>
        <div className="b-lista-cab">
          <span>{m.nome}</span>
          <span className="b-num">{fracao === null ? moeda(m.faturado) : pct(fracao)}</span>
        </div>
        <Barra fracao={fracao} marca={esperado} />
        <div className="b-lista-pe">
          <span>
            {moeda(m.faturado)} de {moeda(m.meta_ano)}
          </span>
          {num(m.ritmo_necessario) !== null && <span>precisa {moeda(m.ritmo_necessario)}/mês</span>}
        </div>
      </button>
    </li>
  )
}

export function TelaMetas() {
  const sessao = useSessao()
  const perfil = sessao.estado === 'dentro' ? sessao.perfil : null
  const [ano, definirAno] = useState(() => perfil?.ano_padrao ?? new Date().getFullYear())
  const [escolherAno, definirEscolherAno] = useState(false)
  const [aberta, definirAberta] = useState<Meta | null>(null)
  const { dados, erro, carregando, recarregar } = useLeitura<Metas>(enderecoDe(`app/bolso/metas/${ano}/`))
  const vazia = (m: Meta) => num(m.meta_ano) === null && !num(m.faturado)
  const comMeta = (dados?.unidades ?? []).filter((m) => !vazia(m))
  const semMeta = (dados?.unidades ?? []).filter(vazia)
  const principal = dados?.minhas[0] ?? dados?.grupo ?? (dados?.unidades.length === 1 ? dados.unidades[0] : null)

  return (
    <main className="v-pagina b-tela">
      <div className="b-filtros">
        <Chip ativo aoTocar={() => definirEscolherAno(true)}>
          {ano} ▾
        </Chip>
      </div>
      {carregando && !dados && <Carregando />}
      {erro && !dados && <Aviso texto={erro} tentar={recarregar} />}
      {dados && (
        <>
          <Origem
            partes={[
              quando(dados.lido_em) && `Notas lidas do Omie ${quando(dados.lido_em)}`,
              dados.budget && `Meta: orçamento ${dados.budget.charAt(0).toLowerCase()}${dados.budget.slice(1)}`,
            ]}
          />
          {principal && (
            <>
              <h1 className="b-titulo">{principal.nome}</h1>
              <Painel m={principal} />
            </>
          )}
          {dados.minhas.length > 1 && (
            <>
              <Secao>Suas outras metas</Secao>
              <ul className="b-lista">
                {dados.minhas.slice(1).map((m) => (
                  <Linha key={m.nome} m={m} aoTocar={() => definirAberta(m)} />
                ))}
              </ul>
            </>
          )}
          {dados.unidades.length > 0 && (
            <>
              <Secao>Por empresa</Secao>
              <ul className="b-lista">
                {comMeta.map((m) => (
                  <Linha key={m.nome} m={m} aoTocar={() => definirAberta(m)} />
                ))}
              </ul>
              {semMeta.length > 0 && (
                <p className="v-nota">Sem orçamento de faturamento nem faturado no ano: {semMeta.map((m) => m.nome).join(', ')}.</p>
              )}
              <p className="v-nota">A marca verde é a meta esperada até agora. Toque numa empresa para ver os vendedores.</p>
            </>
          )}
          {!principal && !dados.unidades.length && <Aviso texto="Sem metas neste ano." />}
        </>
      )}
      {aberta && (
        <Folha titulo={aberta.nome} aoFechar={() => definirAberta(null)}>
          <Painel m={aberta} />
          {aberta.vendedores && aberta.vendedores.length > 0 && (
            <>
              <Secao>Vendedores</Secao>
              <ul className="b-lista">
                {aberta.vendedores.map((v) => (
                  <Linha key={v.nome} m={v} />
                ))}
              </ul>
            </>
          )}
        </Folha>
      )}
      {escolherAno && (
        <Folha titulo="Ano" aoFechar={() => definirEscolherAno(false)}>
          <div className="b-opcoes">
            {(perfil?.anos.length ? perfil.anos : [ano]).map((a) => (
              <Chip key={a} ativo={a === ano} aoTocar={() => (definirAno(a), definirEscolherAno(false))}>
                {a}
              </Chip>
            ))}
          </div>
        </Folha>
      )}
    </main>
  )
}
