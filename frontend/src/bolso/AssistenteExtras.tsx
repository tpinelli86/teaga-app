import { useEffect, useRef, useState } from 'react'
import { tokenAtual } from './sessao'

const mensagemDeErro = (e: unknown) => (e instanceof Error ? e.message : 'Erro inesperado.')

// Enviar o PDF ao cliente e corrigir uma resposta (27/12/2026). Quem aprova a correção é a gestão, na tela do Vendas.

export type Envio = { para: string; assunto: string; texto: string; arquivo: string }

async function pedir(caminho: string, corpo?: FormData) {
  const r = await fetch(`/api/vendas/assistente/${caminho}`, {
    method: corpo ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${tokenAtual()}` },
    body: corpo,
    cache: 'no-store',
  }).catch(() => {
    throw new Error('Sem conexão. Confira o sinal e tente de novo.')
  })
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || 'Não deu certo agora. Tente de novo em instantes.')
  return r
}

/** O PDF é buscado antes; o toque em "Compartilhar" já tem o arquivo na mão (o navegador só deixa compartilhar no toque). */
export function EnviarAoCliente({ id, envio, fechar }: { id: string; envio: Partial<Envio>; fechar: () => void }) {
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [para, setPara] = useState(envio.para ?? '')
  const [texto, setTexto] = useState(envio.texto ?? '')
  const [aviso, setAviso] = useState<string | null>(null)
  const caixa = useRef<HTMLDivElement>(null)
  useEffect(() => { caixa.current?.scrollIntoView({ block: 'start' }) }, [])
  useEffect(() => {
    let vivo = true
    pedir(`pdf-pedido/arquivo/?id=${encodeURIComponent(id)}`).then(async (r) => {
      const a = new File([await r.blob()], envio.arquivo ?? 'cotacao.pdf', { type: 'application/pdf' })
      if (vivo) setArquivo(a)
    }).catch(
      (e) => { if (vivo) setAviso(mensagemDeErro(e)) },
    )
    return () => { vivo = false }
  }, [id, envio])

  const podeCompartilhar = !!arquivo && !!navigator.canShare?.({ files: [arquivo] })
  const baixar = () => {
    if (!arquivo) return
    const url = URL.createObjectURL(arquivo)
    const a = document.createElement('a')
    a.href = url
    a.download = arquivo.name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
  const compartilhar = () => {
    if (!arquivo) return
    navigator.share({ files: [arquivo], title: envio.assunto, text: texto }).catch((e: Error) => {
      if (e.name !== 'AbortError') setAviso('Não deu para compartilhar. Baixe o PDF e anexe.')
    })
  }
  const email = () => {
    baixar()
    window.location.href = `mailto:${encodeURIComponent(para.trim())}?subject=${encodeURIComponent(envio.assunto ?? '')}&body=${encodeURIComponent(texto)}`
    setAviso('O PDF foi baixado: anexe ao e-mail que abriu antes de enviar.')
  }

  return (
    <div className="as-envio" ref={caixa}>
      <strong>Confira antes de enviar</strong>
      <label>E-mail do cliente<input type="email" value={para} placeholder="Sem e-mail no cadastro do Omie" onChange={(e) => setPara(e.target.value)} /></label>
      <label>Mensagem<textarea rows={6} value={texto} onChange={(e) => setTexto(e.target.value)} /></label>
      {!arquivo && !aviso && <p className="as-nota">Buscando o PDF no Omie…</p>}
      {aviso && <p className="as-nota" role="status">{aviso}</p>}
      <div className="as-acoes">
        {podeCompartilhar && <button type="button" className="as-acao" onClick={compartilhar}>Compartilhar o PDF</button>}
        <button type="button" className="as-acao" disabled={!arquivo} onClick={email}>Abrir no e-mail</button>
        <button type="button" className="as-acao" disabled={!arquivo} onClick={baixar}>Baixar o PDF</button>
        <button type="button" className="as-acao" onClick={fechar}>Fechar</button>
      </div>
    </div>
  )
}

export function CorrigirResposta({ mensagem }: { mensagem: number }) {
  const [aberto, setAberto] = useState(false)
  const [certo, setCerto] = useState('')
  const [estado, setEstado] = useState<'livre' | 'enviando' | 'enviada'>('livre')
  const [erro, setErro] = useState<string | null>(null)
  if (estado === 'enviada') return <p className="as-corrigida">Correção enviada. Vale para todos depois que a gestão aprovar.</p>
  if (!aberto) return <button type="button" className="as-corrigir" onClick={() => setAberto(true)}>Corrigir esta resposta</button>
  const enviar = async () => {
    setEstado('enviando')
    setErro(null)
    try {
      const corpo = new FormData()
      corpo.append('mensagem', String(mensagem))
      corpo.append('certo', certo.trim())
      await pedir('corrigir/', corpo)
      setEstado('enviada')
    } catch (e) {
      setErro(mensagemDeErro(e))
      setEstado('livre')
    }
  }
  return (
    <div className="as-envio">
      <label>O que é certo, e por quê<textarea rows={3} maxLength={1200} value={certo} onChange={(e) => setCerto(e.target.value)} /></label>
      {erro && <p className="as-aviso" role="alert">{erro}</p>}
      <div className="as-acoes">
        <button type="button" className="as-acao" disabled={!certo.trim() || estado === 'enviando'} onClick={enviar}>Enviar correção</button>
        <button type="button" className="as-acao" onClick={() => setAberto(false)}>Cancelar</button>
      </div>
    </div>
  )
}
