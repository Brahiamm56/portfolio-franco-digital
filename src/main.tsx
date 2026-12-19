import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { configureAws } from './galleries/awsClient'

configureAws()

// Kick off gallery data + lazy chunk in parallel immediately on public gallery routes
const currentPath = window.location.pathname.replace(/\/+$/, '') || '/'
if (currentPath.startsWith('/galeria/')) {
  const token = currentPath.split('/').filter(Boolean).at(-1) ?? ''
  if (token) {
    void import('./galleries/galleryStore').then((store) => store.prefetchPublishedGallery(token)).catch(() => undefined)
  }
  void import('./galleries/GalleryStudio').catch(() => undefined)
} else if (currentPath === '/galerias') {
  void import('./galleries/galleryStore').then((store) => store.listPublishedGalleries()).catch(() => undefined)
  void import('./galleries/GalleryStudio').catch(() => undefined)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
