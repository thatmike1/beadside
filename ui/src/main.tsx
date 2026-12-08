// entry: react-query provider around the board

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { App } from './app'
import { queryClient } from './query'
import '@fontsource-variable/parkinsans'
import '@fontsource-variable/figtree'
import '@fontsource-variable/jetbrains-mono'
import './styles.css'
import './styles/toast.css'
import './styles/writes.css'
import './styles/loose-ends.css'
import './styles/grain.css'
import './styles/front.css'
import './styles/search.css'
import './styles/settings.css'
import './styles/wait-chart.css'
import './styles/motion.css'
import './styles/squircle.css'
import './styles/round1-fixes.css'
import './styles/dark.css'
import './styles/quiet.css'
// applies the stored settings to the root before the first paint
import './settings'

const root = document.getElementById('root')
if (!root) throw new Error('no #root in index.html')

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
)
