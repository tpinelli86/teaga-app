import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  vitrine,
  type Busca,
  type DetalheItem,
  type Empresa,
  type EmpresaInicio,
  type Familia,
  type Grupo,
  type Inicio,
  type MarcaDoGrupo,
  type ResumoItem,
  type Video,
} from './api'
import { Abas, AtalhoDoAssistente, BotaoAssistente, BotaoConta, CartaoInventario, ComLogin, ComLoginDoAssistente, grupoDaTela, NOMES_DOS_GRUPOS, pedidosAParte, TelaEntrar, TrocaDoGrupo } from '../bolso/Comum'
import { FaixaEstoque } from '../bolso/FaixaEstoque'
import { useSessao, type Aba } from '../bolso/sessao'
import { carregarParte } from './versao'

// Telas com login: baixadas só quando alguém entra nelas
const TelaDre = lazy(carregarParte(() => import('../bolso/Dre').then((m) => ({ default: m.TelaDre }))))
const TelaOrcamento = lazy(carregarParte(() => import('../bolso/Orcamento').then((m) => ({ default: m.TelaOrcamento }))))
const TelaMetas = lazy(carregarParte(() => import('../bolso/Metas').then((m) => ({ default: m.TelaMetas }))))
const TelaVendas = lazy(carregarParte(() => import('../bolso/Vendas').then((m) => ({ default: m.TelaVendas }))))
const TelaEstoque = lazy(carregarParte(() => import('../bolso/Estoque').then((m) => ({ default: m.TelaEstoque }))))
const TelaAssistente = lazy(carregarParte(() => import('../bolso/Assistente').then((m) => ({ default: m.TelaAssistente }))))
const TelaComites = lazy(carregarParte(() => import('../bolso/Comites').then((m) => ({ default: m.TelaComites }))))
const TelaInventario = lazy(carregarParte(() => import('../bolso/Inventario').then((m) => ({ default: m.TelaInventario }))))

// Portfólio do grupo, aberto (sem login). Feito para o vendedor abrir na frente do cliente: busca grande na entrada,
// empresas e áreas com foto, ficha do produto que abre no vídeo (ou na foto), código que se copia com um toque e a
// barra "Enviar ao cliente" sempre à mão. Nada de estoque, preço ou dado interno passa por aqui.

// Sempre pela data de fundação: Vallenge, B&S, Multh, Autho, Inthegra (a mesma ordem que a API devolve).
const LOGOS: Record<Empresa, string> = {
  vallenge: '/marca/vallenge-horizontal-fundo-escuro.png',
  bes: '/marca/bs-horizontal-fundo-escuro.png',
  multh: '/marca/multh-horizontal-fundo-escuro.png',
  autho: '/marca/autho-horizontal-fundo-escuro.png',
  inthegra: '/marca/inthegra-horizontal-fundo-escuro.png',
}

const NOMES: Record<Empresa, string> = { vallenge: 'Vallenge', bes: 'B&S', multh: 'Multh', autho: 'Autho', inthegra: 'Inthegra' }

const EMPRESAS = Object.keys(NOMES) as Empresa[]

// ---------- Rotas pelo endereço (#/...), para o link de um item poder ser enviado e aberto direto ----------

type Rota =
  | { tela: 'inicio' }
  | { tela: 'busca'; q: string; empresa: string; marca: string; area: string; familia: string }
  | { tela: 'item'; id: number }
  | { tela: 'empresa'; empresa: Empresa }
  | { tela: 'bolso'; aba: Aba; codigo?: string } // Financeiro no bolso: telas com login Microsoft
  | { tela: 'assistente' } // aba Assistente: porta para o assistente do Vendas
  | { tela: 'pedidos' } // pedidos de venda numa aba própria (quem não tem a visão completa); o pedido abre em #/estoque/pedido/<n>
  | { tela: 'entrar' }

const ABAS_DO_BOLSO: Aba[] = ['dre', 'orcamento', 'metas', 'vendas', 'estoque', 'comites', 'inventario']

function lerRota(): Rota {
  const hash = window.location.hash.replace(/^#\/?/, '')
  const [caminho, consulta = ''] = hash.split('?')
  const partes = caminho.split('/').filter(Boolean)
  if (partes[0] === 'item' && Number(partes[1])) return { tela: 'item', id: Number(partes[1]) }
  if (partes[0] === 'empresa' && EMPRESAS.includes(partes[1] as Empresa)) return { tela: 'empresa', empresa: partes[1] as Empresa }
  // com caminho depois da aba: produto do estoque, comitê (#/comites/projetos/12/345) e projeto (#/orcamento/projetos/BS/BES1925)
  if (['estoque', 'comites', 'orcamento', 'inventario'].includes(partes[0]) && partes[1])
    return { tela: 'bolso', aba: partes[0] as Aba, codigo: decodeURIComponent(partes.slice(1).join('/')) }
  if (ABAS_DO_BOLSO.includes(partes[0] as Aba)) return { tela: 'bolso', aba: partes[0] as Aba }
  if (partes[0] === 'entrar') return { tela: 'entrar' }
  if (partes[0] === 'pedidos') return { tela: 'pedidos' }
  if (partes[0] === 'assistente') return { tela: 'assistente' }
  if (partes[0] === 'busca') {
    const p = new URLSearchParams(consulta)
    return {
      tela: 'busca',
      q: p.get('q') ?? '',
      empresa: p.get('empresa') ?? '',
      marca: p.get('marca') ?? '',
      area: p.get('area') ?? '',
      familia: p.get('familia') ?? '',
    }
  }
  return { tela: 'inicio' }
}

// Seta de voltar nas telas com login: só no detalhe (produto do estoque, projeto). Trocar de comitê, de reunião ou de
// mês não é "entrar" em nada.
function temVolta(aba: Aba, codigo?: string) {
  if (!codigo) return false
  if (aba === 'comites') return codigo.split('/').filter(Boolean).length >= 3
  // "projetos" sozinho é a parte Projetos do Resultado; o projeto aberto (projetos/<empresa>/<código>) tem volta
  if (aba === 'orcamento') return codigo.split('/').filter(Boolean).length >= 3
  return true
}

function irPara(destino: string) {
  window.location.hash = destino
}

function linkDaBusca(filtros: { q?: string; empresa?: string; marca?: string; area?: string; familia?: string }) {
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

function Topo({ q, comBusca, voltar, titulo = 'Portfólio' }: { q: string; comBusca: boolean; voltar: boolean; titulo?: string }) {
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
        <span className="v-titulo">{titulo}</span>
        <span className="b-direita">
          {titulo !== 'Entrar' && titulo !== 'Assistente' && <BotaoAssistente />}
          {titulo !== 'Entrar' && <BotaoConta />}
        </span>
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
      <div className={`v-cartao-foto${item.tipo === 'produto' ? ' produto' : ''}`}>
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

// ---------- Empresas e marcas ----------

function marcaDoGrupo(dados: Inicio | null, nome: string): MarcaDoGrupo | undefined {
  const alvo = nome.trim().toLowerCase()
  return alvo ? dados?.marcas.find((m) => m.nome.toLowerCase() === alvo) : undefined
}

// B&S abre a página da empresa; as outras, a busca da marca com o cabeçalho dela.
function linkDaMarca(m: MarcaDoGrupo) {
  return m.pagina ?? linkDaBusca({ marca: m.nome })
}

// Logo sobre branco; marca ainda sem logo no app (Joloda) mostra o nome.
function LogoDaMarca({ marca }: { marca: { nome: string; logo: string } }) {
  return (
    <div className="v-logo-marca">
      {marca.logo ? <img src={marca.logo} alt={marca.nome} loading="lazy" /> : <span className="v-logo-texto">{marca.nome}</span>}
    </div>
  )
}

// Capa de uma área: a foto do primeiro item; nas marcas da Autho, o logo do fabricante; senão, a placa.
function CapaDaArea({ empresa, area, imagem }: { empresa: EmpresaInicio; area: string; imagem: string }) {
  const marca = empresa.perfil.marcas?.find((m) => m.nome.toLowerCase() === area.toLowerCase())
  if (marca) {
    return (
      <div className="v-logo-marca">
        <img src={marca.logo} alt={marca.nome} loading="lazy" />
      </div>
    )
  }
  return imagem ? <img src={imagem} alt="" loading="lazy" /> : <Placa marca={area} />
}

function useInicio() {
  const [dados, definir] = useState<Inicio | null>(null)
  const [erro, definirErro] = useState('')
  useEffect(() => {
    vitrine.inicio().then(definir, (e: Error) => definirErro(e.message))
  }, [])
  return { dados, erro }
}

function Contatos({ empresa }: { empresa: EmpresaInicio }) {
  const c = empresa.perfil.contato
  if (!c) return null
  const botoes: { rotulo: string; href: string; destaque?: boolean }[] = []
  if (c.whatsapp) botoes.push({ rotulo: 'WhatsApp', href: `https://wa.me/${c.whatsapp}`, destaque: true })
  if (c.telefone) botoes.push({ rotulo: 'Ligar', href: `tel:${c.telefone}`, destaque: !c.whatsapp })
  if (c.email) botoes.push({ rotulo: 'E-mail', href: `mailto:${c.email}` })
  if (c.site) botoes.push({ rotulo: 'Site', href: c.site })
  return (
    <section className="v-fale">
      <h2 className="v-secao">Fale com a {empresa.nome}</h2>
      {empresa.perfil.orcamento && <p className="v-fale-nota">{empresa.perfil.orcamento}</p>}
      <div className="v-contatos">
        {botoes.map((b) => (
          <a
            key={b.href}
            className={`v-botao${b.destaque ? ' destaque' : ' secundario'}`}
            href={b.href}
            target={b.href.startsWith('http') ? '_blank' : undefined}
            rel="noopener noreferrer"
          >
            {b.rotulo}
          </a>
        ))}
      </div>
      {c.enderecos && c.enderecos.length > 0 ? (
        <ul className="v-enderecos">
          {c.enderecos.map((e) => (
            <li key={e.cidade}>
              <strong>{e.cidade}</strong>
              <span>{e.endereco}</span>
              {e.telefone && <small>{e.telefone}</small>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="v-nota">{[c.telefone_texto, c.email, ...(c.cidades ?? [])].filter(Boolean).join(' · ')}</p>
      )}
      {c.enderecos && <p className="v-nota">{[c.telefone_texto, c.email].filter(Boolean).join(' · ')}</p>}
    </section>
  )
}

// Folder oficial em PDF: abre no celular ou vai direto para o cliente (WhatsApp, e-mail) pelo menu de compartilhar.
async function enviarFolder(url: string, nome: string, avisar: (t: string) => void) {
  const endereco = new URL(url, location.origin).href
  const titulo = `Folder ${nome}`
  try {
    if (navigator.canShare) {
      const r = await fetch(url)
      const arquivo = new File([await r.blob()], `Folder ${nome}.pdf`, { type: 'application/pdf' })
      if (navigator.canShare({ files: [arquivo] })) {
        await navigator.share({ files: [arquivo], title: titulo })
        return
      }
    }
    if (navigator.share) {
      await navigator.share({ title: titulo, url: endereco })
      return
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') return
  }
  await navigator.clipboard?.writeText(endereco)
  avisar('Link do folder copiado')
}

function CartaoFolder({ url, nome, logo }: { url: string; nome: string; logo?: string }) {
  const [aviso, definirAviso] = useState('')
  const avisar = (t: string) => {
    definirAviso(t)
    setTimeout(() => definirAviso(''), 2200)
  }
  return (
    <div className="v-folder">
      <span className="v-material-icone" aria-hidden="true">
        PDF
      </span>
      <div className="v-folder-texto">
        <small>Folder oficial</small>
        <strong>{nome}</strong>
        {logo && <img src={logo} alt="" />}
      </div>
      <div className="v-folder-acoes">
        <a className="v-botao secundario" href={url} target="_blank" rel="noopener">
          Abrir
        </a>
        <button type="button" className="v-botao destaque" onClick={() => enviarFolder(url, nome, avisar)}>
          Enviar
        </button>
      </div>
      {aviso && (
        <span className="v-folder-aviso" role="status">
          {aviso}
        </span>
      )}
    </div>
  )
}

function CartaoServico({ item }: { item: ResumoItem }) {
  return (
    <a className="v-servico" href={`#/item/${item.id}`} role="listitem">
      <div className="v-servico-foto">
        {item.imagem ? <img src={item.imagem} alt="" loading="lazy" /> : <Placa marca={item.empresa_nome} />}
      </div>
      <div className="v-servico-texto">
        <strong>{item.nome}</strong>
        {item.resumo && <p>{item.resumo}</p>}
        <span className="v-servico-mais">Ver detalhes →</span>
      </div>
    </a>
  )
}

// Empresa de serviços (poucos itens): cada área abre com foto e texto do folder, e os serviços correm para o lado.
function ServicosDaEmpresa({ empresa }: { empresa: EmpresaInicio }) {
  const [itens, definir] = useState<ResumoItem[] | null>(null)
  useEffect(() => {
    vitrine.buscar({ empresa: empresa.empresa }).then((r) => definir(r.itens), () => definir([]))
  }, [empresa.empresa])
  if (!itens) return <Carregando linhas={2} />
  const areas = [...new Set(itens.map((i) => i.area || 'Serviços'))]
  const detalhe = (area: string) => empresa.perfil.areas?.find((a) => a.nome.toLowerCase() === area.toLowerCase())
  return (
    <>
      {areas.map((area, n) => {
        const d = detalhe(area)
        const daArea = itens.filter((i) => (i.area || 'Serviços') === area)
        return (
          <section key={area} className="v-area-servicos">
            <div className="v-area-cabeca">
              <span className="v-area-numero">{String(n + 1).padStart(2, '0')}</span>
              <h2>{area}</h2>
              <small>
                {daArea.length} {daArea.length === 1 ? 'serviço' : 'serviços'}
              </small>
            </div>
            {d && (
              <div className="v-area-intro">
                {d.imagem && <img src={d.imagem} alt="" loading="lazy" />}
                <p>{d.texto}</p>
              </div>
            )}
            <div className="v-trilho v-trilho-servicos" role="list">
              {daArea.map((i) => (
                <CartaoServico key={i.id} item={i} />
              ))}
            </div>
          </section>
        )
      })}
    </>
  )
}

function Etapas({ titulo, texto, etapas }: { titulo?: string; texto?: string; etapas: string[][] }) {
  return (
    <section className="v-etapas-sec">
      <h2 className="v-secao">Como trabalhamos</h2>
      {titulo && <h3 className="v-titulo-sec">{titulo}</h3>}
      {texto && <p className="v-texto-sec">{texto}</p>}
      <ol className="v-etapas">
        {etapas.map(([t, x], n) => (
          <li key={t}>
            <span>{String(n + 1).padStart(2, '0')}</span>
            <strong>{t}</strong>
            <small>{x}</small>
          </li>
        ))}
      </ol>
    </section>
  )
}

function TelaEmpresa({ empresa: id }: { empresa: Empresa }) {
  const { dados, erro } = useInicio()
  useEffect(() => {
    document.title = `${NOMES[id]} — Grupo Teagá`
  }, [id])
  if (erro) return <Erro mensagem={erro} />
  if (!dados) return <Carregando linhas={3} />
  const e = dados.empresas.find((x) => x.empresa === id)
  if (!e) return <Erro mensagem="Empresa não encontrada." />
  const p = e.perfil
  const marcas = p.marcas ?? []
  return (
    <>
      <section className="v-empresa-hero">
        {e.imagem && <img src={e.imagem} alt="" />}
        <div className="v-empresa-hero-texto">
          <img className="v-empresa-logo" src={LOGOS[e.empresa]} alt={e.nome} />
          {p.frase && <h1>{p.frase}</h1>}
          {p.chamada && <p>{p.chamada}</p>}
        </div>
      </section>
      {p.numeros && p.numeros.length > 0 && (
        <dl className="v-faixa-numeros" data-quantos={p.numeros.length}>
          {p.numeros.map(([valor, rotulo]) => (
            <div key={rotulo}>
              <dd>{valor}</dd>
              <dt>{rotulo}</dt>
            </div>
          ))}
        </dl>
      )}
      <main className="v-pagina">
        {p.sobre && <p className="v-descricao">{p.sobre}</p>}
        {p.folder && <CartaoFolder url={p.folder} nome={e.nome} />}

        {marcas.length > 0 && (
          <section>
            <h2 className="v-secao">Marcas que distribuímos</h2>
            <div className="v-grade-marcas">
              {marcas.map((m) => {
                const n = e.areas.find((a) => a.area.toLowerCase() === m.nome.toLowerCase())?.itens ?? 0
                return (
                  <a key={m.nome} href={linkDaBusca({ empresa: e.empresa, marca: m.nome })}>
                    <div className="v-logo-marca">
                      <img src={m.logo} alt={m.nome} loading="lazy" />
                    </div>
                    <small>{m.frase}</small>
                    {n > 0 && (
                      <em>
                        {n.toLocaleString('pt-BR')} {n === 1 ? 'item' : 'itens'} →
                      </em>
                    )}
                  </a>
                )
              })}
            </div>
          </section>
        )}

        {!marcas.length && e.itens > 0 && e.itens <= 30 && <ServicosDaEmpresa empresa={e} />}

        {e.areas.length > 0 && !marcas.length && e.itens > 30 && (
          <section>
            <h2 className="v-secao">O que fazemos</h2>
            <div className="v-grade-areas">
              {e.areas.map((a) => (
                <a key={a.area} className="v-area" href={linkDaBusca({ empresa: e.empresa, area: a.area })}>
                  <div className="v-area-foto">
                    <CapaDaArea empresa={e} area={a.area} imagem={a.imagem} />
                  </div>
                  <strong>{a.area}</strong>
                  <small>
                    {a.itens.toLocaleString('pt-BR')} {a.itens === 1 ? 'item' : 'itens'}
                  </small>
                </a>
              ))}
            </div>
          </section>
        )}

        {e.itens > 30 && (
          <a className="v-botao secundario largo" href={linkDaBusca({ empresa: e.empresa })}>
            Ver todos os {e.itens.toLocaleString('pt-BR')} itens da {e.nome}
          </a>
        )}

        {p.processo && p.processo.length > 0 && (
          <Etapas titulo={p.processo_titulo} texto={p.processo_texto} etapas={p.processo} />
        )}

        {p.diferenciais && p.diferenciais.length > 0 && (
          <section>
            <h2 className="v-secao">Por que a {e.nome}</h2>
            {p.diferenciais_titulo && <h3 className="v-titulo-sec">{p.diferenciais_titulo}</h3>}
            <div className="v-diferenciais" data-longo={p.diferenciais.some(([, x]) => x.length > 40) || undefined}>
              {p.diferenciais.map(([t, x]) => (
                <div key={t}>
                  <strong>{t}</strong>
                  <small>{x}</small>
                </div>
              ))}
            </div>
          </section>
        )}

        {(p.destaques ?? []).map((d) => (
          <section key={d.titulo}>
            <h2 className="v-secao">{d.titulo}</h2>
            {d.texto && <h3 className="v-titulo-sec">{d.texto}</h3>}
            <div className="v-blocos">
              {d.itens.map((x) => (
                <article key={x.titulo}>
                  <strong>{x.titulo}</strong>
                  <p>{x.texto}</p>
                </article>
              ))}
            </div>
          </section>
        ))}

        {p.manifesto && (
          <section className="v-manifesto">
            <span aria-hidden="true">“</span>
            {p.manifesto.texto.map((t) => (
              <p key={t}>{t}</p>
            ))}
            <strong>
              {e.nome}: <em>{p.manifesto.titulo}</em>
            </strong>
          </section>
        )}

        <Contatos empresa={e} />
        <p className="v-assinatura">Uma empresa do Grupo Teagá</p>
      </main>
    </>
  )
}

// Cabeçalho da busca por marca: logo, o que a marca faz e as linhas de produto.
function CabecaDaMarca({ nome }: { nome: string }) {
  const { dados } = useInicio()
  const m = marcaDoGrupo(dados, nome)
  if (!m) return null
  return (
    <section className="v-cabeca-marca">
      <LogoDaMarca marca={m} />
      <p className="v-cabeca-marca-frase">{m.frase}</p>
      <p>{m.sobre}</p>
      {m.linhas.length > 0 && (
        <div className="v-trilho">
          {m.linhas.map((l) => (
            <div key={l.nome} className="v-area">
              <div className="v-area-foto">{l.imagem ? <img src={l.imagem} alt="" loading="lazy" /> : <Placa marca={l.nome} />}</div>
              <strong>{l.nome}</strong>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

// ---------- Início ----------

// Abertura institucional: quem é o Grupo Teagá (texto do folder do grupo), os números e as cinco empresas na ordem
// em que nasceram. Cada empresa abre a página dela.
function BlocoDoGrupo({ grupo }: { grupo?: Grupo }) {
  if (!grupo) return <section className="v-grupo v-grupo-vazio" aria-hidden="true" />
  return (
    <section className="v-grupo" aria-labelledby="v-grupo-titulo">
      <div className="v-grupo-conteudo">
        <p className="v-sobretitulo">{grupo.nome ?? 'Grupo Teagá'} · Sobre nós</p>
        <h1 id="v-grupo-titulo">{grupo.titulo}</h1>
        {grupo.sobre && <p className="v-grupo-sobre">{grupo.sobre}</p>}
        {grupo.numeros && grupo.numeros.length > 0 && (
          <dl className="v-grupo-numeros">
            {grupo.numeros.map(([valor, rotulo]) => (
              <div key={rotulo}>
                <dd>{valor}</dd>
                <dt>{rotulo}</dt>
              </div>
            ))}
          </dl>
        )}
        {grupo.historia && grupo.historia.length > 0 && (
          <>
            <p className="v-grupo-cadeia">{grupo.cadeia_titulo}</p>
            <ol className="v-linha-tempo">
              {grupo.historia.map((h) => (
                <li key={h.empresa}>
                  <a href={`#/empresa/${h.empresa}`}>
                    <small>{h.rotulo}</small>
                    <img src={LOGOS[h.empresa]} alt={NOMES[h.empresa]} />
                    <span>{h.atuacao}</span>
                  </a>
                </li>
              ))}
            </ol>
          </>
        )}
        {grupo.slogan && <p className="v-grupo-slogan">{grupo.slogan}</p>}
      </div>
    </section>
  )
}

function TelaInicio() {
  const { dados, erro } = useInicio()

  const comItens = dados?.empresas.filter((e) => e.itens > 0) ?? []
  const emBreve = dados?.empresas.filter((e) => e.itens === 0) ?? []
  const total = comItens.reduce((s, e) => s + e.itens, 0)
  const folders = dados?.folders ?? []
  // Catálogo e folder são a mesma peça: empresa com folder não repete o catálogo dela.
  const comFolder = new Set(folders.map((f) => f.empresa))
  const materiais = dados?.materiais.filter((m) => !comFolder.has(m.empresa)) ?? []

  return (
    <>
      <CartaoInventario />
      {!erro && <BlocoDoGrupo grupo={dados?.grupo} />}

      <section className="v-hero">
        <div className="v-hero-conteudo">
          <p className="v-sobretitulo">Portfólio do Grupo Teagá</p>
          <h2>
            Automação, distribuição e engenharia <span>num só lugar.</span>
          </h2>
          <CampoBusca q="" grande />
          {dados && dados.marcas.some((m) => m.itens > 0) && (
            <div className="v-sugestoes">
              {/* todas as marcas com produto, na ordem do grupo; a fila corre para o lado no celular */}
              {dados.marcas
                .filter((m) => m.itens > 0)
                .map((m) => (
                  <a key={m.nome} href={linkDaMarca(m)}>
                    {m.nome}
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
                    <a className="v-empresa-capa" href={`#/empresa/${e.empresa}`}>
                      {e.imagem && <img src={e.imagem} alt="" loading="lazy" />}
                      <div className="v-empresa-capa-texto">
                        <img className="v-empresa-logo" src={LOGOS[e.empresa]} alt={e.nome} />
                        <p>{e.perfil.frase ?? ''}</p>
                        <span className="v-empresa-cta">
                          Ver {e.itens.toLocaleString('pt-BR')} {e.itens === 1 ? 'item' : 'itens'} →
                        </span>
                      </div>
                    </a>
                    {e.perfil.marcas && e.perfil.marcas.length > 0 && (
                      <div className="v-trilho" role="list">
                        {e.perfil.marcas.map((m) => (
                          <a
                            key={m.nome}
                            role="listitem"
                            className="v-area v-area-marca"
                            href={linkDaBusca({ empresa: e.empresa, marca: m.nome })}
                          >
                            <div className="v-area-foto">
                              <LogoDaMarca marca={m} />
                            </div>
                          </a>
                        ))}
                      </div>
                    )}
                    {!e.perfil.marcas?.length && e.areas.length > 1 && (
                      <div className="v-trilho" role="list">
                        {e.areas.map((a) => (
                          <a
                            key={a.area}
                            role="listitem"
                            className="v-area"
                            href={linkDaBusca({ empresa: e.empresa, area: a.area })}
                          >
                            <div className="v-area-foto">
                              <CapaDaArea empresa={e} area={a.area} imagem={a.imagem} />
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
                    <img key={e.empresa} src={LOGOS[e.empresa]} alt={e.nome} title={e.perfil.frase} />
                  ))}
                </div>
              )}
            </section>

            {(materiais.length > 0 || folders.length > 0) && (
              <section>
                <h2 className="v-secao">Catálogos para enviar</h2>
                <div className="v-materiais">
                  {folders.map((f) => (
                    <CartaoFolder key={f.url} url={f.url} nome={f.nome} />
                  ))}
                  {materiais.map((m) => (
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

            {dados.marcas.length > 0 && (
              <section>
                <h2 className="v-secao">Por marca</h2>
                <div className="v-grade-marcas v-por-marca">
                  {dados.marcas.map((m) => (
                    <a key={m.nome} href={linkDaMarca(m)}>
                      <LogoDaMarca marca={m} />
                      <strong>{m.nome}</strong>
                      <small>{m.frase}</small>
                      <em>
                        {m.pagina
                          ? 'Ver a empresa →'
                          : m.itens > 0
                            ? `${m.itens.toLocaleString('pt-BR')} ${m.itens === 1 ? 'item' : 'itens'} →`
                            : 'Conhecer a marca →'}
                      </em>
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

// Famílias da marca (do Omie, a da Autho VP quando as bases divergem): etiquetas que correm para o lado.
function FamiliasDaMarca({ marca, atual, q }: { marca: string; atual: string; q: string }) {
  const [familias, definir] = useState<Familia[]>([])
  useEffect(() => {
    let vivo = true
    vitrine.familias(marca).then((f) => vivo && definir(f), () => vivo && definir([]))
    return () => {
      vivo = false
    }
  }, [marca])
  if (familias.length < 2) return null
  return (
    <nav className="v-familias" aria-label={`Famílias de ${marca}`}>
      <a className={!atual ? 'ativa' : ''} href={linkDaBusca({ q, marca })}>
        Todas
      </a>
      {familias.map((f) => (
        <a
          key={f.familia}
          className={atual === f.familia ? 'ativa' : ''}
          href={linkDaBusca({ q, marca, familia: f.familia })}
          aria-current={atual === f.familia ? 'true' : undefined}
        >
          {f.nome} <small>{f.itens.toLocaleString('pt-BR')}</small>
        </a>
      ))}
    </nav>
  )
}

function TelaBusca({
  q,
  empresa,
  marca,
  area,
  familia,
}: {
  q: string
  empresa: string
  marca: string
  area: string
  familia: string
}) {
  const [paginas, definirPaginas] = useState<Busca[]>([])
  const [erro, definirErro] = useState('')
  const [carregando, definirCarregando] = useState(true)
  const inicio = useInicio()

  // Marca de dentro de uma empresa (Braupack e Joloda, na B&S): os itens levam a marca da empresa, então a busca vai
  // pela palavra da marca dentro dela. Espera a abertura (pedida uma vez por visita); se ela falhar, busca pela marca.
  const esperando = Boolean(marca) && !inicio.dados && !inicio.erro
  const busca = marcaDoGrupo(inicio.dados, marca)?.busca
  const dona = marcaDoGrupo(inicio.dados, marca)?.empresa
  const filtro = useMemo(
    () =>
      busca
        ? { q: [q, busca].filter(Boolean).join(' '), empresa: dona, area }
        : { q, empresa, marca, area, familia },
    [busca, dona, q, empresa, marca, area, familia],
  )

  useEffect(() => {
    if (esperando) return
    let vivo = true
    definirPaginas([])
    definirErro('')
    definirCarregando(true)
    vitrine
      .buscar(filtro)
      .then((r) => vivo && definirPaginas([r]), (e: Error) => vivo && definirErro(e.message))
      .finally(() => vivo && definirCarregando(false))
    return () => {
      vivo = false
    }
  }, [filtro, esperando])

  const ultima = paginas[paginas.length - 1]
  const itens = paginas.flatMap((p) => p.itens)
  const mais = () => {
    definirCarregando(true)
    vitrine
      .buscar({ ...filtro, pagina: ultima.pagina + 1 })
      .then((r) => definirPaginas((ps) => [...ps, r]), (e: Error) => definirErro(e.message))
      .finally(() => definirCarregando(false))
  }

  // Cada filtro aplicado vira uma etiqueta; tocar nela tira só aquele filtro.
  const filtros: { rotulo: string; sem: Record<string, string> }[] = []
  if (empresa) filtros.push({ rotulo: NOMES[empresa as Empresa] ?? empresa, sem: { q, marca, area, familia } })
  if (area) filtros.push({ rotulo: area, sem: { q, empresa, marca, familia } })
  if (marca) filtros.push({ rotulo: marca, sem: { q, empresa, area } })
  if (q) filtros.push({ rotulo: `“${q}”`, sem: { empresa, marca, area, familia } })

  return (
    <main className="v-pagina">
      {marca && <CabecaDaMarca nome={marca} />}
      {marca && !busca && <FamiliasDaMarca marca={marca} atual={familia} q={q} />}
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
  const codigo = item.codigo_catalogo || item.codigo
  const titulo = `${nomeLegivel(item.nome)}${codigo ? ` (${codigo})` : ''} · ${item.empresa_nome}`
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
      {/* no computador: galeria à esquerda (fica parada) e título, código, ações e especificações à direita */}
      <div className="v-item-grade">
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
          {item.codigo_catalogo && (
            <p className="v-nota">
              Código do catálogo {item.marca}: <code>{item.codigo_catalogo}</code>
            </p>
          )}
          {item.empresa === 'autho' && <FaixaEstoque codigo={item.codigo} />}
          <AtalhoDoAssistente codigo={item.codigo} nome={nomeLegivel(item.nome)} />
          {item.etiqueta && <p className="v-etiqueta">{item.etiqueta}</p>}

          {/* celular: barra fixa embaixo, ao alcance do polegar; computador: botões na coluna, logo abaixo do título */}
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
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Mostrar em tela cheia ao cliente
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
        </div>
      </div>

      <div className="v-pagina v-item-relacionados">
        <Relacionados item={item} />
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
  const sessao = useSessao()
  const q = rota.tela === 'busca' ? rota.q : ''
  const perfil = sessao.estado === 'dentro' ? sessao.perfil : null
  const grupo =
    rota.tela === 'bolso' ? grupoDaTela(rota.aba, rota.codigo, perfil) : rota.tela === 'pedidos' || rota.tela === 'assistente' ? rota.tela : 'portfolio'
  const titulo = rota.tela === 'entrar' ? 'Entrar' : NOMES_DOS_GRUPOS[grupo]
  // abas embaixo só para quem entrou; somem na ficha do produto, que tem a barra "Enviar ao cliente"
  const comAbas = sessao.estado === 'dentro' && rota.tela !== 'item' && rota.tela !== 'entrar'
  useEffect(() => {
    if (rota.tela === 'bolso' || rota.tela === 'pedidos' || rota.tela === 'assistente') document.title = `${titulo} — Grupo Teagá`
    else if (rota.tela !== 'item' && rota.tela !== 'empresa') document.title = 'Portfólio — Grupo Teagá'
  }, [rota, titulo])
  useEffect(() => {
    document.body.classList.toggle('b-com-abas', comAbas)
  }, [comAbas])
  return (
    <>
      <Topo q={q} comBusca={rota.tela === 'busca'} voltar={(rota.tela !== 'inicio' && rota.tela !== 'bolso' && rota.tela !== 'assistente') || (rota.tela === 'bolso' && temVolta(rota.aba, rota.codigo))} titulo={titulo} />
      {rota.tela === 'entrar' && <TelaEntrar />}
      {rota.tela === 'bolso' && (
        <ComLogin key={rota.aba} aba={rota.aba}>
          {!temVolta(rota.aba, rota.codigo) && <TrocaDoGrupo grupo={grupo} aba={rota.aba} caminho={rota.codigo} />}
          <Suspense fallback={<Carregando />}>
            {rota.aba === 'dre' && <TelaDre />}
            {rota.aba === 'orcamento' && <TelaOrcamento caminho={rota.codigo} />}
            {rota.aba === 'metas' && <TelaMetas />}
            {rota.aba === 'vendas' && <TelaVendas />}
            {rota.aba === 'estoque' && <TelaEstoque codigo={rota.codigo} vista={perfil && (pedidosAParte(perfil) || perfil.assistente?.so_tecnico) ? 'chegar' : undefined} />}
            {rota.aba === 'comites' && <TelaComites caminho={rota.codigo} />}
            {rota.aba === 'inventario' && <TelaInventario caminho={rota.codigo} />}
          </Suspense>
        </ComLogin>
      )}
      {rota.tela === 'pedidos' && (
        <ComLogin aba="estoque">
          <Suspense fallback={<Carregando />}>
            <TelaEstoque vista="pedidos" />
          </Suspense>
        </ComLogin>
      )}
      {rota.tela === 'assistente' && (
        <ComLoginDoAssistente>
          <Suspense fallback={<Carregando />}>
            <TelaAssistente />
          </Suspense>
        </ComLoginDoAssistente>
      )}
      {rota.tela === 'inicio' && <TelaInicio />}
      {rota.tela === 'busca' && <TelaBusca q={rota.q} empresa={rota.empresa} marca={rota.marca} area={rota.area} familia={rota.familia} />}
      {rota.tela === 'item' && <TelaItem key={rota.id} id={rota.id} />}
      {rota.tela === 'empresa' && <TelaEmpresa key={rota.empresa} empresa={rota.empresa} />}
      {rota.tela !== 'assistente' && (
        <footer className={`v-rodape${rota.tela === 'item' ? ' com-barra' : ''}`}>
          Grupo Teagá · Inteligência aplicada; indústria conectada.
        </footer>
      )}
      {comAbas && <Abas atual={grupo} />}
    </>
  )
}
