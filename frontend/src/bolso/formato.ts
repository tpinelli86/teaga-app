// Números como o financeiro manda (texto decimal) e como a tela mostra (pt-BR).

export type Valor = string | number | null | undefined

export const num = (v: Valor) => (v === null || v === undefined || v === '' ? null : Number(v))

const inteiro = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 })
const uma = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const duas = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// R$ 2,84 mi · R$ 412 mil · R$ 950
export function moeda(v: Valor) {
  const n = num(v)
  if (n === null || Number.isNaN(n)) return '—'
  const a = Math.abs(n)
  const sinal = n < 0 ? '−' : ''
  if (a >= 1e9) return `${sinal}R$ ${duas.format(a / 1e9)} bi`
  if (a >= 1e6) return `${sinal}R$ ${duas.format(a / 1e6)} mi`
  if (a >= 1e4) return `${sinal}R$ ${inteiro.format(a / 1e3)} mil`
  return `${sinal}R$ ${inteiro.format(a)}`
}

// Para tabelas: em milhares, custo entre parênteses fica a cargo de quem chama
export const mil = (v: Valor) => {
  const n = num(v)
  return n === null ? '—' : inteiro.format(n / 1000)
}

export const moedaCheia = (v: Valor) => {
  const n = num(v)
  return n === null ? '—' : `R$ ${duas.format(n)}`
}

// 0,314 → 31,4%
export const pct = (v: Valor) => {
  const n = num(v)
  return n === null ? '—' : `${uma.format(n * 100)}%`
}

export const pctSinal = (v: Valor) => {
  const n = num(v)
  return n === null ? '—' : `${n > 0 ? '+' : n < 0 ? '−' : ''}${uma.format(Math.abs(n) * 100)}%`
}

// pontos percentuais já vêm em p.p. (−1,2)
export const pp = (v: Valor) => {
  const n = num(v)
  return n === null ? '—' : `${n > 0 ? '+' : n < 0 ? '−' : ''}${uma.format(Math.abs(n))} p.p.`
}

export const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
export const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

// "2026-11" ⇄ {ano, mes}
export const competencia = (ano: number, mes: number) => `${ano}-${String(mes).padStart(2, '0')}`
export function somarMes(comp: string, delta: number) {
  const [a, m] = comp.split('-').map(Number)
  const d = new Date(a, m - 1 + delta, 1)
  return competencia(d.getFullYear(), d.getMonth() + 1)
}
export function nomeDoMes(comp: string) {
  const [a, m] = comp.split('-').map(Number)
  return `${MESES[m - 1]} ${a}`
}
export const mesAtual = () => {
  const d = new Date()
  return competencia(d.getFullYear(), d.getMonth() + 1)
}

// "2026-11-28T09:00:00Z" → "hoje às 06:00" · "27/11 às 22:10"
export function quando(iso: string | null | undefined) {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  // sempre no horário de Brasília, seja qual for o fuso do aparelho
  const fuso = 'America/Sao_Paulo'
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: fuso })
  const dia = (x: Date) => x.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: fuso })
  if (dia(d) === dia(new Date())) return `hoje às ${hora}`
  return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: fuso })} às ${hora}`
}

export const iniciais = (nome: string) =>
  nome
    .split(/[\s·]+/)
    .filter((p) => /^[A-Za-zÀ-ÿ]/.test(p))
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('')
