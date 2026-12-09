import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// Depois de um deploy novo, uma aba aberta ainda aponta para arquivos antigos
// (ex.: LiveHost-abc123.js) que não existem mais — o servidor devolve a página
// inicial no lugar e o carregamento da tela falha. Nesse caso recarrega UMA vez
// para pegar a versão nova (a trava evita loop de recarga).
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault()
  const KEY = 'uou:reloaded-after-deploy'
  const last = Number(sessionStorage.getItem(KEY) || 0)
  if (Date.now() - last > 30 * 1000) {
    sessionStorage.setItem(KEY, String(Date.now()))
    window.location.reload()
  }
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
