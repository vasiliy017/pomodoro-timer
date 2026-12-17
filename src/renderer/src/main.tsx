import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import './styles/global.css'
import { parseRitualView } from '@shared/ritual'
import { Root } from './Root'

const root = document.getElementById('root')
if (!root) throw new Error('#root element is missing from index.html')

const view = parseRitualView(location.search)
if (view) document.documentElement.dataset.view = view

createRoot(root).render(
  <StrictMode>
    <Root view={view} />
  </StrictMode>
)
