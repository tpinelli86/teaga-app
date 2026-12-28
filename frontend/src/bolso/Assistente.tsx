import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Aviso, Carregando, RASCUNHO_DO_ASSISTENTE as RASCUNHO } from './Comum'
import { CorrigirResposta, EnviarAoCliente, type Envio } from './AssistenteExtras'
import { tokenAtual, useSessao } from './sessao'
import './assistente.css'

// Aba Assistente (decisão de 18/12/2026): uma porta para o assistente do Vendas, o único. Ele responde preço,
// cotação, estoque, prazo e, pela consulta técnica, os documentos da Lenze e da Omron; guarda a conversa e, quando
// grava no Omie, pede a confirmação em dois passos. Este app só repassa (servidor do app → Vendas, com o token da
// pessoa e X-Canal: app) e não guarda nada.

type Acao = { tipo: 'abrir_cotacao' | 'pdf_pedido' | string; id: number | string; rotulo: string } & Partial<Envio>
type Resposta = {
  conversa: number
  mensagem?: number
  texto: string
  acoes?: Acao[]
  interrompida?: boolean
  documento?: { tipo: string; achados: number; total: number } | null
  teto_atingido?: boolean
}
type Estado = { ligado: boolean; so_tecnico?: boolean }
type ConversaAnterior = { id: number; criada_em: string; canal?: string; primeira: string }
type Linha = { id?: number; papel: 'usuario' | 'agente'; texto: string; arquivo?: string; acoes?: Acao[]; erro?: boolean; canal?: string }

const CANAL: Record<string, string> = { app: 'app', whatsapp: 'WhatsApp', tela: 'Vendas' }

const EXEMPLOS = [
  'Qual o preço e o mínimo do DSBC-32-100-PPVA-N3 para um cliente de SP?',
  'O cliente usa o SMC CP96SDB32-100. Qual o equivalente Festo e tem em estoque?',
  'Monte a cotação deste pedido do cliente (anexe o PDF ou a foto) e prepare o envio.',
]
const EXEMPLOS_TECNICO = [
  'Qual o substituto do Lenze 8200 vector de 2,2 kW?',
  'Como parametrizar a rampa de aceleração no i550?',
  'Tem em estoque o R88D-1SN02H e quando chega mais?',
]

const TIPOS = ['Preço e mínimo', 'Equivalente e estoque', 'Cotação do pedido']
const TIPOS_TECNICO = ['Substituto', 'Parametrização', 'Estoque e prazo']

class ErroDoAssistente extends Error {}

async function chamar<T>(caminho: string, corpo?: FormData): Promise<T> {
  let r: Response
  try {
    r = await fetch(`/api/vendas/${caminho}`, {
      method: corpo ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${tokenAtual()}` },
      body: corpo,
      cache: 'no-store',
    })
  } catch {
    throw new ErroDoAssistente('Sem conexão. Confira o sinal e tente de novo.')
  }
  const dados = await r.json().catch(() => ({}))
  if (!r.ok) throw new ErroDoAssistente(dados.detail || 'O assistente não respondeu. Tente de novo em instantes.')
  return dados as T
}

// conversas anteriores em grupos: Hoje, Ontem, Últimos 7 dias, Mais antigas (a ordem que veio do Vendas é mantida)
function agruparPorDia(lista: ConversaAnterior[]): [string, ConversaAnterior[]][] {
  const hoje = new Date()
  hoje.setHours(0, 0, 0, 0)
  const dia = 86400000
  const grupos: Record<string, ConversaAnterior[]> = {}
  for (const c of lista) {
    const d = new Date(c.criada_em)
    const t = hoje.getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
    const g = !(t > 0) ? 'Hoje' : t <= dia ? 'Ontem' : t <= 7 * dia ? 'Últimos 7 dias' : 'Mais antigas'
    ;(grupos[g] ??= []).push(c)
  }
  return ['Hoje', 'Ontem', 'Últimos 7 dias', 'Mais antigas'].filter((g) => grupos[g]).map((g) => [g, grupos[g]])
}

// hora para hoje e ontem; dia e mês para o resto
function quando(iso: string, grupo: string) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return grupo === 'Hoje' || grupo === 'Ontem'
    ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
}

const ESTRELA = 'M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15.5l-1.9-4.6L5.5 9l4.6-1.4z'
const CLIPE = 'M8 12.5l6.4-6.4a3 3 0 114.2 4.2l-8 8a5 5 0 01-7-7l7.5-7.5'
const MAIS = 'M12 5v14M5 12h14'

function Icone({ d }: { d: string }) {
  return (
    <svg className="as-icone" viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

function Avatar({ grande }: { grande?: boolean }) {
  return (
    <span className={`as-avatar${grande ? ' grande' : ''}`} aria-hidden="true">
      <Icone d={ESTRELA} />
    </span>
  )
}

export function TelaAssistente() {
  const sessao = useSessao()
  const [estado, definirEstado] = useState<Estado | null>(null)
  const [erroInicial, definirErroInicial] = useState<string | null>(null)
  const [conversa, definirConversa] = useState<number | null>(null)
  const [linhas, definirLinhas] = useState<Linha[]>([])
  const [texto, definirTexto] = useState(() => {
    try {
      const r = sessionStorage.getItem(RASCUNHO) ?? ''
      sessionStorage.removeItem(RASCUNHO)
      return r
    } catch {
      return ''
    }
  })
  const [arquivo, definirArquivo] = useState<File | null>(null)
  const [ocupado, definirOcupado] = useState(false)
  const [anteriores, definirAnteriores] = useState<ConversaAnterior[] | null>(null)
  const [listaAberta, definirListaAberta] = useState(false)
  const [envio, definirEnvio] = useState<Acao | null>(null)
  const [aviso, definirAviso] = useState<string | null>(null)
  const fim = useRef<HTMLDivElement>(null)
  const campoArquivo = useRef<HTMLInputElement>(null)
  const entrada = useRef<HTMLTextAreaElement>(null)
  const raiz = useRef<HTMLElement>(null)

  useEffect(() => {
    chamar<Estado>('assistente/estado/').then(definirEstado, (e: Error) => definirErroInicial(e.message))
  }, [])
  useEffect(() => {
    if (linhas.length > 0 || ocupado) fim.current?.scrollIntoView({ block: 'end' })
  }, [linhas, ocupado])

  // a lista de conversas fica sempre à vista no computador: é lida assim que o assistente responde que está ligado
  const ligado = !!estado?.ligado
  useEffect(() => {
    if (ligado) chamar<ConversaAnterior[]>('assistente/conversas/').then(definirAnteriores, () => definirAnteriores([]))
  }, [ligado])

  // a tela ocupa do fim do topo até a barra de abas (celular) ou o fim da janela (computador): mede onde começa
  useLayoutEffect(() => {
    const el = raiz.current
    if (!el) return
    const medir = () => el.style.setProperty('--as-cima', `${Math.round(el.getBoundingClientRect().top + window.scrollY)}px`)
    medir()
    window.addEventListener('resize', medir)
    // o topo muda de altura quando a letra carrega ou a janela estreita
    const topo = document.querySelector('.v-topo')
    const olho = topo && 'ResizeObserver' in window ? new ResizeObserver(medir) : null
    if (topo) olho?.observe(topo)
    return () => {
      window.removeEventListener('resize', medir)
      olho?.disconnect()
    }
  }, [ligado])

  const soTecnico =
    !!estado?.so_tecnico || (sessao.estado === 'dentro' && !!sessao.perfil.assistente?.so_tecnico)

  const carregarAnteriores = () => chamar<ConversaAnterior[]>('assistente/conversas/').then(definirAnteriores, () => definirAnteriores([]))

  const enviar = async () => {
    if (ocupado || (!texto.trim() && !arquivo)) return
    const minha: Linha = { papel: 'usuario', texto: texto.trim(), arquivo: arquivo?.name }
    const corpo = new FormData()
    corpo.append('texto', minha.texto)
    if (conversa) corpo.append('conversa_id', String(conversa))
    if (arquivo) corpo.append('arquivo', arquivo)
    definirLinhas((l) => [...l, minha])
    definirTexto('')
    definirArquivo(null)
    if (campoArquivo.current) campoArquivo.current.value = ''
    if (entrada.current) entrada.current.style.height = ''
    definirOcupado(true)
    definirAviso(null)
    try {
      const r = await chamar<Resposta>('assistente/mensagens/', corpo)
      definirConversa(r.conversa)
      const doc = r.documento ? `Li o arquivo: ${r.documento.achados} de ${r.documento.total} itens com produto achado.\n\n` : ''
      definirLinhas((l) => [...l, { id: r.mensagem, papel: 'agente', texto: doc + r.texto, acoes: r.acoes, erro: !!r.interrompida }])
      if (r.teto_atingido) definirAviso('O assistente chegou ao limite de gasto do mês. Avise a Direção.')
      if (anteriores) carregarAnteriores()
    } catch (e) {
      definirLinhas((l) => [...l, { papel: 'agente', texto: (e as Error).message, erro: true }])
    } finally {
      definirOcupado(false)
    }
  }

  const abrirAnterior = async (id: number) => {
    definirListaAberta(false)
    try {
      const c = await chamar<{ id: number; mensagens: { id?: number; papel: string; texto: string; canal?: string }[] }>(
        `assistente/conversas/${id}/`,
      )
      definirConversa(c.id)
      definirLinhas(
        c.mensagens.map((m) => ({ id: m.id, papel: m.papel === 'usuario' ? 'usuario' : 'agente', texto: m.texto, canal: m.canal })),
      )
    } catch (e) {
      definirAviso((e as Error).message)
    }
  }

  const nova = () => {
    definirConversa(null)
    definirLinhas([])
    definirEnvio(null)
    definirAviso(null)
    definirListaAberta(false)
    entrada.current?.focus()
  }

  const agir = (a: Acao) => {
    if (a.tipo === 'enviar_pdf') {
      definirEnvio(a)
    } else if (a.tipo === 'pdf_pedido') {
      // a janela abre já no toque (senão o navegador bloqueia) e recebe o link temporário do Omie depois
      const janela = window.open('', '_blank')
      chamar<{ url: string }>(`assistente/pdf-pedido/?id=${encodeURIComponent(String(a.id))}`).then(
        (r) => {
          if (janela) janela.location.href = r.url
          else window.location.href = r.url
        },
        (e: Error) => {
          janela?.close()
          definirAviso(e.message)
        },
      )
    } else if (a.tipo === 'abrir_cotacao') {
      definirAviso('A precificação está no Vendas (tela Cotações). Pelo app, peça ao assistente para ajustar, levar ao Omie ou mandar o PDF.')
    }
  }

  if (erroInicial) return <main className="v-pagina b-tela"><Aviso texto={erroInicial} /></main>
  if (!estado) return <main className="v-pagina b-tela"><Carregando /></main>
  if (!estado.ligado)
    return (
      <main className="v-pagina b-tela">
        <Aviso texto="O assistente ainda não está ligado para você. Durante o teste, a Direção liga por pessoa." />
      </main>
    )

  const exemplos = soTecnico ? EXEMPLOS_TECNICO : EXEMPLOS
  const tipos = soTecnico ? TIPOS_TECNICO : TIPOS
  const grupos = agruparPorDia(anteriores ?? [])
  const emConversa = !!conversa || linhas.length > 0
  const titulo = conversa ? anteriores?.find((c) => c.id === conversa)?.primeira || 'Conversa' : 'Nova conversa'
  const tirarAnexo = () => {
    definirArquivo(null)
    if (campoArquivo.current) campoArquivo.current.value = ''
  }

  return (
    <main ref={raiz} className={`as${listaAberta ? ' lista-aberta' : ''}`}>
      {/* um botão só: no celular abre a lista; no computador é o título da lista e a atualiza */}
      <button
        type="button"
        className="as-conversas"
        title="Ver e atualizar as conversas"
        onClick={() => {
          definirListaAberta(true)
          carregarAnteriores()
        }}
      >
        <Icone d="M4 6h16M4 12h16M4 18h10" />
        <span>Conversas</span>
        <Icone d="M20 11a8 8 0 10-2.3 5.7M20 5v6h-6" />
      </button>

      <aside className="as-lado" aria-label="Conversas">
        <strong className="as-lado-titulo">Conversas</strong>
        <button type="button" className="as-nova" onClick={nova}>
          <Icone d={MAIS} /> Nova conversa
        </button>
        <nav className="as-lista">
          {!anteriores && <p className="as-lista-vazia">Buscando as conversas…</p>}
          {anteriores && anteriores.length === 0 && <p className="as-lista-vazia">Suas conversas aparecem aqui.</p>}
          {grupos.map(([nome, itens]) => (
            <div key={nome} className="as-grupo">
              <span className="as-grupo-nome">{nome}</span>
              {itens.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="b-as-anterior as-item"
                  aria-current={conversa === c.id ? 'true' : undefined}
                  title={c.primeira || `Conversa ${c.id}`}
                  onClick={() => abrirAnterior(c.id)}
                >
                  <span className="as-item-titulo">{c.primeira || `Conversa ${c.id}`}</span>
                  {c.canal && c.canal !== 'app' && CANAL[c.canal] && <span className="as-canal">{CANAL[c.canal]}</span>}
                  <span className="as-item-hora">{quando(c.criada_em, nome)}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
        <p className="as-lado-nota">Guardadas no Vendas, junto das da tela e do WhatsApp.</p>
      </aside>
      <button type="button" className="as-fundo" aria-label="Fechar a lista" onClick={() => definirListaAberta(false)} />

      <section className="as-chat">
        <header className="as-topo">
          <strong className="as-titulo">{titulo}</strong>
          {emConversa && (
            <button type="button" className="as-topo-nova" onClick={nova} aria-label="Nova conversa">
              <Icone d={MAIS} /> <span>Nova</span>
            </button>
          )}
        </header>

        <div className="as-rolagem" aria-live="polite">
          <div className="as-coluna">
            {linhas.length === 0 && (
              <div className="as-boas-vindas">
                <Avatar grande />
                <h2>Como posso ajudar?</h2>
                <p>
                  {soTecnico
                    ? 'Pergunte sobre produtos da Lenze, da Omron e da Festo (dados técnicos, equivalentes, substitutos) ou o estoque e o prazo de um código.'
                    : 'Pergunte um preço, peça uma cotação, mande a foto ou o PDF do pedido do cliente ou faça uma pergunta técnica.'}
                </p>
                <div className="as-sugestoes">
                  {exemplos.map((e, i) => (
                    <button
                      key={e}
                      type="button"
                      onClick={() => {
                        definirTexto(e)
                        entrada.current?.focus()
                      }}
                    >
                      <span className="as-sugestao-tipo">{tipos[i]}</span>
                      <span>{e}</span>
                    </button>
                  ))}
                </div>
                <p className="as-nota">Nada é gravado no Omie sem você confirmar.</p>
              </div>
            )}
            {linhas.map((l, i) => (
              <div key={i} className={`as-msg ${l.papel}${l.erro ? ' erro' : ''}`}>
                {l.papel === 'agente' && <Avatar />}
                <div className="as-conteudo">
                  {l.papel === 'usuario' && l.canal && l.canal !== 'app' && CANAL[l.canal] && (
                    <span className="as-canal">pelo {CANAL[l.canal]}</span>
                  )}
                  {l.arquivo && (
                    <div className="as-anexo">
                      <Icone d={CLIPE} /> {l.arquivo}
                    </div>
                  )}
                  {l.texto && <div className="as-texto">{l.texto}</div>}
                  {l.acoes && l.acoes.length > 0 && (
                    <div className="as-acoes">
                      {l.acoes.map((a) => (
                        <button key={`${a.tipo}${a.id}`} type="button" className="as-acao" onClick={() => agir(a)}>
                          {a.rotulo} <span aria-hidden="true">→</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {envio && l.acoes?.includes(envio) && (
                    <EnviarAoCliente id={String(envio.id)} envio={envio} fechar={() => definirEnvio(null)} />
                  )}
                  {l.papel === 'agente' && !!l.id && !l.erro && <CorrigirResposta key={l.id} mensagem={l.id} />}
                </div>
              </div>
            ))}
            {ocupado && (
              <div className="as-msg agente">
                <Avatar />
                <div className="as-pensando" role="status" aria-label="Pensando">
                  <i />
                  <i />
                  <i />
                </div>
              </div>
            )}
            {aviso && (
              <p className="as-aviso" role="alert">
                {aviso}
              </p>
            )}
            <div ref={fim} />
          </div>
        </div>

        <form
          className="as-compor"
          onSubmit={(e) => {
            e.preventDefault()
            enviar()
          }}
        >
          <div className="as-caixa">
            {arquivo && (
              <div className="as-anexo">
                <Icone d={CLIPE} /> {arquivo.name}
                <button type="button" aria-label="Tirar o anexo" onClick={tirarAnexo}>
                  ×
                </button>
              </div>
            )}
            <textarea
              id="assistente-texto"
              ref={entrada}
              rows={1}
              value={texto}
              placeholder="Escreva sua mensagem…"
              aria-label="Mensagem"
              onChange={(e) => {
                definirTexto(e.target.value)
                e.target.style.height = 'auto'
                e.target.style.height = `${Math.min(e.target.scrollHeight, 180)}px`
              }}
              onKeyDown={(e) => {
                // com teclado de verdade, Enter envia; no celular, Enter quebra a linha e o botão envia
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
                if (window.matchMedia('(pointer: coarse)').matches) return
                e.preventDefault()
                enviar()
              }}
            />
            <div className="as-caixa-rodape">
              {soTecnico ? (
                <span className="as-sem-anexo">Consulta técnica, estoque e prazo</span>
              ) : (
                <label className="as-anexar" title="Anexar o pedido do cliente (PDF, Excel, CSV ou foto)">
                  <input
                    id="assistente-arquivo"
                    ref={campoArquivo}
                    type="file"
                    aria-label="Anexar o pedido do cliente (PDF, Excel, CSV ou foto)"
                    accept=".pdf,.xlsx,.xlsm,.csv,.txt,.jpg,.jpeg,.png,.webp,image/*"
                    onChange={(e) => definirArquivo(e.target.files?.[0] ?? null)}
                  />
                  <Icone d={CLIPE} /> <span>Anexar pedido</span>
                </label>
              )}
              <button type="submit" className="b-as-enviar as-enviar" aria-label="Enviar" disabled={ocupado || (!texto.trim() && !arquivo)}>
                <Icone d="M5 12h14M13 6l6 6-6 6" />
              </button>
            </div>
          </div>
          <p className="as-dica">Enter envia · Shift+Enter quebra a linha</p>
        </form>
      </section>
    </main>
  )
}
