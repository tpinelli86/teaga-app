import { memo, useCallback, useMemo, useState, type FormEvent } from 'react'
import { Aviso, Carregando, Folha, Secao } from './Comum'
import {
  NOME_DA_RODADA,
  pedir,
  useGravacao,
  useInventario,
  type Contagem,
  type EstadoRodada,
  type ItemContado,
  type Local,
  type Rodada,
} from './inventarioApi'
import { TelaResultado } from './InventarioResultado'
import { useSessao } from './sessao'

// Inventário de estoque (temporário). Quem conta escolhe o local, faz a 1ª ou a 2ª contagem (nunca as duas) e só vê o
// que ela mesma digitou: o servidor não manda saldo do Omie nem a outra contagem.

export function TelaInventario({ caminho }: { caminho?: string }) {
  const sessao = useSessao()
  const [parte, id] = (caminho ?? '').split('/')
  const responsavel = sessao.estado === 'dentro' && !!sessao.perfil.inventario?.responsavel
  if (parte === 'contar' && Number(id)) return <TelaContagem key={id} id={Number(id)} />
  if (parte === 'resultado' && responsavel) return <TelaResultado />
  return <TelaLocais responsavel={responsavel} />
}

const TEXTO: Record<EstadoRodada, string> = {
  livre: 'Começar',
  minha: 'Continuar',
  minha_concluida: 'Concluída por você',
  ocupada: 'Outra pessoa está contando',
  concluida: 'Concluída',
  bloqueada: 'Precisa ser outra pessoa',
}
const RODADAS: Rodada[] = [1, 2, 3]
const plural = (n: number, um: string, varios: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`
const sem = (t: string) => t.normalize('NFD').replace(/[^\w]/g, '').toUpperCase()

// ---------- Escolher o local ----------

function Marcas({ local }: { local: Local }) {
  return (
    <span className="b-inv-marcas">
      {RODADAS.filter((r) => local.rodadas[r]).map((r) => (
        <i key={r} className={local.rodadas[r]} title={`${NOME_DA_RODADA[r]}: ${TEXTO[local.rodadas[r]!]}`}>
          {r === 3 ? 'C' : r}
        </i>
      ))}
    </span>
  )
}

function TelaLocais({ responsavel }: { responsavel: boolean }) {
  const { dados, erro, recarregar } = useInventario<{ nome: string | null; aberto: boolean; locais: Local[] }>('locais/')
  const [area, definirArea] = useState<string | null>(null)
  const [busca, definirBusca] = useState('')
  const [aberto, abrir] = useState<Local | null>(null)
  const fechar = useCallback(() => abrir(null), [])

  const areas = useMemo(() => {
    const grupos = new Map<string, Local[]>()
    for (const l of dados?.locais ?? []) grupos.set(l.area, [...(grupos.get(l.area) ?? []), l])
    return [...grupos].sort(([a], [b]) => Number(a.startsWith('Outros')) - Number(b.startsWith('Outros')) || a.localeCompare(b))
  }, [dados])

  if (!dados) return <main className="v-pagina b-tela b-inv">{erro ? <Aviso texto={erro} tentar={recarregar} /> : <Carregando />}</main>

  const minhas = dados.locais.filter((l) => Object.values(l.rodadas).includes('minha'))
  const conferir = dados.locais.filter((l) => l.rodadas[3] === 'livre')
  const procurado = sem(busca)
  const achados = procurado ? dados.locais.filter((l) => sem(l.nome).includes(procurado)) : []
  const daArea = areas.find(([nome]) => nome === area)?.[1] ?? []
  // por letra (A, B, C…) dentro da área: "B-05-CAIXA 1" fica no grupo B
  const letras = new Map<string, Local[]>()
  for (const l of daArea) {
    const letra = /^([A-Z])(-|$)/.exec(l.posicao)?.[1] ?? ''
    letras.set(letra, [...(letras.get(letra) ?? []), l])
  }
  const grade = (locais: Local[], nome: (l: Local) => string) => (
    <div className="b-inv-grade">
      {locais.map((l) => (
        <button key={l.id} className="b-inv-local" onClick={() => abrir(l)}>
          <strong>{nome(l)}</strong>
          <small>{plural(l.itens, 'item', 'itens')}</small>
          <Marcas local={l} />
        </button>
      ))}
    </div>
  )

  return (
    <main className="v-pagina b-tela b-inv">
      <h1 className="b-titulo">{dados.nome ?? 'Inventário'}</h1>
      {responsavel && (
        <a className="v-botao secundario" href="#/inventario/resultado">
          Resultado e cargas (só o responsável)
        </a>
      )}
      {!dados.nome && <Aviso texto="A lista de itens ainda não foi carregada." />}
      {dados.nome && !dados.aberto && <p className="b-recado">Este inventário foi encerrado.</p>}
      {erro && <p className="b-recado ruim">{erro}</p>}

      {dados.locais.length > 0 && (
        <>
          <label className="b-busca">
            <span className="b-rotulo">Buscar localização</span>
            <input type="search" value={busca} onChange={(e) => definirBusca(e.target.value)} placeholder="Ex.: FESTO B 05" autoCapitalize="characters" />
          </label>
          {procurado ? (
            achados.length ? grade(achados, (l) => l.nome) : <p className="v-nota">Nenhuma localização com esse nome.</p>
          ) : area ? (
            <>
              <button className="v-botao secundario" onClick={() => definirArea(null)}>
                ‹ Todas as áreas
              </button>
              <h2 className="b-titulo">{area}</h2>
              {[...letras].map(([letra, locais]) => (
                <section key={letra} className="b-grupo">
                  {letra && <Secao>{letra}</Secao>}
                  {grade(locais, (l) => l.posicao)}
                </section>
              ))}
              <p className="v-nota">1 e 2 são as contagens. Verde: concluída. Azul: sua, em andamento. Amarelo: outra pessoa está contando.</p>
            </>
          ) : (
            <>
              {minhas.length > 0 && (
                <section className="b-grupo">
                  <Secao>Continuar</Secao>
                  {grade(minhas, (l) => l.nome)}
                </section>
              )}
              {conferir.length > 0 && (
                <section className="b-grupo">
                  <Secao>Para conferir</Secao>
                  {grade(conferir, (l) => l.nome)}
                </section>
              )}
              <section className="b-grupo">
                <Secao>Onde você vai contar?</Secao>
                <div className="b-inv-areas">
                  {areas.map(([nome, locais]) => {
                    const feitas = locais.reduce(
                      (s, l) => s + ([1, 2] as Rodada[]).filter((r) => l.rodadas[r]?.endsWith('concluida')).length,
                      0,
                    )
                    return (
                      <button key={nome} className="b-inv-local" onClick={() => definirArea(nome)}>
                        <strong>{nome}</strong>
                        <small>{plural(locais.length, 'local', 'locais')}</small>
                        <small>
                          {feitas} de {locais.length * 2} contagens
                        </small>
                      </button>
                    )
                  })}
                </div>
              </section>
            </>
          )}
        </>
      )}
      {aberto && <EscolherRodada local={aberto} aoFechar={fechar} aoMudar={recarregar} />}
    </main>
  )
}

function EscolherRodada({ local, aoFechar, aoMudar }: { local: Local; aoFechar: () => void; aoMudar: () => void }) {
  const [erro, definirErro] = useState('')
  const [indo, definirIndo] = useState(false)
  const ir = async (rodada: Rodada) => {
    const minha = local.minhas[rodada]
    if (minha) return void (window.location.hash = `#/inventario/contar/${minha}`)
    definirIndo(true)
    try {
      const { id } = await pedir<{ id: number }>(`locais/${local.id}/iniciar/`, 'POST', { rodada })
      window.location.hash = `#/inventario/contar/${id}`
    } catch (e) {
      definirErro((e as Error).message)
      definirIndo(false)
      aoMudar()
    }
  }
  return (
    <Folha titulo={local.nome} aoFechar={aoFechar}>
      <p className="v-nota">{plural(local.itens, 'item', 'itens')}. Você faz só uma das duas contagens deste local.</p>
      {erro && <p className="b-recado ruim">{erro}</p>}
      {RODADAS.filter((r) => local.rodadas[r]).map((r) => {
        const estado = local.rodadas[r]!
        return (
          <button
            key={r}
            className={`v-botao b-inv-rodada${estado === 'livre' || estado === 'minha' ? '' : ' secundario'}`}
            disabled={indo || !['livre', 'minha', 'minha_concluida'].includes(estado)}
            onClick={() => ir(r)}
          >
            <strong>{NOME_DA_RODADA[r]}</strong>
            <span>{TEXTO[estado]}</span>
          </button>
        )
      })}
    </Folha>
  )
}

// ---------- Contar ----------

const VALIDA = /^\d{1,9}([.,]\d{1,3})?$/

const Linha = memo(function Linha({
  item,
  valor,
  travada,
  aoMudar,
  aoTirar,
}: {
  item: ItemContado
  valor: string
  travada: boolean
  aoMudar: (item: ItemContado, valor: string) => void
  aoTirar: (item: ItemContado) => void
}) {
  const ruim = valor !== '' && !VALIDA.test(valor)
  return (
    <li className={valor !== '' && !ruim ? 'feito' : ''}>
      <label>
        <span className="b-chegada-txt">
          {item.codigo && <code>{item.codigo}</code>}
          <span className="b-inv-desc">{item.descricao}</span>
          <small>
            {item.fornecedor}
            {item.fora_da_lista && <em className="b-selo alerta">fora da lista</em>}
          </small>
          {ruim && <small className="ruim">Digite só o número, ex.: 12 ou 2,5</small>}
        </span>
        <input
          inputMode="decimal"
          enterKeyHint="next"
          autoComplete="off"
          aria-label={`Quantidade de ${item.codigo || item.descricao}`}
          aria-invalid={ruim}
          placeholder="–"
          value={valor}
          disabled={travada}
          onFocus={(e) => e.target.select()}
          onChange={(e) => aoMudar(item, e.target.value.trim())}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            const campos = [...document.querySelectorAll<HTMLInputElement>('.b-inv-itens input')]
            campos[campos.indexOf(e.currentTarget) + 1]?.focus()
          }}
        />
      </label>
      {item.fora_da_lista && !travada && (
        <button className="b-limpar b-inv-tirar" onClick={() => aoTirar(item)}>
          Tirar este produto
        </button>
      )}
    </li>
  )
})

function TelaContagem({ id }: { id: number }) {
  const { dados, erro, recarregar, definir } = useInventario<Contagem>(`contagens/${id}/`)
  const { quantos, erro: erroAoSalvar, mudar, enviar, iniciais } = useGravacao(id)
  const [digitados, definirDigitados] = useState<Record<string, string>>(() => ({ ...iniciais.current }))
  const [busca, definirBusca] = useState('')
  const [soFaltam, definirSoFaltam] = useState(false)
  const [folha, definirFolha] = useState<'incluir' | 'zerar' | 'concluir' | null>(null)
  const [recado, definirRecado] = useState('')
  const [ocupado, definirOcupado] = useState(false)
  const fechar = useCallback(() => definirFolha(null), [])

  const aoMudar = useCallback(
    (item: ItemContado, valor: string) => {
      definirDigitados((d) => ({ ...d, [item.id]: valor }))
      // apagar a quantidade de um incluído tira o produto no servidor: isso só no botão "Tirar", não ao corrigir o número
      if (VALIDA.test(valor) || (valor === '' && !item.fora_da_lista)) mudar({ [item.id]: valor })
    },
    [mudar],
  )
  const aoTirar = useCallback(
    async (item: ItemContado) => {
      try {
        await enviar()
        await pedir(`contagens/${id}/quantidades/`, 'PUT', { quantidades: { [item.id]: null } })
        definirRecado('')
        definirDigitados((d) => Object.fromEntries(Object.entries(d).filter(([chave]) => chave !== String(item.id))))
        await recarregar()
      } catch (e) {
        definirRecado((e as Error).message)
      }
    },
    [enviar, id, recarregar],
  )

  if (!dados) return <main className="v-pagina b-tela b-inv">{erro ? <Aviso texto={erro} tentar={recarregar} /> : <Carregando />}</main>

  const valorDe = (i: ItemContado) => digitados[i.id] ?? (i.quantidade === null ? '' : String(i.quantidade).replace('.', ','))
  const faltam = dados.itens.filter((i) => !VALIDA.test(valorDe(i)))
  const vazios = dados.itens.filter((i) => valorDe(i) === '')
  const procurado = sem(busca)
  const visiveis = dados.itens.filter(
    (i) => (!procurado || sem(i.codigo + i.descricao).includes(procurado)) && (!soFaltam || !VALIDA.test(valorDe(i))),
  )

  const concluir = async () => {
    definirOcupado(true)
    definirRecado('')
    try {
      await enviar()
      await pedir(`contagens/${id}/concluir/`, 'POST')
      window.location.hash = '#/inventario'
    } catch (e) {
      definirRecado((e as Error).message)
      definirOcupado(false)
      definirFolha(null)
    }
  }

  return (
    <main className="v-pagina b-tela b-inv">
      <div className="b-inv-topo">
        <div>
          <h1 className="b-titulo">{dados.local}</h1>
          <span className="b-fraco">
            {NOME_DA_RODADA[dados.rodada]} · {dados.itens.length - faltam.length} de {dados.itens.length}
          </span>
        </div>
        <span className={`b-pill ${quantos ? 'alerta' : 'livre'}`} role="status">
          {dados.concluida ? 'Concluída' : quantos ? `${quantos} no aparelho` : 'Salvo'}
        </span>
      </div>
      {dados.rodada === 3 && <p className="b-recado">Conte de novo só estes itens: as duas contagens não bateram.</p>}
      {dados.concluida && <p className="b-recado bom">Contagem concluída. Para corrigir, peça ao responsável para reabrir.</p>}
      {(recado || (quantos > 0 && erroAoSalvar)) && (
        <p className="b-recado alerta" role="alert">
          {recado || `${erroAoSalvar} O que você digitou está guardado no aparelho.`}
        </p>
      )}
      <label className="b-busca">
        <input type="search" value={busca} onChange={(e) => definirBusca(e.target.value)} placeholder="Buscar código ou descrição" aria-label="Buscar na lista" />
      </label>
      {!dados.concluida && (
        <label className="b-inv-filtro">
          <input type="checkbox" checked={soFaltam} onChange={(e) => definirSoFaltam(e.target.checked)} />
          Mostrar só os que faltam ({faltam.length})
        </label>
      )}
      <ul className="b-inv-itens">
        {visiveis.map((i) => (
          <Linha key={i.id} item={i} valor={valorDe(i)} travada={dados.concluida} aoMudar={aoMudar} aoTirar={aoTirar} />
        ))}
      </ul>
      {!visiveis.length && <p className="v-nota">{soFaltam && !procurado ? 'Tudo preenchido.' : 'Nenhum item na lista com esse texto.'}</p>}

      {!dados.concluida && (
        <div className="b-folha-acoes">
          {dados.rodada !== 3 && (
            <button className="v-botao secundario" onClick={() => definirFolha('incluir')}>
              + Produto que não está na lista
            </button>
          )}
          {vazios.length > 0 && (
            <button className="v-botao secundario" onClick={() => definirFolha('zerar')}>
              Não achei os {vazios.length} que faltam
            </button>
          )}
          <button className="v-botao destaque" disabled={faltam.length > 0 || ocupado} onClick={() => definirFolha('concluir')}>
            {faltam.length ? `Faltam ${faltam.length} para concluir` : 'Concluir contagem'}
          </button>
        </div>
      )}

      {folha === 'incluir' && (
        <Incluir
          id={id}
          local={dados.local}
          aoFechar={fechar}
          antes={enviar}
          aoIncluir={(nova) => {
            definir({ dados: nova })
            fechar()
          }}
        />
      )}
      {folha === 'zerar' && (
        <Folha titulo={`Marcar ${plural(vazios.length, 'item', 'itens')} com zero?`} aoFechar={fechar}>
          <p>Só confirme se você procurou e não achou estes produtos em {dados.local}. O que já foi digitado não muda.</p>
          <button
            className="v-botao"
            onClick={() => {
              const zeros = Object.fromEntries(vazios.map((i) => [i.id, '0']))
              definirDigitados((d) => ({ ...d, ...zeros }))
              mudar(zeros)
              fechar()
            }}
          >
            Procurei e não achei: marcar zero
          </button>
        </Folha>
      )}
      {folha === 'concluir' && (
        <Folha titulo="Concluir contagem?" aoFechar={fechar}>
          <p>Depois de concluir, as quantidades de {dados.local} ficam travadas.</p>
          <button className="v-botao destaque" disabled={ocupado} onClick={concluir}>
            {ocupado ? 'Enviando…' : 'Concluir'}
          </button>
        </Folha>
      )}
    </main>
  )
}

function Incluir({
  id,
  local,
  aoFechar,
  antes,
  aoIncluir,
}: {
  id: number
  local: string
  aoFechar: () => void
  antes: () => Promise<void>
  aoIncluir: (c: Contagem) => void
}) {
  const [campos, definir] = useState({ codigo: '', descricao: '', quantidade: '' })
  const [erro, definirErro] = useState('')
  const [indo, definirIndo] = useState(false)
  const pronto = (campos.codigo.trim() || campos.descricao.trim()) && VALIDA.test(campos.quantidade.trim())
  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    definirIndo(true)
    try {
      await antes()
      aoIncluir(await pedir<Contagem>(`contagens/${id}/incluir/`, 'POST', campos))
    } catch (falha) {
      definirErro((falha as Error).message)
      definirIndo(false)
    }
  }
  const campo = (nome: keyof typeof campos, rotulo: string, extra = {}) => (
    <label className="b-busca">
      <span className="b-rotulo">{rotulo}</span>
      <input value={campos[nome]} onChange={(e) => definir({ ...campos, [nome]: e.target.value })} autoComplete="off" {...extra} />
    </label>
  )
  return (
    <Folha titulo="Produto fora da lista" aoFechar={aoFechar}>
      <form className="b-pilha" onSubmit={enviar}>
        <p className="v-nota">Encontrado em {local}. Informe o código ou, se não houver, a descrição.</p>
        {campo('codigo', 'Código', { autoCapitalize: 'characters' })}
        {campo('descricao', 'Descrição')}
        {campo('quantidade', 'Quantidade', { inputMode: 'decimal' })}
        {erro && <p className="b-recado ruim">{erro}</p>}
        <button className="v-botao" disabled={!pronto || indo}>
          Incluir
        </button>
      </form>
    </Folha>
  )
}
