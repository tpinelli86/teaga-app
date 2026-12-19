import { useState } from 'react'
import { Aviso, Bloco, Carregando, Chip, Folha, Kpi, Origem } from './Comum'
import { GraficoColunas, Medidor } from './Graficos'
import { MESES_CURTOS, moeda, num, pct, quando, type Valor } from './formato'
import { enderecoDe, useLeitura } from './leitura'
import { useSessao } from './sessao'
import './metas.css'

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

const curto = (n: number) => {
  const a = Math.abs(n)
  const s = n < 0 ? '−' : ''
  const f = (x: number) => x.toLocaleString('pt-BR', { maximumFractionDigits: x < 10 ? 1 : 0 })
  if (a >= 1e9) return `${s}${f(a / 1e9)} bi`
  if (a >= 1e6) return `${s}${f(a / 1e6)} mi`
  if (a >= 1e3) return `${s}${f(a / 1e3)} mil`
  return `${s}${f(a)}`
}

// onde a meta deveria estar hoje, como fração da meta do ano (o traço verde dos medidores)
const esperadoDe = (m: Meta) =>
  num(m.meta_ate_agora) !== null && num(m.meta_ano) ? (num(m.meta_ate_agora) ?? 0) / (num(m.meta_ano) ?? 1) : null

// O recado do ritmo: ▲ (verde, só a seta) quando a meta sai no ritmo atual, ▼ quando precisa acelerar. Texto nunca verde.
function Frase({ m }: { m: Meta }) {
  const falta = num(m.falta)
  const ritmo = num(m.ritmo_necessario)
  const media = num(m.media_mensal)
  if (num(m.meta_ano) === null) return <p className="v-nota">Sem orçamento de faturamento publicado para este recorte.</p>
  if (falta === 0)
    return (
      <p className="b-recado bom mt-recado">
        <span className="b-seta-bom" aria-hidden="true" />
        Meta do ano batida.
      </p>
    )
  if (!m.meses_restantes || ritmo === null)
    return (
      <p className="b-recado ruim mt-recado">
        <span className="b-seta-ruim" aria-hidden="true" />O ano fechou {moeda(falta)} abaixo da meta.
      </p>
    )
  const meses = m.meses_restantes === 1 ? 'no último mês' : `por mês nos ${m.meses_restantes} meses que restam`
  if (media === null) return <p className="b-recado mt-recado">Faltam {moeda(falta)}: {moeda(ritmo)} {meses}.</p>
  const acima = media ? ritmo / media - 1 : 0
  const tom = acima > 0.05 ? 'ruim' : acima > 0 ? undefined : 'bom'
  const comparacao =
    acima > 0
      ? `${pct(acima)} acima da média do ano (${moeda(media)})`
      : `abaixo da média do ano (${moeda(media)}): no ritmo atual, a meta sai`
  return (
    <p className={`b-recado ${tom ?? ''} mt-recado`}>
      {tom && <span className={tom === 'bom' ? 'b-seta-bom' : 'b-seta-ruim'} aria-hidden="true" />}
      Faltam {moeda(falta)}: {moeda(ritmo)} {meses}, {comparacao}.
    </p>
  )
}

// Os números de uma meta: herói faturado × meta (traço verde = onde deveria estar hoje), o que falta e o ritmo.
function Numeros({ m, ano }: { m: Meta; ano: number }) {
  const media = num(m.media_mensal)
  const ritmo = num(m.ritmo_necessario)
  const fracao = num(m.pct)
  return (
    <div className="b-kpis mt-kpis">
      <Kpi
        heroi
        rotulo={`${m.nome} · faturado em ${ano}`}
        valor={moeda(m.faturado)}
        medidor={fracao !== null ? { fracao, marca: esperadoDe(m) } : undefined}
        nota={fracao !== null ? `${pct(fracao)} da meta de ${moeda(m.meta_ano)}` : 'Sem meta publicada'}
      />
      <Kpi rotulo="Meta do ano" valor={moeda(m.meta_ano)} nota={num(m.meta_ate_agora) !== null ? `até agora: ${moeda(m.meta_ate_agora)}` : undefined} />
      <Kpi rotulo="Falta" valor={moeda(m.falta)} nota={m.meses_restantes ? `${m.meses_restantes} ${m.meses_restantes === 1 ? 'mês' : 'meses'} para fechar o ano` : undefined} />
      <Kpi
        rotulo="Precisa por mês"
        valor={moeda(ritmo)}
        nota={media !== null ? `média do ano: ${moeda(media)}` : undefined}
        tom={ritmo !== null && media !== null ? (ritmo > media * 1.05 ? 'ruim' : 'bom') : undefined}
      />
    </div>
  )
}

function MesAMes({ m }: { m: Meta }) {
  return (
    <GraficoColunas
      titulo={`Faturado e meta por mês: ${m.nome}`}
      rotulos={MESES_CURTOS}
      series={[
        { nome: 'Faturado', tipo: 'barra', valores: m.mensal.faturado.map((v) => num(v)) },
        { nome: 'Meta', tipo: 'marca', valores: m.mensal.meta.map((v) => num(v)) },
      ]}
      formatar={moeda}
      formatarEixo={curto}
      altura={230}
    />
  )
}

// Uma meta por linha: nome e valores à esquerda, medidor no meio, % e o ritmo que falta à direita.
function Linha({ m, aoTocar }: { m: Meta; aoTocar?: () => void }) {
  const fracao = num(m.pct)
  const batida = num(m.falta) === 0 && num(m.meta_ano) !== null
  return (
    <li>
      <button className="b-lista-botao mt-linha" onClick={aoTocar} disabled={!aoTocar}>
        <span className="mt-linha-nome">
          <strong>{m.nome}</strong>
          <small className="b-num">
            {moeda(m.faturado)} de {moeda(m.meta_ano)}
          </small>
        </span>
        <Medidor fracao={fracao} marca={esperadoDe(m)} />
        <span className="mt-linha-valor">
          <b className="b-num">{fracao === null ? moeda(m.faturado) : pct(fracao)}</b>
          {batida ? (
            <small>
              <span className="b-seta-bom" aria-hidden="true" />
              meta batida
            </small>
          ) : (
            num(m.ritmo_necessario) !== null && <small className="b-num">precisa {moeda(m.ritmo_necessario)}/mês</small>
          )}
        </span>
        {aoTocar && (
          <span className="mt-linha-seta" aria-hidden="true">
            ›
          </span>
        )}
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
    <main className="v-pagina b-tela mt">
      <div className="mt-faixa">
        <div className="b-filtros">
          <Chip ativo aoTocar={() => definirEscolherAno(true)}>
            {ano} ▾
          </Chip>
        </div>
        {dados && (
          <Origem
            partes={[
              quando(dados.lido_em) && `Notas lidas do Omie ${quando(dados.lido_em)}`,
              dados.budget && `Meta: orçamento ${dados.budget.charAt(0).toLowerCase()}${dados.budget.slice(1)}`,
            ]}
          />
        )}
      </div>
      {carregando && !dados && <Carregando />}
      {erro && !dados && <Aviso texto={erro} tentar={recarregar} />}
      {dados && (
        <>
          {principal && (
            <>
              <h1 className="g-sr">{principal.nome}</h1>
              <Numeros m={principal} ano={dados.ano} />
              <Frase m={principal} />
            </>
          )}
          <div className={principal && (dados.unidades.length > 0 || dados.minhas.length > 1) ? 'b-duas' : undefined}>
            {principal && (
              <Bloco titulo="Mês a mês" sub="Barra: faturado no mês. Traço verde: a meta do mês.">
                <MesAMes m={principal} />
              </Bloco>
            )}
            {(dados.minhas.length > 1 || dados.unidades.length > 0) && (
              <div className="mt-pilha">
                {dados.minhas.length > 1 && (
                  <Bloco titulo="Suas outras metas">
                    <ul className="b-lista mt-lista">
                      {dados.minhas.slice(1).map((m) => (
                        <Linha key={m.nome} m={m} aoTocar={() => definirAberta(m)} />
                      ))}
                    </ul>
                  </Bloco>
                )}
                {dados.unidades.length > 0 && (
                  <Bloco titulo="Por empresa" sub="O traço verde é a meta esperada até agora. Toque numa empresa para ver os vendedores.">
                    <ul className="b-lista mt-lista">
                      {comMeta.map((m) => (
                        <Linha key={m.nome} m={m} aoTocar={() => definirAberta(m)} />
                      ))}
                    </ul>
                    {semMeta.length > 0 && (
                      <p className="v-nota mt-nota">Sem orçamento de faturamento nem faturado no ano: {semMeta.map((m) => m.nome).join(', ')}.</p>
                    )}
                  </Bloco>
                )}
              </div>
            )}
          </div>
          {!principal && !dados.unidades.length && <Aviso texto="Sem metas neste ano." />}
        </>
      )}
      {aberta && (
        <Folha titulo={aberta.nome} aoFechar={() => definirAberta(null)}>
          <div className="mt-na-folha">
            <Numeros m={aberta} ano={dados?.ano ?? ano} />
            <Frase m={aberta} />
            <MesAMes m={aberta} />
            {aberta.vendedores && aberta.vendedores.length > 0 && (
              <>
                <h2 className="mt-subtitulo">Vendedores</h2>
                <ul className="b-lista mt-lista">
                  {aberta.vendedores.map((v) => (
                    <Linha key={v.nome} m={v} />
                  ))}
                </ul>
              </>
            )}
          </div>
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
