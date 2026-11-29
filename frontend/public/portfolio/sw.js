// Portfólio aberto sem sinal: guarda as telas, as consultas e as imagens já vistas no aparelho.
// Telas e consultas: tenta a rede primeiro e, sem sinal, usa a última cópia. Imagens: usa a cópia se já tiver.
const VERSAO = 'portfolio-v2'

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(['/portfolio/'])))
  self.skipWaiting()
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((nomes) => Promise.all(nomes.filter((n) => n !== VERSAO).map((n) => caches.delete(n)))),
  )
  self.clients.claim()
})

const primeiroRede = async (pedido) => {
  const cache = await caches.open(VERSAO)
  try {
    const resposta = await fetch(pedido)
    if (resposta.ok) cache.put(pedido, resposta.clone())
    return resposta
  } catch (erro) {
    const guardada = await cache.match(pedido)
    if (guardada) return guardada
    throw erro
  }
}

const primeiroCache = async (pedido) => {
  const cache = await caches.open(VERSAO)
  const guardada = await cache.match(pedido)
  if (guardada) return guardada
  const resposta = await fetch(pedido)
  if (resposta.ok || resposta.type === 'opaque') cache.put(pedido, resposta.clone())
  return resposta
}

self.addEventListener('fetch', (e) => {
  const pedido = e.request
  if (pedido.method !== 'GET') return
  const url = new URL(pedido.url)
  // Financeiro no bolso: números com login nunca ficam no aparelho, nem a volta do login (?code=)
  if (url.searchParams.has('code') || url.pathname.startsWith('/api/financeiro/') || url.pathname.startsWith('/api/bolso/')) return
  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith('/api/vitrine/') || url.pathname.startsWith('/portfolio/') || pedido.mode === 'navigate') {
      e.respondWith(primeiroRede(pedido))
    } else if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/marca/')) {
      e.respondWith(primeiroCache(pedido))
    }
  } else if (pedido.destination === 'image') {
    e.respondWith(primeiroCache(pedido))
  }
})
