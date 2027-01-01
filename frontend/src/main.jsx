import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { look } from './lib/look.js'
import { paint } from './lib/palette.js'
import './styles/index.css'

paint(look.get().colour)

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
