import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { RiDownloadLine } from 'react-icons/ri'
import loginBackground from '../assets/projects/hercules/01.webp'
import francoLogo from '../assets/franco-digital-logo.png'
import francoPortrait from '../assets/franco-acuna-portrait.jpg'
import { isAdminSession, signInAdmin, signOut } from './awsAuth'
import { isAwsConfigured } from './awsClient'
import {
  addGalleryPhotos,
  backfillMissingThumbnails,
  cleanPhotoFilename,
  createGallery,
  deleteGallery,
  galleryShareUrl,
  getCachedPublishedGalleries,
  getCachedPublishedGallery,
  getPublishedGallery,
  listPublishedGalleries,
  listGalleries,
  prefetchPublishedGallery,
  refreshGalleryPhotosForExport,
  saveGalleryPhotoSelections,
  setAllGalleryPhotosWatermark,
  setGalleryCoverPhoto,
  setGalleryStatus,
  setPhotoWatermark,
  setPhotoDownload,
  setAllGalleryPhotosDownload,
  uploadGalleryCoverPhoto,
  usingDemoGalleryStore,
  type PhotoGallery,
  type GalleryPhoto,
  type PublicPhotoGallery,
  type PublishedGalleryLink,
} from './galleryStore'
import {
  createImageLoadQueue,
  getGalleryHint,
  getMemoryThumbUrl,
  loadCachedThumbUrl,
  renderProtectedWatermarkBlob,
  saveThumbFromImageElement,
  type ImageLoadQueue,
} from './photoCache'
import './GalleryStudio.css'

const whatsappPhone = '5493624080801'
const maxPhotoSize = 6 * 1024 * 1024

const currency = new Intl.NumberFormat('es-AR', {
  style: 'currency',
  currency: 'ARS',
  maximumFractionDigits: 0,
})

function extractErrorMessage(cause: unknown, fallback: string): string {
  if (!cause) return fallback
  if (cause instanceof Error) return cause.message
  if (typeof cause === 'object' && cause !== null) {
    const obj = cause as Record<string, unknown>
    if (typeof obj.message === 'string' && obj.message) return obj.message
    if (typeof obj.error === 'string' && obj.error) return obj.error
    if (typeof obj.details === 'string' && obj.details) return obj.details
  }
  if (typeof cause === 'string' && cause) return cause
  return fallback
}

function WhatsAppLogo({ className = '' }: { className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.272-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z" /></svg>
}

function ReiconCart({ className = '' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6.299 5h14.192a1 1 0 0 1 .958 1.303l-2.057 6.172a2 2 0 0 1-1.897 1.365H8.384m-2.085-8.84L5.342 3.522A1 1 0 0 0 4.385 3H2.5m3.799 2l2.302 9.208a2 2 0 0 0 1.897 1.365h8.924M9.5 19a1.5 1.5 0 1 1-3 0a1.5 1.5 0 0 1 3 0Zm10 0a1.5 1.5 0 1 1-3 0a1.5 1.5 0 0 1 3 0Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function PhotoMark() {
  return <span className="photo-mark" aria-hidden="true"><i /><i /><i /><i /></span>
}

function PhotoWatermark({ variant = 'grid' }: { variant?: 'grid' | 'cart' | 'lightbox' }) {
  return (
    <div className={`gallery-photo-watermark gallery-photo-watermark--${variant}`} aria-hidden="true">
      <span className="gallery-photo-watermark__frosted" />
      <span className="gallery-photo-watermark__lines" />
      <span className="gallery-photo-watermark__badge">© FRANCO DIGITAL</span>
    </div>
  )
}

function WatermarkToggleControl({
  hasWatermark,
  onChange,
  onApplyAll,
  totalPhotos,
  watermarkedCount,
}: {
  hasWatermark: boolean
  onChange: (enabled: boolean) => void
  onApplyAll?: (enabled: boolean) => void
  totalPhotos?: number
  watermarkedCount?: number
}) {
  return (
    <div className="gallery-watermark-panel">
      <div className="gallery-watermark-panel__main">
        <label className="gallery-watermark-checkbox">
          <input
            type="checkbox"
            checked={hasWatermark}
            onChange={(e) => onChange(e.target.checked)}
          />
          <span className="gallery-watermark-checkbox__box" aria-hidden="true">
            {hasWatermark ? '✓' : ''}
          </span>
          <span className="gallery-watermark-checkbox__label">
            <strong>Marca de agua</strong>
            <small>{hasWatermark ? 'Con marca de agua (Franco Digital)' : 'Sin marca de agua (foto limpia)'}</small>
          </span>
        </label>

        <div className="gallery-watermark-segmented" role="group" aria-label="Modo de marca de agua">
          <button
            type="button"
            className={`gallery-watermark-pill ${hasWatermark ? 'is-active' : ''}`}
            onClick={() => onChange(true)}
          >
            Con marca de agua
          </button>
          <button
            type="button"
            className={`gallery-watermark-pill ${!hasWatermark ? 'is-active' : ''}`}
            onClick={() => onChange(false)}
          >
            Sin marca de agua
          </button>
        </div>
      </div>

      <div className="gallery-watermark-panel__sub">
        <p className="gallery-watermark-panel__hint">
          {hasWatermark
            ? 'Aparecerá el sello con líneas y badge “FRANCO DIGITAL” protegiendo la imagen.'
            : 'Las fotos se mostrarán en su versión limpia original, sin ninguna marca visual encima.'}
        </p>

        {typeof totalPhotos === 'number' && totalPhotos > 0 && onApplyAll && (
          <div className="gallery-watermark-panel__batch">
            {typeof watermarkedCount === 'number' && (
              <span className="gallery-watermark-panel__count">
                {watermarkedCount} de {totalPhotos} con marca
              </span>
            )}
            <div className="gallery-watermark-panel__batch-buttons">
              <button
                type="button"
                className="gallery-watermark-mini-btn"
                onClick={() => onApplyAll(true)}
              >
                Todas con marca
              </button>
              <button
                type="button"
                className="gallery-watermark-mini-btn"
                onClick={() => onApplyAll(false)}
              >
                Todas sin marca
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function GalleryBrand({ light = false }: { light?: boolean }) {
  return (
    <a className={`gallery-brand ${light ? 'gallery-brand--light' : ''}`} href="/" aria-label="Franco Digital, volver al sitio">
      <img className="gallery-brand__logo" src={francoLogo} alt="" />
      <span><strong>FRANCO DIGITAL</strong><small>FOTOGRAFÍA</small></span>
    </a>
  )
}

function useAdminGalleries() {
  const [galleries, setGalleries] = useState<PhotoGallery[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const refresh = useCallback(async (showLoading = false) => {
    if (showLoading) {
      setLoading(true)
      setError('')
    }
    try {
      setGalleries(await listGalleries())
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos cargar las galerías.')
    } finally {
      if (showLoading) {
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh(true) }, 0)
    return () => window.clearTimeout(timer)
  }, [refresh])
  return { galleries, setGalleries, loading, error, refresh, setError }
}

async function buildGalleryPdf(gallery: PhotoGallery, photos: GalleryPhoto[]) {
  const { jsPDF } = await import('jspdf')
  const document = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4', compress: true })
  const pageWidth = document.internal.pageSize.getWidth()
  const pageHeight = document.internal.pageSize.getHeight()
  const margin = 38

  for (const [index, photo] of photos.entries()) {
    if (index > 0) document.addPage()
    document.setTextColor(24, 25, 27)
    document.setFont('helvetica', 'bold')
    document.setFontSize(10)
    document.text('FRANCO DIGITAL  /  FOTOGRAFÍA', margin, 42)
    document.setDrawColor(224, 34, 57)
    document.setLineWidth(2)
    document.line(margin, 54, margin + 38, 54)
    document.setFontSize(23)
    const titleLines = document.splitTextToSize(gallery.title, pageWidth - margin * 2)
    document.text(titleLines, margin, 88)
    const subtitleY = 108 + (titleLines.length - 1) * 26
    document.setFont('helvetica', 'normal')
    document.setFontSize(10)
    document.setTextColor(100, 103, 107)
    document.text(`${gallery.clientName}${gallery.eventDate ? `  ·  ${new Date(`${gallery.eventDate}T12:00:00`).toLocaleDateString('es-AR')}` : ''}`, margin, subtitleY)

    const response = await fetch(photo.url)
    if (!response.ok) throw new Error(`No se pudo descargar ${photo.filename}.`)
    const bitmap = await createImageBitmap(await response.blob())
    const scale = Math.min(1, 3000 / Math.max(bitmap.width, bitmap.height))
    const canvas = globalThis.document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No se pudo preparar una de las fotos para el PDF.')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()

    const imageData = canvas.toDataURL('image/jpeg', 0.94)
    const maxWidth = pageWidth - margin * 2
    const imageY = subtitleY + 24
    const maxHeight = pageHeight - imageY - 82
    const fit = Math.min(maxWidth / canvas.width, maxHeight / canvas.height)
    const imageWidth = canvas.width * fit
    const imageHeight = canvas.height * fit
    const imageX = (pageWidth - imageWidth) / 2
    document.addImage(imageData, 'JPEG', imageX, imageY, imageWidth, imageHeight, undefined, 'FAST')
    document.setFont('helvetica', 'normal')
    document.setFontSize(9)
    document.setTextColor(100, 103, 107)
    document.text(`${String(index + 1).padStart(2, '0')}  /  ${photos.length}     ${cleanPhotoFilename(photo.filename)}`, margin, pageHeight - 24, { maxWidth: pageWidth - margin * 2 })
  }

  const filename = gallery.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'galeria'
  document.save(`${filename}-seleccion.pdf`)
}

function GalleryPhotoManager({
  gallery,
  onSetCover,
  onToggleWatermark,
  onToggleDownload,
}: {
  gallery: PhotoGallery
  onSetCover: (photoId: string) => void
  onToggleWatermark: (photoId: string, enabled: boolean) => void
  onToggleDownload: (photoId: string, enabled: boolean) => void
}) {
  const defaultSelected = gallery.clientSelectedPhotoIds.filter((id) => gallery.photos.some((photo) => photo.id === id))
  const clientSelectionKey = defaultSelected.join('|')
  const [selected, setSelected] = useState<string[]>(defaultSelected)
  const [prevSelectionKey, setPrevSelectionKey] = useState(clientSelectionKey)
  if (prevSelectionKey !== clientSelectionKey) {
    setPrevSelectionKey(clientSelectionKey)
    setSelected(clientSelectionKey ? clientSelectionKey.split('|') : [])
  }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const photosForDelivery = gallery.photos.filter((photo) => selected.includes(photo.id))
  const clientSelectionCount = defaultSelected.length

  const toggle = (photoId: string) => setSelected((current) => current.includes(photoId)
    ? current.filter((id) => id !== photoId)
    : [...current, photoId])

  const generatePdf = async () => {
    if (!photosForDelivery.length) return
    setBusy(true)
    setError('')
    try {
      const freshPhotos = await refreshGalleryPhotosForExport(gallery.id)
      const freshSelection = freshPhotos.filter((photo) => selected.includes(photo.id))
      if (!freshSelection.length) throw new Error('No encontramos las fotos seleccionadas.')
      await buildGalleryPdf(gallery, freshSelection)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos generar el documento.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="gallery-photo-manager">
      <div className="gallery-photo-manager__heading">
        <div className="gallery-photo-manager__header-row">
          <div>
            <strong>Fotos de este evento ({gallery.photos.length})</strong>
            <p>
              {clientSelectionCount ? `El cliente eligió ${clientSelectionCount} ${clientSelectionCount === 1 ? 'foto' : 'fotos'}. ` : ''}
              Usá los botones debajo de cada foto para activar/quitar la marca de agua o permitir su descarga individual.
            </p>
          </div>
          {clientSelectionCount > 0 && (
            <span className="gallery-photo-manager__client-tag">
              ★ {clientSelectionCount} elegidas por cliente
            </span>
          )}
        </div>
      </div>

      <div className="gallery-photo-manager__grid">
        {gallery.photos.map((photo, index) => {
          const isSelected = selected.includes(photo.id)
          const chosenByClient = defaultSelected.includes(photo.id)
          const isCover = gallery.coverPhotoId === photo.id || (!gallery.coverPhotoId && index === 0)
          const hasWatermark = photo.hasWatermark !== false
          const allowDownload = photo.allowDownload === true
          return (
            <div key={photo.id} className="gallery-photo-manager__cell">
              <button
                type="button"
                className={`gallery-photo-manager__item ${isSelected ? 'is-selected' : ''}`}
                onClick={() => toggle(photo.id)}
                aria-pressed={isSelected}
              >
                <img src={photo.thumbUrl || photo.url} alt="" loading="lazy" decoding="async" />
                <span className={`gallery-photo-manager__wm-tag ${hasWatermark ? 'is-wm' : 'is-clean'}`}>
                  {hasWatermark ? 'MARCA' : 'SIN MARCA'}
                </span>
                {allowDownload && (
                  <span className="gallery-photo-manager__dl-tag" title="Descarga habilitada">
                    ↓
                  </span>
                )}
                <span className="gallery-photo-manager__check">{isSelected ? '✓' : '+'}</span>
                <span className="gallery-photo-manager__caption">
                  {String(index + 1).padStart(2, '0')} · {cleanPhotoFilename(photo.filename)}
                  {chosenByClient && <small>Elegida por cliente</small>}
                </span>
              </button>
              <div className="gallery-photo-manager__cell-buttons">
                <button
                  type="button"
                  className={`gallery-photo-manager__action-btn gallery-photo-manager__cover-btn ${isCover ? 'is-active' : ''}`}
                  title={isCover ? 'Foto de portada actual' : 'Fijar esta foto como portada del evento'}
                  onClick={() => onSetCover(photo.id)}
                >
                  <span aria-hidden="true">{isCover ? '★' : '☆'}</span> Portada
                </button>
                <button
                  type="button"
                  className={`gallery-photo-manager__action-btn gallery-photo-manager__wm-btn ${hasWatermark ? 'is-wm-active' : 'is-wm-inactive'}`}
                  title={hasWatermark ? 'Tiene marca de agua activa. Clic para quitarla.' : 'Sin marca de agua. Clic para activarla.'}
                  onClick={() => onToggleWatermark(photo.id, !hasWatermark)}
                >
                  <span aria-hidden="true">{hasWatermark ? '◉' : '○'}</span> {hasWatermark ? 'Con marca de agua' : 'Sin marca de agua'}
                </button>
                <button
                  type="button"
                  className={`gallery-photo-manager__action-btn gallery-photo-manager__dl-btn ${allowDownload ? 'is-dl-active' : 'is-dl-inactive'}`}
                  title={allowDownload ? 'Descarga habilitada. Clic para deshabilitar.' : 'Descarga deshabilitada. Clic para habilitar.'}
                  onClick={() => onToggleDownload(photo.id, !allowDownload)}
                >
                  <span aria-hidden="true">{allowDownload ? '⬇' : '⊘'}</span> {allowDownload ? 'Con descarga' : 'Sin descarga'}
                </button>
              </div>
            </div>
          )
        })}
      </div>
      {error && <p className="gallery-photo-manager__error" role="alert">{error}</p>}
      <div className="gallery-photo-manager__footer">
        <span>{selected.length} {selected.length === 1 ? 'foto seleccionada' : 'fotos seleccionadas'}</span>
        <button type="button" className="gallery-button gallery-button--small gallery-button--primary" disabled={busy || !selected.length} onClick={() => void generatePdf()}>
          {busy ? 'Generando PDF…' : 'Generar PDF de entrega'} <span>↓</span>
        </button>
      </div>
    </div>
  )
}

function AdminLogin({ onSignedIn }: { onSignedIn: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!isAwsConfigured) return
    setBusy(true)
    setError('')
    try {
      await signInAdmin(email, password)
      onSignedIn()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos verificar el acceso. Intentá nuevamente en unos minutos.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="gallery-login">
      <div className="gallery-login__visual" style={{ backgroundImage: `linear-gradient(0deg, rgba(7,8,10,.8), rgba(7,8,10,.1)), url("${loginBackground}")` }}>
        <GalleryBrand light />
        <div className="gallery-login__message"><span>01 / ARCHIVO PRIVADO</span><h1>Tus fotos.<br /><em>En un solo lugar.</em></h1><p>Creá galerías, elegí tus fotos y compartilas con cada cliente.</p></div>
        <span className="gallery-login__caption">FRANCO ACUÑA · FOTÓGRAFO</span>
      </div>
      <div className="gallery-login__form-wrap">
        <a className="gallery-back-home" href="/">← Volver al sitio</a>
        <form className="gallery-login__form" onSubmit={submit}>
          <p className="gallery-overline">PANEL DE FOTOGRAFÍA</p>
          <h2>Hola de nuevo.</h2>
          <p className="gallery-muted">Ingresá con la cuenta de administración.</p>
          <label>Correo electrónico<input type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
          <label>Contraseña<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
          {error && <p className="gallery-form-error" role="alert">{error}</p>}
          <button className="gallery-button gallery-button--primary" type="submit" disabled={busy}>{busy ? 'Ingresando…' : 'Ingresar al panel'}<span>↗</span></button>
        <p className="gallery-login__note">La cuenta de acceso se configura desde AWS Cognito.</p>
        </form>
      </div>
    </main>
  )
}

function GalleryCard({
  gallery,
  index,
  totalGalleries,
  coverUrl,
  watermarkedCount,
  downloadCount,
  busy,
  onCopyLink,
  onToggleStatus,
  onUploadCover,
  onAddPhotos,
  onRemove,
  validateFiles,
  onSetCover,
  onToggleWatermark,
  onSetAllWatermark,
  onToggleDownload,
  onSetAllDownload,
}: {
  gallery: PhotoGallery
  index: number
  totalGalleries: number
  coverUrl: string | undefined
  watermarkedCount: number
  downloadCount: number
  busy: boolean
  onCopyLink: () => void
  onToggleStatus: () => void
  onUploadCover: (file: File) => void
  onAddPhotos: (files: File[]) => void
  onRemove: () => void
  validateFiles: (files: File[]) => boolean
  onSetCover: (photoId: string) => void
  onToggleWatermark: (photoId: string, enabled: boolean) => void
  onSetAllWatermark: (enabled: boolean) => void
  onToggleDownload: (photoId: string, enabled: boolean) => void
  onSetAllDownload: (enabled: boolean) => void
}) {
  const [configOpen, setConfigOpen] = useState(false)
  const totalPhotos = gallery.photos.length
  const shareUrl = galleryShareUrl(gallery.shareToken)

  useEffect(() => {
    if (!configOpen) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setConfigOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [configOpen])

  return (
    <article className="gallery-card">
      {/* ── Portada ── */}
      <div className="gallery-card__cover">
        {coverUrl
          ? <img src={coverUrl} alt={`Portada de ${gallery.title}`} />
          : <div className="gallery-card__placeholder"><PhotoMark /><span>SIN FOTOS</span></div>
        }
        <span className={`gallery-status ${gallery.status === 'published' ? 'is-published' : ''}`}>
          <i />{gallery.status === 'published' ? 'PUBLICADA' : 'BORRADOR'}
        </span>
        <span className="gallery-card__number">{String(totalGalleries - index).padStart(2, '0')}</span>
        <span className="gallery-card__cover-pill">PORTADA</span>
        <label className="gallery-card__cover-action" title="Cambiar foto de portada">
          <span>📷 Cambiar portada</span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={busy}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) onUploadCover(f); e.target.value = '' }}
          />
        </label>
      </div>

      {/* ── Cuerpo ── */}
      <div className="gallery-card__body">
        <div className="gallery-card__info">
          <p>{gallery.clientName}{gallery.eventDate ? ` · ${new Date(`${gallery.eventDate}T12:00:00`).toLocaleDateString('es-AR')}` : ''}</p>
          <h3>{gallery.title}</h3>
          <div className="gallery-card__meta-row">
            <span>{totalPhotos} {totalPhotos === 1 ? 'foto' : 'fotos'} · {gallery.photos[0] ? currency.format(gallery.photos[0].priceArs) : 'Precio sin definir'} c/u</span>
            {totalPhotos > 0 && (
              <div className="gallery-card__badges">
                <span className={`gallery-card__badge ${watermarkedCount > 0 ? 'is-wm' : 'is-clean'}`} title={`${watermarkedCount} de ${totalPhotos} con marca de agua`}>
                  {watermarkedCount > 0 ? `${watermarkedCount} con marca` : 'Sin marca'}
                </span>
                {downloadCount > 0 && (
                  <span className="gallery-card__badge is-dl" title={`${downloadCount} fotos con descarga habilitada`}>
                    {downloadCount} con descarga
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* ── Acciones principales ── */}
        <div className="gallery-card__actions">
          {/* Publicar / Pausar */}
          <button
            type="button"
            className={`gallery-button gallery-button--small ${gallery.status === 'published' ? 'gallery-button--quiet' : 'gallery-button--primary'}`}
            disabled={busy}
            onClick={onToggleStatus}
          >
            {gallery.status === 'published' ? 'Pausar link' : 'Publicar'}
          </button>

          {/* Copiar link */}
          {gallery.status === 'published' && (
            <button type="button" className="gallery-button gallery-button--small gallery-button--outline" onClick={onCopyLink}>
              Copiar link <span>↗</span>
            </button>
          )}

          {/* Agregar fotos */}
          <label className="gallery-upload-more">
            ＋<span>Agregar fotos</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={(e) => {
                const sel = Array.from(e.target.files ?? [])
                if (sel.length && validateFiles(sel)) onAddPhotos(sel)
                e.target.value = ''
              }}
            />
          </label>

          {/* Configurar */}
          {totalPhotos > 0 && (
            <button
              type="button"
              className={`gallery-button gallery-button--small gallery-card__config-btn ${configOpen ? 'is-active' : ''}`}
              onClick={() => setConfigOpen((v) => !v)}
              aria-expanded={configOpen}
            >
              <span>⚙</span> Configurar
            </button>
          )}

          {/* Eliminar */}
          <button type="button" className="gallery-button gallery-button--small gallery-button--danger" disabled={busy} onClick={onRemove}>
            Eliminar
          </button>
        </div>

        {/* Link de cliente */}
        {gallery.status === 'published' && (
          <a className="gallery-card__share" href={shareUrl} target="_blank" rel="noreferrer">
            Abrir link de cliente <span>↗</span>
          </a>
        )}
      </div>

      {/* ── Panel de configuración (Portal al body para evitar clipping/transform de la card) ── */}
      {configOpen && totalPhotos > 0 && createPortal(
        <div className="gallery-modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setConfigOpen(false) }}>
          <div className="gallery-card__config-panel gallery-card__config-panel--modal" role="dialog" aria-modal="true" aria-label={`Configuración de ${gallery.title}`}>
          {/* Header sticky del panel con botón guardar */}
          <div className="gallery-card__config-sticky-bar">
            <div className="gallery-card__config-title">
              <span className="gallery-card__config-icon">⚙</span>
              <div>
                <strong>Configuración de la galería</strong>
                <small>{totalPhotos} fotos · {gallery.title}</small>
              </div>
            </div>
            <div className="gallery-card__config-sticky-actions">
              <button type="button" className="gallery-button gallery-button--primary gallery-card__config-save" onClick={() => setConfigOpen(false)}>✓ Guardar configuración</button>
              <button type="button" className="gallery-card__config-close" onClick={() => setConfigOpen(false)} aria-label="Cerrar configuración">×</button>
            </div>
          </div>

          {/* Controles en grid compacto de 3 columnas */}
          <div className="gallery-card__config-controls-grid">
            {/* Sección: Compartir */}
            <div className="gallery-card__config-section">
              <div className="gallery-card__config-section-label">
                <span className="gallery-card__config-section-icon">🔗</span>
                <strong>Compartir</strong>
              </div>
              <div className="gallery-card__config-share-row">
                <div className={`gallery-card__config-status-dot ${gallery.status === 'published' ? 'is-on' : 'is-off'}`} />
                <span className="gallery-card__config-status-text">
                  {gallery.status === 'published' ? 'Galería publicada' : 'En borrador (privada)'}
                </span>
              </div>
              {gallery.status === 'published' && (
                <div className="gallery-card__config-share-actions">
                  <code className="gallery-card__config-url">{shareUrl}</code>
                  <div className="gallery-card__config-share-btns">
                    <button type="button" className="gallery-button gallery-button--small gallery-button--outline" onClick={onCopyLink}>
                      Copiar link <span>↗</span>
                    </button>
                    <a className="gallery-button gallery-button--small gallery-button--quiet" href={shareUrl} target="_blank" rel="noreferrer">
                      Abrir <span>↗</span>
                    </a>
                  </div>
                </div>
              )}
              <button
                type="button"
                className={`gallery-button gallery-button--small ${gallery.status === 'published' ? 'gallery-button--quiet' : 'gallery-button--primary'}`}
                disabled={busy}
                onClick={onToggleStatus}
              >
                {gallery.status === 'published' ? 'Pausar link' : 'Publicar galería'}
              </button>
            </div>

            {/* Sección: Marca de agua */}
            <div className="gallery-card__config-section">
              <div className="gallery-card__config-section-label">
                <span className="gallery-card__config-section-icon">🔒</span>
                <strong>Marca de agua</strong>
                <span className="gallery-card__config-section-count">{watermarkedCount} / {totalPhotos}</span>
              </div>
              <div className="gallery-card__config-toggle-row">
                <div className="gallery-watermark-segmented" role="group">
                  <button
                    type="button"
                    className={`gallery-watermark-pill ${watermarkedCount === totalPhotos ? 'is-active' : ''}`}
                    onClick={() => onSetAllWatermark(true)}
                  >
                    Todas con marca
                  </button>
                  <button
                    type="button"
                    className={`gallery-watermark-pill ${watermarkedCount === 0 ? 'is-active' : ''}`}
                    onClick={() => onSetAllWatermark(false)}
                  >
                    Todas sin marca
                  </button>
                </div>
                {watermarkedCount > 0 && watermarkedCount < totalPhotos && (
                  <span className="gallery-card__config-mixed">{watermarkedCount} con marca, {totalPhotos - watermarkedCount} sin marca</span>
                )}
              </div>
              <p className="gallery-card__config-hint">Podés activar o quitar la marca foto por foto en la grilla inferior.</p>
            </div>

            {/* Sección: Descarga */}
            <div className="gallery-card__config-section">
              <div className="gallery-card__config-section-label">
                <span className="gallery-card__config-section-icon">⬇</span>
                <strong>Descarga por cliente</strong>
                <span className="gallery-card__config-section-count">{downloadCount} / {totalPhotos}</span>
              </div>
              <div className="gallery-card__config-toggle-row">
                <div className="gallery-watermark-segmented" role="group">
                  <button
                    type="button"
                    className={`gallery-watermark-pill ${downloadCount === totalPhotos ? 'is-active' : ''}`}
                    onClick={() => onSetAllDownload(true)}
                  >
                    Permitir descarga
                  </button>
                  <button
                    type="button"
                    className={`gallery-watermark-pill ${downloadCount === 0 ? 'is-active' : ''}`}
                    onClick={() => onSetAllDownload(false)}
                  >
                    Solo visualización
                  </button>
                </div>
                {downloadCount > 0 && downloadCount < totalPhotos && (
                  <span className="gallery-card__config-mixed">{downloadCount} fotos con descarga activa</span>
                )}
              </div>
              <p className="gallery-card__config-hint">{downloadCount > 0 ? 'Los clientes podrán descargar las fotos habilitadas.' : 'Solo podrán ver las fotos sin botón de descarga.'}</p>
            </div>
          </div>

          {/* Manager de fotos */}
          <GalleryPhotoManager
            gallery={gallery}
            onSetCover={onSetCover}
            onToggleWatermark={onToggleWatermark}
            onToggleDownload={onToggleDownload}
          />
          </div>
        </div>,
        document.body,
      )}
    </article>
  )
}

function AdminDashboard({ onSignOut }: { onSignOut: () => void }) {
  const { galleries, setGalleries, loading, error, refresh, setError } = useAdminGalleries()
  const [showCreate, setShowCreate] = useState(false)
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<PhotoGallery | null>(null)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [title, setTitle] = useState('')
  const [clientName, setClientName] = useState('')
  const [eventDate, setEventDate] = useState('')
  const [price, setPrice] = useState('5000')
  const [coverFile, setCoverFile] = useState<File | null>(null)
  const [files, setFiles] = useState<File[]>([])
  const [fileWatermarks, setFileWatermarks] = useState<boolean[]>([])
  const [masterWatermark, setMasterWatermark] = useState(true)

  // Estado para modal de agregar fotos a una galería existente
  const [addingToGallery, setAddingToGallery] = useState<PhotoGallery | null>(null)
  const [addFiles, setAddFiles] = useState<File[]>([])
  const [addFileWatermarks, setAddFileWatermarks] = useState<boolean[]>([])
  const [addMasterWatermark, setAddMasterWatermark] = useState(true)
  const [thumbProgress, setThumbProgress] = useState<{ done: number; total: number } | null>(null)

  const missingThumbCount = useMemo(
    () => (usingDemoGalleryStore ? 0 : galleries.reduce((sum, g) => sum + g.photos.filter((p) => !p.thumbPath).length, 0)),
    [galleries],
  )

  const handleOptimizeThumbs = async () => {
    if (thumbProgress || !missingThumbCount) return
    setError('')
    setNotice('')
    setThumbProgress({ done: 0, total: missingThumbCount })
    try {
      const result = await backfillMissingThumbnails(galleries, (done, total) => {
        setThumbProgress({ done, total })
      })
      await refresh(false)
      if (result.failed > 0) {
        setNotice(`Miniaturas rápidas creadas: ${result.optimized}. No se pudieron procesar ${result.failed}.`)
      } else {
        setNotice(`Listo: ${result.optimized} fotos optimizadas con miniaturas rápidas WebP.`)
      }
    } catch (cause) {
      setError(extractErrorMessage(cause, 'No pudimos optimizar las miniaturas.'))
    } finally {
      setThumbProgress(null)
    }
  }

  const coverPreviewUrl = useMemo(() => coverFile ? URL.createObjectURL(coverFile) : null, [coverFile])
  const filePreviews = useMemo(() => files.map((file, index) => ({
    file,
    url: URL.createObjectURL(file),
    hasWatermark: fileWatermarks[index] ?? masterWatermark,
  })), [files, fileWatermarks, masterWatermark])

  const addFilePreviews = useMemo(() => addFiles.map((file, index) => ({
    file,
    url: URL.createObjectURL(file),
    hasWatermark: addFileWatermarks[index] ?? addMasterWatermark,
  })), [addFiles, addFileWatermarks, addMasterWatermark])

  useEffect(() => () => {
    if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl)
  }, [coverPreviewUrl])

  useEffect(() => () => {
    filePreviews.forEach(({ url }) => URL.revokeObjectURL(url))
  }, [filePreviews])

  useEffect(() => () => {
    addFilePreviews.forEach(({ url }) => URL.revokeObjectURL(url))
  }, [addFilePreviews])

  const closeCreate = () => {
    setShowCreate(false)
    setTitle('')
    setClientName('')
    setEventDate('')
    setPrice('5000')
    setCoverFile(null)
    setFiles([])
    setFileWatermarks([])
    setMasterWatermark(true)
  }

  const closeAddPhotos = () => {
    setAddingToGallery(null)
    setAddFiles([])
    setAddFileWatermarks([])
    setAddMasterWatermark(true)
  }

  const validateFiles = (selected: File[]) => {
    if (selected.some((file) => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type))) {
      setError('Usá imágenes JPG, PNG o WebP.')
      return false
    }
    if (selected.some((file) => file.size > maxPhotoSize)) {
      setError('Cada imagen puede pesar hasta 6 MB por ahora.')
      return false
    }
    setError('')
    return true
  }

  const submitCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!title.trim() || !clientName.trim()) return
    const priceArs = Number(price)
    if (files.length && (!Number.isSafeInteger(priceArs) || priceArs < 0 || priceArs > 2_147_483_647)) {
      setError('El precio por foto debe ser un importe entero válido en pesos.')
      return
    }
    if (files.length && !validateFiles(files)) return
    if (coverFile && !validateFiles([coverFile])) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const id = await createGallery({ title: title.trim(), clientName: clientName.trim(), eventDate, coverFile })
      if (files.length) await addGalleryPhotos(id, files, priceArs, fileWatermarks)
      setTitle('')
      setClientName('')
      setEventDate('')
      closeCreate()
      setNotice(files.length || coverFile ? 'Galería creada con sus fotos y portada.' : 'Galería creada. Ya podés cargarle fotos.')
      await refresh()
    } catch (cause) {
      const message = extractErrorMessage(cause, 'No pudimos crear la galería.')
      await refresh()
      setError(message)
    } finally {
      setBusy(false)
    }
  }

  const submitAddPhotos = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!addingToGallery || !addFiles.length) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const priceArs = addingToGallery.photos[0]?.priceArs ?? 5000
      await addGalleryPhotos(addingToGallery.id, addFiles, priceArs, addFileWatermarks)
      const count = addFiles.length
      closeAddPhotos()
      await refresh()
      setNotice(`${count} ${count === 1 ? 'foto agregada' : 'fotos agregadas'} a “${addingToGallery.title}”.`)
    } catch (cause) {
      const message = extractErrorMessage(cause, 'No pudimos subir las fotos.')
      await refresh()
      setError(message)
    } finally {
      setBusy(false)
    }
  }

  const handleTogglePhotoWatermark = async (photoId: string, enabled: boolean) => {
    setGalleries((prev) => prev.map((g) => ({
      ...g,
      photos: g.photos.map((p) => p.id === photoId ? { ...p, hasWatermark: enabled } : p),
    })))
    setNotice(enabled ? 'Marca de agua activada en la foto.' : 'Marca de agua quitada de la foto.')
    try {
      await setPhotoWatermark(photoId, enabled)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos actualizar la marca de agua.')
      void refresh(false)
    }
  }

  const handleSetAllWatermark = async (galleryId: string, enabled: boolean) => {
    setGalleries((prev) => prev.map((g) =>
      g.id === galleryId
        ? { ...g, photos: g.photos.map((p) => ({ ...p, hasWatermark: enabled })) }
        : g
    ))
    setNotice(enabled ? 'Marca de agua activada en todas las fotos de la galería.' : 'Marca de agua quitada de todas las fotos de la galería.')
    try {
      await setAllGalleryPhotosWatermark(galleryId, enabled)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos actualizar las fotos.')
      void refresh(false)
    }
  }

  const handleTogglePhotoDownload = (photoId: string, enabled: boolean) => {
    setGalleries((prev) => prev.map((g) => ({
      ...g,
      photos: g.photos.map((p) => p.id === photoId ? { ...p, allowDownload: enabled } : p),
    })))
    setNotice(enabled ? 'Descarga habilitada para esta foto.' : 'Descarga deshabilitada para esta foto.')
    void setPhotoDownload(photoId, enabled)
  }

  const handleSetAllDownload = (galleryId: string, enabled: boolean) => {
    const targetGallery = galleries.find((g) => g.id === galleryId)
    const photoIds = targetGallery?.photos.map((p) => p.id) ?? []
    setGalleries((prev) => prev.map((g) =>
      g.id === galleryId
        ? { ...g, photos: g.photos.map((p) => ({ ...p, allowDownload: enabled })) }
        : g
    ))
    setNotice(enabled ? 'Descarga habilitada en todas las fotos de la galería.' : 'Descarga deshabilitada en todas las fotos de la galería.')
    void setAllGalleryPhotosDownload(galleryId, enabled, photoIds)
  }

  const handleUploadCover = async (gallery: PhotoGallery, file: File) => {
    if (!validateFiles([file])) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await uploadGalleryCoverPhoto(gallery.id, file)
      await refresh()
      setNotice(`Foto de portada de “${gallery.title}” actualizada con éxito.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos actualizar la portada.')
    } finally {
      setBusy(false)
    }
  }

  const handleSetCoverPhoto = async (gallery: PhotoGallery, photoId: string) => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await setGalleryCoverPhoto(gallery.id, photoId)
      await refresh()
      setNotice(`Foto fijada como portada de “${gallery.title}”.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos cambiar la portada.')
    } finally {
      setBusy(false)
    }
  }

  const toggleStatus = async (gallery: PhotoGallery) => {
    const status = gallery.status === 'published' ? 'draft' : 'published'
    if (status === 'published' && gallery.photos.length === 0) {
      setError('Agregá al menos una foto antes de publicar la galería.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await setGalleryStatus(gallery.id, status)
      await refresh()
      setNotice(status === 'published' ? 'La galería ya está disponible para compartir.' : 'La galería quedó como borrador.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos actualizar la galería.')
    } finally {
      setBusy(false)
    }
  }

  const copyLink = async (gallery: PhotoGallery) => {
    try {
      await navigator.clipboard.writeText(galleryShareUrl(gallery.shareToken))
      setNotice('Link copiado. Ya podés enviárselo al cliente.')
    } catch {
      setError('No pudimos copiar el link. Abrí la galería para copiarlo desde el navegador.')
    }
  }

  const removeGallery = (gallery: PhotoGallery) => {
    setConfirmDeleteTarget(gallery)
  }

  const confirmRemoveGallery = async () => {
    const gallery = confirmDeleteTarget
    if (!gallery) return
    setConfirmDeleteTarget(null)
    setBusy(true)
    setError('')
    setNotice('')
    // Optimistic: quitar de la UI inmediatamente
    const prevGalleries = galleries
    setGalleries((prev) => prev.filter((g) => g.id !== gallery.id))
    try {
      await deleteGallery(gallery.id)
      setNotice(`La galería "${gallery.title}" se eliminó por completo.`)
    } catch (cause) {
      // Restaurar si falló
      setGalleries(prevGalleries)
      setError(cause instanceof Error ? cause.message : 'No pudimos eliminar la galería.')
    } finally {
      setBusy(false)
    }
  }

  const publishedCount = useMemo(() => galleries.filter((g) => g.status === 'published').length, [galleries])
  const draftCount = galleries.length - publishedCount
  const filteredGalleries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return galleries.filter((g) => {
      if (statusFilter !== 'all' && g.status !== statusFilter) return false
      if (!q) return true
      return g.title.toLowerCase().includes(q) || g.clientName.toLowerCase().includes(q)
    })
  }, [galleries, statusFilter, searchQuery])

  return (
    <div className="gallery-admin">
      <aside className={`gallery-sidebar ${mobileMenuOpen ? 'is-open' : ''}`}>
        <div className="gallery-sidebar__top">
          <GalleryBrand />
          <button type="button" className="gallery-sidebar__close" onClick={() => setMobileMenuOpen(false)} aria-label="Cerrar menú">×</button>
        </div>
        <div className="gallery-sidebar__rule" />
        <p className="gallery-sidebar__label">ARCHIVO</p>
        <button type="button" className={`gallery-sidebar__link ${statusFilter === 'all' ? 'is-current' : ''}`} onClick={() => { setStatusFilter('all'); setMobileMenuOpen(false) }}><span>▦</span> Todas <i>{galleries.length.toString().padStart(2, '0')}</i></button>
        <button type="button" className={`gallery-sidebar__link ${statusFilter === 'published' ? 'is-current' : ''}`} onClick={() => { setStatusFilter('published'); setMobileMenuOpen(false) }}><span>●</span> Publicadas <i>{publishedCount.toString().padStart(2, '0')}</i></button>
        <button type="button" className={`gallery-sidebar__link ${statusFilter === 'draft' ? 'is-current' : ''}`} onClick={() => { setStatusFilter('draft'); setMobileMenuOpen(false) }}><span>◌</span> Borradores <i>{draftCount.toString().padStart(2, '0')}</i></button>

        <p className="gallery-sidebar__label gallery-sidebar__label--spaced">ACCESOS</p>
        <button type="button" className="gallery-sidebar__link" onClick={() => { setShowCreate(true); setMobileMenuOpen(false) }}><span>＋</span> Nueva galería</button>
        <a className="gallery-sidebar__link" href="/galerias" target="_blank" rel="noreferrer">↗ <span>Galerías públicas</span></a>
        <a className="gallery-sidebar__link" href="/">↗ <span>Ver portfolio</span></a>
        <div className="gallery-sidebar__bottom"><span className="gallery-avatar">FA</span><span><strong>Franco Acuña</strong><small>Fotógrafo</small></span>{isAwsConfigured && <button type="button" onClick={onSignOut} aria-label="Cerrar sesión" title="Cerrar sesión">↗</button>}</div>
      </aside>

      <main className="gallery-main" id="galerias">
        <header className="gallery-topbar">
          <div className="gallery-topbar__left">
            <button type="button" className="gallery-menu-toggle" onClick={() => setMobileMenuOpen(true)} aria-label="Abrir menú">☰</button>
            <div><span>ARCHIVO / GALERÍAS</span><strong>Panel de fotografía</strong></div>
          </div>
          <span className={`gallery-mode ${usingDemoGalleryStore ? 'is-demo' : ''}`}><i />{usingDemoGalleryStore ? 'DEMO LOCAL' : 'EN LÍNEA'}</span>
        </header>
        <div className="gallery-content">
          {usingDemoGalleryStore && <div className="gallery-demo-banner"><span>i</span><p><strong>Estás en modo demo.</strong> Los datos se guardan en este navegador. Para compartir galerías entre dispositivos, generá la configuración de AWS.</p></div>}
          <section className="gallery-welcome">
            <div>
              <h1>Espacio de trabajo</h1>
              <p className="gallery-welcome__sub">{galleries.length} {galleries.length === 1 ? 'evento' : 'eventos'} · {publishedCount} {publishedCount === 1 ? 'publicada' : 'publicadas'}</p>
            </div>
            <button type="button" className="gallery-button gallery-button--primary" onClick={() => setShowCreate(true)}>Nueva galería <span>＋</span></button>
          </section>

          {galleries.length > 0 && (
            <div className="gallery-toolbar">
              <div className="gallery-filter-pills" role="tablist" aria-label="Filtrar por estado">
                <button type="button" role="tab" aria-selected={statusFilter === 'all'} className={`gallery-filter-pill ${statusFilter === 'all' ? 'is-active' : ''}`} onClick={() => setStatusFilter('all')}>Todas ({galleries.length})</button>
                <button type="button" role="tab" aria-selected={statusFilter === 'published'} className={`gallery-filter-pill ${statusFilter === 'published' ? 'is-active' : ''}`} onClick={() => setStatusFilter('published')}>Publicadas ({publishedCount})</button>
                <button type="button" role="tab" aria-selected={statusFilter === 'draft'} className={`gallery-filter-pill ${statusFilter === 'draft' ? 'is-active' : ''}`} onClick={() => setStatusFilter('draft')}>Borradores ({draftCount})</button>
              </div>
              <div className="gallery-search-box">
                <span aria-hidden="true">🔍</span>
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar evento o cliente…"
                  aria-label="Buscar evento o cliente"
                />
                {searchQuery && <button type="button" onClick={() => setSearchQuery('')} aria-label="Limpiar búsqueda">×</button>}
              </div>
            </div>
          )}

          {notice && <div className="gallery-notice" role="status"><span>✓</span>{notice}<button type="button" onClick={() => setNotice('')} aria-label="Cerrar">×</button></div>}
          {error && <div className="gallery-error" role="alert">{error}<button type="button" onClick={() => setError('')} aria-label="Cerrar">×</button></div>}

          {!loading && missingThumbCount > 0 && (
            <div className="gallery-thumb-banner" role="region" aria-label="Optimización de velocidad">
              <div className="gallery-thumb-banner__copy">
                <strong>Acelerá la carga de tus galerías</strong>
                <p>
                  {thumbProgress
                    ? `Generando miniaturas rápidas WebP: ${thumbProgress.done} de ${thumbProgress.total}…`
                    : `Hay ${missingThumbCount} ${missingThumbCount === 1 ? 'foto' : 'fotos'} sin miniatura rápida. Al optimizarlas cargan muchísimo más rápido en celular y carrito (sin perder calidad en la original).`}
                </p>
                {thumbProgress && (
                  <div className="gallery-thumb-banner__bar" aria-hidden="true">
                    <span style={{ width: `${Math.round((thumbProgress.done / Math.max(1, thumbProgress.total)) * 100)}%` }} />
                  </div>
                )}
              </div>
              <button
                type="button"
                className="gallery-button gallery-button--small gallery-button--primary"
                disabled={Boolean(thumbProgress)}
                onClick={() => void handleOptimizeThumbs()}
              >
                {thumbProgress ? `${Math.round((thumbProgress.done / Math.max(1, thumbProgress.total)) * 100)}%` : 'Optimizar ahora'}
              </button>
            </div>
          )}

          {loading ? <div className="gallery-empty"><span className="gallery-spinner" /><p>Cargando tus galerías…</p></div> : galleries.length === 0 ? (
            <div className="gallery-empty"><PhotoMark /><h3>El archivo empieza acá.</h3><p>Creá tu primera galería para organizar las fotos de un cliente.</p><button className="gallery-button gallery-button--outline" type="button" onClick={() => setShowCreate(true)}>Crear primera galería <span>＋</span></button></div>
          ) : filteredGalleries.length === 0 ? (
            <div className="gallery-empty"><PhotoMark /><h3>Sin resultados</h3><p>No encontramos galerías que coincidan con el filtro actual.</p><button className="gallery-button gallery-button--outline" type="button" onClick={() => { setStatusFilter('all'); setSearchQuery('') }}>Ver todas</button></div>
          ) : (
            <div className="gallery-card-list">
              {filteredGalleries.map((gallery, index) => {
                const coverPhoto = gallery.photos.find((p) => p.id === gallery.coverPhotoId) ?? gallery.photos[0]
                const coverUrl = coverPhoto?.thumbUrl || gallery.coverPhotoUrl || gallery.photos[0]?.url
                const watermarkedCount = gallery.photos.filter((p) => p.hasWatermark !== false).length
                const downloadCount = gallery.photos.filter((p) => p.allowDownload === true).length
                return (
                  <GalleryCard
                    key={gallery.id}
                    gallery={gallery}
                    index={index}
                    totalGalleries={galleries.length}
                    coverUrl={coverUrl}
                    watermarkedCount={watermarkedCount}
                    downloadCount={downloadCount}
                    busy={busy}
                    onCopyLink={() => void copyLink(gallery)}
                    onToggleStatus={() => void toggleStatus(gallery)}
                    onUploadCover={(file) => void handleUploadCover(gallery, file)}
                    onAddPhotos={(selected) => {
                      setAddingToGallery(gallery)
                      setAddFiles(selected)
                      setAddFileWatermarks(selected.map(() => true))
                      setAddMasterWatermark(true)
                    }}
                    onRemove={() => void removeGallery(gallery)}
                    validateFiles={validateFiles}
                    onSetCover={(photoId) => void handleSetCoverPhoto(gallery, photoId)}
                    onToggleWatermark={(photoId, enabled) => void handleTogglePhotoWatermark(photoId, enabled)}
                    onSetAllWatermark={(enabled) => void handleSetAllWatermark(gallery.id, enabled)}
                    onToggleDownload={(photoId, enabled) => handleTogglePhotoDownload(photoId, enabled)}
                    onSetAllDownload={(enabled) => handleSetAllDownload(gallery.id, enabled)}
                  />
                )
              })}
            </div>
          )}
          <footer className="gallery-footer"><span>© 2026 FRANCO DIGITAL</span><span>ARCHIVO FOTOGRÁFICO / 01</span></footer>
        </div>
      </main>

      {confirmDeleteTarget && (
        <div className="gallery-modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setConfirmDeleteTarget(null) }}>
          <section className="gallery-modal gallery-modal--compact" role="dialog" aria-modal="true" aria-labelledby="confirm-delete-title">
            <header>
              <div>
                <p className="gallery-overline">ELIMINAR GALERÍA</p>
                <h2 id="confirm-delete-title">¿Eliminar “{confirmDeleteTarget.title}”?</h2>
              </div>
              <button type="button" onClick={() => setConfirmDeleteTarget(null)} aria-label="Cerrar">×</button>
            </header>
            <p className="gallery-confirm-text">Se borrarán la galería, sus {confirmDeleteTarget.photos.length} fotos y el link compartido. Esta acción no se puede deshacer.</p>
            <div className="gallery-modal__actions">
              <button type="button" className="gallery-button gallery-button--quiet" onClick={() => setConfirmDeleteTarget(null)}>Cancelar</button>
              <button type="button" className="gallery-button gallery-button--danger" disabled={busy} onClick={() => void confirmRemoveGallery()}>Sí, eliminar</button>
            </div>
          </section>
        </div>
      )}

      {showCreate && <div className="gallery-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeCreate() }}><section className="gallery-modal" role="dialog" aria-modal="true" aria-labelledby="new-gallery-title"><header><div><p className="gallery-overline">NUEVA SERIE</p><h2 id="new-gallery-title">Crear galería</h2></div><button type="button" onClick={closeCreate} aria-label="Cerrar">×</button></header><form onSubmit={submitCreate}>
        <label>Nombre de la galería<input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Ej. Final del torneo apertura" required maxLength={120} /></label>
        <div className="gallery-form-row">
          <label>Cliente / equipo<input value={clientName} onChange={(event) => setClientName(event.target.value)} placeholder="Ej. Club Hércules" required maxLength={120} /></label>
          <div className="gallery-date-field">
            <label>
              Fecha del evento
              <div className="gallery-date-input-wrap" onClick={(e) => { const inp = e.currentTarget.querySelector('input'); inp?.showPicker?.() }}>
                <input type="date" value={eventDate} onChange={(event) => setEventDate(event.target.value)} />
                <span className="gallery-date-icon" aria-hidden="true">📅</span>
              </div>
            </label>
            <div className="gallery-date-quick">
              <button type="button" onClick={() => setEventDate(new Date().toISOString().slice(0, 10))}>Hoy</button>
              <button type="button" onClick={() => { const d = new Date(); d.setDate(d.getDate() - 1); setEventDate(d.toISOString().slice(0, 10)) }}>Ayer</button>
              {eventDate && <button type="button" onClick={() => setEventDate('')}>Limpiar</button>}
            </div>
          </div>
        </div>
        <label>Precio por foto <div className="gallery-price-field"><span>$</span><input type="number" min="0" max="2147483647" step="1" inputMode="numeric" value={price} onChange={(event) => setPrice(event.target.value)} /><small>ARS</small></div></label>
        
        <div className="gallery-cover-field">
          <span className="gallery-field-label">Foto de portada (opcional)</span>
          <label className="gallery-cover-dropzone">
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file && validateFiles([file])) setCoverFile(file)
                event.target.value = ''
              }}
            />
            {coverPreviewUrl ? (
              <div className="gallery-cover-dropzone__preview">
                <img src={coverPreviewUrl} alt="Vista previa de portada" />
                <div className="gallery-cover-dropzone__info">
                  <span>{coverFile?.name}</span>
                  <button type="button" onClick={(e) => { e.preventDefault(); setCoverFile(null) }}>Quitar portada ×</button>
                </div>
              </div>
            ) : (
              <div className="gallery-cover-dropzone__prompt">
                <span className="gallery-cover-dropzone__icon">📷</span>
                <strong>Elegí una foto de portada para este evento</strong>
                <small>Se mostrará como cabecera en el link del evento y en el panel</small>
              </div>
            )}
          </label>
        </div>

        <label className="gallery-dropzone">
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            onChange={(event) => {
              const selected = Array.from(event.target.files ?? [])
              if (validateFiles(selected)) {
                setFiles(selected)
                setFileWatermarks(selected.map(() => masterWatermark))
              }
              event.target.value = ''
            }}
          />
          <span className="gallery-dropzone__icon">↑</span>
          <strong>{files.length ? `${files.length} ${files.length === 1 ? 'foto seleccionada' : 'fotos seleccionadas'}` : 'Elegí las fotos para esta galería'}</strong>
          <small>JPG, PNG o WebP · hasta 6 MB por foto</small>
          <span className="gallery-dropzone__button">Seleccionar archivos</span>
        </label>

        {/* Control de marca de agua estilo Lightroom / editor */}
        <WatermarkToggleControl
          hasWatermark={masterWatermark}
          onChange={(enabled) => {
            setMasterWatermark(enabled)
            setFileWatermarks(files.map(() => enabled))
          }}
          onApplyAll={(enabled) => {
            setMasterWatermark(enabled)
            setFileWatermarks(files.map(() => enabled))
          }}
          totalPhotos={files.length}
          watermarkedCount={fileWatermarks.filter((w) => w).length}
        />

        {filePreviews.length > 0 && (
          <div className="gallery-upload-previews" aria-label="Vista previa de las fotos seleccionadas">
            {filePreviews.map(({ file, url, hasWatermark }, index) => (
              <figure className="gallery-upload-preview" key={`${file.name}-${file.lastModified}-${index}`}>
                <img src={url} alt={`Vista previa: ${file.name}`} />
                <button
                  type="button"
                  aria-label={`Quitar ${file.name}`}
                  onClick={() => {
                    setFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))
                    setFileWatermarks((current) => current.filter((_, fileIndex) => fileIndex !== index))
                  }}
                >
                  ×
                </button>
                <button
                  type="button"
                  className={`gallery-upload-preview__wm-pill ${hasWatermark ? 'is-on' : 'is-off'}`}
                  title={hasWatermark ? 'Tiene marca de agua activa. Clic para quitarla.' : 'Sin marca de agua. Clic para activarla.'}
                  onClick={(e) => {
                    e.preventDefault()
                    setFileWatermarks((current) => {
                      const next = [...current]
                      const val = next[index] ?? masterWatermark
                      next[index] = !val
                      return next
                    })
                  }}
                >
                  {hasWatermark ? '✓ Marcada' : 'Sin marca'}
                </button>
                <figcaption title={file.name}>{file.name}</figcaption>
              </figure>
            ))}
          </div>
        )}
        <div className="gallery-modal__actions">
          <button type="button" className="gallery-button gallery-button--quiet" onClick={() => closeCreate()}>Cancelar</button>
          <button type="submit" className="gallery-button gallery-button--primary" disabled={busy}>{busy ? 'Guardando…' : 'Crear galería'} <span>↗</span></button>
        </div>
      </form></section></div>}

      {/* Modal para agregar fotos a una galería existente con control de marca de agua */}
      {addingToGallery && (
        <div className="gallery-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeAddPhotos() }}>
          <section className="gallery-modal" role="dialog" aria-modal="true" aria-labelledby="add-photos-title">
            <header>
              <div>
                <p className="gallery-overline">SUBIR FOTOS</p>
                <h2 id="add-photos-title">Agregar fotos a “{addingToGallery.title}”</h2>
              </div>
              <button type="button" onClick={closeAddPhotos} aria-label="Cerrar">×</button>
            </header>
            <form onSubmit={submitAddPhotos}>
              {/* Control de marca de agua */}
              <WatermarkToggleControl
                hasWatermark={addMasterWatermark}
                onChange={(enabled) => {
                  setAddMasterWatermark(enabled)
                  setAddFileWatermarks(addFiles.map(() => enabled))
                }}
                onApplyAll={(enabled) => {
                  setAddMasterWatermark(enabled)
                  setAddFileWatermarks(addFiles.map(() => enabled))
                }}
                totalPhotos={addFiles.length}
                watermarkedCount={addFileWatermarks.filter((w) => w).length}
              />

              <label className="gallery-dropzone">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={(event) => {
                    const more = Array.from(event.target.files ?? [])
                    if (validateFiles(more)) {
                      setAddFiles((curr) => [...curr, ...more])
                      setAddFileWatermarks((curr) => [...curr, ...more.map(() => addMasterWatermark)])
                    }
                    event.target.value = ''
                  }}
                />
                <span className="gallery-dropzone__icon">↑</span>
                <strong>{addFiles.length} {addFiles.length === 1 ? 'foto seleccionada' : 'fotos seleccionadas'}</strong>
                <small>Podés elegir más fotos o hacer clic en cada foto abajo para cambiar su marca de agua</small>
                <span className="gallery-dropzone__button">Elegir más fotos</span>
              </label>

              {addFilePreviews.length > 0 && (
                <div className="gallery-upload-previews" aria-label="Vista previa de las fotos seleccionadas">
                  {addFilePreviews.map(({ file, url, hasWatermark }, index) => (
                    <figure className="gallery-upload-preview" key={`${file.name}-${file.lastModified}-${index}`}>
                      <img src={url} alt={`Vista previa: ${file.name}`} />
                      <button
                        type="button"
                        aria-label={`Quitar ${file.name}`}
                        onClick={() => {
                          setAddFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))
                          setAddFileWatermarks((current) => current.filter((_, fileIndex) => fileIndex !== index))
                        }}
                      >
                        ×
                      </button>
                      <button
                        type="button"
                        className={`gallery-upload-preview__wm-pill ${hasWatermark ? 'is-on' : 'is-off'}`}
                        title={hasWatermark ? 'Tiene marca de agua activa. Clic para quitarla.' : 'Sin marca de agua. Clic para activarla.'}
                        onClick={(e) => {
                          e.preventDefault()
                          setAddFileWatermarks((current) => {
                            const next = [...current]
                            const val = next[index] ?? addMasterWatermark
                            next[index] = !val
                            return next
                          })
                        }}
                      >
                        {hasWatermark ? '✓ Marcada' : 'Sin marca'}
                      </button>
                      <figcaption title={file.name}>{file.name}</figcaption>
                    </figure>
                  ))}
                </div>
              )}

              <div className="gallery-modal__actions">
                <button type="button" className="gallery-button gallery-button--quiet" onClick={closeAddPhotos}>
                  Cancelar
                </button>
                <button type="submit" className="gallery-button gallery-button--primary" disabled={busy || addFiles.length === 0}>
                  {busy ? 'Subiendo fotos…' : `Subir ${addFiles.length} ${addFiles.length === 1 ? 'foto' : 'fotos'}`} <span>↗</span>
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  )
}

async function fetchCorsPhotoBlob(url: string): Promise<Blob> {
  try {
    const response = await fetch(url, { mode: 'cors', cache: 'default' })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return await response.blob()
  } catch {
    const retry = await fetch(url, { mode: 'cors', cache: 'no-store' })
    if (!retry.ok) throw new Error(`HTTP ${retry.status}`)
    return await retry.blob()
  }
}

async function downloadPhotoAsset(url: string, rawFilename: string, withWatermark = true): Promise<boolean> {
  const baseName = cleanPhotoFilename(rawFilename) || 'foto.jpg'
  const fileName = withWatermark ? baseName.replace(/(\.[^.]+)?$/, '.jpg') : baseName
  try {
    const rawBlob = await fetchCorsPhotoBlob(url)
    const finalBlob = withWatermark
      ? await renderProtectedWatermarkBlob(rawBlob, { maxDimension: 2200, quality: 0.88 })
      : rawBlob
    const downloadBlob = new Blob([finalBlob], { type: 'application/octet-stream' })
    const blobUrl = URL.createObjectURL(downloadBlob)
    const a = document.createElement('a')
    a.href = blobUrl
    a.download = fileName
    a.rel = 'noopener noreferrer'
    a.style.display = 'none'
    document.body.appendChild(a)
    a.click()
    setTimeout(() => {
      a.remove()
      URL.revokeObjectURL(blobUrl)
    }, 15000)
    return true
  } catch (err) {
    console.error('Error al descargar la foto:', err)
    return false
  }
}

function CartPhotoThumb({ photo }: { photo: PublicPhotoGallery['photos'][number] }) {
  const hasWatermark = photo.hasWatermark !== false
  const direct = photo.thumbUrl || getMemoryThumbUrl(photo.id)
  const [resolved, setResolved] = useState<{ id: string; url: string } | null>(null)
  const [erroredId, setErroredId] = useState<string | null>(null)

  useEffect(() => {
    if (direct) return
    let active = true
    void loadCachedThumbUrl(photo.id).then((cached) => {
      if (!active) return
      setResolved({ id: photo.id, url: cached || photo.url })
    })
    return () => { active = false }
  }, [direct, photo.id, photo.url])

  const candidateSrc = direct || (resolved?.id === photo.id ? resolved.url : null)
  const src = erroredId === photo.id ? photo.url : candidateSrc

  return (
    <div className={`gallery-bottom-sheet__thumb-wrap gallery-bottom-sheet__thumb--large ${hasWatermark ? 'is-watermarked' : ''}`}>
      {src ? (
        <img
          src={src}
          alt={cleanPhotoFilename(photo.filename)}
          crossOrigin="anonymous"
          decoding="async"
          draggable={false}
          onContextMenu={(e) => e.preventDefault()}
          onError={() => {
            if (src !== photo.url) setErroredId(photo.id)
          }}
          className="gallery-bottom-sheet__thumb-img"
        />
      ) : (
        <span className="gallery-client__photo-shimmer" aria-hidden="true" />
      )}
      {hasWatermark && <PhotoWatermark variant="cart" />}
    </div>
  )
}

function PublicPhotoItem({
  photo,
  index,
  galleryTitle,
  isSelected,
  loadQueue,
  onOpenPreview,
  onToggle,
}: {
  photo: PublicPhotoGallery['photos'][number]
  index: number
  galleryTitle: string
  isSelected: boolean
  loadQueue: ImageLoadQueue
  onOpenPreview: () => void
  onToggle: () => void
}) {
  const articleRef = useRef<HTMLElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const releaseRef = useRef<(() => void) | null>(null)
  const hasWatermark = photo.hasWatermark !== false
  const serverThumb = photo.thumbUrl || null
  const isEager = index < 6

  const [imgSrc, setImgSrc] = useState<string | null>(() => {
    if (serverThumb) return isEager ? serverThumb : null
    const cached = getMemoryThumbUrl(photo.id)
    if (cached) return cached
    return isEager ? photo.url : null
  })
  const [loaded, setLoaded] = useState(false)
  const [hasError, setHasError] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)
  const [shouldLoad, setShouldLoad] = useState(isEager || Boolean(serverThumb && index < 12))

  // Check persistent Cache API thumbnail for returning visits (works even after S3 URL re-signing)
  useEffect(() => {
    if (serverThumb || imgSrc) return
    let active = true
    void loadCachedThumbUrl(photo.id).then((cached) => {
      if (active && cached) {
        setImgSrc((current) => current ?? cached)
      }
    })
    return () => { active = false }
  }, [photo.id, serverThumb, imgSrc])

  // Observe viewport with modest lookahead so offscreen photos never choke the visible fold
  useEffect(() => {
    if (shouldLoad && imgSrc) return
    const node = articleRef.current
    if (!node || typeof IntersectionObserver === 'undefined') {
      setShouldLoad(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setShouldLoad(true)
          loadQueue.bump(photo.id, 1000 - index)
          observer.disconnect()
        }
      },
      { rootMargin: '320px 0px', threshold: 0.01 },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [shouldLoad, imgSrc, loadQueue, photo.id, index])

  // Enqueue network load when needed, prioritized by fold/visibility
  useEffect(() => {
    if (!shouldLoad || imgSrc) return
    const targetSrc = serverThumb || photo.url
    const priority = isEager ? (2000 - index) : (1000 - index)
    const cancel = loadQueue.enqueue(photo.id, Boolean(serverThumb), priority, (release) => {
      releaseRef.current = release
      setImgSrc(targetSrc)
    })
    return () => {
      cancel()
    }
  }, [shouldLoad, imgSrc, serverThumb, photo.url, photo.id, index, isEager, loadQueue])

  // Release slot on unmount if still holding one
  useEffect(() => () => {
    releaseRef.current?.()
    releaseRef.current = null
  }, [])

  // Handle already-cached images instantaneously without waiting for another onLoad tick
  useEffect(() => {
    if (!imgSrc) return
    const el = imgRef.current
    if (el && el.complete && el.naturalWidth > 0) {
      setLoaded(true)
      releaseRef.current?.()
      releaseRef.current = null
      if (!serverThumb && imgSrc === photo.url) {
        saveThumbFromImageElement(photo.id, el)
      }
    }
  }, [imgSrc, serverThumb, photo.id, photo.url])

  const handleLoad = () => {
    setLoaded(true)
    releaseRef.current?.()
    releaseRef.current = null
    if (!serverThumb && imgRef.current && imgSrc === photo.url) {
      saveThumbFromImageElement(photo.id, imgRef.current)
    }
  }

  const handleError = () => {
    releaseRef.current?.()
    releaseRef.current = null
    // If cached blob/thumb failed, fall back cleanly to original URL
    if (imgSrc && imgSrc !== photo.url) {
      setImgSrc(photo.url)
      return
    }
    setHasError(true)
  }

  const handleDownload = async (e: React.MouseEvent) => {
    e.stopPropagation()
    if (isDownloading) return
    setIsDownloading(true)
    try {
      const fileName = cleanPhotoFilename(photo.filename) || `foto-${index + 1}.jpg`
      await downloadPhotoAsset(photo.url, fileName, hasWatermark)
    } finally {
      setTimeout(() => setIsDownloading(false), 800)
    }
  }

  return (
    <article
      ref={articleRef}
      className={`gallery-client__photo ${isSelected ? 'is-selected' : ''} ${loaded ? 'is-loaded' : 'is-loading'} ${hasWatermark ? 'is-watermarked' : ''}`}
    >
      <button
        type="button"
        className="gallery-client__image-button"
        onClick={onOpenPreview}
        aria-label={`Ver foto ${index + 1} en grande`}
      >
        {!loaded && !hasError && (
          <div className="gallery-client__photo-skeleton" aria-hidden="true">
            <span className="gallery-client__photo-shimmer" />
            <span className="gallery-client__photo-skeleton-num">{String(index + 1).padStart(2, '0')}</span>
          </div>
        )}
        {imgSrc && (
          <img
            ref={imgRef}
            src={imgSrc}
            alt={`${galleryTitle}, foto ${index + 1}`}
            crossOrigin="anonymous"
            loading={isEager ? 'eager' : 'lazy'}
            fetchPriority={index < 2 ? 'high' : (index < 6 ? 'auto' : 'low')}
            decoding="async"
            draggable={false}
            onContextMenu={(e) => e.preventDefault()}
            onLoad={handleLoad}
            onError={handleError}
            className={`gallery-client__photo-img ${loaded ? 'is-visible' : 'is-hidden'}`}
          />
        )}
        {hasWatermark && loaded && <PhotoWatermark variant="grid" />}
      </button>
      <button
        type="button"
        className="gallery-client__check"
        onClick={(e) => {
          e.stopPropagation()
          onToggle()
        }}
        aria-pressed={isSelected}
        aria-label={`${isSelected ? 'Quitar' : 'Seleccionar'} foto ${index + 1}`}
      >
        {isSelected ? '✓' : '+'}
      </button>
      {photo.allowDownload && (
        <button
          type="button"
          className={`gallery-client__download-btn ${isDownloading ? 'is-downloading' : ''}`}
          onClick={handleDownload}
          aria-label={`Descargar foto ${index + 1}`}
          title="Descargar foto"
        >
          {isDownloading ? <span className="gallery-spinner" /> : <RiDownloadLine />}
        </button>
      )}
      <span className="gallery-client__photo-price">
        {photo.priceArs ? currency.format(photo.priceArs) : 'Sin cargo'}
      </span>
    </article>
  )
}

function TrashIcon({ className = '' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M19 7L18.133 19.142A2 2 0 0 1 16.138 21H7.862a2 2 0 0 1-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v3M4 7h16"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function PublicGallerySkeleton({
  onBack,
  hint,
}: {
  onBack?: (e: React.MouseEvent) => void
  hint?: ReturnType<typeof getGalleryHint>
}) {
  const hintCover = hint?.coverThumbUrl || hint?.coverPhotoUrl
  return (
    <div className="gallery-client is-skeleton-state" aria-busy="true" aria-label="Cargando galería de fotos">
      {hint ? (
        <header className="gallery-client__hero">
          {hintCover ? (
            <img
              src={hintCover}
              alt={`Portada de ${hint.title}`}
              className="gallery-client__hero-image"
              crossOrigin="anonymous"
              fetchPriority="high"
              decoding="async"
              draggable={false}
              onContextMenu={(e) => e.preventDefault()}
            />
          ) : (
            <div className="gallery-client__hero-fallback"><PhotoMark /></div>
          )}
          <div className="gallery-client__hero-gradient" aria-hidden="true" />
          <div className="gallery-client__hero-top">
            <a className="gallery-client__back" href="/galerias" onClick={onBack}>
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <g clipPath="url(#gallery-back-arrow-clip)">
                  <path d="M13.5303 8.53033C13.8232 8.23744 13.8232 7.76256 13.5303 7.46967C13.2374 7.17678 12.7626 7.17678 12.4697 7.46967L8.46967 11.4697C8.32902 11.6103 8.25 11.8011 8.25 12C8.25 12.1989 8.32902 12.3897 8.46967 12.5303L12.4697 16.5303C12.7626 16.8232 13.2374 16.8232 13.5303 16.5303C13.8232 16.2374 13.8232 15.7626 13.5303 15.4697L10.0607 12L13.5303 8.53033Z" fill="currentColor" />
                  <path fillRule="evenodd" clipRule="evenodd" d="M12 .25C5.51065 .25 .25 5.51065 .25 12S5.51065 23.75 12 23.75 23.75 18.4893 23.75 12 18.4893 .25 12 .25ZM1.75 12C1.75 6.33908 6.33908 1.75 12 1.75S22.25 6.33908 22.25 12 17.6609 22.25 12 22.25 1.75 17.6609 1.75 12Z" fill="currentColor" />
                </g>
                <defs><clipPath id="gallery-back-arrow-clip"><rect width="24" height="24" fill="currentColor" /></clipPath></defs>
              </svg>
              Volver a galerías
            </a>
            <span className="gallery-client__hero-tag">GALERÍA DE FOTOS</span>
          </div>
          <div className="gallery-client__hero-body">
            {hint.clientName && (
              <p className="gallery-client__hero-meta">
                <span className="gallery-client__hero-client">{hint.clientName}</span>
                {hint.eventDate && (
                  <span className="gallery-client__hero-date">
                    {' · '}
                    {new Date(`${hint.eventDate}T12:00:00`).toLocaleDateString('es-AR', {
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    })}
                  </span>
                )}
              </p>
            )}
            <h1 className="gallery-client__hero-title">{hint.title}</h1>
            <div className="gallery-client__hero-bar">
              <div className="gallery-client__hero-loading-badge">
                <span className="gallery-spinner" />
                <span>
                  {hint.photoCount
                    ? `Preparando ${hint.photoCount} fotos…`
                    : 'Cargando fotos del evento…'}
                </span>
              </div>
            </div>
          </div>
        </header>
      ) : null}
      <main className="gallery-client__main">
        {!hint && (
          <>
            <a className="gallery-client__back" href="/galerias" onClick={onBack}>
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <g clipPath="url(#gallery-back-arrow-clip)">
                  <path d="M13.5303 8.53033C13.8232 8.23744 13.8232 7.76256 13.5303 7.46967C13.2374 7.17678 12.7626 7.17678 12.4697 7.46967L8.46967 11.4697C8.32902 11.6103 8.25 11.8011 8.25 12C8.25 12.1989 8.32902 12.3897 8.46967 12.5303L12.4697 16.5303C12.7626 16.8232 13.2374 16.8232 13.5303 16.5303C13.8232 16.2374 13.8232 15.7626 13.5303 15.4697L10.0607 12L13.5303 8.53033Z" fill="currentColor" />
                  <path fillRule="evenodd" clipRule="evenodd" d="M12 .25C5.51065 .25 .25 5.51065 .25 12S5.51065 23.75 12 23.75 23.75 18.4893 23.75 12 18.4893 .25 12 .25ZM1.75 12C1.75 6.33908 6.33908 1.75 12 1.75S22.25 6.33908 22.25 12 17.6609 22.25 12 22.25 1.75 17.6609 1.75 12Z" fill="currentColor" />
                </g>
                <defs><clipPath id="gallery-back-arrow-clip"><rect width="24" height="24" fill="currentColor" /></clipPath></defs>
              </svg>
              Volver a galerías
            </a>

            {/* Portada y encabezado esqueleto inmediato */}
            <header className="gallery-client__hero gallery-client__hero--skeleton">
              <div className="gallery-client__hero-media">
                <span className="gallery-client__hero-tag">GALERÍA DE FOTOS</span>
                <div className="gallery-client__skeleton-shimmer" />
              </div>
              <div className="gallery-client__hero-body">
                <div className="gallery-client__skeleton-line gallery-client__skeleton-line--client" />
                <div className="gallery-client__skeleton-line gallery-client__skeleton-line--title" />
                <div className="gallery-client__hero-bar">
                  <div className="gallery-client__hero-loading-badge">
                    <span className="gallery-spinner" />
                    <span>Cargando fotos del evento…</span>
                  </div>
                </div>
              </div>
            </header>
          </>
        )}

        {/* Grilla esqueleto inmediata */}
        <section className="gallery-client__grid" aria-hidden="true">
          {Array.from({ length: 8 }).map((_, i) => (
            <article key={i} className="gallery-client__photo is-skeleton-card">
              <div className="gallery-client__photo-skeleton">
                <span className="gallery-client__photo-shimmer" />
                <span className="gallery-client__photo-skeleton-num">{String(i + 1).padStart(2, '0')}</span>
              </div>
            </article>
          ))}
        </section>
      </main>
    </div>
  )
}

function LightboxMedia({
  photo,
  galleryTitle,
  index,
}: {
  photo: PublicPhotoGallery['photos'][number]
  galleryTitle: string
  index: number
}) {
  const hasWatermark = photo.hasWatermark !== false
  const cacheRef = useRef<Map<string, string>>(new Map())
  const [protectedState, setProtectedState] = useState<{ id: string; url: string } | null>(null)
  const [readyId, setReadyId] = useState<string | null>(null)
  const fallbackSrc = photo.thumbUrl || getMemoryThumbUrl(photo.id) || photo.url

  useEffect(() => {
    if (!hasWatermark) return
    let active = true
    const existing = cacheRef.current.get(photo.id)
    if (existing) {
      queueMicrotask(() => {
        if (active) setProtectedState({ id: photo.id, url: existing })
      })
      return () => { active = false }
    }
    void fetchCorsPhotoBlob(photo.url)
      .then((blob) => renderProtectedWatermarkBlob(blob, { maxDimension: 1500, quality: 0.85 }))
      .then((watermarkedBlob) => {
        if (!active) return
        const objectUrl = URL.createObjectURL(watermarkedBlob)
        const map = cacheRef.current
        map.set(photo.id, objectUrl)
        if (map.size > 6) {
          const oldest = map.keys().next().value
          if (oldest && oldest !== photo.id) {
            const oldUrl = map.get(oldest)
            map.delete(oldest)
            if (oldUrl) URL.revokeObjectURL(oldUrl)
          }
        }
        setProtectedState({ id: photo.id, url: objectUrl })
      })
      .catch(() => {
        // Keep CSS blur + anti-AI watermark overlay fallback active
      })
    return () => { active = false }
  }, [photo.id, photo.url, hasWatermark])

  useEffect(() => {
    const map = cacheRef.current
    return () => {
      map.forEach((url) => URL.revokeObjectURL(url))
      map.clear()
    }
  }, [])

  const protectedUrl = hasWatermark && protectedState?.id === photo.id ? protectedState.url : null
  const fullLoaded = readyId === photo.id

  if (hasWatermark && protectedUrl) {
    return (
      <div className="gallery-lightbox__media is-protected-baked">
        <img
          src={protectedUrl}
          alt={`${galleryTitle}, foto ${index + 1}`}
          draggable={false}
          decoding="async"
          onContextMenu={(e) => e.preventDefault()}
          className="gallery-lightbox__img is-baked"
        />
      </div>
    )
  }

  return (
    <div className={`gallery-lightbox__media ${hasWatermark ? 'is-watermarked' : ''}`}>
      <img
        src={hasWatermark ? fallbackSrc : photo.url}
        alt={`${galleryTitle}, foto ${index + 1}`}
        crossOrigin="anonymous"
        draggable={false}
        decoding="async"
        onLoad={() => setReadyId(photo.id)}
        onContextMenu={(e) => e.preventDefault()}
        className={`gallery-lightbox__img ${hasWatermark ? 'is-watermarked' : ''} ${fullLoaded ? 'is-ready' : ''}`}
      />
      {hasWatermark && <PhotoWatermark variant="lightbox" />}
    </div>
  )
}

function PublicGallery({ token, onNavigate }: { token: string; onNavigate?: (path: string) => void }) {
  const initialCache = useMemo(() => getCachedPublishedGallery(token), [token])
  const coverHint = useMemo(() => getGalleryHint(token), [token])
  const loadQueue = useMemo(() => createImageLoadQueue(6, 10), [])

  const [gallery, setGallery] = useState<PublicPhotoGallery | null>(() => initialCache?.data ?? null)
  const [selected, setSelected] = useState<string[]>(() => (
    initialCache?.data.photos
      .filter((photo) => initialCache.data.clientSelectedPhotoIds.includes(photo.id))
      .map((photo) => photo.id) ?? []
  ))
  const [previewIndex, setPreviewIndex] = useState<number | null>(null)
  const [loading, setLoading] = useState(() => !initialCache)
  const [unavailable, setUnavailable] = useState(false)
  const [selectionError, setSelectionError] = useState('')
  const [cartSheetOpen, setCartSheetOpen] = useState(false)
  const [selectionToast, setSelectionToast] = useState<string | null>(null)
  const toastTimerRef = useRef<number | null>(null)
  const [isDownloadingLightbox, setIsDownloadingLightbox] = useState(false)
  const selectionQueue = useRef(Promise.resolve())

  const handleBack = (e: React.MouseEvent) => {
    if (onNavigate && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault()
      onNavigate('/galerias')
    }
  }

  useEffect(() => {
    let active = true
    const cached = getCachedPublishedGallery(token)
    if (cached && !cached.isStale) {
      return () => { active = false }
    }

    getPublishedGallery(token, Boolean(cached?.isStale))
      .then((result) => {
        if (!active) return
        if (!result) {
          if (!cached) setUnavailable(true)
          return
        }
        setGallery((prev) => {
          // Avoid replacing URLs for unchanged photos on background refresh
          if (
            prev
            && prev.id === result.id
            && prev.coverPhotoId === result.coverPhotoId
            && prev.title === result.title
            && prev.clientName === result.clientName
            && prev.eventDate === result.eventDate
            && prev.photos.length === result.photos.length
            && prev.photos.every((p, idx) => {
              const np = result.photos[idx]
              return np && p.id === np.id && p.hasWatermark === np.hasWatermark && p.allowDownload === np.allowDownload && p.priceArs === np.priceArs && Boolean(p.thumbUrl) === Boolean(np.thumbUrl)
            })
          ) {
            return prev
          }
          return result
        })
        setSelected(result.photos.filter((photo) => result.clientSelectedPhotoIds.includes(photo.id)).map((photo) => photo.id))
        setUnavailable(false)
      })
      .catch(() => { if (active && !cached) setUnavailable(true) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [token])

  const openPreview = (index: number) => {
    setPreviewIndex(index)
  }

  const navigatePreview = useCallback((step: number) => {
    if (!gallery || !gallery.photos.length) return
    setPreviewIndex((current) => {
      if (current === null) return null
      return (current + step + gallery.photos.length) % gallery.photos.length
    })
  }, [gallery])

  const handleLightboxDownload = useCallback(async () => {
    if (previewIndex === null || !gallery || isDownloadingLightbox) return
    const currentPhoto = gallery.photos[previewIndex]
    if (!currentPhoto) return
    setIsDownloadingLightbox(true)
    try {
      const fileName = cleanPhotoFilename(currentPhoto.filename) || `foto-${previewIndex + 1}.jpg`
      await downloadPhotoAsset(currentPhoto.url, fileName, currentPhoto.hasWatermark !== false)
    } finally {
      setTimeout(() => setIsDownloadingLightbox(false), 800)
    }
  }, [previewIndex, gallery, isDownloadingLightbox])

  // Precarga silenciosa en lightbox de la foto anterior y siguiente (CORS consistente para reusar caché)
  useEffect(() => {
    if (previewIndex === null || !gallery) return
    const len = gallery.photos.length
    if (len <= 1) return
    const nextIdx = (previewIndex + 1) % len
    const prevIdx = (previewIndex - 1 + len) % len
    for (const idx of [nextIdx, prevIdx]) {
      const target = gallery.photos[idx]
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.decoding = 'async'
      img.src = target.url
    }
  }, [previewIndex, gallery])

  useEffect(() => {
    if (previewIndex === null || !gallery) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreviewIndex(null)
      if (event.key === 'ArrowRight') navigatePreview(1)
      if (event.key === 'ArrowLeft') navigatePreview(-1)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [gallery, previewIndex, navigatePreview])

  const selectedPhotos = useMemo(() => gallery?.photos.filter((photo) => selected.includes(photo.id)) ?? [], [gallery, selected])
  const total = selectedPhotos.reduce((sum, photo) => sum + photo.priceArs, 0)
  const orderUrl = `https://wa.me/${whatsappPhone}`

  useEffect(() => {
    if (!cartSheetOpen) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCartSheetOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [cartSheetOpen])

  const togglePhoto = (id: string) => {
    const adding = !selected.includes(id)
    const next = adding ? [...selected, id] : selected.filter((photoId) => photoId !== id)
    setSelected(next)
    setSelectionError('')
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    if (adding) {
      const nextPhotos = gallery?.photos.filter((p) => next.includes(p.id)) ?? []
      const nextTotal = nextPhotos.reduce((sum, p) => sum + p.priceArs, 0)
      setSelectionToast(`${next.length} ${next.length === 1 ? 'foto seleccionada' : 'fotos seleccionadas'} · ${currency.format(nextTotal)}`)
      toastTimerRef.current = window.setTimeout(() => setSelectionToast(null), 2000)
    } else if (next.length === 0) {
      setSelectionToast(null)
    }
    selectionQueue.current = selectionQueue.current
      .catch(() => undefined)
      .then(() => saveGalleryPhotoSelections(token, next))
      .then(() => setSelectionError(''))
      .catch(() => setSelectionError('No pudimos guardar tus favoritas. Revisá tu conexión e intentá marcar una foto de nuevo.'))
  }

  return (
    <div className="gallery-client">
      {loading ? (
        <PublicGallerySkeleton onBack={handleBack} hint={coverHint} />
      ) : unavailable || !gallery ? (
        <main className="gallery-client__state">
          <span className="gallery-client__empty-mark">×</span>
          <p className="gallery-overline">LINK NO DISPONIBLE</p>
          <h1>Esta galería<br /><em>no está disponible.</em></h1>
          <p>El link puede haber vencido o todavía no fue publicado. Escribile a Franco para pedir acceso.</p>
          <a className="gallery-button gallery-button--primary" href={`https://wa.me/${whatsappPhone}?text=${encodeURIComponent('Hola Franco, necesito ayuda con el link de una galería.')}`} target="_blank" rel="noreferrer">
            Escribir por WhatsApp <span>↗</span>
          </a>
        </main>
      ) : (
        <>
          {/* Portada y encabezado full-bleed del evento debajo del navbar */}
          <header className="gallery-client__hero">
            {(gallery.coverThumbUrl || gallery.coverPhotoUrl || gallery.photos[0]?.url) ? (
              <>
                {(gallery.coverThumbUrl || coverHint?.coverThumbUrl) && (
                  <img
                    src={gallery.coverThumbUrl || coverHint?.coverThumbUrl || ''}
                    alt=""
                    aria-hidden="true"
                    className="gallery-client__hero-image gallery-client__hero-image--base"
                    crossOrigin="anonymous"
                    draggable={false}
                    fetchPriority="high"
                    decoding="async"
                  />
                )}
                <img
                  src={gallery.coverPhotoUrl || gallery.photos[0]?.url}
                  alt={`Portada de ${gallery.title}`}
                  className="gallery-client__hero-image"
                  crossOrigin="anonymous"
                  draggable={false}
                  fetchPriority="high"
                  decoding="async"
                  onContextMenu={(e) => e.preventDefault()}
                />
              </>
            ) : (
              <div className="gallery-client__hero-fallback">
                <PhotoMark />
              </div>
            )}
            <div className="gallery-client__hero-gradient" aria-hidden="true" />

            <div className="gallery-client__hero-top">
              <a className="gallery-client__back" href="/galerias" onClick={handleBack}>
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <g clipPath="url(#gallery-back-arrow-clip)">
                    <path d="M13.5303 8.53033C13.8232 8.23744 13.8232 7.76256 13.5303 7.46967C13.2374 7.17678 12.7626 7.17678 12.4697 7.46967L8.46967 11.4697C8.32902 11.6103 8.25 11.8011 8.25 12C8.25 12.1989 8.32902 12.3897 8.46967 12.5303L12.4697 16.5303C12.7626 16.8232 13.2374 16.8232 13.5303 16.5303C13.8232 16.2374 13.8232 15.7626 13.5303 15.4697L10.0607 12L13.5303 8.53033Z" fill="currentColor" />
                    <path fillRule="evenodd" clipRule="evenodd" d="M12 .25C5.51065 .25 .25 5.51065 .25 12S5.51065 23.75 12 23.75 23.75 18.4893 23.75 12 18.4893 .25 12 .25ZM1.75 12C1.75 6.33908 6.33908 1.75 12 1.75S22.25 6.33908 22.25 12 17.6609 22.25 12 22.25 1.75 17.6609 1.75 12Z" fill="currentColor" />
                  </g>
                  <defs><clipPath id="gallery-back-arrow-clip"><rect width="24" height="24" fill="currentColor" /></clipPath></defs>
                </svg>
                Volver a galerías
              </a>
              <span className="gallery-client__hero-tag">GALERÍA DE FOTOS</span>
            </div>

            <div className="gallery-client__hero-body">
              <div className="gallery-client__hero-brand-row">
                <div className="gallery-client__hero-avatar">
                  <img src={francoLogo} alt="Franco Digital" className="public-gallery-hero__logo" />
                </div>
                <a
                  href="https://www.instagram.com/francodigital__/"
                  target="_blank"
                  rel="noreferrer"
                  className="gallery-client__hero-instagram"
                  aria-label="Instagram @francodigital__"
                >
                  <ReiconInstagram className="public-gallery-hero__instagram-icon" />
                  <span>@francodigital__</span>
                </a>
              </div>
              <p className="gallery-client__hero-meta">
                <span className="gallery-client__hero-client">{gallery.clientName}</span>
                {gallery.eventDate && (
                  <span className="gallery-client__hero-date">
                    {' · '}
                    {new Date(`${gallery.eventDate}T12:00:00`).toLocaleDateString('es-AR', {
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    })}
                  </span>
                )}
              </p>
              <h1 className="gallery-client__hero-title">{gallery.title}</h1>
              <div className="gallery-client__hero-bar">
                <span className="gallery-client__hero-count">
                  <strong>{gallery.photos.length}</strong> {gallery.photos.length === 1 ? 'foto disponible' : 'fotos disponibles'}
                </span>
                <span className="gallery-client__hero-tip">
                  Tocá una foto para ampliarla o usá <strong>＋</strong> para elegir tus fotos
                </span>
              </div>
            </div>
          </header>

          <main className="gallery-client__main">

            {selectionError && <p className="gallery-client__selection-error" role="alert">{selectionError}</p>}
            {gallery.photos.length ? (
              <section className="gallery-client__grid" aria-label="Fotos disponibles">
                {gallery.photos.map((photo, index) => {
                  const isSelected = selected.includes(photo.id)
                  return (
                    <PublicPhotoItem
                      key={photo.id}
                      photo={photo}
                      index={index}
                      galleryTitle={gallery.title}
                      isSelected={isSelected}
                      loadQueue={loadQueue}
                      onOpenPreview={() => openPreview(index)}
                      onToggle={() => togglePhoto(photo.id)}
                    />
                  )
                })}
              </section>
            ) : (
              <div className="gallery-client__no-photos">Todavía no hay fotos en esta galería.</div>
            )}
            <section className="gallery-client__contact" aria-label="Contacto">
              <h2>Comunicate conmigo</h2>
              <div className="gallery-client__contact-actions">
                <a className="gallery-client__contact-whatsapp" href={`https://wa.me/${whatsappPhone}?text=${encodeURIComponent(`Hola Franco, tengo una consulta sobre la galería "${gallery.title}".`)}`} target="_blank" rel="noreferrer">
                  <WhatsAppLogo className="gallery-client__contact-whatsapp-icon" />
                  <span>Hablar con Franco Digital</span>
                  <i aria-hidden="true">↗</i>
                </a>
                <a className="gallery-client__contact-logo" href="/" onClick={(e) => { if (onNavigate && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); onNavigate('/'); } }} aria-label="Franco Digital, ir al inicio">
                  <img src={francoLogo} alt="Logo FD" />
                </a>
              </div>
            </section>
          </main>
          {previewIndex !== null && gallery.photos[previewIndex] && (
            <div
              className={`gallery-lightbox ${selectedPhotos.length > 0 ? 'has-order-bar' : ''}`}
              role="presentation"
              onMouseDown={(event) => { if (event.target === event.currentTarget) setPreviewIndex(null) }}
            >
              <section className="gallery-lightbox__dialog" role="dialog" aria-modal="true" aria-label={`Vista previa de la foto ${previewIndex + 1}`}>
                <div className="gallery-lightbox__top-actions">
                  {gallery.photos[previewIndex].allowDownload && (
                    <button
                      type="button"
                      className={`gallery-lightbox__top-download ${isDownloadingLightbox ? 'is-downloading' : ''}`}
                      onClick={handleLightboxDownload}
                      aria-label="Descargar foto"
                      title="Descargar foto"
                    >
                      {isDownloadingLightbox ? <span className="gallery-spinner" /> : <RiDownloadLine />}
                      <span>Descargar</span>
                    </button>
                  )}
                  <button className="gallery-lightbox__close" type="button" onClick={() => setPreviewIndex(null)} aria-label="Cerrar vista previa">✕</button>
                </div>
                {gallery.photos.length > 1 && (
                  <button className="gallery-lightbox__nav gallery-lightbox__nav--previous" type="button" onClick={() => navigatePreview(-1)} aria-label="Foto anterior">‹</button>
                )}
                <LightboxMedia
                  photo={gallery.photos[previewIndex]}
                  galleryTitle={gallery.title}
                  index={previewIndex}
                />
                <div className="gallery-lightbox__caption">
                  <span>{String(previewIndex + 1).padStart(2, '0')} / {String(gallery.photos.length).padStart(2, '0')} · {cleanPhotoFilename(gallery.photos[previewIndex].filename)}</span>
                  <div className="gallery-lightbox__caption-actions">
                    <button
                      type="button"
                      className="gallery-lightbox__select-button"
                      aria-pressed={selected.includes(gallery.photos[previewIndex].id)}
                      onClick={() => togglePhoto(gallery.photos[previewIndex].id)}
                    >
                      <ReiconCart className="gallery-lightbox__select-icon" />
                      <span>{selected.includes(gallery.photos[previewIndex].id) ? '✓ Elegida' : '+ Elegir foto'}</span>
                    </button>
                    {gallery.photos[previewIndex].allowDownload && (
                      <button
                        type="button"
                        className={`gallery-lightbox__download-btn ${isDownloadingLightbox ? 'is-downloading' : ''}`}
                        aria-label="Descargar foto"
                        title="Descargar foto"
                        onClick={handleLightboxDownload}
                      >
                        {isDownloadingLightbox ? <span className="gallery-spinner" /> : <RiDownloadLine />}
                        <span>Descargar</span>
                      </button>
                    )}
                  </div>
                </div>
                {gallery.photos.length > 1 && (
                  <button className="gallery-lightbox__nav gallery-lightbox__nav--next" type="button" onClick={() => navigatePreview(1)} aria-label="Foto siguiente">›</button>
                )}
              </section>
            </div>
          )}

          {/* Botón persistente de carrito arriba a la derecha */}
          <div className="gallery-cart-floating">
            <button
              type="button"
              className={`gallery-cart-fab ${cartSheetOpen ? 'is-open' : ''}`}
              onClick={() => setCartSheetOpen(true)}
              aria-expanded={cartSheetOpen}
              aria-label={selectedPhotos.length ? `Carrito: ${selectedPhotos.length} fotos seleccionadas` : 'Carrito'}
            >
              <ReiconCart className="gallery-cart-fab__icon" />
              {selectedPhotos.length > 0 && (
                <span className="gallery-cart-fab__badge">{selectedPhotos.length}</span>
              )}
            </button>
          </div>

          {cartSheetOpen && createPortal(
            <div className="gallery-bottom-sheet" role="dialog" aria-modal="true" aria-label="Carrito de fotos seleccionadas">
              <div className="gallery-bottom-sheet__backdrop" onClick={() => setCartSheetOpen(false)} aria-hidden="true" />
              <div className="gallery-bottom-sheet__panel gallery-bottom-sheet__panel--large">
                <div
                  className="gallery-bottom-sheet__handle-bar"
                  onClick={() => setCartSheetOpen(false)}
                  role="button"
                  tabIndex={0}
                  aria-label="Cerrar panel"
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setCartSheetOpen(false) } }}
                >
                  <span className="gallery-bottom-sheet__handle" />
                </div>

                <header className="gallery-bottom-sheet__header">
                  <div className="gallery-bottom-sheet__header-title">
                    <ReiconCart className="gallery-bottom-sheet__header-icon" />
                    <h3>Fotos en el carrito</h3>
                    <span className="gallery-bottom-sheet__count">{selectedPhotos.length}</span>
                  </div>
                  <button type="button" className="gallery-bottom-sheet__close" onClick={() => setCartSheetOpen(false)} aria-label="Cerrar carrito">✕</button>
                </header>

                <div className="gallery-bottom-sheet__body">
                  {selectedPhotos.length === 0 ? (
                    <div className="gallery-bottom-sheet__empty">
                      <p>Todavía no elegiste fotos. Tocá <strong>＋</strong> en cualquier foto para agregarla.</p>
                      <button type="button" className="gallery-button gallery-button--small" onClick={() => setCartSheetOpen(false)}>
                        Volver a la galería
                      </button>
                    </div>
                  ) : (
                    <ul className="gallery-bottom-sheet__list gallery-bottom-sheet__list--large">
                      {selectedPhotos.map((photo) => (
                        <li key={photo.id} className="gallery-bottom-sheet__item gallery-bottom-sheet__item--large">
                          <CartPhotoThumb photo={photo} />
                          <div className="gallery-bottom-sheet__item-info">
                            <span className="gallery-bottom-sheet__item-name" title={photo.filename}>{cleanPhotoFilename(photo.filename)}</span>
                            <span className="gallery-bottom-sheet__item-price">{photo.priceArs ? currency.format(photo.priceArs) : 'Sin cargo'}</span>
                          </div>
                          <button
                            type="button"
                            className="gallery-bottom-sheet__remove gallery-bottom-sheet__remove--floating"
                            onClick={() => togglePhoto(photo.id)}
                            aria-label={`Quitar ${cleanPhotoFilename(photo.filename)}`}
                            title="Quitar foto"
                          >
                            <TrashIcon />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {selectedPhotos.length > 0 && (
                  <footer className="gallery-bottom-sheet__footer">
                    <div className="gallery-bottom-sheet__subtotal">
                      <span>Total ({selectedPhotos.length} {selectedPhotos.length === 1 ? 'foto' : 'fotos'})</span>
                      <strong>{currency.format(total)}</strong>
                    </div>
                    <a
                      href={orderUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="gallery-bottom-sheet__cta"
                    >
                      <WhatsAppLogo className="gallery-bottom-sheet__whatsapp-icon" />
                      <span>Pedir por WhatsApp</span>
                    </a>
                  </footer>
                )}
              </div>
            </div>,
            document.body,
          )}

          {selectionToast && createPortal(
            <div className="gallery-selection-toast" role="status" aria-live="polite">
              <span className="gallery-selection-toast__dot">✓</span>
              <span>{selectionToast}</span>
            </div>,
            document.body,
          )}
        </>
      )}
    </div>
  )
}

function ReiconInstagram({ className = '' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M9 22H15C20 22 22 20 22 15V9C22 4 20 2 15 2H9C4 2 2 4 2 9V15C2 20 4 22 9 22Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12 15.5C13.933 15.5 15.5 13.933 15.5 12C15.5 10.067 13.933 8.5 12 8.5C10.067 8.5 8.5 10.067 8.5 12C8.5 13.933 10.067 15.5 12 15.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M17.6361 7H17.6477" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function isGalleryNew(createdAt?: string, eventDate?: string): boolean {
  const reference = createdAt || (eventDate ? `${eventDate}T12:00:00` : null)
  if (!reference) return false
  const time = new Date(reference).getTime()
  if (Number.isNaN(time)) return false
  const diffDays = (Date.now() - time) / (1000 * 60 * 60 * 24)
  // Es nuevo si fue publicado/creado en los últimos 14 días
  return diffDays >= -1 && diffDays <= 14
}

function formatEventDate(dateString?: string): string {
  if (!dateString) return ''
  const date = new Date(`${dateString}T12:00:00`)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('es-AR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).replace('.', '')
}

function DirectoryCartSheet({
  isOpen,
  onClose,
  galleries,
  onNavigate,
}: {
  isOpen: boolean
  onClose: () => void
  galleries: PublishedGalleryLink[]
  onNavigate?: (path: string) => void
}) {
  const activeItems = useMemo(() => {
    if (!isOpen) return []
    const items: { gallery: PublishedGalleryLink; count: number }[] = []
    for (const g of galleries) {
      try {
        const raw = localStorage.getItem(`gallery-selected-${g.shareToken}`)
        if (raw) {
          const parsed = JSON.parse(raw)
          if (Array.isArray(parsed) && parsed.length > 0) {
            items.push({ gallery: g, count: parsed.length })
          }
        }
      } catch {
        // ignore
      }
    }
    return items
  }, [isOpen, galleries])

  useEffect(() => {
    if (!isOpen) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, onClose])

  if (!isOpen) return null

  return (
    <div className="gallery-bottom-sheet" role="dialog" aria-modal="true" aria-label="Carrito">
      <div className="gallery-bottom-sheet__backdrop" onClick={onClose} aria-hidden="true" />
      <div className="gallery-bottom-sheet__panel">
        <div
          className="gallery-bottom-sheet__handle-bar"
          onClick={onClose}
          role="button"
          tabIndex={0}
          aria-label="Cerrar panel"
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClose() } }}
        >
          <span className="gallery-bottom-sheet__handle" />
        </div>
        <header className="gallery-bottom-sheet__header">
          <div className="gallery-bottom-sheet__header-title">
            <ReiconCart className="gallery-bottom-sheet__header-icon" />
            <h3>Tu carrito</h3>
          </div>
          <button type="button" className="gallery-bottom-sheet__close" onClick={onClose} aria-label="Cerrar">✕</button>
        </header>
        <div className="gallery-bottom-sheet__body">
          {activeItems.length === 0 ? (
            <div className="gallery-bottom-sheet__empty">
              <p>No tenés fotos guardadas todavía.</p>
              <p style={{ fontSize: '0.75rem', color: '#7a7d80', margin: 0 }}>Entrá a un evento para elegir tus fotos favoritas.</p>
              <button
                type="button"
                className="gallery-button gallery-button--small"
                onClick={() => {
                  onClose()
                  const el = document.getElementById('eventos')
                  el?.scrollIntoView({ behavior: 'smooth' })
                }}
              >
                Explorar eventos
              </button>
            </div>
          ) : (
            <ul className="gallery-bottom-sheet__list">
              {activeItems.map(({ gallery, count }) => (
                <li key={gallery.id} className="gallery-bottom-sheet__item">
                  <img
                    src={gallery.coverThumbUrl || gallery.coverPhotoUrl || gallery.previewPhotos[0]?.url}
                    alt={gallery.title}
                    crossOrigin="anonymous"
                    decoding="async"
                    className="gallery-bottom-sheet__thumb"
                  />
                  <div className="gallery-bottom-sheet__item-info">
                    <span className="gallery-bottom-sheet__item-name">{gallery.title}</span>
                    <span className="gallery-bottom-sheet__item-price">{count} {count === 1 ? 'foto elegida' : 'fotos elegidas'}</span>
                  </div>
                  <a
                    href={galleryShareUrl(gallery.shareToken)}
                    onClick={(e) => {
                      if (onNavigate && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                        e.preventDefault()
                        onClose()
                        onNavigate(`/galeria/${gallery.shareToken}`)
                      }
                    }}
                    className="gallery-button gallery-button--primary gallery-button--small"
                    style={{ minHeight: '34px', fontSize: '0.68rem', paddingInline: '0.8rem', flexShrink: 0 }}
                  >
                    Ver fotos
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}

function DirectoryCartButton({ onClick }: { onClick: () => void }) {
  const [cartCount, setCartCount] = useState(0)

  useEffect(() => {
    const updateCount = () => {
      let count = 0
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (key && (key.startsWith('gallery-selected-') || key.startsWith('gallery-cart-count-'))) {
          try {
            const raw = localStorage.getItem(key)
            if (raw) {
              const parsed = JSON.parse(raw)
              if (Array.isArray(parsed)) count += parsed.length
              else if (typeof parsed === 'number') count += parsed
            }
          } catch {
            // ignore
          }
        }
      }
      setCartCount(count)
    }

    updateCount()
    window.addEventListener('storage', updateCount)
    window.addEventListener('gallery-selection-changed', updateCount)
    return () => {
      window.removeEventListener('storage', updateCount)
      window.removeEventListener('gallery-selection-changed', updateCount)
    }
  }, [])

  return (
    <button
      type="button"
      onClick={onClick}
      className="public-gallery-nav__cart"
      aria-label={cartCount ? `Carrito: ${cartCount} fotos seleccionadas` : 'Carrito'}
      title={cartCount ? `${cartCount} fotos seleccionadas` : 'Carrito'}
    >
      <ReiconCart className="public-gallery-nav__cart-icon" />
      {cartCount > 0 && <span className="public-gallery-nav__cart-badge">{cartCount}</span>}
    </button>
  )
}

function PublishedEventCard({ gallery, index = 0, onNavigate }: { gallery: PublishedGalleryLink; index?: number; onNavigate?: (path: string) => void }) {
  const isNew = isGalleryNew(gallery.createdAt, gallery.eventDate)
  const formattedDate = formatEventDate(gallery.eventDate)
  const coverUrl = gallery.coverThumbUrl || gallery.coverPhotoUrl || gallery.previewPhotos[0]?.url

  const handleOpen = (e: React.MouseEvent) => {
    if (onNavigate && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault()
      onNavigate(`/galeria/${gallery.shareToken}`)
    }
  }

  return (
    <article className="public-event-card">
      <a
        href={galleryShareUrl(gallery.shareToken)}
        onClick={handleOpen}
        onMouseEnter={() => prefetchPublishedGallery(gallery.shareToken)}
        onFocus={() => prefetchPublishedGallery(gallery.shareToken)}
        onTouchStart={() => prefetchPublishedGallery(gallery.shareToken)}
        className="public-event-card__link"
        aria-label={`Ver fotos de ${gallery.title}`}
      >
        <div className="public-event-card__media">
          {coverUrl ? (
            <img
              src={coverUrl}
              alt={`Portada de ${gallery.title}`}
              crossOrigin="anonymous"
              loading={index < 4 ? 'eager' : 'lazy'}
              fetchPriority={index < 2 ? 'high' : 'auto'}
              decoding="async"
              className="public-event-card__img"
            />
          ) : (
            <div className="public-event-card__placeholder">
              <PhotoMark />
            </div>
          )}

          {/* Etiqueta Nuevo si es reciente */}
          {isNew && (
            <span className="public-event-card__badge-new">
              Nuevo
            </span>
          )}

          {/* Insignia con conteo de fotos */}
          <span className="public-event-card__badge-count">
            <svg viewBox="0 0 24 24" fill="none" className="public-event-card__camera-icon" aria-hidden="true">
              <path d="M4 7H8L9.5 5H14.5L16 7H20C21.1 7 22 7.9 22 9V19C22 20.1 21.1 21 20 21H4C2.9 21 2 20.1 2 19V9C2 7.9 2.9 7 4 7Z" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="12" cy="14" r="3.5" stroke="currentColor" strokeWidth="1.6" />
            </svg>
            <span>
              {gallery.photoCount
                ? `${gallery.photoCount.toLocaleString('es-AR')} fotos`
                : 'Ver fotos'}
            </span>
          </span>
        </div>

        <div className="public-event-card__body">
          <h3 className="public-event-card__title">{gallery.title}</h3>
          <p className="public-event-card__meta">
            {formattedDate}
            {gallery.clientName ? ` · ${gallery.clientName}` : ''}
          </p>
        </div>
      </a>
    </article>
  )
}

function PublicGalleryDirectory({ onNavigate }: { onNavigate?: (path: string) => void }) {
  const initialList = useMemo(() => getCachedPublishedGalleries(), [])
  const [galleries, setGalleries] = useState<PublishedGalleryLink[]>(() => initialList?.data ?? [])
  const [loading, setLoading] = useState(() => !initialList)
  const [failed, setFailed] = useState(false)
  const [search, setSearch] = useState('')
  const [cartModalOpen, setCartModalOpen] = useState(false)

  useEffect(() => {
    let active = true
    const cached = getCachedPublishedGalleries()
    if (cached && !cached.isStale) {
      return () => { active = false }
    }
    listPublishedGalleries(Boolean(cached?.isStale))
      .then((result) => {
        if (!active) return
        setGalleries(result)
        setFailed(false)
      })
      .catch(() => { if (active && !cached) setFailed(true) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  useEffect(() => () => {
    galleries.flatMap((gallery) => gallery.previewPhotos)
      .filter((photo) => photo.url.startsWith('blob:'))
      .forEach((photo) => URL.revokeObjectURL(photo.url))
  }, [galleries])

  const normalizeSearch = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-AR').trim()
  const normalizedQuery = normalizeSearch(search)
  const visibleGalleries = galleries.filter((gallery) => {
    if (!normalizedQuery) return true
    const date = gallery.eventDate ? new Date(`${gallery.eventDate}T12:00:00`).toLocaleDateString('es-AR') : ''
    const client = gallery.clientName ?? ''
    return normalizeSearch(`${gallery.title} ${gallery.eventDate} ${date} ${client}`).includes(normalizedQuery)
  })

  return (
    <div className="public-gallery-directory route-view">
      {/* Hero superior con fondo de Franco, perfil centrado y barra de nav */}
      <header className="public-gallery-hero">
        <img
          src={francoPortrait}
          alt="Franco Digital Fotografía"
          className="public-gallery-hero__bg"
          fetchPriority="high"
          decoding="async"
        />
        <div className="public-gallery-hero__overlay" aria-hidden="true" />

        {/* Barra superior: Volver a la izquierda y Carrito a la derecha */}
        <nav className="public-gallery-nav" aria-label="Navegación de galerías">
          <a
            href="/"
            onClick={(e) => {
              if (onNavigate && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault()
                onNavigate('/')
              }
            }}
            className="public-gallery-nav__back"
            aria-label="Volver al inicio"
            title="Volver al inicio"
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M15 19L8 12L15 5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </a>
          <DirectoryCartButton onClick={() => setCartModalOpen(true)} />
        </nav>

        {/* Perfil central: avatar con logo, nombre y red social */}
        <div className="public-gallery-hero__content">
          <div className="public-gallery-hero__avatar">
            <img src={francoLogo} alt="Logo Franco Digital" className="public-gallery-hero__logo" />
          </div>
          <h1 className="public-gallery-hero__title">francodigital</h1>
          <a
            href="https://www.instagram.com/francodigital__/"
            target="_blank"
            rel="noreferrer"
            className="public-gallery-hero__instagram"
            aria-label="Instagram @francodigital__"
          >
            <ReiconInstagram className="public-gallery-hero__instagram-icon" />
            <span>@francodigital__</span>
          </a>
        </div>

        {/* Buscador de eventos anclado al borde inferior del hero */}
        <div className="public-gallery-search-wrap">
          <label className="public-gallery-search">
            <svg viewBox="0 0 24 24" fill="none" className="public-gallery-search__icon" aria-hidden="true">
              <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
              <path d="M20 20L16.5 16.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscá tu evento"
              autoComplete="off"
              aria-label="Buscar tu evento"
            />
            {search && (
              <button
                type="button"
                className="public-gallery-search__clear"
                onClick={() => setSearch('')}
                aria-label="Limpiar búsqueda"
              >
                ×
              </button>
            )}
          </label>
        </div>
      </header>

      {/* Listado de eventos */}
      <main className="public-gallery-main" id="eventos">
        <div className="public-gallery-heading">
          <h2>Eventos</h2>
          <span className="public-gallery-count">{visibleGalleries.length}</span>
        </div>

        {loading ? (
          <div className="public-gallery-grid" aria-busy="true" aria-label="Cargando eventos">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="public-event-card is-skeleton">
                <div className="public-event-card__media">
                  <div className="gallery-client__skeleton-shimmer" />
                </div>
                <div className="public-event-card__body">
                  <div className="gallery-client__skeleton-line" style={{ width: '68%', height: '18px', marginBottom: '0.45rem' }} />
                  <div className="gallery-client__skeleton-line" style={{ width: '46%', height: '13px' }} />
                </div>
              </div>
            ))}
          </div>
        ) : failed ? (
          <div className="public-gallery-state">
            <p>No pudimos cargar los eventos ahora. Volvé a intentarlo en unos minutos.</p>
          </div>
        ) : galleries.length === 0 ? (
          <div className="public-gallery-state">
            <p>Todavía no hay eventos publicados.</p>
          </div>
        ) : visibleGalleries.length === 0 ? (
          <div className="public-gallery-state">
            <p>No encontramos eventos con esa búsqueda.</p>
            <button
              type="button"
              className="gallery-button gallery-button--quiet"
              onClick={() => setSearch('')}
            >
              Ver todos los eventos
            </button>
          </div>
        ) : (
          <div className="public-gallery-grid">
            {visibleGalleries.map((gallery, index) => (
              <PublishedEventCard key={gallery.id} gallery={gallery} index={index} onNavigate={onNavigate} />
            ))}
          </div>
        )}
      </main>

      <DirectoryCartSheet
        isOpen={cartModalOpen}
        onClose={() => setCartModalOpen(false)}
        galleries={galleries}
        onNavigate={onNavigate}
      />
    </div>
  )
}

export default function GalleryStudio({
  mode,
  token = '',
  onNavigate,
}: {
  mode: 'admin' | 'gallery' | 'directory'
  token?: string
  onNavigate?: (path: string) => void
}) {
  const [authReady, setAuthReady] = useState(usingDemoGalleryStore)
  const [signedIn, setSignedIn] = useState(usingDemoGalleryStore)

  useEffect(() => {
    if (!isAwsConfigured) return
    let mounted = true
    isAdminSession().then((admin) => {
      if (mounted) {
        setSignedIn(admin)
        setAuthReady(true)
      }
    })
    return () => {
      mounted = false
    }
  }, [])

  if (mode === 'gallery') return <PublicGallery key={token} token={token} onNavigate={onNavigate} />
  if (mode === 'directory') return <PublicGalleryDirectory onNavigate={onNavigate} />
  if (!isAwsConfigured && !usingDemoGalleryStore) {
    return <main className="gallery-client__state"><h1>Panel no disponible</h1><p>La conexión segura no está configurada. Contactá al administrador del sitio.</p></main>
  }
  if (!authReady) return <div className="gallery-client__state"><span className="gallery-spinner" /><p>Abriendo el panel…</p></div>
  if (!signedIn) return <AdminLogin onSignedIn={() => setSignedIn(true)} />

  const handleSignOut = async () => {
    await signOut()
    setSignedIn(false)
  }
  return <AdminDashboard onSignOut={() => void handleSignOut()} />
}
