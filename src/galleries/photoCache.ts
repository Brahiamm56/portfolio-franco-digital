const THUMB_CACHE_NAME = 'fd-gallery-thumbs-v1'
const THUMB_KEY_PREFIX = '/__fd_thumb_v1__/'
const MAX_CACHE_ENTRIES = 320
const MAX_MEMORY_URLS = 180
const GALLERY_HINTS_KEY = 'fd_gallery_hints_v1'

export type GalleryHint = {
  title: string
  clientName?: string
  eventDate?: string
  photoCount?: number
  coverPhotoUrl?: string | null
  coverThumbUrl?: string | null
}

const memoryThumbUrls = new Map<string, string>()
const pendingThumbSaves = new Set<string>()
const galleryHints = new Map<string, GalleryHint>()
let hintsLoaded = false

function loadHintsFromSession() {
  if (hintsLoaded || typeof window === 'undefined') return
  hintsLoaded = true
  try {
    const raw = sessionStorage.getItem(GALLERY_HINTS_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw) as Record<string, GalleryHint>
    for (const [token, hint] of Object.entries(parsed)) {
      if (hint && typeof hint.title === 'string') {
        galleryHints.set(token, hint)
      }
    }
  } catch {
    // ignore storage errors
  }
}

function persistHintsToSession() {
  if (typeof window === 'undefined') return
  try {
    const entries = Array.from(galleryHints.entries()).slice(-24)
    sessionStorage.setItem(GALLERY_HINTS_KEY, JSON.stringify(Object.fromEntries(entries)))
  } catch {
    // ignore quota errors
  }
}

export function rememberGalleryHint(shareToken: string, hint: GalleryHint) {
  if (!shareToken) return
  loadHintsFromSession()
  const existing = galleryHints.get(shareToken)
  galleryHints.set(shareToken, { ...existing, ...hint })
  persistHintsToSession()
}

export function getGalleryHint(shareToken: string): GalleryHint | null {
  if (!shareToken) return null
  loadHintsFromSession()
  return galleryHints.get(shareToken) ?? null
}

function rememberMemoryThumbUrl(photoId: string, blobUrl: string) {
  if (memoryThumbUrls.has(photoId)) {
    memoryThumbUrls.delete(photoId)
  }
  memoryThumbUrls.set(photoId, blobUrl)
  // Keep LRU bounded; avoid revoking URLs that may still be rendered on screen
  if (memoryThumbUrls.size > MAX_MEMORY_URLS) {
    const oldestKey = memoryThumbUrls.keys().next().value
    if (oldestKey) memoryThumbUrls.delete(oldestKey)
  }
}

export function getMemoryThumbUrl(photoId: string): string | null {
  const url = memoryThumbUrls.get(photoId)
  if (!url) return null
  // Touch LRU
  memoryThumbUrls.delete(photoId)
  memoryThumbUrls.set(photoId, url)
  return url
}

function thumbCacheKey(photoId: string) {
  return `${THUMB_KEY_PREFIX}${encodeURIComponent(photoId)}`
}

async function openThumbCache(): Promise<Cache | null> {
  if (typeof window === 'undefined' || !('caches' in window)) return null
  try {
    return await caches.open(THUMB_CACHE_NAME)
  } catch {
    return null
  }
}

export async function loadCachedThumbUrl(photoId: string): Promise<string | null> {
  const inMemory = getMemoryThumbUrl(photoId)
  if (inMemory) return inMemory
  const cache = await openThumbCache()
  if (!cache) return null
  try {
    const match = await cache.match(thumbCacheKey(photoId))
    if (!match) return null
    const blob = await match.blob()
    if (!blob.size) return null
    const url = URL.createObjectURL(blob)
    rememberMemoryThumbUrl(photoId, url)
    return url
  } catch {
    return null
  }
}

export async function saveThumbBlob(photoId: string, blob: Blob) {
  if (!photoId || !blob.size) return
  const blobUrl = URL.createObjectURL(blob)
  rememberMemoryThumbUrl(photoId, blobUrl)
  const cache = await openThumbCache()
  if (!cache) return
  try {
    await cache.put(
      thumbCacheKey(photoId),
      new Response(blob, {
        headers: {
          'Content-Type': blob.type || 'image/webp',
          'Cache-Control': 'public, max-age=604800',
        },
      }),
    )
    const keys = await cache.keys()
    if (keys.length > MAX_CACHE_ENTRIES) {
      const toRemove = keys.slice(0, keys.length - MAX_CACHE_ENTRIES)
      await Promise.all(toRemove.map((req) => cache.delete(req)))
    }
  } catch {
    // ignore quota errors
  }
}

function scheduleIdle(task: () => void) {
  if (typeof window === 'undefined') return
  const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback
  if (typeof ric === 'function') {
    ric(task, { timeout: 1200 })
  } else {
    window.setTimeout(task, 180)
  }
}

let webpEncodeSupport: boolean | null = null
export function supportsWebpEncode(): boolean {
  if (webpEncodeSupport !== null) return webpEncodeSupport
  if (typeof document === 'undefined') {
    webpEncodeSupport = false
    return false
  }
  try {
    const canvas = document.createElement('canvas')
    canvas.width = 2
    canvas.height = 2
    webpEncodeSupport = canvas.toDataURL('image/webp').startsWith('data:image/webp')
  } catch {
    webpEncodeSupport = false
  }
  return webpEncodeSupport
}

export function saveThumbFromImageElement(photoId: string, img: HTMLImageElement, maxDimension = 560) {
  if (!photoId || pendingThumbSaves.has(photoId) || memoryThumbUrls.has(photoId)) return
  if (!img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) return
  pendingThumbSaves.add(photoId)
  scheduleIdle(() => {
    try {
      const ratio = Math.min(1, maxDimension / Math.max(img.naturalWidth, img.naturalHeight))
      const width = Math.max(1, Math.round(img.naturalWidth * ratio))
      const height = Math.max(1, Math.round(img.naturalHeight * ratio))
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        pendingThumbSaves.delete(photoId)
        return
      }
      ctx.drawImage(img, 0, 0, width, height)
      const type = supportsWebpEncode() ? 'image/webp' : 'image/jpeg'
      canvas.toBlob(
        (blob) => {
          pendingThumbSaves.delete(photoId)
          if (blob && blob.size > 0) {
            void saveThumbBlob(photoId, blob)
          }
        },
        type,
        0.72,
      )
    } catch {
      // Tainted canvas or decode issue — skip silently
      pendingThumbSaves.delete(photoId)
    }
  })
}

export async function removeCachedThumbs(photoIds: string[]) {
  if (!photoIds.length) return
  for (const id of photoIds) {
    memoryThumbUrls.delete(id)
  }
  const cache = await openThumbCache()
  if (!cache) return
  await Promise.all(photoIds.map((id) => cache.delete(thumbCacheKey(id)).catch(() => false)))
}

/* ── Prioritized Image Load Queue ────────────────────────────────────── */

type QueueItem = {
  key: string
  isThumb: boolean
  priority: number
  seq: number
  start: (release: () => void) => void
}

export type ImageLoadQueue = {
  enqueue: (key: string, isThumb: boolean, priority: number, start: (release: () => void) => void) => () => void
  bump: (key: string, priority: number) => void
}

export function createImageLoadQueue(maxFullConcurrent = 6, maxThumbConcurrent = 10): ImageLoadQueue {
  let activeFull = 0
  let activeThumb = 0
  let seqCounter = 0
  const pending: QueueItem[] = []
  const releasedKeys = new Set<string>()

  const pickNextIndex = () => {
    let bestIdx = -1
    let bestPriority = -Infinity
    let bestSeq = Infinity
    for (let i = 0; i < pending.length; i++) {
      const item = pending[i]
      const canRun = (activeFull + activeThumb) < maxThumbConcurrent && (item.isThumb || activeFull < maxFullConcurrent)
      if (!canRun) continue
      if (item.priority > bestPriority || (item.priority === bestPriority && item.seq < bestSeq)) {
        bestPriority = item.priority
        bestSeq = item.seq
        bestIdx = i
      }
    }
    return bestIdx
  }

  const pump = () => {
    while (pending.length > 0) {
      const idx = pickNextIndex()
      if (idx === -1) return
      const [item] = pending.splice(idx, 1)
      if (item.isThumb) activeThumb += 1
      else activeFull += 1
      let done = false
      const release = () => {
        if (done) return
        done = true
        releasedKeys.delete(item.key)
        if (item.isThumb) activeThumb = Math.max(0, activeThumb - 1)
        else activeFull = Math.max(0, activeFull - 1)
        pump()
      }
      releasedKeys.add(item.key)
      item.start(release)
    }
  }

  return {
    enqueue(key, isThumb, priority, start) {
      const existingIdx = pending.findIndex((item) => item.key === key)
      if (existingIdx !== -1) {
        pending[existingIdx].priority = Math.max(pending[existingIdx].priority, priority)
        pump()
        return () => {
          const i = pending.findIndex((item) => item.key === key)
          if (i !== -1) pending.splice(i, 1)
        }
      }
      if (releasedKeys.has(key)) {
        return () => undefined
      }
      pending.push({ key, isThumb, priority, seq: seqCounter++, start })
      pump()
      return () => {
        const i = pending.findIndex((item) => item.key === key)
        if (i !== -1) pending.splice(i, 1)
      }
    },
    bump(key, priority) {
      const item = pending.find((entry) => entry.key === key)
      if (item && priority > item.priority) {
        item.priority = priority
        pump()
      }
    },
  }
}

/* ── Hardened Anti-AI Watermark + Subtle Difuminado Renderer ─────────── */

let canvasFilterSupport: boolean | null = null
function supportsCanvasFilter(ctx: CanvasRenderingContext2D): boolean {
  if (canvasFilterSupport !== null) return canvasFilterSupport
  try {
    ctx.save()
    ctx.filter = 'blur(1px)'
    canvasFilterSupport = ctx.filter === 'blur(1px)'
    ctx.restore()
  } catch {
    canvasFilterSupport = false
  }
  return canvasFilterSupport
}

function drawSoftenedImage(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement,
  width: number,
  height: number,
  blurPx: number,
  extraCssFilter = '',
) {
  if (supportsCanvasFilter(ctx)) {
    const bleed = Math.ceil(blurPx * 2)
    ctx.save()
    ctx.filter = `blur(${blurPx.toFixed(2)}px)${extraCssFilter ? ` ${extraCssFilter}` : ''}`
    ctx.drawImage(source, -bleed, -bleed, width + bleed * 2, height + bleed * 2)
    ctx.restore()
    return
  }

  // Fallback for older browsers (e.g. Safari < 18) without CanvasRenderingContext2D.filter:
  // downscale -> upscale produces a smooth Gaussian-like softening everywhere.
  const factor = Math.max(0.14, Math.min(0.65, 1 / (1 + blurPx * 0.42)))
  const tmp = document.createElement('canvas')
  tmp.width = Math.max(1, Math.round(width * factor))
  tmp.height = Math.max(1, Math.round(height * factor))
  const tmpCtx = tmp.getContext('2d')
  if (tmpCtx) {
    tmpCtx.imageSmoothingEnabled = true
    tmpCtx.imageSmoothingQuality = 'high'
    tmpCtx.drawImage(source, 0, 0, tmp.width, tmp.height)
    ctx.save()
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(tmp, 0, 0, width, height)
    ctx.restore()
  } else {
    ctx.drawImage(source, 0, 0, width, height)
  }
}

export async function renderProtectedWatermarkBlob(
  sourceBlob: Blob,
  options: { maxDimension?: number; quality?: number } = {},
): Promise<Blob> {
  const maxDimension = options.maxDimension ?? 2200
  const quality = options.quality ?? 0.88
  const bitmapUrl = URL.createObjectURL(sourceBlob)

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = reject
      el.src = bitmapUrl
    })

    const naturalW = img.naturalWidth || img.width
    const naturalH = img.naturalHeight || img.height
    const scale = Math.min(1, maxDimension / Math.max(naturalW, naturalH))
    const width = Math.max(1, Math.round(naturalW * scale))
    const height = Math.max(1, Math.round(naturalH * scale))
    const minDim = Math.min(width, height)

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return sourceBlob

    // 1. Subtle global difuminado — keeps faces & details clearly recognizable while
    // softening fine micro-texture so screenshots aren't crisp enough to steal or strip cleanly.
    const baseBlur = Math.max(0.8, Math.min(2.5, minDim * 0.0016))
    drawSoftenedImage(ctx, img, width, height, baseBlur, 'contrast(0.97) saturate(0.95)')

    // 2. Soft frosted diagonal blur ribbons (stronger localized diffusion).
    // Optically diffused bands are much harder for AI inpainting to invert cleanly.
    const ribbonScale = Math.min(1, 720 / Math.max(width, height))
    const offW = Math.max(1, Math.round(width * ribbonScale))
    const offH = Math.max(1, Math.round(height * ribbonScale))
    const blurCanvas = document.createElement('canvas')
    blurCanvas.width = offW
    blurCanvas.height = offH
    const blurCtx = blurCanvas.getContext('2d')
    if (blurCtx) {
      const ribbonBlur = Math.max(2.6, Math.min(6.5, minDim * ribbonScale * 0.0075))
      drawSoftenedImage(blurCtx, img, offW, offH, ribbonBlur)

      const diag = Math.hypot(width, height)
      const bandPositions = [-diag * 0.24, 0, diag * 0.24]
      const bandThickness = Math.max(38, minDim * 0.088)

      ctx.save()
      ctx.beginPath()
      ctx.translate(width / 2, height / 2)
      ctx.rotate(-0.49) // ~-28 deg
      for (const y of bandPositions) {
        ctx.rect(-diag, y - bandThickness / 2, diag * 2, bandThickness)
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clip()
      ctx.globalAlpha = 0.52
      ctx.drawImage(blurCanvas, 0, 0, width, height)
      ctx.globalAlpha = 1
      ctx.fillStyle = 'rgba(255, 255, 255, 0.04)'
      ctx.fillRect(0, 0, width, height)
      ctx.restore()
    }

    // 3. Dual-tone diagonal wave & cross-hatch hairlines (breaks uniform subtraction filters)
    const diag = Math.hypot(width, height)
    const lineStep = Math.max(54, minDim * 0.115)
    ctx.save()
    ctx.translate(width / 2, height / 2)
    ctx.rotate(-0.49)
    ctx.lineWidth = Math.max(0.9, minDim * 0.0014)
    for (let y = -diag, row = 0; y <= diag; y += lineStep, row++) {
      ctx.beginPath()
      ctx.strokeStyle = row % 2 === 0 ? 'rgba(255, 255, 255, 0.2)' : 'rgba(10, 12, 16, 0.16)'
      const amp = Math.max(4, minDim * 0.008)
      const freq = 0.022 + (row % 3) * 0.004
      let first = true
      for (let x = -diag; x <= diag; x += 48) {
        const wy = y + Math.sin(x * freq + row) * amp
        if (first) {
          ctx.moveTo(x, wy)
          first = false
        } else {
          ctx.lineTo(x, wy)
        }
      }
      ctx.stroke()
    }
    ctx.restore()

    // 4. Staggered dual-tone text matrix across the entire frame (including subject/center)
    const patternFontSize = Math.max(15, Math.round(minDim * 0.028))
    const subFontSize = Math.max(10, Math.round(patternFontSize * 0.62))
    const stepX = patternFontSize * 10.2
    const stepY = patternFontSize * 4.4

    ctx.save()
    ctx.translate(width / 2, height / 2)
    ctx.rotate(-0.49)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'

    let rowIdx = 0
    for (let y = -diag; y <= diag; y += stepY) {
      const stagger = (rowIdx % 2) * (stepX * 0.5)
      let colIdx = 0
      for (let x = -diag; x <= diag; x += stepX) {
        const px = x + stagger
        const isPrimary = (rowIdx + colIdx) % 2 === 0
        ctx.font = `700 ${isPrimary ? patternFontSize : subFontSize}px "Space Grotesk", sans-serif`
        const text = isPrimary ? '© FRANCO DIGITAL' : 'VISTA PREVIA · PROTEGIDA'
        ctx.lineWidth = Math.max(1, patternFontSize * 0.07)
        ctx.strokeStyle = isPrimary ? 'rgba(0, 0, 0, 0.24)' : 'rgba(0, 0, 0, 0.16)'
        ctx.fillStyle = isPrimary ? 'rgba(255, 255, 255, 0.29)' : 'rgba(255, 255, 255, 0.19)'
        ctx.strokeText(text, px, y)
        ctx.fillText(text, px, y)
        colIdx += 1
      }
      rowIdx += 1
    }
    ctx.restore()

    // 5. Compact translucent central brand pill (unmistakable without blocking the face)
    const pillFontSize = Math.max(13, Math.round(minDim * 0.026))
    const label = '© FRANCO DIGITAL'
    ctx.save()
    ctx.font = `700 ${pillFontSize}px "Space Grotesk", sans-serif`
    const metrics = ctx.measureText(label)
    const padX = pillFontSize * 1.15
    const padY = pillFontSize * 0.52
    const boxW = metrics.width + padX * 2
    const boxH = pillFontSize + padY * 2
    const boxX = (width - boxW) / 2
    const boxY = (height - boxH) / 2
    const radius = boxH / 2
    ctx.fillStyle = 'rgba(10, 12, 16, 0.48)'
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)'
    ctx.lineWidth = Math.max(1.2, pillFontSize * 0.07)
    ctx.beginPath()
    ctx.roundRect(boxX, boxY, boxW, boxH, radius)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, width / 2, height / 2)
    ctx.restore()

    const outType = sourceBlob.type === 'image/webp' && supportsWebpEncode() ? 'image/webp' : 'image/jpeg'
    return await new Promise<Blob>((resolve) => {
      canvas.toBlob((out) => resolve(out ?? sourceBlob), outType, quality)
    })
  } finally {
    URL.revokeObjectURL(bitmapUrl)
  }
}
