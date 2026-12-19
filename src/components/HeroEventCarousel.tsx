import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { projects } from '../projects'
import type { PublishedGalleryLink } from '../galleries/galleryStore'
import './HeroEventCarousel.css'

export interface HeroCarouselCardItem {
  id: string
  kind: 'gallery' | 'project'
  title: string
  meta: string
  coverUrl: string
  href: string
  badgeLabel: string
  isNew?: boolean
  countLabel: string
  shareToken?: string
}

function isRecentGallery(createdAt?: string, eventDate?: string): boolean {
  const reference = createdAt || (eventDate ? `${eventDate}T12:00:00` : null)
  if (!reference) return false
  const time = new Date(reference).getTime()
  if (Number.isNaN(time)) return false
  const diffDays = (Date.now() - time) / (1000 * 60 * 60 * 24)
  return diffDays >= -1 && diffDays <= 14
}

function formatShortDate(dateString?: string): string {
  if (!dateString) return ''
  const date = new Date(`${dateString}T12:00:00`)
  if (Number.isNaN(date.getTime())) return ''
  return date
    .toLocaleDateString('es-AR', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
    .replace('.', '')
}

function projectToCard(project: (typeof projects)[number]): HeroCarouselCardItem {
  const discipline = project.category.split('/')[0]?.trim() || project.type
  return {
    id: `project-${project.slug}`,
    kind: 'project',
    title: project.title,
    meta: `${project.category} · ${project.year}`,
    coverUrl: project.images[0],
    href: `/proyectos/${project.slug}`,
    badgeLabel: discipline,
    countLabel: `${project.images.length} fotos`,
  }
}

function galleryToCard(gallery: PublishedGalleryLink): HeroCarouselCardItem | null {
  const coverUrl = gallery.coverThumbUrl || gallery.coverPhotoUrl || gallery.previewPhotos[0]?.url
  if (!coverUrl) return null
  const formattedDate = formatShortDate(gallery.eventDate)
  const metaParts = [formattedDate, gallery.clientName].filter(Boolean)
  const isNew = isRecentGallery(gallery.createdAt, gallery.eventDate)

  return {
    id: `gallery-${gallery.id}`,
    kind: 'gallery',
    title: gallery.title,
    meta: metaParts.join(' · ') || 'Galería publicada',
    coverUrl,
    href: `/galeria/${gallery.shareToken}`,
    badgeLabel: isNew ? 'Nuevo' : 'En vivo',
    isNew,
    countLabel: gallery.photoCount
      ? `${gallery.photoCount.toLocaleString('es-AR')} fotos`
      : 'Ver fotos',
    shareToken: gallery.shareToken,
  }
}

export default function HeroEventCarousel({
  onNavigate,
}: {
  onNavigate: (path: string) => void
}) {
  const [liveGalleries, setLiveGalleries] = useState<PublishedGalleryLink[]>([])
  const [prefetchFn, setPrefetchFn] = useState<((token: string) => void) | null>(null)
  const [isPaused, setIsPaused] = useState(false)
  const [canPrev, setCanPrev] = useState(false)
  const [canNext, setCanNext] = useState(true)
  const trackRef = useRef<HTMLDivElement>(null)
  const dragState = useRef({
    active: false,
    startX: 0,
    startScroll: 0,
    moved: false,
  })

  useEffect(() => {
    let active = true
    import('../galleries/galleryStore')
      .then(async (store) => {
        if (!active) return
        setPrefetchFn(() => store.prefetchPublishedGallery)
        const cached = store.getCachedPublishedGalleries()
        if (cached && cached.data.length > 0) {
          setLiveGalleries(cached.data)
          if (!cached.isStale) return
        }
        const published = await store.listPublishedGalleries(Boolean(cached?.isStale))
        if (active && published.length > 0) {
          setLiveGalleries(published)
        }
      })
      .catch(() => {
        // Gracefully keep static featured coverages if galleries endpoint is unavailable
      })
    return () => {
      active = false
    }
  }, [])

  const galleryCards = useMemo(
    () =>
      liveGalleries
        .map(galleryToCard)
        .filter((item): item is HeroCarouselCardItem => item !== null)
        .slice(0, 6),
    [liveGalleries],
  )

  const items = useMemo<HeroCarouselCardItem[]>(() => {
    const projectCards = projects.map(projectToCard)
    if (galleryCards.length >= 6) return galleryCards
    return [...galleryCards, ...projectCards.slice(0, Math.max(4, 7 - galleryCards.length))]
  }, [galleryCards])

  const hasLiveEvents = galleryCards.length > 0

  const syncScrollButtons = () => {
    const track = trackRef.current
    if (!track) return
    const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth)
    setCanPrev(track.scrollLeft > 12)
    setCanNext(track.scrollLeft < maxScroll - 12)
  }

  useEffect(() => {
    syncScrollButtons()
    window.addEventListener('resize', syncScrollButtons, { passive: true })
    return () => window.removeEventListener('resize', syncScrollButtons)
  }, [items.length])

  const scrollStep = (direction: -1 | 1) => {
    const track = trackRef.current
    if (!track) return
    const firstCard = track.querySelector<HTMLElement>('.hero-event-card')
    const cardWidth = firstCard ? firstCard.getBoundingClientRect().width + 16 : 320
    const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth)

    if (direction === 1 && track.scrollLeft >= maxScroll - 16) {
      track.scrollTo({ left: 0, behavior: 'smooth' })
      return
    }
    if (direction === -1 && track.scrollLeft <= 16) {
      track.scrollTo({ left: maxScroll, behavior: 'smooth' })
      return
    }
    track.scrollBy({ left: direction * cardWidth, behavior: 'smooth' })
  }

  useEffect(() => {
    if (isPaused || items.length <= 1) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const timer = window.setInterval(() => {
      const track = trackRef.current
      if (!track || document.visibilityState !== 'visible') return
      const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth)
      if (maxScroll <= 0) return

      const firstCard = track.querySelector<HTMLElement>('.hero-event-card')
      const cardWidth = firstCard ? firstCard.getBoundingClientRect().width + 16 : 320
      if (track.scrollLeft >= maxScroll - 18) {
        track.scrollTo({ left: 0, behavior: 'smooth' })
      } else {
        track.scrollBy({ left: cardWidth, behavior: 'smooth' })
      }
    }, 4600)

    return () => window.clearInterval(timer)
  }, [isPaused, items.length])

  const handleCardClick = (item: HeroCarouselCardItem) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (dragState.current.moved) {
      event.preventDefault()
      dragState.current.moved = false
      return
    }
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    onNavigate(item.href)
  }

  return (
    <div
      className="hero-events-showcase"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => {
        setIsPaused(false)
        dragState.current.active = false
      }}
      onFocus={() => setIsPaused(true)}
      onBlur={() => setIsPaused(false)}
      onTouchStart={() => setIsPaused(true)}
    >
      <div className="hero-events-header">
        <div className="hero-events-heading">
          <span className={`hero-events-dot ${hasLiveEvents ? 'is-live' : ''}`} aria-hidden="true" />
          <span className="hero-events-label">
            {hasLiveEvents ? 'Eventos y galerías en vivo' : 'Eventos y coberturas destacadas'}
          </span>
        </div>

        <div className="hero-events-controls">
          <a
            className="hero-events-all"
            href="/galerias"
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
              event.preventDefault()
              onNavigate('/galerias')
            }}
          >
            <span>Ver todas</span>
            <span aria-hidden="true">→</span>
          </a>

          <div className="hero-events-arrows" aria-label="Controles del carrusel">
            <button
              type="button"
              className="hero-events-arrow"
              onClick={() => scrollStep(-1)}
              aria-label="Evento anterior"
              disabled={!canPrev && items.length <= 3}
            >
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M15 18L9 12L15 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <button
              type="button"
              className="hero-events-arrow"
              onClick={() => scrollStep(1)}
              aria-label="Siguiente evento"
              disabled={!canNext && items.length <= 3}
            >
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M9 18L15 12L9 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      <div
        ref={trackRef}
        className="hero-events-track"
        onScroll={syncScrollButtons}
        onMouseDown={(event) => {
          const track = trackRef.current
          if (!track) return
          dragState.current = {
            active: true,
            startX: event.pageX,
            startScroll: track.scrollLeft,
            moved: false,
          }
        }}
        onMouseMove={(event) => {
          const track = trackRef.current
          if (!track || !dragState.current.active) return
          const delta = event.pageX - dragState.current.startX
          if (Math.abs(delta) > 6) {
            dragState.current.moved = true
          }
          track.scrollLeft = dragState.current.startScroll - delta
        }}
        onMouseUp={() => {
          dragState.current.active = false
        }}
      >
        {items.map((item, index) => (
          <article className="hero-event-card" key={item.id}>
            <a
              className="hero-event-card__link"
              href={item.href}
              onClick={handleCardClick(item)}
              onMouseEnter={() => {
                if (item.shareToken && prefetchFn) prefetchFn(item.shareToken)
              }}
              onTouchStart={() => {
                if (item.shareToken && prefetchFn) prefetchFn(item.shareToken)
              }}
              draggable={false}
            >
              <div className="hero-event-card__media">
                <img
                  src={item.coverUrl}
                  alt={`Portada de ${item.title}`}
                  crossOrigin={item.kind === 'gallery' ? 'anonymous' : undefined}
                  loading={index < 3 ? 'eager' : 'lazy'}
                  fetchPriority={index < 2 ? 'high' : 'auto'}
                  decoding="async"
                  draggable={false}
                />
                <div className="hero-event-card__scrim" aria-hidden="true" />
                <span className={`hero-event-card__badge ${item.isNew ? 'is-new' : ''}`}>
                  {item.badgeLabel}
                </span>
                <span className="hero-event-card__count">
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M4 7H8L9.5 5H14.5L16 7H20C21.1 7 22 7.9 22 9V19C22 20.1 21.1 21 20 21H4C2.9 21 2 20.1 2 19V9C2 7.9 2.9 7 4 7Z"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <circle cx="12" cy="14" r="3.5" stroke="currentColor" strokeWidth="1.6" />
                  </svg>
                  <span>{item.countLabel}</span>
                </span>
              </div>

              <div className="hero-event-card__body">
                <h2 className="hero-event-card__title">{item.title}</h2>
                <p className="hero-event-card__meta">{item.meta}</p>
              </div>
            </a>
          </article>
        ))}
      </div>
    </div>
  )
}
