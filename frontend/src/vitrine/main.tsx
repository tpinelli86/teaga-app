import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/ubuntu/400.css'
import '@fontsource/ubuntu/500.css'
import '@fontsource/ubuntu/700.css'
import './vitrine.css'
import '../bolso/bolso.css'
import { iniciarSessao } from '../bolso/sessao'
import { Vitrine } from './Vitrine'

// Sem sinal na visita: o aparelho guarda o que já foi visto (ver public/portfolio/sw.js).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('/portfolio/sw.js', { scope: '/portfolio/' }).catch(() => undefined)
}

// Login Microsoft do Financeiro no bolso (some sem configuração: o app continua só portfólio)
iniciarSessao()

createRoot(document.getElementById('vitrine')!).render(
  <StrictMode>
    <Vitrine />
  </StrictMode>,
)
