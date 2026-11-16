import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import './theme/base.css'
import './theme/screens.css'
import './theme/garden-cards.css'
import App from './App'
import { createApi } from './store/api'
import { createGardenStore } from './store/garden'
import { loadStatic } from './data/static'

const store = createGardenStore({ api: createApi(), loadStatic: () => loadStatic() })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App store={store} />
    </BrowserRouter>
  </StrictMode>,
)
