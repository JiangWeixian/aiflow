import { createRoot } from 'react-dom/client'
import browser from 'webextension-polyfill'

import { CommandPalette } from './components/command-palette'

import './views/style.css'

const container = document.createElement('div')
const root = document.createElement('div')
const style = document.createElement('link')
const shadow = container.attachShadow({
  mode: __DEV__ ? 'open' : 'closed',
})

container.id = 'aiflow'
style.rel = 'stylesheet'
style.href = browser.runtime.getURL('dist/contentScripts/style.css')
shadow.append(style, root)
document.body.appendChild(container)
createRoot(root).render(<CommandPalette />)
