import '@fontsource-variable/m-plus-1'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../ui/theme.css'
import { Characters } from './Characters'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Characters />
  </StrictMode>,
)
