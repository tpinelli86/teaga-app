import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { vitrine, type Busca, type DetalheItem, type Empresa, type Inicio, type ResumoItem } from './api'

// Portfólio do grupo, aberto (sem login). Feito para o vendedor abrir na frente do cliente: busca grande no topo,
// atalhos por empresa e marca, página do produto com ficha, vídeo e "Enviar ao cliente", e um modo apresentação em
// tela cheia. Nada de estoque, preço ou dado interno passa por aqui: a API aberta nem tem esses campos.

const LOGOS: Record<Empresa, string> = {
  bes: '/marca/bs-horizontal-fundo-escuro.png',
  autho: '/marca/autho-horizontal-fundo-escuro.png',
  multh: '/marca/multh-horizontal-fundo-escuro.png',
  inthegra: '/marca/inthegra-horizontal-fundo-escuro.png',
  vallenge: '/marca/vallenge-horizontal-fundo-escuro.png',
}

// ---------- Rotas pelo endereço (#/...), para o link de um item poder ser enviado e aberto direto ----------

type Rota =
  | { tela: 'inicio' }
  | { tela: 'busca'; q: string; empresa: string; marca: string; area: string }
  | { tela: 'item'; id: number }

function lerRota(): Rota {
  const hash = window.location.hash.replace(/^#\/?/, '')
  const [caminho, consulta = ''] = hash.split('?')
  const partes = caminho.split('/').filter(Boolean)
  if (partes[0] === 'item' && Number(partes[1])) return { tela: 'item', id: Number(partes[1]) }
  if (partes[0] === 'busca') {
    const p = new URLSearchParams(consulta)
    return { tela: 'busca', q: p.get('q') ?? '', empresa: p.get('empresa') ?? '', marca: p.get('marca') ?? '', area: p.get('area') ?? '' }
  }
  return { tela: 'inicio' }
}

function irPara(destino: string) {
  window.location.hash = destino
}

function linkDaBusca(filtros: { q?: string; empresa?: string; marca?: string; area?: string }) {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(filtros)) if (v) p.set(k, v)
  return `#/busca?${p}`
}

function useRota() {
  const [rota, definir] = useState<Rota>(lerRota)
  useEffect(() => {
    const mudou = () => {
      definir(lerRota())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', mudou)
    return () => window.removeEventListener('hashchange', mudou)
  }, [])
  return rota
}

// ---------- Partes comuns ----------

function Topo({ q, compacto }: { q: string; compacto: boolean }) {
  const [texto, definirTexto] = useState(q)
  useEffect(() => definirTexto(q), [q])
  const buscar = (e: FormEvent) => {
    e.preventDefault()
    ;(document.activeElement as HTMLElement | null)?.blur() // fecha o teclado do celular
    irPara(linkDaBusca({ q: texto.trim() }))
  }
  return (
    <header className={`v-topo${compacto ? ' compacto' : ''}`}>
      <div className="v-topo-linha">
        <a href="#/" className="v-marca" aria-label="Início do portfólio">
          <img src="/marca/teaga-horizontal-fundo-escuro.png" alt="Grupo Teagá" />
        </a>
        <span className="v-titulo">Portfólio</span>
      </div>
      <form className="v-busca" role="search" onSubmit={buscar}>
        <input
          type="search"
          value={texto}
          onChange={(e) => definirTexto(e.target.value)}
          placeholder="Código, produto, marca ou aplicação"
          aria-label="Buscar no portfólio"
          enterKeyHint="search"
          autoComplete="off"
        />
        <button type="submit" aria-label="Buscar">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" strokeWidth="2.2" />
            <path d="M15.5 15.5 21 21" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
        </button>
      </form>
    </header>
  )
}

function Carregando() {
  return <div className="v-aviso">Carregando…</div>
}

function Erro({ mensagem }: { mensagem: string }) {
  return (
    <div className="v-aviso">
      <p>{mensagem}</p>
      <a className="v-botao secundario" href="#/">
        Voltar ao início
      </a>
    </div>
  )
}

function Cartao({ item }: { item: ResumoItem }) {
  return (
    <a className="v-cartao" href={`#/item/${item.id}`}>
      <div className="v-cartao-foto">
        {item.imagem ? <img src={item.imagem} alt="" loading="lazy" /> : <span className="v-sem-foto">{item.marca || item.empresa_nome}</span>}
      </div>
      <div className="v-cartao-texto">
        <small>
          {item.empresa_nome}
          {item.marca && item.marca !== item.empresa_nome ? ` · ${item.marca}` : ''}
        </small>
        <strong>{item.nome}</strong>
        {item.codigo && <code>{item.codigo}</code>}
        {!item.codigo && item.etiqueta && <span>{item.etiqueta}</span>}
        <span className="v-selos">
          {item.tem_ficha && <em>Ficha</em>}
          {item.tem_video && <em>Vídeo</em>}
        </span>
      </div>
    </a>
  )
}

// ---------- Início ----------

function TelaInicio() {
  const [dados, definir] = useState<Inicio | null>(null)
  const [erro, definirErro] = useState('')
  useEffect(() => {
    vitrine.inicio().then(definir, (e: Error) => definirErro(e.message))
  }, [])
  if (erro) return <Erro mensagem={erro} />
  if (!dados) return <Carregando />
  const comItens = dados.empresas.filter((e) => e.itens > 0)
  const emBreve = dados.empresas.filter((e) => e.itens === 0)
  return (
    <main className="v-pagina">
      <section>
        <h2 className="v-secao">Empresas do grupo</h2>
        <div className="v-empresas">
          {comItens.map((e) => (
            <div key={e.empresa} className="v-empresa">
              <a className="v-empresa-topo" href={linkDaBusca({ empresa: e.empresa })}>
                <img src={LOGOS[e.empresa]} alt={e.nome} />
                <span>{e.itens} itens ›</span>
              </a>
              {e.areas.length > 1 && (
                <div className="v-chips">
                  {e.areas.map((a) => (
                    <a key={a.area} className="v-chip" href={linkDaBusca({ empresa: e.empresa, area: a.area })}>
                      {a.area}
                    </a>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
        {emBreve.length > 0 && (
          <p className="v-nota">Em breve: {emBreve.map((e) => e.nome).join(', ')}.</p>
        )}
      </section>

      {dados.materiais.length > 0 && (
        <section>
          <h2 className="v-secao">Catálogos</h2>
          <div className="v-lista">
            {dados.materiais.map((m) => (
              <Cartao key={m.id} item={m} />
            ))}
          </div>
        </section>
      )}

      {dados.marcas.length > 1 && (
        <section>
          <h2 className="v-secao">Por marca</h2>
          <div className="v-chips">
            {dados.marcas.map((m) => (
              <a key={m.marca} className="v-chip marca" href={linkDaBusca({ marca: m.marca })}>
                {m.marca} <small>{m.itens}</small>
              </a>
            ))}
          </div>
        </section>
      )}
    </main>
  )
}

// ---------- Resultados ----------

function TelaBusca({ q, empresa, marca, area }: { q: string; empresa: string; marca: string; area: string }) {
  const [paginas, definirPaginas] = useState<Busca[]>([])
  const [erro, definirErro] = useState('')
  const [carregando, definirCarregando] = useState(true)

  useEffect(() => {
    let vivo = true
    definirPaginas([])
    definirErro('')
    definirCarregando(true)
    vitrine
      .buscar({ q, empresa, marca, area })
      .then((r) => vivo && definirPaginas([r]), (e: Error) => vivo && definirErro(e.message))
      .finally(() => vivo && definirCarregando(false))
    return () => {
      vivo = false
    }
  }, [q, empresa, marca, area])

  const ultima = paginas[paginas.length - 1]
  const itens = paginas.flatMap((p) => p.itens)
  const mais = () => {
    definirCarregando(true)
    vitrine
      .buscar({ q, empresa, marca, area, pagina: ultima.pagina + 1 })
      .then((r) => definirPaginas((ps) => [...ps, r]), (e: Error) => definirErro(e.message))
      .finally(() => definirCarregando(false))
  }

  // Cada filtro aplicado vira uma etiqueta; tocar nela tira só aquele filtro.
  const filtros: { rotulo: string; sem: Record<string, string> }[] = []
  if (empresa) filtros.push({ rotulo: itens[0]?.empresa_nome || empresa, sem: { q, marca, area } })
  if (area) filtros.push({ rotulo: area, sem: { q, empresa, marca } })
  if (marca) filtros.push({ rotulo: marca, sem: { q, empresa, area } })
  if (q) filtros.push({ rotulo: `“${q}”`, sem: { empresa, marca, area } })

  return (
    <main className="v-pagina">
      {filtros.length > 0 && (
        <div className="v-filtros">
          {filtros.map((f) => (
            <a key={f.rotulo} className="v-filtro" href={linkDaBusca(f.sem)} aria-label={`Tirar o filtro ${f.rotulo}`}>
              {f.rotulo} <span aria-hidden="true">✕</span>
            </a>
          ))}
        </div>
      )}
      {erro && <Erro mensagem={erro} />}
      {ultima && (
        <p className="v-contagem">
          {ultima.total === 0 ? 'Nada encontrado. Tente outra palavra ou o código sem hífens.' : `${ultima.total} ${ultima.total === 1 ? 'item' : 'itens'}`}
        </p>
      )}
      <div className="v-lista">
        {itens.map((i) => (
          <Cartao key={i.id} item={i} />
        ))}
      </div>
      {carregando && <Carregando />}
      {!carregando && ultima && ultima.pagina < ultima.paginas && (
        <button className="v-botao secundario largo" onClick={mais}>
          Ver mais
        </button>
      )}
    </main>
  )
}

// ---------- Item ----------

function Galeria({ imagens, nome }: { imagens: string[]; nome: string }) {
  const trilho = useRef<HTMLDivElement>(null)
  const [atual, definirAtual] = useState(0)
  const rolou = () => {
    const t = trilho.current
    if (t) definirAtual(Math.round(t.scrollLeft / t.clientWidth))
  }
  if (!imagens.length) return null
  return (
    <div className="v-galeria">
      <div className="v-galeria-trilho" ref={trilho} onScroll={rolou}>
        {imagens.map((src, i) => (
          <img key={src} src={src} alt={i === 0 ? nome : ''} loading={i === 0 ? 'eager' : 'lazy'} />
        ))}
      </div>
      {imagens.length > 1 && (
        <div className="v-pontos" aria-hidden="true">
          {imagens.map((src, i) => (
            <i key={src} className={i === atual ? 'ativo' : ''} />
          ))}
        </div>
      )}
    </div>
  )
}

function VideoDoYoutube({ id, titulo }: { id: string; titulo: string }) {
  // Só carrega o player quando a pessoa toca: abre rápido e não gasta dados à toa.
  const [tocando, definirTocando] = useState(false)
  return (
    <figure className="v-video">
      {tocando ? (
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0`}
          title={titulo || 'Vídeo'}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
        />
      ) : (
        <button onClick={() => definirTocando(true)} aria-label={`Assistir: ${titulo || 'vídeo'}`}>
          <img src={`https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`} alt="" loading="lazy" />
          <span className="v-play" aria-hidden="true">▶</span>
        </button>
      )}
      {titulo && <figcaption>{titulo}</figcaption>}
    </figure>
  )
}

async function enviarAoCliente(item: DetalheItem, definirAviso: (t: string) => void) {
  const material = item.ficha_url || item.datasheet_url
  const pagina = `${window.location.origin}/portfolio/#/item/${item.id}`
  const titulo = `${item.nome}${item.codigo ? ` (${item.codigo})` : ''} · ${item.empresa_nome}`
  const texto = material ? `${titulo}\nFicha técnica: ${material}` : titulo
  if (navigator.share) {
    try {
      await navigator.share({ title: titulo, text: texto, url: pagina })
      return
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return
    }
  }
  try {
    await navigator.clipboard.writeText(`${texto}\n${pagina}`)
    definirAviso('Link copiado. Cole na conversa com o cliente.')
  } catch {
    window.open(`https://wa.me/?text=${encodeURIComponent(`${texto}\n${pagina}`)}`, '_blank', 'noopener')
  }
}

function Apresentacao({ item, fechar }: { item: DetalheItem; fechar: () => void }) {
  const caixa = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = caixa.current
    el?.requestFullscreen?.().catch(() => undefined)
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && fechar()
    window.addEventListener('keydown', tecla)
    return () => {
      window.removeEventListener('keydown', tecla)
      if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined)
    }
  }, [fechar])
  return (
    <div className="v-apresentacao" ref={caixa} role="dialog" aria-modal="true" aria-label={`Apresentação: ${item.nome}`}>
      <button className="v-fechar" onClick={fechar} aria-label="Sair da apresentação">
        ✕
      </button>
      <div className="v-apr-trilho">
        {(item.imagens.length ? item.imagens : ['']).map((src, i) => (
          <section key={src || i} className="v-apr-quadro">
            {src && <img src={src} alt="" />}
            {i === 0 && (
              <div className="v-apr-legenda">
                <small>{item.empresa_nome}{item.etiqueta ? ` · ${item.etiqueta}` : ''}</small>
                <h2>{item.nome}</h2>
                {item.destaques.length > 0 && (
                  <div className="v-apr-destaques">
                    {item.destaques.map(([valor, rotulo]) => (
                      <span key={valor + rotulo}>
                        <b>{valor}</b> {rotulo}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  )
}

function TelaItem({ id }: { id: number }) {
  const [item, definir] = useState<DetalheItem | null>(null)
  const [erro, definirErro] = useState('')
  const [apresentando, definirApresentando] = useState(false)
  const [aviso, definirAviso] = useState('')
  const videos = useRef<HTMLElement>(null)

  useEffect(() => {
    definir(null)
    definirErro('')
    vitrine.item(id).then(definir, (e: Error) => definirErro(e.message))
  }, [id])
  useEffect(() => {
    if (!aviso) return
    const t = window.setTimeout(() => definirAviso(''), 3000)
    return () => window.clearTimeout(t)
  }, [aviso])
  const fechar = useCallback(() => definirApresentando(false), [])

  if (erro) return <Erro mensagem={erro} />
  if (!item) return <Carregando />
  const material = item.ficha_url || item.datasheet_url
  const rotuloMaterial = item.tipo === 'material' ? 'Abrir catálogo' : item.ficha_url ? 'Ficha técnica' : item.datasheet_e_busca ? 'Datasheet (site do fabricante)' : 'Datasheet do fabricante'

  return (
    <main className="v-pagina v-item">
      <button className="v-voltar" onClick={() => (window.history.length > 1 ? window.history.back() : irPara('#/'))}>
        ‹ Voltar
      </button>
      <Galeria imagens={item.imagens} nome={item.nome} />
      <div className="v-item-cabeca">
        <small>
          <a href={linkDaBusca({ empresa: item.empresa })}>{item.empresa_nome}</a>
          {item.area && item.area !== item.marca && (
            <>
              {' · '}
              <a href={linkDaBusca({ empresa: item.empresa, area: item.area })}>{item.area}</a>
            </>
          )}
          {item.marca && item.marca !== item.empresa_nome && (
            <>
              {' · '}
              <a href={linkDaBusca({ marca: item.marca })}>{item.marca}</a>
            </>
          )}
        </small>
        <h1>{item.nome}</h1>
        {item.codigo && <code className="v-codigo">{item.codigo}</code>}
        {item.etiqueta && <p className="v-etiqueta">{item.etiqueta}</p>}
      </div>

      <div className="v-acoes">
        {material && (
          <a className="v-botao" href={material} target="_blank" rel="noopener noreferrer">
            {rotuloMaterial}
          </a>
        )}
        {item.videos.length > 0 && (
          <button className="v-botao secundario" onClick={() => videos.current?.scrollIntoView({ behavior: 'smooth' })}>
            {item.videos.length === 1 ? 'Ver vídeo' : `Ver vídeos (${item.videos.length})`}
          </button>
        )}
        <button className="v-botao destaque" onClick={() => enviarAoCliente(item, definirAviso)}>
          Enviar ao cliente
        </button>
        {item.imagens.length > 0 && (
          <button className="v-botao secundario" onClick={() => definirApresentando(true)}>
            Modo apresentação
          </button>
        )}
      </div>
      {aviso && <p className="v-toast" role="status">{aviso}</p>}

      {item.destaques.length > 0 && (
        <div className="v-destaques">
          {item.destaques.map(([valor, rotulo]) => (
            <div key={valor + rotulo}>
              <b>{valor}</b>
              <span>{rotulo}</span>
            </div>
          ))}
        </div>
      )}

      {item.descricao && <p className="v-descricao">{item.descricao}</p>}
      {item.familia && <p className="v-nota">Família: {item.familia}</p>}

      {item.beneficios.length > 0 && (
        <section>
          <h2 className="v-secao">Por que escolher</h2>
          <ul className="v-beneficios">
            {item.beneficios.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </section>
      )}

      {item.especificacoes.length > 0 && (
        <section>
          <h2 className="v-secao">Especificações</h2>
          <dl className="v-specs">
            {item.especificacoes.map(([rotulo, valor]) => (
              <div key={rotulo}>
                <dt>{rotulo}</dt>
                <dd>{valor}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {item.videos.length > 0 && (
        <section ref={videos}>
          <h2 className="v-secao">Vídeos</h2>
          <div className="v-videos">
            {item.videos.map((v) => (
              <VideoDoYoutube key={v.youtube} id={v.youtube} titulo={v.titulo} />
            ))}
          </div>
        </section>
      )}

      {item.datasheet_e_busca && (
        <p className="v-nota">O datasheet abre na busca do site do fabricante, já filtrada por este código.</p>
      )}
      {apresentando && <Apresentacao item={item} fechar={fechar} />}
    </main>
  )
}

// ---------- Aplicação ----------

export function Vitrine() {
  const rota = useRota()
  const q = rota.tela === 'busca' ? rota.q : ''
  const titulo = useMemo(() => (rota.tela === 'inicio' ? 'Portfólio — Grupo Teagá' : null), [rota])
  useEffect(() => {
    if (titulo) document.title = titulo
  }, [titulo])
  return (
    <>
      <Topo q={q} compacto={rota.tela === 'item'} />
      {rota.tela === 'inicio' && <TelaInicio />}
      {rota.tela === 'busca' && <TelaBusca q={rota.q} empresa={rota.empresa} marca={rota.marca} area={rota.area} />}
      {rota.tela === 'item' && <TelaItem key={rota.id} id={rota.id} />}
      <footer className="v-rodape">
        Grupo Teagá · Inteligência aplicada; indústria conectada.
      </footer>
    </>
  )
}
