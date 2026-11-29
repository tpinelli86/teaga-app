import { enderecoDe, useLeitura } from './leitura'
import { useSessao } from './sessao'

// Faixa de estoque na ficha do produto da Autho, só para quem entrou e tem a aba Estoque. Vem do financeiro com o login
// da pessoa; a consulta aberta do portfólio continua sem estoque. Só o que chega livre conta como promessa ao cliente.

type Ficha = {
  produtos: Record<string, { disponivel: number; por_base: { unidade: string; disponivel: number }[]; chega_livre: number; proxima_livre: string | null }>
}

const qtd = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })
const chave = (codigo: string) => codigo.toUpperCase().replace(/[^0-9A-Z]/g, '')

function dia(iso: string) {
  const [a, m, d] = iso.split('-')
  return a === String(new Date().getFullYear()) ? `${d}/${m}` : `${d}/${m}/${a.slice(2)}`
}

function Faixa({ codigo }: { codigo: string }) {
  const { dados, erro } = useLeitura<Ficha>(enderecoDe('app/bolso/estoque/fichas/', { codigos: codigo }))
  if (erro || !dados) return null
  const p = dados.produtos[chave(codigo)]
  const link = (
    <a href={`#/estoque/${encodeURIComponent(codigo)}`} className="b-faixa-link">
      ver estoque ›
    </a>
  )
  if (!p || (p.disponivel <= 0 && p.chega_livre <= 0))
    return (
      <p className="b-faixa vazia">
        <b>Sem estoque</b> · consultar Compras {p && link}
      </p>
    )
  const bases = p.por_base.length > 1 ? ` (${p.por_base.map((b) => `${b.unidade} ${qtd.format(b.disponivel)}`).join(', ')})` : ''
  return (
    <p className="b-faixa">
      {p.disponivel > 0 ? (
        <>
          <b>● {qtd.format(p.disponivel)} em estoque</b>
          {p.por_base.length === 1 ? ` em ${p.por_base[0].unidade}` : bases}
        </>
      ) : (
        <b>Sem estoque agora</b>
      )}
      {p.chega_livre > 0 && (
        <>
          <br />+{qtd.format(p.chega_livre)} {p.chega_livre === 1 ? 'livre chega' : 'livres chegam'}
          {p.proxima_livre ? ` em ${dia(p.proxima_livre)}` : ' (sem data)'}
        </>
      )}{' '}
      · {link}
    </p>
  )
}

export function FaixaEstoque({ codigo }: { codigo: string }) {
  const sessao = useSessao()
  if (sessao.estado !== 'dentro' || !sessao.perfil.abas.includes('estoque') || !codigo) return null
  return <Faixa codigo={codigo} />
}
