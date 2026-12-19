import { enderecoDe, useLeitura } from './leitura'
import { useSessao } from './sessao'
import './faixa.css'

// Faixa de estoque na ficha do produto da Autho, só para quem entrou e tem a aba Estoque. Vem do financeiro com o login
// da pessoa; a consulta aberta do portfólio continua sem estoque. Só o que chega livre conta como promessa ao cliente.

type Ficha = {
  produtos: Record<
    string,
    {
      disponivel: number
      por_base: { unidade: string; disponivel: number }[]
      chega_livre: number
      proxima_livre: string | null
    }
  >
  pedidos?: Record<string, { numero: string; cliente: string; situacao: string; data: string | null }[]>
}

// Os pedidos de venda em carteira com este produto (o vendedor vê os dele) e quando o item fica pronto.
function PedidosDoProduto({ pedidos }: { pedidos: NonNullable<Ficha['pedidos']>[string] }) {
  if (!pedidos.length) return null
  const quando = (p: (typeof pedidos)[number]) =>
    p.situacao === 'em_estoque'
      ? 'na Teagá'
      : p.situacao === 'nao_aprovada'
        ? 'compra não aprovada'
        : p.situacao === 'sem_compra' || p.situacao === 'parte'
          ? 'sem compra'
          : p.data
            ? `${p.situacao === 'atrasado' ? 'atrasado, previsto' : 'chega'} ${dia(p.data)}`
            : 'sem data'
  // o marcador repete as cores da tela de pedidos; o estado vai sempre escrito
  const tom = (s: string) =>
    s === 'em_estoque' ? 'verde' : s === 'atrasado' ? 'vermelho' : s === 'chega' ? 'azul' : s === 'nao_aprovada' ? 'ambar' : 'escuro'
  return (
    <ul className="f-pedidos">
      {pedidos.map((p) => (
        <li key={p.numero}>
          <i className={`f-ponto ${tom(p.situacao)}`} aria-hidden="true" />
          <a href={`#/estoque/pedido/${encodeURIComponent(p.numero)}`} className="b-faixa-link">
            Pedido {p.numero}
          </a>
          <span className="f-cliente">{p.cliente}</span>
          <span className={`f-quando${p.situacao === 'atrasado' ? ' atrasado' : ''}`}>{quando(p)}</span>
        </li>
      ))}
    </ul>
  )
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
  const pedidos = <PedidosDoProduto pedidos={dados.pedidos?.[chave(codigo)] ?? []} />
  const link = (
    <a href={`#/estoque/${encodeURIComponent(codigo)}`} className="b-faixa-link f-link">
      Ver estoque ›
    </a>
  )
  if (!p || (p.disponivel <= 0 && p.chega_livre <= 0))
    return (
      <div className="f-faixa">
        <div className="f-topo">
          <p className="f-saldo">
            <i className="f-ponto vazio" aria-hidden="true" />
            <b>Sem estoque</b>
            <span>consultar Compras</span>
          </p>
          {p && link}
        </div>
        {pedidos}
      </div>
    )
  const bases = p.por_base.length > 1 ? `(${p.por_base.map((b) => `${b.unidade} ${qtd.format(b.disponivel)}`).join(', ')})` : ''
  return (
    <div className="f-faixa">
      <div className="f-topo">
        <p className="f-saldo">
          <i className={`f-ponto ${p.disponivel > 0 ? 'verde' : 'vazio'}`} aria-hidden="true" />
          {p.disponivel > 0 ? (
            <>
              <b>{qtd.format(p.disponivel)} em estoque</b>
              <span>{p.por_base.length === 1 ? `em ${p.por_base[0].unidade}` : bases}</span>
            </>
          ) : (
            <b>Sem estoque agora</b>
          )}
        </p>
        {link}
      </div>
      {p.chega_livre > 0 && (
        <p className="f-chega">
          +{qtd.format(p.chega_livre)} {p.chega_livre === 1 ? 'livre chega' : 'livres chegam'}
          {p.proxima_livre ? ` em ${dia(p.proxima_livre)}` : ' (sem data)'}
        </p>
      )}
      {pedidos}
    </div>
  )
}

export function FaixaEstoque({ codigo }: { codigo: string }) {
  const sessao = useSessao()
  if (sessao.estado !== 'dentro' || !sessao.perfil.abas.includes('estoque') || !codigo) return null
  return <Faixa codigo={codigo} />
}
