import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { vitrine, type Busca, type DetalheItem, type Empresa, type Inicio, type ResumoItem, type Video } from './api'

// Portfólio do grupo, aberto (sem login). Feito para o vendedor abrir na frente do cliente: busca grande na entrada,
// empresas e áreas com foto, ficha do produto que abre no vídeo (ou na foto), código que se copia com um toque e a
// barra "Enviar ao cliente" sempre à mão. Nada de estoque, preço ou dado interno passa por aqui.

const LOGOS: Record<Empresa, string> = {
  bes: '/marca/bs-horizontal-fundo-escuro.png',
  autho: '/marca/autho-horizontal-fundo-escuro.png',
  multh: '/marca/multh-horizontal-fundo-escuro.png',
  inthegra: '/marca/inthegra-horizontal-fundo-escuro.png',
  vallenge: '/marca/vallenge-horizontal-fundo-escuro.png',
}

const NOMES: Record<Empresa, string> = { bes: 'B&S', autho: 'Autho', multh: 'Multh', inthegra: 'Inthegra', vallenge: 'Vallenge' }

const SOBRE: Record<Empresa, string> = {
  bes: 'Engenharia de automação: encaixotamento, paletização e movimentação sob medida.',
  autho: 'Distribuição consultiva de componentes das marcas líderes em automação.',
  multh: 'Usinagem, caldeiraria e corte.',
  inthegra: 'Implantação tecnológica.',
  vallenge: 'Engenharia consultiva.',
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

// ---------- Texto ----------

// Nomes do cadastro do Omie vêm em maiúsculas e sem acento ("ACESSORIO PARA SENSOR..."). Na tela, viram frase
// normal; siglas e códigos (com número) continuam em maiúsculas. O nome original segue valendo para a busca.
const SIGLAS = new Set(
  'IO IHM HMI CLP PLC CPU USB LED RFID IP NA NF NPN PNP AC DC CA CC VCA VCC EIP PN PROFINET ETHERCAT ETHERNET CAN CANOPEN IO-LINK DIN ISO NPT BSP UV EX ATEX PTFE PU PVC NBR EPDM FKM VAC M8 M12 PWM SSR'.split(' '),
)

function nomeLegivel(nome: string) {
  const letras = nome.replace(/[^A-Za-zÀ-ÿ]/g, '')
  if (letras.length < 6 || letras !== letras.toUpperCase()) return nome
  const frase = nome
    .toLowerCase()
    .split(/(\s+)/)
    .map((p) => {
      const cima = p.toUpperCase()
      return SIGLAS.has(cima.replace(/[.,;:()]/g, '')) || /\d/.test(p) ? cima : p
    })
    .join('')
  return frase.charAt(0).toUpperCase() + frase.slice(1)
}

// ---------- Partes comuns ----------

function Lupa() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <path d="M15.5 15.5 21 21" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  )
}

function CampoBusca({ q, grande }: { q: string; grande?: boolean }) {
  const [texto, definirTexto] = useState(q)
  useEffect(() => definirTexto(q), [q])
  const buscar = (e: FormEvent) => {
    e.preventDefault()
    ;(document.activeElement as HTMLElement | null)?.blur() // fecha o teclado do celular
    irPara(linkDaBusca({ q: texto.trim() }))
  }
  return (
    <form className={`v-busca${grande ? ' grande' : ''}`} role="search" onSubmit={buscar}>
      <input
        type="search"
        value={texto}
        onChange={(e) => definirTexto(e.target.value)}
        placeholder={grande ? 'Código, produto ou marca' : 'Código, produto, marca ou aplicação'}
        aria-label="Buscar no portfólio"
        enterKeyHint="search"
        autoComplete="off"
      />
      <button type="submit" aria-label="Buscar">
        <Lupa />
      </button>
    </form>
  )
}

function Topo({ q, comBusca, voltar }: { q: string; comBusca: boolean; voltar: boolean }) {
  return (
    <header className={`v-topo${comBusca ? '' : ' so-marca'}`}>
      <div className="v-topo-linha">
        {voltar && (
          <button
            className="v-voltar"
            onClick={() => (window.history.length > 1 ? window.history.back() : irPara('#/'))}
            aria-label="Voltar"
          >
            ‹
          </button>
        )}
        <a href="#/" className="v-marca" aria-label="Início do portfólio">
          <img src="/marca/teaga-horizontal-fundo-escuro.png" alt="Grupo Teagá" />
        </a>
        <span className="v-titulo">Portfólio</span>
      </div>
      {comBusca && <CampoBusca q={q} />}
    </header>
  )
}

function Carregando({ linhas = 4 }: { linhas?: number }) {
  return (
    <div className="v-esqueleto" aria-label="Carregando" role="status">
      {Array.from({ length: linhas }, (_, i) => (
        <div key={i} />
      ))}
    </div>
  )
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

// Item sem foto: placa técnica com a marca e o código, no lugar de um quadrado vazio.
function Placa({ marca, codigo, grande }: { marca: string; codigo?: string; grande?: boolean }) {
  return (
    <div className={`v-placa${grande ? ' grande' : ''}`} aria-hidden="true">
      <span className="v-placa-marca">{marca}</span>
      {codigo && <span className="v-placa-codigo">{codigo}</span>}
    </div>
  )
}

function Cartao({ item }: { item: ResumoItem }) {
  const marca = item.marca || item.empresa_nome
  return (
    <a className="v-cartao" href={`#/item/${item.id}`}>
      <div className="v-cartao-foto">
        {item.imagem ? <img src={item.imagem} alt="" loading="lazy" /> : <Placa marca={marca} />}
        {item.tem_video && (
          <span className="v-cartao-play" aria-label="Tem vídeo">
            ▶
          </span>
        )}
      </div>
      <div className="v-cartao-texto">
        <small>
          {item.empresa_nome}
          {item.marca && item.marca !== item.empresa_nome ? ` · ${item.marca}` : ''}
        </small>
        {item.codigo && <code>{item.codigo}</code>}
        <strong>{nomeLegivel(item.nome)}</strong>
        {!item.codigo && item.etiqueta && <span>{item.etiqueta}</span>}
      </div>
      <span className="v-cartao-seta" aria-hidden="true">
        ›
      </span>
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

  const comItens = dados?.empresas.filter((e) => e.itens > 0) ?? []
  const emBreve = dados?.empresas.filter((e) => e.itens === 0) ?? []
  const total = comItens.reduce((s, e) => s + e.itens, 0)

  return (
    <>
      <section className="v-hero">
        <div className="v-hero-conteudo">
          <p className="v-sobretitulo">Portfólio do Grupo Teagá</p>
          <h1>
            Automação, distribuição e engenharia <span>num só lugar.</span>
          </h1>
          <CampoBusca q="" grande />
          {dados && dados.marcas.length > 0 && (
            <div className="v-sugestoes">
              {dados.marcas.slice(0, 5).map((m) => (
                <a key={m.marca} href={linkDaBusca({ marca: m.marca })}>
                  {m.marca}
                </a>
              ))}
            </div>
          )}
          {dados && (
            <dl className="v-numeros">
              <div>
                <dt>itens</dt>
                <dd>{total.toLocaleString('pt-BR')}</dd>
              </div>
              <div>
                <dt>empresas</dt>
                <dd>{comItens.length}</dd>
              </div>
              <div>
                <dt>marcas</dt>
                <dd>{dados.marcas.length}</dd>
              </div>
            </dl>
          )}
        </div>
      </section>

      <main className="v-pagina">
        {erro && <Erro mensagem={erro} />}
        {!dados && !erro && <Carregando linhas={3} />}
        {dados && (
          <>
            <section>
              <h2 className="v-secao">Empresas do grupo</h2>
              <div className="v-empresas">
                {comItens.map((e) => (
                  <article key={e.empresa} className="v-empresa">
                    <a className="v-empresa-capa" href={linkDaBusca({ empresa: e.empresa })}>
                      {e.imagem && <img src={e.imagem} alt="" loading="lazy" />}
                      <div className="v-empresa-capa-texto">
                        <img className="v-empresa-logo" src={LOGOS[e.empresa]} alt={e.nome} />
                        <p>{SOBRE[e.empresa]}</p>
                        <span className="v-empresa-cta">
                          Ver {e.itens.toLocaleString('pt-BR')} {e.itens === 1 ? 'item' : 'itens'} →
                        </span>
                      </div>
                    </a>
                    {e.areas.length > 1 && (
                      <div className="v-trilho" role="list">
                        {e.areas.map((a) => (
                          <a
                            key={a.area}
                            role="listitem"
                            className="v-area"
                            href={linkDaBusca({ empresa: e.empresa, area: a.area })}
                          >
                            <div className="v-area-foto">
                              {a.imagem ? <img src={a.imagem} alt="" loading="lazy" /> : <Placa marca={a.area} />}
                            </div>
                            <strong>{a.area}</strong>
                            <small>
                              {a.itens.toLocaleString('pt-BR')} {a.itens === 1 ? 'item' : 'itens'}
                            </small>
                          </a>
                        ))}
                      </div>
                    )}
                  </article>
                ))}
              </div>
              {emBreve.length > 0 && (
                <div className="v-em-breve">
                  <span>Em breve</span>
                  {emBreve.map((e) => (
                    <img key={e.empresa} src={LOGOS[e.empresa]} alt={e.nome} title={SOBRE[e.empresa]} />
                  ))}
                </div>
              )}
            </section>

            {dados.materiais.length > 0 && (
              <section>
                <h2 className="v-secao">Catálogos para enviar</h2>
                <div className="v-materiais">
                  {dados.materiais.map((m) => (
                    <a key={m.id} className="v-material" href={`#/item/${m.id}`}>
                      <span className="v-material-icone" aria-hidden="true">
                        PDF
                      </span>
                      <span>
                        <small>{m.empresa_nome}</small>
                        <strong>{m.nome}</strong>
                      </span>
                      <span className="v-cartao-seta" aria-hidden="true">
                        ›
                      </span>
                    </a>
                  ))}
                </div>
              </section>
            )}

            {dados.marcas.length > 1 && (
              <section>
                <h2 className="v-secao">Por marca</h2>
                <div className="v-marcas">
                  {dados.marcas.map((m) => (
                    <a key={m.marca} href={linkDaBusca({ marca: m.marca })}>
                      <strong>{m.marca}</strong>
                      <small>{m.itens.toLocaleString('pt-BR')}</small>
                    </a>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </>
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
  if (empresa) filtros.push({ rotulo: NOMES[empresa as Empresa] ?? empresa, sem: { q, marca, area } })
  if (area) filtros.push({ rotulo: area, sem: { q, empresa, marca } })
  if (marca) filtros.push({ rotulo: marca, sem: { q, empresa, area } })
  if (q) filtros.push({ rotulo: `“${q}”`, sem: { empresa, marca, area } })

  return (
    <main className="v-pagina">
      <div className="v-busca-cabeca">
        {ultima && (
          <p className="v-contagem">
            {ultima.total === 0 ? (
              'Nada encontrado'
            ) : (
              <>
                <b>{ultima.total.toLocaleString('pt-BR')}</b> {ultima.total === 1 ? 'item' : 'itens'}
              </>
            )}
          </p>
        )}
        {filtros.length > 0 && (
          <div className="v-filtros">
            {filtros.map((f) => (
              <a key={f.rotulo} className="v-filtro" href={linkDaBusca(f.sem)} aria-label={`Tirar o filtro ${f.rotulo}`}>
                {f.rotulo} <span aria-hidden="true">✕</span>
              </a>
            ))}
          </div>
        )}
      </div>
      {erro && <Erro mensagem={erro} />}
      {ultima?.total === 0 && (
        <div className="v-vazio">
          <p>Tente outra palavra, só parte do código ou o código sem hífens.</p>
          <a className="v-botao secundario" href="#/">
            Ver todas as empresas
          </a>
        </div>
      )}
      <div className="v-lista">
        {itens.map((i) => (
          <Cartao key={i.id} item={i} />
        ))}
      </div>
      {carregando && <Carregando />}
      {!carregando && ultima && ultima.pagina < ultima.paginas && (
        <button className="v-botao secundario largo" onClick={mais}>
          Ver mais {Math.min(ultima.total - itens.length, 30)}
        </button>
      )}
    </main>
  )
}

// ---------- Item ----------

type Midia = { tipo: 'video'; video: Video } | { tipo: 'foto'; src: string }

function enderecoDoVideo(v: Video, automatico: boolean) {
  if (v.youtube) {
    const id = encodeURIComponent(v.youtube)
    const auto = automatico ? `&autoplay=1&mute=1&loop=1&playlist=${id}` : '&autoplay=1'
    return `https://www.youtube-nocookie.com/embed/${id}?playsinline=1&rel=0&modestbranding=1${auto}`
  }
  const auto = automatico ? '&autoplay=1&muted=1&loop=1' : '&autoplay=1'
  return `https://player.vimeo.com/video/${encodeURIComponent(v.vimeo ?? '')}?playsinline=1&dnt=1${auto}`
}

function capaDoVideo(v: Video, reserva: string) {
  return v.youtube ? `https://i.ytimg.com/vi/${encodeURIComponent(v.youtube)}/hqdefault.jpg` : reserva
}

// Palco da ficha: abre no primeiro vídeo, tocando sem som (como a abertura de seção do site), ou na primeira foto.
// As miniaturas embaixo trocam o que está no palco; o vídeo não fica num carrossel de arrastar, que brigaria com
// o toque dentro do player.
function Palco({ item }: { item: DetalheItem }) {
  const midias = useMemo<Midia[]>(
    () => [
      ...item.videos.slice(0, 1).map((video) => ({ tipo: 'video' as const, video })),
      ...item.imagens.map((src) => ({ tipo: 'foto' as const, src })),
      ...item.videos.slice(1).map((video) => ({ tipo: 'video' as const, video })),
    ],
    [item],
  )
  const [atual, definirAtual] = useState(0)
  const [interagiu, definirInteragiu] = useState(false)
  const marca = item.marca || item.empresa_nome

  if (!midias.length) {
    return (
      <div className="v-palco">
        <div className="v-palco-quadro">
          <Placa marca={marca} codigo={item.codigo} grande />
        </div>
      </div>
    )
  }
  const m = midias[atual]
  return (
    <div className="v-palco">
      <div className="v-palco-quadro">
        {m.tipo === 'video' ? (
          <iframe
            key={atual}
            src={enderecoDoVideo(m.video, !interagiu)}
            title={m.video.titulo || item.nome}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        ) : (
          <img key={m.src} src={m.src} alt={item.nome} />
        )}
      </div>
      {midias.length > 1 && (
        <div className="v-miniaturas" role="tablist" aria-label="Fotos e vídeos">
          {midias.map((x, i) => (
            <button
              key={i}
              role="tab"
              aria-selected={i === atual}
              className={i === atual ? 'ativa' : ''}
              onClick={() => {
                definirAtual(i)
                definirInteragiu(true)
              }}
              aria-label={x.tipo === 'video' ? `Vídeo: ${x.video.titulo || 'sem título'}` : `Foto ${i + 1}`}
            >
              {x.tipo === 'video' ? (
                <>
                  {capaDoVideo(x.video, item.imagens[0] ?? '') ? (
                    <img src={capaDoVideo(x.video, item.imagens[0] ?? '')} alt="" loading="lazy" />
                  ) : (
                    <span className="v-mini-vazio" />
                  )}
                  <span className="v-mini-play" aria-hidden="true">
                    ▶
                  </span>
                </>
              ) : (
                <img src={x.src} alt="" loading="lazy" />
              )}
            </button>
          ))}
        </div>
      )}
      {m.tipo === 'video' && m.video.titulo && <p className="v-palco-legenda">{m.video.titulo}</p>}
    </div>
  )
}

async function enviarAoCliente(item: DetalheItem, avisar: (t: string) => void) {
  const material = item.ficha_url || item.datasheet_url
  const pagina = `${window.location.origin}/portfolio/#/item/${item.id}`
  const titulo = `${nomeLegivel(item.nome)}${item.codigo ? ` (${item.codigo})` : ''} · ${item.empresa_nome}`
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
    avisar('Link copiado. Cole na conversa com o cliente.')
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
                <small>
                  {item.empresa_nome}
                  {item.etiqueta ? ` · ${item.etiqueta}` : ''}
                </small>
                <h2>{nomeLegivel(item.nome)}</h2>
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

function Relacionados({ item }: { item: DetalheItem }) {
  const [itens, definir] = useState<ResumoItem[]>([])
  useEffect(() => {
    const filtro = item.area ? { empresa: item.empresa, area: item.area } : { empresa: item.empresa, marca: item.marca }
    vitrine.buscar(filtro).then(
      (r) => definir(r.itens.filter((i) => i.id !== item.id && i.tipo !== 'material').slice(0, 8)),
      () => definir([]),
    )
  }, [item])
  if (!itens.length) return null
  return (
    <section>
      <h2 className="v-secao">Na mesma linha</h2>
      <div className="v-trilho">
        {itens.map((i) => (
          <a key={i.id} className="v-area" href={`#/item/${i.id}`}>
            <div className="v-area-foto">
              {i.imagem ? <img src={i.imagem} alt="" loading="lazy" /> : <Placa marca={i.marca || i.empresa_nome} codigo={i.codigo} />}
            </div>
            <strong>{nomeLegivel(i.nome)}</strong>
            {i.codigo && <small className="v-mono">{i.codigo}</small>}
          </a>
        ))}
      </div>
    </section>
  )
}

function TelaItem({ id }: { id: number }) {
  const [item, definir] = useState<DetalheItem | null>(null)
  const [erro, definirErro] = useState('')
  const [apresentando, definirApresentando] = useState(false)
  const [aviso, avisar] = useState('')

  useEffect(() => {
    definir(null)
    definirErro('')
    vitrine.item(id).then(definir, (e: Error) => definirErro(e.message))
  }, [id])
  useEffect(() => {
    if (item) document.title = `${nomeLegivel(item.nome)} — ${item.empresa_nome}`
  }, [item])
  useEffect(() => {
    if (!aviso) return
    const t = window.setTimeout(() => avisar(''), 2600)
    return () => window.clearTimeout(t)
  }, [aviso])
  const fechar = useCallback(() => definirApresentando(false), [])

  if (erro) return <Erro mensagem={erro} />
  if (!item) return <Carregando linhas={3} />
  const material = item.ficha_url || item.datasheet_url
  const rotuloMaterial =
    item.tipo === 'material' ? 'Abrir catálogo' : item.ficha_url ? 'Ficha técnica' : 'Datasheet'
  const copiarCodigo = async () => {
    try {
      await navigator.clipboard.writeText(item.codigo)
      avisar('Código copiado')
    } catch {
      avisar(item.codigo)
    }
  }

  return (
    <main className="v-item">
      <div className="v-item-palco">
        <Palco item={item} />
      </div>

      <div className="v-pagina v-item-corpo">
        <nav className="v-trilha" aria-label="Onde este item está">
          <a href={linkDaBusca({ empresa: item.empresa })}>{item.empresa_nome}</a>
          {item.area && item.area !== item.marca && <a href={linkDaBusca({ empresa: item.empresa, area: item.area })}>{item.area}</a>}
          {item.marca && item.marca !== item.empresa_nome && <a href={linkDaBusca({ marca: item.marca })}>{item.marca}</a>}
        </nav>
        <h1>{nomeLegivel(item.nome)}</h1>
        {item.codigo && (
          <button className="v-codigo" onClick={copiarCodigo} aria-label={`Copiar o código ${item.codigo}`}>
            <span>{item.codigo}</span>
            <small>Copiar</small>
          </button>
        )}
        {item.etiqueta && <p className="v-etiqueta">{item.etiqueta}</p>}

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

        {item.imagens.length > 0 && (
          <button className="v-link-apresentacao" onClick={() => definirApresentando(true)}>
            <span aria-hidden="true">⛶</span> Mostrar em tela cheia ao cliente
          </button>
        )}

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

        {(item.especificacoes.length > 0 || item.familia) && (
          <section>
            <h2 className="v-secao">Especificações</h2>
            <dl className="v-specs">
              {item.codigo && (
                <div>
                  <dt>Código</dt>
                  <dd className="v-mono">{item.codigo}</dd>
                </div>
              )}
              {item.marca && (
                <div>
                  <dt>Marca</dt>
                  <dd>{item.marca}</dd>
                </div>
              )}
              {item.familia && (
                <div>
                  <dt>Família</dt>
                  <dd>{item.familia}</dd>
                </div>
              )}
              {item.especificacoes.map(([rotulo, valor]) => (
                <div key={rotulo}>
                  <dt>{rotulo}</dt>
                  <dd>{valor}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        {item.datasheet_e_busca && (
          <p className="v-nota">O datasheet abre na busca do site do fabricante, já filtrada por este código.</p>
        )}

        <Relacionados item={item} />
      </div>

      <div className="v-barra">
        {material && (
          <a className="v-botao" href={material} target="_blank" rel="noopener noreferrer">
            {rotuloMaterial}
          </a>
        )}
        <button className="v-botao destaque" onClick={() => enviarAoCliente(item, avisar)}>
          Enviar ao cliente
        </button>
      </div>
      {aviso && (
        <p className="v-toast" role="status">
          {aviso}
        </p>
      )}
      {apresentando && <Apresentacao item={item} fechar={fechar} />}
    </main>
  )
}

// ---------- Aplicação ----------

export function Vitrine() {
  const rota = useRota()
  const q = rota.tela === 'busca' ? rota.q : ''
  useEffect(() => {
    if (rota.tela !== 'item') document.title = 'Portfólio — Grupo Teagá'
  }, [rota])
  return (
    <>
      <Topo q={q} comBusca={rota.tela === 'busca'} voltar={rota.tela !== 'inicio'} />
      {rota.tela === 'inicio' && <TelaInicio />}
      {rota.tela === 'busca' && <TelaBusca q={rota.q} empresa={rota.empresa} marca={rota.marca} area={rota.area} />}
      {rota.tela === 'item' && <TelaItem key={rota.id} id={rota.id} />}
      <footer className={`v-rodape${rota.tela === 'item' ? ' com-barra' : ''}`}>
        Grupo Teagá · Inteligência aplicada; indústria conectada.
      </footer>
    </>
  )
}
