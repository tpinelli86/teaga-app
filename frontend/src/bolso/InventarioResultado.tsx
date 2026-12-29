import { useCallback, useRef, useState, type FormEvent } from 'react'
import { Aviso, Carregando, Folha, Kpi, Secao, Segmentado } from './Comum'
import { baixarPlanilha, NOME_DA_RODADA, pedir, useInventario, type PessoaLiberada, type Resultado } from './inventarioApi'

// Resultado do inventário: só o responsável (o servidor recusa os outros). Compara as contagens, mostra os desvios
// contra o saldo do Omie e baixa a planilha de ajustes. Nada é gravado no Omie.

type Parte = 'diferencas' | 'omie' | 'contagens' | 'cargas'
const LIMITE = 100
const n = (v: number | null) => (v === null ? '–' : v.toLocaleString('pt-BR', { maximumFractionDigits: 3 }))
const sinal = (v: number) => (v > 0 ? `+${n(v)}` : n(v))

export function TelaResultado() {
  const { dados, erro, recarregar } = useInventario<Resultado>('resultado/')
  const [parte, definirParte] = useState<Parte>('diferencas')
  const [falha, definirFalha] = useState('')
  if (!dados && !erro) return <main className="v-pagina b-tela b-inv"><Carregando /></main>
  // sem inventário carregado, só a parte das cargas faz sentido
  if (!dados)
    return (
      <main className="v-pagina b-tela b-inv">
        <p className="b-recado">{erro}</p>
        <Cargas aoMudar={recarregar} />
      </main>
    )

  const conferir = dados.itens.filter((i) => i.situacao === 'conferir')
  const tres = dados.itens.filter((i) => i.situacao === 'tres_diferentes')
  const conferidos = dados.itens.filter((i) => i.situacao === 'conferido')
  const comSaldo = !!dados.inventario.saldo_em
  const desvios = dados.produtos
    .filter((p) => p.desvio && !p.sem_omie)
    .sort((a, b) => Math.abs(b.desvio!) - Math.abs(a.desvio!))
  const semOmie = dados.produtos.filter((p) => p.sem_omie && p.contado)

  return (
    <main className="v-pagina b-tela b-inv">
      <h1 className="b-titulo">{dados.inventario.nome}</h1>
      {!dados.inventario.aberto && <p className="b-recado">Inventário encerrado.</p>}
      {(erro || falha) && <p className="b-recado ruim">{erro || falha}</p>}
      <div className="b-kpis">
        <Kpi rotulo="Locais prontos" valor={`${dados.locais_prontos} de ${dados.locais}`} nota="com as duas contagens" />
        <Kpi rotulo="A conferir" valor={n(conferir.length)} nota="1ª e 2ª diferentes" />
        <Kpi rotulo="Três valores" valor={n(tres.length)} nota="nem a conferência bateu" />
        <Kpi rotulo="Desvios no Omie" valor={comSaldo ? n(desvios.length) : '–'} nota={comSaldo ? `saldo ${dados.inventario.saldo_periodo}` : 'falta carregar o saldo'} />
      </div>
      <button className="v-botao" onClick={() => baixarPlanilha().catch((e: Error) => definirFalha(e.message))}>
        Baixar planilha do resultado
      </button>
      <Segmentado<Parte>
        valor={parte}
        aoMudar={definirParte}
        opcoes={[
          { valor: 'diferencas', nome: 'Diferenças' },
          { valor: 'omie', nome: 'Omie' },
          { valor: 'contagens', nome: 'Contagens' },
          { valor: 'cargas', nome: 'Cargas' },
        ]}
      />
      {parte === 'diferencas' && (
        <>
          <Diferencas titulo="A conferir" itens={conferir} />
          <Diferencas titulo="Três valores diferentes" itens={tres} />
          <Diferencas titulo="Conferidos" itens={conferidos} />
          {!conferir.length && !tres.length && !conferidos.length && <p className="v-nota">Nenhuma diferença nos locais com as duas contagens.</p>}
        </>
      )}
      {parte === 'omie' &&
        (comSaldo ? (
          <>
            <Produtos
              titulo="Desvios (contado − Omie)"
              itens={desvios.map((p) => ({ codigo: p.codigo, descricao: p.descricao, nota: `contado ${n(p.contado)} · Omie ${n(p.saldo)}`, valor: sinal(p.desvio!) }))}
            />
            <Produtos
              titulo="Com saldo no Omie e sem contagem"
              itens={dados.nao_contados.map((s) => ({ codigo: s.codigo, descricao: s.descricao, nota: 'não está na lista', valor: n(s.saldo) }))}
            />
            <Produtos
              titulo="Contado e sem cadastro no Omie"
              itens={semOmie.map((p) => ({ codigo: p.codigo, descricao: p.descricao, nota: p.locais.join(', '), valor: n(p.contado) }))}
            />
          </>
        ) : (
          <Aviso texto="Carregue o relatório de estoque do Omie na parte Cargas para ver os desvios." />
        ))}
      {parte === 'contagens' && <Contagens dados={dados} aoMudar={recarregar} />}
      {parte === 'cargas' && <Cargas dados={dados} aoMudar={recarregar} />}
    </main>
  )
}

function Diferencas({ titulo, itens }: { titulo: string; itens: Resultado['itens'] }) {
  if (!itens.length) return null
  return (
    <section>
      <Secao>
        {titulo} ({itens.length})
      </Secao>
      <div className="b-tabela-rolagem">
        <table className="b-tabela b-inv-tabela">
          <thead>
            <tr>
              <th>Item</th>
              <th>1ª</th>
              <th>2ª</th>
              <th>Conf.</th>
            </tr>
          </thead>
          <tbody>
            {itens.slice(0, LIMITE).map((i) => (
              <tr key={i.id}>
                <td>
                  <strong>{i.codigo || i.descricao}</strong>
                  <small>
                    {i.local}
                    {i.fora_da_lista && ' · fora da lista'}
                  </small>
                </td>
                {i.contagens.map((q, r) => (
                  <td key={r}>{n(q)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Resto total={itens.length} />
    </section>
  )
}

const Resto = ({ total }: { total: number }) =>
  total > LIMITE ? <p className="v-nota">Mostrando {LIMITE} de {n(total)}. A lista inteira está na planilha.</p> : null

function Produtos({ titulo, itens }: { titulo: string; itens: { codigo: string; descricao: string; nota: string; valor: string }[] }) {
  return (
    <section>
      <Secao>
        {titulo} ({itens.length})
      </Secao>
      {itens.length ? (
        <ul className="b-chegadas">
          {itens.slice(0, LIMITE).map((p) => (
            <li key={p.codigo + p.descricao} className="b-base">
              <span className="b-chegada-txt">
                <code>{p.codigo || 'sem código'}</code>
                <small>{p.descricao}</small>
                <small>{p.nota}</small>
              </span>
              <span className="b-chegada-qtd">{p.valor}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="v-nota">Nenhum por enquanto.</p>
      )}
      <Resto total={itens.length} />
    </section>
  )
}

function Contagens({ dados, aoMudar }: { dados: Resultado; aoMudar: () => void }) {
  const [aberta, abrir] = useState<Resultado['contagens'][number] | null>(null)
  const [erro, definirErro] = useState('')
  const [apagar, definirApagar] = useState(false)
  const fechar = useCallback(() => {
    abrir(null)
    definirErro('')
    definirApagar(false)
  }, [])
  const fazer = (acao: 'reabrir' | 'apagar') =>
    pedir(`contagens/${aberta!.id}/${acao}/`, 'POST')
      .then(() => {
        fechar()
        aoMudar()
      })
      .catch((e: Error) => definirErro(e.message))
  if (!dados.contagens.length) return <p className="v-nota">Ninguém começou a contar.</p>
  return (
    <>
      <ul className="b-chegadas">
        {dados.contagens.map((c) => (
          <li key={c.id}>
            <button className="b-chegada" onClick={() => abrir(c)}>
              <span className="b-chegada-txt">
                <strong>{c.local}</strong>
                <small>
                  {NOME_DA_RODADA[c.rodada]} · {c.pessoa}
                </small>
              </span>
              <span className={`b-pill ${c.concluida ? 'livre' : 'alerta'}`}>{c.concluida ? 'Concluída' : 'Em andamento'}</span>
            </button>
          </li>
        ))}
      </ul>
      {aberta && (
        <Folha titulo={`${aberta.local} · ${NOME_DA_RODADA[aberta.rodada]}`} aoFechar={fechar}>
          <p className="b-fraco">Contado por {aberta.pessoa}</p>
          {erro && <p className="b-recado ruim">{erro}</p>}
          {aberta.concluida && (
            <button className="v-botao secundario" onClick={() => fazer('reabrir')}>
              Reabrir para a mesma pessoa corrigir
            </button>
          )}
          {apagar ? (
            <>
              <p className="b-recado ruim">As quantidades desta contagem serão apagadas de vez, e outra pessoa poderá contar.</p>
              <button className="v-botao" onClick={() => fazer('apagar')}>
                Apagar esta contagem
              </button>
            </>
          ) : (
            <button className="v-botao secundario" onClick={() => definirApagar(true)}>
              Apagar e liberar para outra pessoa…
            </button>
          )}
        </Folha>
      )}
    </>
  )
}

function Cargas({ dados, aoMudar }: { dados?: Resultado; aoMudar: () => void }) {
  const [recado, definirRecado] = useState<{ texto: string; ruim?: boolean } | null>(null)
  const [enviando, definirEnviando] = useState(false)
  const enviar = async (caminho: string, arquivo: File) => {
    const corpo = new FormData()
    corpo.append('arquivo', arquivo)
    definirEnviando(true)
    definirRecado({ texto: 'Enviando e lendo a planilha…' })
    try {
      const r = await pedir<{ itens?: number; locais?: number; juntados?: string[]; produtos?: number; com_saldo?: number; periodo?: string }>(caminho, 'POST', corpo)
      definirRecado({
        texto: r.itens
          ? `${n(r.itens)} itens em ${r.locais} locais.${r.juntados?.length ? ` Nomes juntados: ${r.juntados.join('; ')}.` : ''}`
          : `Saldo de ${n(r.produtos ?? 0)} produtos (${n(r.com_saldo ?? 0)} com saldo), período ${r.periodo || 'não informado'}.`,
      })
      aoMudar()
    } catch (e) {
      definirRecado({ texto: (e as Error).message, ruim: true })
    } finally {
      definirEnviando(false)
    }
  }
  const comecou = !!dados?.contagens.length && dados.inventario.aberto
  return (
    <>
      {recado && (
        <p className={`b-recado${recado.ruim ? ' ruim' : ''}`} role="status">
          {recado.texto}
        </p>
      )}
      <Secao>Lista de itens</Secao>
      <p className="v-nota">
        {comecou
          ? 'A contagem já começou: para trocar a lista, encerre este inventário.'
          : 'A planilha com a aba INVENTÁRIO. O app lê só código, descritivo, fornecedor e localização; quantidades e saldos são ignorados.'}
      </p>
      {!comecou && <Arquivo rotulo={dados?.inventario.aberto ? 'Trocar a lista' : 'Carregar a lista'} desligado={enviando} aoEscolher={(a) => enviar('lista/', a)} />}
      {dados && (
        <>
          <Secao>Saldo do Omie (Autho VP)</Secao>
          <p className="v-nota">
            Relatório de posição de estoque da Autho VP, exportado no fim da contagem.{' '}
            {dados.inventario.saldo_em && `Carregado em ${new Date(dados.inventario.saldo_em).toLocaleString('pt-BR')}, período ${dados.inventario.saldo_periodo}.`}
          </p>
          <Arquivo rotulo={dados.inventario.saldo_em ? 'Trocar o saldo' : 'Carregar o saldo'} desligado={enviando} aoEscolher={(a) => enviar('saldo/', a)} />
        </>
      )}
      <Pessoas />
      {dados && (
        <>
          <Secao>Encerrar</Secao>
          <p className="v-nota">Encerrado, ninguém mais conta. O resultado continua aqui, e dá para reabrir.</p>
          <button
            className="v-botao secundario"
            onClick={() =>
              pedir('encerrar/', 'POST', { encerrar: dados.inventario.aberto })
                .then(aoMudar)
                .catch((e: Error) => definirRecado({ texto: e.message, ruim: true }))
            }
          >
            {dados.inventario.aberto ? 'Encerrar o inventário' : 'Reabrir o inventário'}
          </button>
        </>
      )}
    </>
  )
}

function Arquivo({ rotulo, desligado, aoEscolher }: { rotulo: string; desligado: boolean; aoEscolher: (a: File) => void }) {
  const campo = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={campo}
        type="file"
        accept=".xlsx"
        hidden
        aria-label={rotulo}
        onChange={(e) => {
          const arquivo = e.target.files?.[0]
          e.target.value = ''
          if (arquivo) aoEscolher(arquivo)
        }}
      />
      <button className="v-botao secundario" disabled={desligado} onClick={() => campo.current?.click()}>
        {rotulo}
      </button>
    </>
  )
}

function Pessoas() {
  const { dados, erro, definir } = useInventario<PessoaLiberada[]>('pessoas/')
  const [email, definirEmail] = useState('')
  const [falha, definirFalha] = useState('')
  const mudar = (corpo: { email: string; ativo: boolean }) =>
    pedir<PessoaLiberada[]>('pessoas/', 'POST', corpo)
      .then((lista) => {
        definir({ dados: lista })
        definirFalha('')
        return true
      })
      .catch((e: Error) => {
        definirFalha(e.message)
        return false
      })
  const liberar = async (e: FormEvent) => {
    e.preventDefault()
    if (await mudar({ email, ativo: true })) definirEmail('')
  }
  return (
    <>
      <Secao>Quem pode contar</Secao>
      <form className="b-pilha" onSubmit={liberar}>
        <label className="b-busca">
          <span className="b-rotulo">E-mail da conta Microsoft</span>
          <input type="email" value={email} onChange={(e) => definirEmail(e.target.value)} autoComplete="off" />
        </label>
        <button className="v-botao secundario" disabled={!email.includes('@')}>
          Liberar
        </button>
      </form>
      {(falha || erro) && <p className="b-recado ruim">{falha || erro}</p>}
      <ul className="b-chegadas">
        {dados?.map((p) => (
          <li key={p.email} className="b-base">
            <span className="b-chegada-txt">
              <strong className="b-inv-desc">{p.nome || p.email}</strong>
              <small>{p.responsavel ? 'Responsável' : p.ativo ? 'Liberado' : 'Bloqueado'}</small>
            </span>
            {!p.responsavel && (
              <button className="b-limpar" onClick={() => mudar({ email: p.email, ativo: !p.ativo })}>
                {p.ativo ? 'Bloquear' : 'Liberar'}
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}
