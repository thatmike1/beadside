// entry: react-query provider around the board

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { App } from './app'
import '@fontsource-variable/parkinsans'
import '@fontsource-variable/figtree'
import '@fontsource-variable/jetbrains-mono'
import './styles.css'
import './styles/grain.css'
import './styles/front.css'
import './styles/search.css'
import './styles/settings.css'
import './styles/motion.css'
// applies the stored settings to the root before the first paint
import './settings'

const client = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } },
})

const root = document.getElementById('root')
if (!root) throw new Error('no #root in index.html')

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
)
