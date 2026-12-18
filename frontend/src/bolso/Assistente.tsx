import { useEffect, useRef, useState } from 'react'
import { Aviso, Carregando, Folha, RASCUNHO_DO_ASSISTENTE as RASCUNHO } from './Comum'
import { tokenAtual, useSessao } from './sessao'

// Aba Assistente (decisão de 18/12/2026): uma porta para o assistente do Vendas, o único. Ele responde preço,
// cotação, estoque, prazo e, pela consulta técnica, os documentos da Lenze e da Omron; guarda a conversa e, quando
// grava no Omie, pede a confirmação em dois passos. Este app só repassa (servidor do app → Vendas, com o token da
// pessoa e X-Canal: app) e não guarda nada.

type Acao = { tipo: 'abrir_cotacao' | 'pdf_pedido' | string; id: number | string; rotulo: string }
type Resposta = {
  conversa: number
  texto: string
  acoes?: Acao[]
  interrompida?: boolean
  documento?: { tipo: string; achados: number; total: number } | null
  teto_atingido?: boolean
}
type Estado = { ligado: boolean; so_tecnico?: boolean }
type ConversaAnterior = { id: number; criada_em: string; canal?: string; primeira: string }
type Linha = { papel: 'usuario' | 'agente'; texto: string; arquivo?: string; acoes?: Acao[]; erro?: boolean; canal?: string }

const CANAL: Record<string, string> = { app: 'app', whatsapp: 'WhatsApp', tela: 'Vendas' }

const EXEMPLOS = [
  'Qual o preço e o mínimo do DSBC-32-100-PPVA-N3 para um cliente de SP?',
  'O cliente usa o SMC CP96SDB32-100. Qual o equivalente Festo e tem em estoque?',
  'Monte a cotação deste pedido do cliente (anexe o PDF ou a foto).',
]
const EXEMPLOS_TECNICO = [
  'Qual o substituto do Lenze 8200 vector de 2,2 kW?',
  'Como parametrizar a rampa de aceleração no i550?',
  'Tem em estoque o R88D-1SN02H e quando chega mais?',
]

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

function quando(iso: string) {
  const d = new Date(iso)
  const hoje = new Date()
  const mesmoDia = d.toDateString() === hoje.toDateString()
  return mesmoDia
    ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
}

function Estrela() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15.5l-1.9-4.6L5.5 9l4.6-1.4z" />
    </svg>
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
  const [aviso, definirAviso] = useState<string | null>(null)
  const fim = useRef<HTMLDivElement>(null)
  const campoArquivo = useRef<HTMLInputElement>(null)
  const entrada = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    chamar<Estado>('assistente/estado/').then(definirEstado, (e: Error) => definirErroInicial(e.message))
  }, [])
  useEffect(() => {
    fim.current?.scrollIntoView({ block: 'end' })
  }, [linhas, ocupado])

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
      definirLinhas((l) => [...l, { papel: 'agente', texto: doc + r.texto, acoes: r.acoes, erro: !!r.interrompida }])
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
      const c = await chamar<{ id: number; mensagens: { papel: string; texto: string; canal?: string }[] }>(
        `assistente/conversas/${id}/`,
      )
      definirConversa(c.id)
      definirLinhas(
        c.mensagens.map((m) => ({ papel: m.papel === 'usuario' ? 'usuario' : 'agente', texto: m.texto, canal: m.canal })),
      )
    } catch (e) {
      definirAviso((e as Error).message)
    }
  }

  const nova = () => {
    definirConversa(null)
    definirLinhas([])
    definirAviso(null)
    entrada.current?.focus()
  }

  const agir = (a: Acao) => {
    if (a.tipo === 'pdf_pedido') {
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
  return (
    <main className="v-pagina b-tela b-as">
      <div className="b-as-topo">
        <button
          type="button"
          className="v-botao secundario"
          onClick={() => {
            definirListaAberta(true)
            if (!anteriores) carregarAnteriores()
          }}
        >
          Conversas
        </button>
        {(conversa || linhas.length > 0) && (
          <button type="button" className="v-botao secundario" onClick={nova}>
            + Nova
          </button>
        )}
      </div>

      <div className="b-as-mensagens" aria-live="polite">
        {linhas.length === 0 && (
          <div className="b-as-boas-vindas">
            <span className="b-as-avatar grande">
              <Estrela />
            </span>
            <h2>Como posso ajudar?</h2>
            <p>
              {soTecnico
                ? 'Pergunte sobre produtos da Lenze, da Omron e da Festo (dados técnicos, equivalentes, substitutos) ou o estoque e o prazo de um código.'
                : 'Pergunte um preço, peça uma cotação, mande a foto ou o PDF do pedido do cliente ou faça uma pergunta técnica.'}
            </p>
            {exemplos.map((e) => (
              <button
                key={e}
                type="button"
                className="b-as-exemplo"
                onClick={() => {
                  definirTexto(e)
                  entrada.current?.focus()
                }}
              >
                {e}
              </button>
            ))}
            <p className="b-as-nota">
              As conversas ficam guardadas no Vendas, junto das da tela e do WhatsApp. Nada é gravado no Omie sem você
              confirmar.
            </p>
          </div>
        )}
        {linhas.map((l, i) => (
          <div key={i} className={`b-as-msg ${l.papel}${l.erro ? ' erro' : ''}`}>
            {l.papel === 'agente' && (
              <span className="b-as-avatar">
                <Estrela />
              </span>
            )}
            <div className="b-as-balao">
              {l.papel === 'usuario' && l.canal && l.canal !== 'app' && CANAL[l.canal] && (
                <span className="b-as-canal">pelo {CANAL[l.canal]}</span>
              )}
              {l.arquivo && <span className="b-as-anexo">Anexo: {l.arquivo}</span>}
              {l.texto && <div className="b-as-texto">{l.texto}</div>}
              {l.acoes && l.acoes.length > 0 && (
                <div className="b-as-acoes">
                  {l.acoes.map((a) => (
                    <button key={`${a.tipo}${a.id}`} type="button" className="v-botao secundario" onClick={() => agir(a)}>
                      {a.rotulo} ›
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
        {ocupado && (
          <div className="b-as-msg agente">
            <span className="b-as-avatar">
              <Estrela />
            </span>
            <div className="b-as-pensando" role="status" aria-label="Pensando">
              <i />
              <i />
              <i />
            </div>
          </div>
        )}
        {aviso && <p className="b-as-aviso" role="alert">{aviso}</p>}
        <div ref={fim} />
      </div>

      <form
        className="b-as-compor"
        onSubmit={(e) => {
          e.preventDefault()
          enviar()
        }}
      >
        {arquivo && (
          <div className="b-as-escolhido">
            Anexo: {arquivo.name}
            <button
              type="button"
              aria-label="Tirar o anexo"
              onClick={() => {
                definirArquivo(null)
                if (campoArquivo.current) campoArquivo.current.value = ''
              }}
            >
              ×
            </button>
          </div>
        )}
        <div className="b-as-linha">
          {!soTecnico && (
            <label className="b-as-anexar" aria-label="Anexar o pedido do cliente (PDF, Excel, CSV ou foto)">
              <input
                id="assistente-arquivo"
                ref={campoArquivo}
                type="file"
                accept=".pdf,.xlsx,.xlsm,.csv,.txt,.jpg,.jpeg,.png,.webp,image/*"
                onChange={(e) => definirArquivo(e.target.files?.[0] ?? null)}
              />
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M8 12.5l6.4-6.4a3 3 0 114.2 4.2l-8 8a5 5 0 01-7-7l7.5-7.5" />
              </svg>
            </label>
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
              e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`
            }}
          />
          <button type="submit" className="b-as-enviar" aria-label="Enviar" disabled={ocupado || (!texto.trim() && !arquivo)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </button>
        </div>
      </form>

      {listaAberta && (
        <Folha titulo="Conversas" aoFechar={() => definirListaAberta(false)}>
          {!anteriores && <Carregando />}
          {anteriores && anteriores.length === 0 && <p className="b-as-nota">Suas conversas aparecem aqui.</p>}
          {anteriores?.map((c) => (
            <button key={c.id} type="button" className="b-as-anterior" onClick={() => abrirAnterior(c.id)}>
              <span>{c.primeira || `Conversa ${c.id}`}</span>
              <small>
                {c.canal && c.canal !== 'app' && CANAL[c.canal] ? `${CANAL[c.canal]} · ` : ''}
                {quando(c.criada_em)}
              </small>
            </button>
          ))}
        </Folha>
      )}
    </main>
  )
}
