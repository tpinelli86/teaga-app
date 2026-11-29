// Versão nova sem precisar fechar o app. No iPhone, o app salvo na tela inicial fica aberto em segundo plano e, ao
// voltar, mostra a versão que já estava carregada. Aqui: ao voltar para o app (depois de 30 s fora), confere se a
// página publicada aponta para outro pacote e, se sim, recarrega. A tela que a pessoa estava (#/...) continua.

const MINIMO_FORA = 30_000
const CHAVE = 'app-recarregou-em'

function pacoteAtual() {
  return document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]')?.getAttribute('src') ?? null
}

async function conferir() {
  const meu = pacoteAtual()
  if (!meu) return
  try {
    const html = await fetch('/portfolio/', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : ''))
    const publicado = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1]
    if (publicado && publicado !== meu) recarregarUmaVez()
  } catch {
    /* sem sinal: segue com a versão que tem */
  }
}

// nunca em laço: no máximo uma recarga por minuto
function recarregarUmaVez() {
  try {
    const antes = Number(sessionStorage.getItem(CHAVE) || 0)
    if (Date.now() - antes < 60_000) return
    sessionStorage.setItem(CHAVE, String(Date.now()))
  } catch {
    /* sem armazenamento: recarrega assim mesmo */
  }
  window.location.reload()
}

export function vigiarVersao() {
  if (!import.meta.env.PROD) return
  let saiuEm = 0
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) saiuEm = Date.now()
    else if (saiuEm && Date.now() - saiuEm > MINIMO_FORA) conferir()
  })
}

// Partes carregadas sob demanda: depois de uma publicação, o pacote antigo some do servidor. Se a parte não vier,
// recarrega para pegar a versão nova (em vez de mostrar uma tela quebrada).
export function carregarParte<T>(importar: () => Promise<T>): () => Promise<T> {
  return () =>
    importar().catch((erro) => {
      recarregarUmaVez()
      throw erro
    })
}
