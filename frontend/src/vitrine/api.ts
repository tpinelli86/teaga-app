// Consulta aberta do portfólio do grupo (sem login). Mesmo formato de /api/vitrine/ no Django.

export type Empresa = 'bes' | 'autho' | 'multh' | 'inthegra' | 'vallenge'

export type ResumoItem = {
  id: number
  empresa: Empresa
  empresa_nome: string
  tipo: 'solucao' | 'produto' | 'servico' | 'material'
  codigo: string
  nome: string
  marca: string
  area: string
  etiqueta: string
  imagem: string
  tem_ficha: boolean
  tem_video: boolean
  resumo?: string
}

export type Video = { titulo: string; youtube?: string; vimeo?: string }

export type DetalheItem = ResumoItem & {
  familia: string
  grupo: string
  descricao: string
  destaques: string[][]
  especificacoes: string[][]
  beneficios: string[]
  imagens: string[]
  videos: Video[]
  ficha_url: string
  datasheet_url: string
  datasheet_e_busca: boolean
  codigo_catalogo?: string
}

export type Marca = {
  nome: string
  logo: string
  frase: string
  sobre: string
  linhas: { nome: string; descricao: string; imagem: string }[]
}

export type Perfil = {
  frase?: string
  chamada?: string
  sobre?: string
  capa?: string
  numeros?: string[][]
  contato?: {
    whatsapp?: string
    email?: string
    telefone?: string
    telefone_texto?: string
    site?: string
    cidades?: string[]
    enderecos?: { cidade: string; endereco: string; telefone?: string }[]
  }
  marcas?: Marca[]
  folder?: string
  areas?: { nome: string; imagem: string; texto: string }[]
  manifesto?: { titulo: string; texto: string[] }
  processo?: string[][]
  processo_titulo?: string
  processo_texto?: string
  diferenciais?: string[][]
  diferenciais_titulo?: string
  destaques?: { titulo: string; texto?: string; itens: { titulo: string; texto: string }[] }[]
  orcamento?: string
}

export type Folder = { empresa: Empresa | ''; nome: string; url: string }

export type EmpresaInicio = {
  empresa: Empresa
  nome: string
  itens: number
  imagem: string
  perfil: Perfil
  areas: { area: string; itens: number; imagem: string }[]
}

// Marca da seção "Por marca": as 8 da Autho, depois B&S, Braupack e Joloda. `pagina` abre a página da empresa;
// `busca` é a palavra que acha os itens de uma marca de dentro da empresa (Braupack e Joloda, na B&S).
export type MarcaDoGrupo = Marca & { empresa: Empresa; itens: number; pagina?: string; busca?: string }

export type Grupo = {
  nome?: string
  slogan?: string
  titulo?: string
  sobre?: string
  numeros?: string[][]
  cadeia_titulo?: string
  historia?: { empresa: Empresa; rotulo: string; atuacao: string }[]
}

export type Inicio = {
  grupo?: Grupo
  empresas: EmpresaInicio[]
  marcas: MarcaDoGrupo[]
  materiais: ResumoItem[]
  folders?: Folder[]
}

export type Familia = { familia: string; nome: string; itens: number }

export type Busca = { total: number; pagina: number; paginas: number; itens: ResumoItem[] }

async function ler<T>(caminho: string): Promise<T> {
  const r = await fetch(caminho, { headers: { Accept: 'application/json' } })
  if (!r.ok) throw new Error(r.status === 404 ? 'Item não encontrado.' : 'Não foi possível carregar agora.')
  return r.json() as Promise<T>
}

let inicioGuardado: Promise<Inicio> | null = null

export const vitrine = {
  // A abertura serve várias telas (empresa, marca): pede uma vez por visita.
  inicio: () => {
    inicioGuardado ??= ler<Inicio>('/api/vitrine/').catch((e: Error) => {
      inicioGuardado = null
      throw e
    })
    return inicioGuardado
  },
  item: (id: number) => ler<DetalheItem>(`/api/vitrine/itens/${id}/`),
  familias: (marca: string) =>
    ler<{ familias: Familia[] }>(`/api/vitrine/familias/?marca=${encodeURIComponent(marca)}`).then((r) => r.familias),
  buscar: (filtros: {
    q?: string
    empresa?: string
    marca?: string
    area?: string
    familia?: string
    pagina?: number
  }) => {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries(filtros)) if (v) p.set(k, String(v))
    return ler<Busca>(`/api/vitrine/busca/?${p}`)
  },
}
