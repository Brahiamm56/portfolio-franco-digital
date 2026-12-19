import { getUrl, remove, uploadData } from 'aws-amplify/storage'
import { dataClient, isAwsConfigured } from './awsClient'
import { rememberGalleryHint, removeCachedThumbs, saveThumbBlob, supportsWebpEncode } from './photoCache'

const LOCAL_GALLERIES_KEY = 'franco-digital-galleries-v2'
const ASSET_DB_NAME = 'franco-digital-gallery-assets-v2'
const ASSET_STORE_NAME = 'photos'
const maxPhotoSize = 6 * 1024 * 1024
const photoExtensions: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}
const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable'

export const usingDemoGalleryStore = import.meta.env.DEV && !isAwsConfigured

export type GalleryStatus = 'draft' | 'published'

export type GalleryPhoto = {
  id: string
  filename: string
  priceArs: number
  url: string
  thumbUrl?: string | null
  storagePath: string
  thumbPath?: string | null
  hasWatermark?: boolean
  allowDownload?: boolean
}

export type PhotoGallery = {
  id: string
  title: string
  clientName: string
  eventDate: string
  status: GalleryStatus
  shareToken: string
  clientSelectedPhotoIds: string[]
  coverPhotoId?: string | null
  coverPhotoUrl?: string | null
  createdAt: string
  photos: GalleryPhoto[]
}

export type PublicGalleryPhoto = Omit<GalleryPhoto, 'storagePath' | 'thumbPath'>
export type PublicPhotoGallery = Pick<PhotoGallery, 'id' | 'title' | 'clientName' | 'eventDate' | 'clientSelectedPhotoIds'> & {
  coverPhotoId?: string | null
  coverPhotoUrl?: string | null
  coverThumbUrl?: string | null
  photos: PublicGalleryPhoto[]
}

export type PublishedGalleryLink = Pick<PhotoGallery, 'id' | 'title' | 'eventDate' | 'shareToken' | 'createdAt'> & {
  clientName?: string
  photoCount?: number
  coverPhotoUrl?: string | null
  coverThumbUrl?: string | null
  previewPhotos: Array<Pick<GalleryPhoto, 'id' | 'url'>>
}

type DemoPhoto = Omit<GalleryPhoto, 'url' | 'thumbUrl'>
type DemoGallery = Omit<PhotoGallery, 'photos'> & { photos: DemoPhoto[] }
type CacheEntry<T> = { data: T; timestamp: number }
const publishedGalleryCache = new Map<string, CacheEntry<PublicPhotoGallery>>()
let publishedListCache: CacheEntry<PublishedGalleryLink[]> | null = null
const inflightGalleryRequests = new Map<string, Promise<PublicPhotoGallery | null>>()
let inflightListRequest: Promise<PublishedGalleryLink[]> | null = null
const prefetchedMediaTokens = new Set<string>()
const PUBLISHED_FRESH_TTL = 2 * 60 * 1000
const PUBLISHED_STALE_TTL = 40 * 60 * 1000
const PUBLISHED_LIST_STORAGE_KEY = 'franco_digital_public_list_v2'
const PUBLISHED_GALLERY_STORAGE_PREFIX = 'franco_digital_public_gallery_v2_'

function readStoredCacheEntry<T>(key: string): CacheEntry<T> | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as CacheEntry<T>
    if (!parsed || typeof parsed.timestamp !== 'number' || Date.now() - parsed.timestamp > PUBLISHED_STALE_TTL) return null
    return parsed
  } catch {
    return null
  }
}

function writeStoredCache<T>(key: string, data: T) {
  try {
    localStorage.setItem(key, JSON.stringify({ data, timestamp: Date.now() }))
  } catch {
    // ignore storage quota errors
  }
}

function removeStoredCache(key: string) {
  try {
    localStorage.removeItem(key)
  } catch {
    // ignore
  }
}

export function invalidatePublishedGalleryCaches(token?: string) {
  if (token) {
    publishedGalleryCache.delete(token)
    prefetchedMediaTokens.delete(token)
    removeStoredCache(`${PUBLISHED_GALLERY_STORAGE_PREFIX}${token}`)
  } else {
    publishedGalleryCache.clear()
    prefetchedMediaTokens.clear()
    try {
      const keysToRemove: string[] = []
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (key && (key === PUBLISHED_LIST_STORAGE_KEY || key.startsWith(PUBLISHED_GALLERY_STORAGE_PREFIX))) {
          keysToRemove.push(key)
        }
      }
      keysToRemove.forEach((key) => localStorage.removeItem(key))
    } catch {
      // ignore
    }
  }
  publishedListCache = null
  removeStoredCache(PUBLISHED_LIST_STORAGE_KEY)
}

export function getCachedPublishedGallery(shareToken: string): { data: PublicPhotoGallery; isStale: boolean } | null {
  if (!shareToken) return null
  const mem = publishedGalleryCache.get(shareToken)
  if (mem && Date.now() - mem.timestamp < PUBLISHED_STALE_TTL) {
    return { data: mem.data, isStale: Date.now() - mem.timestamp > PUBLISHED_FRESH_TTL }
  }
  if (!usingDemoGalleryStore) {
    const stored = readStoredCacheEntry<PublicPhotoGallery>(`${PUBLISHED_GALLERY_STORAGE_PREFIX}${shareToken}`)
    if (stored) {
      publishedGalleryCache.set(shareToken, stored)
      return { data: stored.data, isStale: Date.now() - stored.timestamp > PUBLISHED_FRESH_TTL }
    }
  }
  return null
}

export function getCachedPublishedGalleries(): { data: PublishedGalleryLink[]; isStale: boolean } | null {
  if (publishedListCache && Date.now() - publishedListCache.timestamp < PUBLISHED_STALE_TTL) {
    return { data: publishedListCache.data, isStale: Date.now() - publishedListCache.timestamp > PUBLISHED_FRESH_TTL }
  }
  if (!usingDemoGalleryStore) {
    const stored = readStoredCacheEntry<PublishedGalleryLink[]>(PUBLISHED_LIST_STORAGE_KEY)
    if (stored) {
      publishedListCache = stored
      for (const gallery of stored.data) {
        rememberGalleryHint(gallery.shareToken, {
          title: gallery.title,
          clientName: gallery.clientName,
          eventDate: gallery.eventDate,
          photoCount: gallery.photoCount,
          coverPhotoUrl: gallery.coverPhotoUrl ?? gallery.previewPhotos[0]?.url ?? null,
          coverThumbUrl: gallery.coverThumbUrl ?? null,
        })
      }
      return { data: stored.data, isStale: Date.now() - stored.timestamp > PUBLISHED_FRESH_TTL }
    }
  }
  return null
}

export function isPhotoWatermarkEnabled(photo: {
  filename?: string
  original_filename?: string
  hasWatermark?: boolean
  has_watermark?: boolean
}) {
  if (typeof photo.hasWatermark === 'boolean') return photo.hasWatermark
  if (typeof photo.has_watermark === 'boolean') return photo.has_watermark
  const name = photo.filename ?? photo.original_filename ?? ''
  return !name.includes('[SIN_MARCA]')
}

export function cleanPhotoFilename(name: string) {
  return name.replace(/^(\[(?:PORTADA|SIN_MARCA|DESCARGA|SIN_DESCARGA)\]\s*)+/gi, '').trim()
}

export function resolveGalleryCoverPhoto<T extends { id: string; url: string; filename?: string }>(photos: T[], coverPhotoId?: string | null) {
  if (coverPhotoId) {
    const found = photos.find((photo) => photo.id === coverPhotoId)
    if (found) return found
  }
  return photos.find((photo) => photo.filename?.startsWith('[PORTADA]')) ?? photos[0]
}

function ensureAwsConfigured() {
  if (!isAwsConfigured) throw new Error('AWS todavía no está configurado. Generá amplify_outputs.json y volvé a cargar el sitio.')
}

function openAssetDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(ASSET_DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(ASSET_STORE_NAME)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function putDemoAsset(id: string, file: File) {
  const db = await openAssetDb()
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(ASSET_STORE_NAME, 'readwrite')
    transaction.objectStore(ASSET_STORE_NAME).put(file, id)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
  })
  db.close()
}

async function getDemoAsset(id: string) {
  const db = await openAssetDb()
  const file = await new Promise<Blob | undefined>((resolve, reject) => {
    const request = db.transaction(ASSET_STORE_NAME, 'readonly').objectStore(ASSET_STORE_NAME).get(id)
    request.onsuccess = () => resolve(request.result as Blob | undefined)
    request.onerror = () => reject(request.error)
  })
  db.close()
  return file
}

function readDemoGalleries(): DemoGallery[] {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_GALLERIES_KEY) ?? '[]') as DemoGallery[]
  } catch {
    return []
  }
}

function writeDemoGalleries(galleries: DemoGallery[]) {
  localStorage.setItem(LOCAL_GALLERIES_KEY, JSON.stringify(galleries))
}

function createShareToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function resizeImageToFile(file: File | Blob, name: string, maxDimension: number, quality: number, preferWebp: boolean): Promise<File | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null
  if (file.type === 'image/gif' || file.type === 'image/svg+xml') return null
  const objectUrl = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = objectUrl
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('No se pudo leer la imagen.'))
    })
    const ratio = Math.min(1, maxDimension / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio))
    const context = canvas.getContext('2d')
    if (!context) return null
    context.drawImage(img, 0, 0, canvas.width, canvas.height)
    const canWebp = preferWebp && supportsWebpEncode()
    const targetType = canWebp ? 'image/webp' : (file.type === 'image/png' ? 'image/png' : 'image/jpeg')
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, targetType, quality))
    if (!blob || blob.size === 0) return null
    const baseName = name.replace(/\.[^.]+$/, '') || 'foto'
    const ext = photoExtensions[targetType] ?? 'jpg'
    return new File([blob], `${baseName}.${ext}`, { type: targetType, lastModified: Date.now() })
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export async function optimizeImageForWeb(file: File, maxDimension = 2048, quality = 0.82) {
  if (!file.type.startsWith('image/') || file.size < 160 * 1024) return file
  const optimized = await resizeImageToFile(file, file.name, maxDimension, quality, true)
  if (!optimized || optimized.size >= file.size) return file
  return optimized
}

export async function createThumbnailFile(file: File | Blob, name = 'thumb', maxDimension = 760, quality = 0.72) {
  return resizeImageToFile(file, name, maxDimension, quality, true)
}

async function demoPhotos(gallery: DemoGallery) {
  return Promise.all(gallery.photos.map(async (photo) => {
    const asset = await getDemoAsset(photo.id)
    const url = asset ? URL.createObjectURL(asset) : ''
    return { ...photo, url, thumbUrl: url }
  }))
}

async function signedUrl(path: string) {
  const result = await getUrl({ path, options: { expiresIn: 3600, validateObjectExistence: false } })
  return result.url.toString()
}

async function mapAwsPhotos(galleryId: string) {
  const response = await dataClient.models.GalleryPhoto.list({ filter: { galleryId: { eq: galleryId } }, limit: 1000 })
  if (response.errors?.length) throw new Error(response.errors.map((error) => error.message).join('; '))
  return Promise.all((response.data ?? []).map(async (photo) => {
    const thumbPath = (photo as { thumbPath?: string | null }).thumbPath ?? null
    const [url, thumbUrl] = await Promise.all([
      signedUrl(photo.storagePath),
      thumbPath ? signedUrl(thumbPath) : Promise.resolve(null),
    ])
    return {
      id: photo.id,
      filename: photo.originalFilename,
      priceArs: photo.priceArs,
      url,
      thumbUrl,
      storagePath: photo.storagePath,
      thumbPath,
      hasWatermark: photo.hasWatermark,
      allowDownload: photo.allowDownload,
    }
  }))
}

export async function listGalleries(): Promise<PhotoGallery[]> {
  if (usingDemoGalleryStore) {
    return Promise.all(readDemoGalleries().map(async (gallery) => {
      const photos = await demoPhotos(gallery)
      const cover = resolveGalleryCoverPhoto(photos, gallery.coverPhotoId)
      return { ...gallery, photos, coverPhotoId: cover?.id ?? null, coverPhotoUrl: cover?.url ?? null }
    }))
  }
  ensureAwsConfigured()
  const response = await dataClient.models.PhotoGallery.list({ limit: 1000 })
  if (response.errors?.length) throw new Error(response.errors.map((error) => error.message).join('; '))
  return Promise.all((response.data ?? []).map(async (gallery) => {
    const photos = await mapAwsPhotos(gallery.id)
    const cover = resolveGalleryCoverPhoto(photos, gallery.coverPhotoId)
    return {
      id: gallery.id,
      title: gallery.title,
      clientName: gallery.clientName,
      eventDate: gallery.eventDate ?? '',
      status: gallery.status as GalleryStatus,
      shareToken: gallery.shareToken,
      clientSelectedPhotoIds: (gallery.clientSelectedPhotoIds ?? []).filter((id): id is string => Boolean(id)),
      coverPhotoId: cover?.id ?? null,
      coverPhotoUrl: cover?.url ?? null,
      createdAt: gallery.createdAt,
      photos,
    }
  }))
}

export async function createGallery(input: { title: string; clientName: string; eventDate: string; coverFile?: File | null }) {
  const shareToken = createShareToken()
  if (usingDemoGalleryStore) {
    const gallery: DemoGallery = {
      id: crypto.randomUUID(), title: input.title, clientName: input.clientName, eventDate: input.eventDate,
      status: 'draft', shareToken, clientSelectedPhotoIds: [], coverPhotoId: null, createdAt: new Date().toISOString(), photos: [],
    }
    writeDemoGalleries([gallery, ...readDemoGalleries()])
    if (input.coverFile) await uploadGalleryCoverPhoto(gallery.id, input.coverFile)
    return gallery.id
  }
  ensureAwsConfigured()
  const response = await dataClient.models.PhotoGallery.create({ title: input.title, clientName: input.clientName, eventDate: input.eventDate || undefined, status: 'draft', shareToken, clientSelectedPhotoIds: [] })
  if (response.errors?.length || !response.data) throw new Error(response.errors?.map((error) => error.message).join('; ') ?? 'No se pudo crear la galería.')
  if (input.coverFile) await uploadGalleryCoverPhoto(response.data.id, input.coverFile)
  return response.data.id
}

async function uploadPhotoRecord(galleryId: string, file: File, priceArs: number, hasWatermark: boolean, prefix = '') {
  const [optimized, thumbFile] = await Promise.all([
    optimizeImageForWeb(file),
    createThumbnailFile(file, file.name, 760, 0.72),
  ])
  const extension = photoExtensions[optimized.type] ?? 'jpg'
  const photoId = crypto.randomUUID()
  const filename = `${prefix}${file.name}`
  const path = `galleries/${galleryId}/${photoId}.${extension}`
  const thumbExt = thumbFile ? (photoExtensions[thumbFile.type] ?? 'webp') : null
  const thumbPath = thumbFile && thumbExt ? `galleries/${galleryId}/thumbs/${photoId}.${thumbExt}` : null
  if (usingDemoGalleryStore) {
    await putDemoAsset(photoId, optimized)
    if (thumbFile) void saveThumbBlob(photoId, thumbFile)
    const galleries = readDemoGalleries()
    const gallery = galleries.find((item) => item.id === galleryId)
    if (!gallery) throw new Error('No encontramos esta galería.')
    gallery.photos.push({ id: photoId, filename, priceArs, storagePath: photoId, thumbPath: null, hasWatermark, allowDownload: true })
    writeDemoGalleries(galleries)
    return photoId
  }
  ensureAwsConfigured()
  await Promise.all([
    uploadData({
      path,
      data: optimized,
      options: { contentType: optimized.type, cacheControl: IMMUTABLE_CACHE_CONTROL },
    }).result,
    thumbFile && thumbPath
      ? uploadData({
        path: thumbPath,
        data: thumbFile,
        options: { contentType: thumbFile.type, cacheControl: IMMUTABLE_CACHE_CONTROL },
      }).result
      : Promise.resolve(),
  ])
  if (thumbFile) void saveThumbBlob(photoId, thumbFile)
  const response = await dataClient.models.GalleryPhoto.create({
    id: photoId,
    galleryId,
    originalFilename: filename,
    storagePath: path,
    thumbPath: thumbPath ?? undefined,
    priceArs,
    hasWatermark,
    allowDownload: true,
  })
  if (response.errors?.length) {
    await Promise.all([
      remove({ path }).catch(() => undefined),
      thumbPath ? remove({ path: thumbPath }).catch(() => undefined) : Promise.resolve(),
    ])
    throw new Error(response.errors.map((error) => error.message).join('; '))
  }
  invalidatePublishedGalleryCaches()
  return photoId
}

export async function backfillMissingThumbnails(
  galleries: PhotoGallery[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ optimized: number; failed: number }> {
  if (usingDemoGalleryStore) return { optimized: 0, failed: 0 }
  ensureAwsConfigured()
  const targets = galleries.flatMap((gallery) =>
    gallery.photos
      .filter((photo) => !photo.thumbPath)
      .map((photo) => ({ galleryId: gallery.id, photo })),
  )
  const total = targets.length
  if (!total) return { optimized: 0, failed: 0 }

  let done = 0
  let optimized = 0
  let failed = 0
  let cursor = 0
  const concurrency = 3

  const worker = async () => {
    while (cursor < total) {
      const idx = cursor++
      const { galleryId, photo } = targets[idx]
      try {
        const res = await fetch(photo.url, { mode: 'cors' })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const sourceBlob = await res.blob()
        const thumbFile = await createThumbnailFile(sourceBlob, photo.filename, 760, 0.72)
        if (!thumbFile) throw new Error('No se pudo generar la miniatura.')
        const thumbExt = photoExtensions[thumbFile.type] ?? 'webp'
        const thumbPath = `galleries/${galleryId}/thumbs/${photo.id}.${thumbExt}`
        await uploadData({
          path: thumbPath,
          data: thumbFile,
          options: { contentType: thumbFile.type, cacheControl: IMMUTABLE_CACHE_CONTROL },
        }).result
        const updateRes = await dataClient.models.GalleryPhoto.update({ id: photo.id, thumbPath })
        if (updateRes.errors?.length) throw new Error(updateRes.errors.map((e) => e.message).join('; '))
        void saveThumbBlob(photo.id, thumbFile)
        optimized += 1
      } catch {
        failed += 1
      } finally {
        done += 1
        onProgress?.(done, total)
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, total) }, () => worker()))
  invalidatePublishedGalleryCaches()
  return { optimized, failed }
}

export async function uploadGalleryCoverPhoto(galleryId: string, file: File) {
  if (!photoExtensions[file.type] || file.size === 0 || file.size > maxPhotoSize) throw new Error('La portada debe ser JPG, PNG o WebP de hasta 6 MB.')
  const photoId = await uploadPhotoRecord(galleryId, file, 0, true, '[PORTADA] ')
  await setGalleryCoverPhoto(galleryId, photoId)
  return photoId
}

export async function addGalleryPhotos(galleryId: string, files: File[], priceArs: number, watermarks?: boolean[] | boolean) {
  if (!Number.isInteger(priceArs) || priceArs < 0) throw new Error('El precio debe ser un importe entero válido en pesos.')
  for (const file of files) if (!photoExtensions[file.type] || file.size === 0 || file.size > maxPhotoSize) throw new Error('Cada archivo debe ser JPG, PNG o WebP de hasta 6 MB.')
  for (const [index, file] of files.entries()) {
    const hasWatermark = Array.isArray(watermarks) ? (watermarks[index] ?? true) : (typeof watermarks === 'boolean' ? watermarks : true)
    await uploadPhotoRecord(galleryId, file, priceArs, hasWatermark, hasWatermark ? '' : '[SIN_MARCA] ')
  }
}

export async function setGalleryCoverPhoto(galleryId: string, photoId: string) {
  if (usingDemoGalleryStore) {
    const galleries = readDemoGalleries()
    const gallery = galleries.find((item) => item.id === galleryId)
    if (!gallery) throw new Error('No encontramos esta galería.')
    gallery.coverPhotoId = photoId
    writeDemoGalleries(galleries)
    invalidatePublishedGalleryCaches()
    return
  }
  ensureAwsConfigured()
  const response = await dataClient.models.PhotoGallery.update({ id: galleryId, coverPhotoId: photoId })
  if (response.errors?.length) throw new Error(response.errors.map((error) => error.message).join('; '))
  invalidatePublishedGalleryCaches()
}

export async function setPhotoWatermark(photoId: string, hasWatermark: boolean) {
  if (usingDemoGalleryStore) { localStorage.setItem(`gallery-photo-wm-${photoId}`, hasWatermark ? '1' : '0'); invalidatePublishedGalleryCaches(); return }
  ensureAwsConfigured()
  const response = await dataClient.models.GalleryPhoto.update({ id: photoId, hasWatermark })
  if (response.errors?.length) throw new Error(response.errors.map((error) => error.message).join('; '))
  invalidatePublishedGalleryCaches()
}

export async function setAllGalleryPhotosWatermark(galleryId: string, hasWatermark: boolean, photoIds?: string[]) {
  const gallery = photoIds ? null : (await listGalleries()).find((item) => item.id === galleryId)
  const ids = photoIds ?? gallery?.photos.map((photo) => photo.id) ?? []
  if (!photoIds && !gallery) throw new Error('No encontramos esta galería.')
  await Promise.all(ids.map((photoId) => setPhotoWatermark(photoId, hasWatermark)))
  invalidatePublishedGalleryCaches()
}

export async function setPhotoDownload(photoId: string, allowDownload: boolean) {
  if (usingDemoGalleryStore) { localStorage.setItem(`gallery-photo-dl-${photoId}`, allowDownload ? '1' : '0'); invalidatePublishedGalleryCaches(); return }
  ensureAwsConfigured()
  const response = await dataClient.models.GalleryPhoto.update({ id: photoId, allowDownload })
  if (response.errors?.length) throw new Error(response.errors.map((error) => error.message).join('; '))
  invalidatePublishedGalleryCaches()
}

export async function setAllGalleryPhotosDownload(galleryId: string, allowDownload: boolean, photoIds?: string[]) {
  const gallery = photoIds ? null : (await listGalleries()).find((item) => item.id === galleryId)
  const ids = photoIds ?? gallery?.photos.map((photo) => photo.id) ?? []
  if (!photoIds && !gallery) throw new Error('No encontramos esta galería.')
  await Promise.all(ids.map((photoId) => setPhotoDownload(photoId, allowDownload)))
  invalidatePublishedGalleryCaches()
}

export function getGalleryDownloadSetting(galleryId: string) { return localStorage.getItem(`gallery-dl-all-${galleryId}`) !== '0' }

export async function setGalleryStatus(galleryId: string, status: GalleryStatus) {
  if (usingDemoGalleryStore) {
    const galleries = readDemoGalleries(); const gallery = galleries.find((item) => item.id === galleryId)
    if (!gallery) throw new Error('No encontramos esta galería.')
    gallery.status = status; writeDemoGalleries(galleries); invalidatePublishedGalleryCaches(); return
  }
  ensureAwsConfigured()
  const response = await dataClient.models.PhotoGallery.update({ id: galleryId, status })
  if (response.errors?.length) throw new Error(response.errors.map((error) => error.message).join('; '))
  invalidatePublishedGalleryCaches()
}

export async function deleteGallery(galleryId: string) {
  if (usingDemoGalleryStore) {
    const galleries = readDemoGalleries(); const gallery = galleries.find((item) => item.id === galleryId)
    if (!gallery) throw new Error('No encontramos esta galería.')
    writeDemoGalleries(galleries.filter((item) => item.id !== galleryId)); invalidatePublishedGalleryCaches(); return
  }
  ensureAwsConfigured()
  const photosResponse = await dataClient.models.GalleryPhoto.list({ filter: { galleryId: { eq: galleryId } }, limit: 1000 })
  if (photosResponse.errors?.length) throw new Error(photosResponse.errors.map((error) => error.message).join('; '))
  const photos = photosResponse.data ?? []
  await Promise.all(photos.map(async (photo) => {
    const thumbPath = (photo as { thumbPath?: string | null }).thumbPath
    await Promise.all([
      remove({ path: photo.storagePath }).catch(() => undefined),
      thumbPath ? remove({ path: thumbPath }).catch(() => undefined) : Promise.resolve(),
    ])
    await dataClient.models.GalleryPhoto.delete({ id: photo.id })
  }))
  void removeCachedThumbs(photos.map((photo) => photo.id))
  const response = await dataClient.models.PhotoGallery.delete({ id: galleryId })
  if (response.errors?.length) throw new Error(response.errors.map((error) => error.message).join('; '))
  invalidatePublishedGalleryCaches()
}

export async function getPublishedGallery(shareToken: string, forceFresh = false): Promise<PublicPhotoGallery | null> {
  if (!forceFresh) {
    const cached = getCachedPublishedGallery(shareToken)
    if (cached && !cached.isStale) return cached.data
  }
  const existing = inflightGalleryRequests.get(shareToken)
  if (!forceFresh && existing) return existing

  const request = (async (): Promise<PublicPhotoGallery | null> => {
    if (usingDemoGalleryStore) {
      const gallery = readDemoGalleries().find((item) => item.shareToken === shareToken && item.status === 'published')
      if (!gallery) return null
      const photos = await demoPhotos(gallery)
      const cover = resolveGalleryCoverPhoto(photos, gallery.coverPhotoId)
      const result: PublicPhotoGallery = {
        id: gallery.id,
        title: gallery.title,
        clientName: gallery.clientName,
        eventDate: gallery.eventDate,
        clientSelectedPhotoIds: gallery.clientSelectedPhotoIds,
        coverPhotoId: cover?.id ?? null,
        coverPhotoUrl: cover?.url ?? null,
        coverThumbUrl: cover?.thumbUrl ?? null,
        photos: photos.map(({ storagePath: _storagePath, thumbPath: _thumbPath, ...photo }) => photo),
      }
      publishedGalleryCache.set(shareToken, { data: result, timestamp: Date.now() })
      return result
    }
    ensureAwsConfigured()
    const response = await dataClient.queries.getPublicGallery({ token: shareToken }, { authMode: 'apiKey' })
    if (response.errors?.length) throw new Error(response.errors.map((error) => error.message).join('; '))
    if (!response.data) return null
    const mappedPhotos: PublicGalleryPhoto[] = (response.data.photos ?? [])
      .filter((photo): photo is NonNullable<typeof photo> => Boolean(photo))
      .map((photo) => ({
        id: photo.id,
        filename: photo.filename,
        priceArs: photo.priceArs,
        url: photo.url,
        thumbUrl: photo.thumbUrl ?? null,
        hasWatermark: photo.hasWatermark,
        allowDownload: photo.allowDownload,
      }))
    const cover = resolveGalleryCoverPhoto(mappedPhotos, response.data.coverPhotoId)
    const result: PublicPhotoGallery = {
      id: response.data.id,
      title: response.data.title,
      clientName: response.data.clientName,
      eventDate: response.data.eventDate ?? '',
      clientSelectedPhotoIds: (response.data.clientSelectedPhotoIds ?? []).filter((id): id is string => Boolean(id)),
      coverPhotoId: cover?.id ?? null,
      coverPhotoUrl: cover?.url ?? null,
      coverThumbUrl: cover?.thumbUrl ?? null,
      photos: mappedPhotos,
    }
    publishedGalleryCache.set(shareToken, { data: result, timestamp: Date.now() })
    writeStoredCache(`${PUBLISHED_GALLERY_STORAGE_PREFIX}${shareToken}`, result)
    rememberGalleryHint(shareToken, {
      title: result.title,
      clientName: result.clientName,
      eventDate: result.eventDate,
      photoCount: result.photos.length,
      coverPhotoUrl: result.coverPhotoUrl,
      coverThumbUrl: result.coverThumbUrl,
    })
    return result
  })()

  inflightGalleryRequests.set(shareToken, request)
  try {
    return await request
  } finally {
    if (inflightGalleryRequests.get(shareToken) === request) {
      inflightGalleryRequests.delete(shareToken)
    }
  }
}

export function prefetchPublishedGallery(shareToken: string) {
  if (!shareToken || usingDemoGalleryStore) return
  void getPublishedGallery(shareToken)
    .then((gallery) => {
      if (!gallery || prefetchedMediaTokens.has(shareToken) || typeof Image === 'undefined') return
      prefetchedMediaTokens.add(shareToken)
      const candidates = new Set<string>()
      const cover = gallery.coverThumbUrl || gallery.coverPhotoUrl
      if (cover) candidates.add(cover)
      for (const photo of gallery.photos.slice(0, 6)) {
        candidates.add(photo.thumbUrl || photo.url)
      }
      for (const src of candidates) {
        const img = new Image()
        img.crossOrigin = 'anonymous'
        img.decoding = 'async'
        img.src = src
      }
    })
    .catch(() => undefined)
}

export async function refreshGalleryPhotosForExport(galleryId: string) { return (await listGalleries()).find((gallery) => gallery.id === galleryId)?.photos ?? [] }

export async function saveGalleryPhotoSelections(shareToken: string, photoIds: string[]) {
  if (usingDemoGalleryStore) {
    const galleries = readDemoGalleries(); const gallery = galleries.find((item) => item.shareToken === shareToken && item.status === 'published')
    if (!gallery) throw new Error('No encontramos esta galería.')
    const validIds = new Set(gallery.photos.map((photo) => photo.id)); gallery.clientSelectedPhotoIds = [...new Set(photoIds)].filter((id) => validIds.has(id)); writeDemoGalleries(galleries); invalidatePublishedGalleryCaches(shareToken); return
  }
  ensureAwsConfigured()
  const response = await dataClient.mutations.saveGalleryPhotoSelections({ token: shareToken, photoIds: [...new Set(photoIds)] }, { authMode: 'apiKey' })
  if (response.errors?.length) throw new Error(response.errors.map((error) => error.message).join('; '))
  if (!response.data) throw new Error('No se pudo guardar la selección.')
  // Update cached selection in-place so photo URLs remain cached and don't force re-fetches
  const existing = publishedGalleryCache.get(shareToken)
  if (existing) {
    const updated: PublicPhotoGallery = { ...existing.data, clientSelectedPhotoIds: [...new Set(photoIds)] }
    publishedGalleryCache.set(shareToken, { data: updated, timestamp: existing.timestamp })
    writeStoredCache(`${PUBLISHED_GALLERY_STORAGE_PREFIX}${shareToken}`, updated)
  }
}

export async function listPublishedGalleries(forceFresh = false) {
  if (!forceFresh) {
    const cached = getCachedPublishedGalleries()
    if (cached && !cached.isStale) return cached.data
  }
  if (!forceFresh && inflightListRequest) return inflightListRequest

  const request = (async (): Promise<PublishedGalleryLink[]> => {
    if (usingDemoGalleryStore) {
      const result = await Promise.all(readDemoGalleries().filter((gallery) => gallery.status === 'published').map(async (gallery) => {
        const photos = await demoPhotos(gallery); const previews = photos.slice(0, 1).map(({ id, url }) => ({ id, url })); const cover = photos.find((photo) => photo.id === gallery.coverPhotoId) ?? photos[0]
        return {
          id: gallery.id,
          title: gallery.title,
          clientName: gallery.clientName,
          eventDate: gallery.eventDate,
          shareToken: gallery.shareToken,
          createdAt: gallery.createdAt,
          photoCount: photos.length,
          coverPhotoUrl: cover?.url ?? null,
          coverThumbUrl: cover?.thumbUrl ?? null,
          previewPhotos: cover ? [{ id: cover.id, url: cover.url }] : previews,
        }
      }))
      publishedListCache = { data: result, timestamp: Date.now() }
      return result
    }
    ensureAwsConfigured()
    const response = await dataClient.queries.listPublicGalleries({ authMode: 'apiKey' })
    if (response.errors?.length) throw new Error(response.errors.map((error) => error.message).join('; '))
    const result: PublishedGalleryLink[] = (response.data ?? [])
      .filter((gallery): gallery is NonNullable<typeof gallery> => Boolean(gallery))
      .map((gallery) => ({
        id: gallery.id,
        title: gallery.title,
        clientName: gallery.clientName,
        eventDate: gallery.eventDate ?? '',
        shareToken: gallery.shareToken,
        createdAt: gallery.createdAt,
        photoCount: gallery.photoCount,
        coverPhotoUrl: gallery.coverPhotoUrl ?? null,
        coverThumbUrl: gallery.coverThumbUrl ?? null,
        previewPhotos: (gallery.previewPhotos ?? [])
          .filter((photo): photo is NonNullable<typeof photo> => Boolean(photo))
          .map((photo) => ({ id: photo.id, url: photo.url })),
      }))
    publishedListCache = { data: result, timestamp: Date.now() }
    writeStoredCache(PUBLISHED_LIST_STORAGE_KEY, result)
    for (const gallery of result) {
      rememberGalleryHint(gallery.shareToken, {
        title: gallery.title,
        clientName: gallery.clientName,
        eventDate: gallery.eventDate,
        photoCount: gallery.photoCount,
        coverPhotoUrl: gallery.coverPhotoUrl ?? gallery.previewPhotos[0]?.url ?? null,
        coverThumbUrl: gallery.coverThumbUrl ?? null,
      })
    }
    return result
  })()

  inflightListRequest = request
  try {
    return await request
  } finally {
    if (inflightListRequest === request) {
      inflightListRequest = null
    }
  }
}

export function galleryShareUrl(shareToken: string) { return `${window.location.origin}/galeria/${shareToken}` }
