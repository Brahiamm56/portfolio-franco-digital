import { getUrl, remove, uploadData } from 'aws-amplify/storage'
import { dataClient, isAwsConfigured } from './awsClient'

const LOCAL_GALLERIES_KEY = 'franco-digital-galleries-v2'
const ASSET_DB_NAME = 'franco-digital-gallery-assets-v2'
const ASSET_STORE_NAME = 'photos'
const maxPhotoSize = 6 * 1024 * 1024
const photoExtensions: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

export const usingDemoGalleryStore = import.meta.env.DEV && !isAwsConfigured

export type GalleryStatus = 'draft' | 'published'

export type GalleryPhoto = {
  id: string
  filename: string
  priceArs: number
  url: string
  storagePath: string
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

export type PublicGalleryPhoto = Omit<GalleryPhoto, 'storagePath'>
export type PublicPhotoGallery = Pick<PhotoGallery, 'id' | 'title' | 'clientName' | 'eventDate' | 'clientSelectedPhotoIds'> & {
  coverPhotoId?: string | null
  coverPhotoUrl?: string | null
  photos: PublicGalleryPhoto[]
}

export type PublishedGalleryLink = Pick<PhotoGallery, 'id' | 'title' | 'eventDate' | 'shareToken' | 'createdAt'> & {
  clientName?: string
  photoCount?: number
  coverPhotoUrl?: string | null
  previewPhotos: Array<Pick<GalleryPhoto, 'id' | 'url'>>
}

type DemoPhoto = Omit<GalleryPhoto, 'url'>
type DemoGallery = Omit<PhotoGallery, 'photos'> & { photos: DemoPhoto[] }
const publishedGalleryCache = new Map<string, { data: PublicPhotoGallery; timestamp: number }>()
let publishedListCache: { data: PublishedGalleryLink[]; timestamp: number } | null = null
const PUBLISHED_CACHE_TTL = 10 * 60 * 1000
const PUBLISHED_LIST_STORAGE_KEY = 'franco_digital_public_list_v1'
const PUBLISHED_GALLERY_STORAGE_PREFIX = 'franco_digital_public_gallery_v1_'

function readStoredCache<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { data: T; timestamp: number }
    if (!parsed || Date.now() - parsed.timestamp > PUBLISHED_CACHE_TTL) return null
    return parsed.data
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

export function invalidatePublishedGalleryCaches(token?: string) {
  if (token) publishedGalleryCache.delete(token)
  else publishedGalleryCache.clear()
  publishedListCache = null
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

export async function optimizeImageForWeb(file: File, maxDimension = 2200, quality = 0.84) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return file
  if (!file.type.startsWith('image/') || file.size < 220 * 1024) return file
  if (file.type === 'image/gif' || file.type === 'image/svg+xml') return file
  try {
    const objectUrl = URL.createObjectURL(file)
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
    if (!context) {
      URL.revokeObjectURL(objectUrl)
      return file
    }
    context.drawImage(img, 0, 0, canvas.width, canvas.height)
    URL.revokeObjectURL(objectUrl)
    const targetType = file.type === 'image/png' ? 'image/png' : 'image/jpeg'
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, targetType, quality))
    if (!blob || blob.size >= file.size) return file
    return new File([blob], file.name, { type: targetType, lastModified: Date.now() })
  } catch {
    return file
  }
}

async function demoPhotos(gallery: DemoGallery) {
  return Promise.all(gallery.photos.map(async (photo) => {
    const asset = await getDemoAsset(photo.id)
    return { ...photo, url: asset ? URL.createObjectURL(asset) : '' }
  }))
}

async function signedUrl(path: string) {
  const result = await getUrl({ path, options: { expiresIn: 3600, validateObjectExistence: false } })
  return result.url.toString()
}

async function mapAwsPhotos(galleryId: string) {
  const response = await dataClient.models.GalleryPhoto.list({ filter: { galleryId: { eq: galleryId } }, limit: 1000 })
  if (response.errors?.length) throw new Error(response.errors.map((error) => error.message).join('; '))
  return Promise.all((response.data ?? []).map(async (photo) => ({
    id: photo.id,
    filename: photo.originalFilename,
    priceArs: photo.priceArs,
    url: await signedUrl(photo.storagePath),
    storagePath: photo.storagePath,
    hasWatermark: photo.hasWatermark,
    allowDownload: photo.allowDownload,
  })))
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
  const optimized = await optimizeImageForWeb(file)
  const extension = photoExtensions[optimized.type] ?? 'jpg'
  const photoId = crypto.randomUUID()
  const filename = `${prefix}${optimized.name}`
  const path = `galleries/${galleryId}/${photoId}.${extension}`
  if (usingDemoGalleryStore) {
    await putDemoAsset(photoId, optimized)
    const galleries = readDemoGalleries()
    const gallery = galleries.find((item) => item.id === galleryId)
    if (!gallery) throw new Error('No encontramos esta galería.')
    gallery.photos.push({ id: photoId, filename, priceArs, storagePath: photoId, hasWatermark, allowDownload: true })
    writeDemoGalleries(galleries)
    return photoId
  }
  ensureAwsConfigured()
  await uploadData({ path, data: optimized, options: { contentType: optimized.type } }).result
  const response = await dataClient.models.GalleryPhoto.create({ id: photoId, galleryId, originalFilename: filename, storagePath: path, priceArs, hasWatermark, allowDownload: true })
  if (response.errors?.length) {
    await remove({ path }).catch(() => undefined)
    throw new Error(response.errors.map((error) => error.message).join('; '))
  }
  return photoId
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
    return
  }
  ensureAwsConfigured()
  const response = await dataClient.models.PhotoGallery.update({ id: galleryId, coverPhotoId: photoId })
  if (response.errors?.length) throw new Error(response.errors.map((error) => error.message).join('; '))
}

export async function setPhotoWatermark(photoId: string, hasWatermark: boolean) {
  if (usingDemoGalleryStore) { localStorage.setItem(`gallery-photo-wm-${photoId}`, hasWatermark ? '1' : '0'); return }
  ensureAwsConfigured()
  const response = await dataClient.models.GalleryPhoto.update({ id: photoId, hasWatermark })
  if (response.errors?.length) throw new Error(response.errors.map((error) => error.message).join('; '))
}

export async function setAllGalleryPhotosWatermark(galleryId: string, hasWatermark: boolean, photoIds?: string[]) {
  const gallery = photoIds ? null : (await listGalleries()).find((item) => item.id === galleryId)
  const ids = photoIds ?? gallery?.photos.map((photo) => photo.id) ?? []
  if (!photoIds && !gallery) throw new Error('No encontramos esta galería.')
  await Promise.all(ids.map((photoId) => setPhotoWatermark(photoId, hasWatermark)))
}

export async function setPhotoDownload(photoId: string, allowDownload: boolean) {
  if (usingDemoGalleryStore) { localStorage.setItem(`gallery-photo-dl-${photoId}`, allowDownload ? '1' : '0'); return }
  ensureAwsConfigured()
  const response = await dataClient.models.GalleryPhoto.update({ id: photoId, allowDownload })
  if (response.errors?.length) throw new Error(response.errors.map((error) => error.message).join('; '))
}

export async function setAllGalleryPhotosDownload(galleryId: string, allowDownload: boolean, photoIds?: string[]) {
  const gallery = photoIds ? null : (await listGalleries()).find((item) => item.id === galleryId)
  const ids = photoIds ?? gallery?.photos.map((photo) => photo.id) ?? []
  if (!photoIds && !gallery) throw new Error('No encontramos esta galería.')
  await Promise.all(ids.map((photoId) => setPhotoDownload(photoId, allowDownload)))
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
  await Promise.all((photosResponse.data ?? []).map(async (photo) => { await remove({ path: photo.storagePath }).catch(() => undefined); await dataClient.models.GalleryPhoto.delete({ id: photo.id }) }))
  const response = await dataClient.models.PhotoGallery.delete({ id: galleryId })
  if (response.errors?.length) throw new Error(response.errors.map((error) => error.message).join('; '))
  invalidatePublishedGalleryCaches()
}

export async function getPublishedGallery(shareToken: string, forceFresh = false): Promise<PublicPhotoGallery | null> {
  if (!forceFresh) {
    const cached = publishedGalleryCache.get(shareToken)
    if (cached && Date.now() - cached.timestamp < PUBLISHED_CACHE_TTL) return cached.data
    if (!usingDemoGalleryStore) {
      const stored = readStoredCache<PublicPhotoGallery>(`${PUBLISHED_GALLERY_STORAGE_PREFIX}${shareToken}`)
      if (stored) {
        publishedGalleryCache.set(shareToken, { data: stored, timestamp: Date.now() })
        return stored
      }
    }
  }
  if (usingDemoGalleryStore) {
    const gallery = readDemoGalleries().find((item) => item.shareToken === shareToken && item.status === 'published')
    if (!gallery) return null
    const photos = await demoPhotos(gallery)
    const result = { id: gallery.id, title: gallery.title, clientName: gallery.clientName, eventDate: gallery.eventDate, clientSelectedPhotoIds: gallery.clientSelectedPhotoIds, coverPhotoId: gallery.coverPhotoId, photos: photos.map(({ storagePath: _storagePath, ...photo }) => photo) }
    publishedGalleryCache.set(shareToken, { data: result, timestamp: Date.now() }); return result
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
      storagePath: '',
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
    photos: mappedPhotos,
  }
  publishedGalleryCache.set(shareToken, { data: result, timestamp: Date.now() })
  writeStoredCache(`${PUBLISHED_GALLERY_STORAGE_PREFIX}${shareToken}`, result)
  return result
}

export function prefetchPublishedGallery(shareToken: string) {
  if (!shareToken || usingDemoGalleryStore) return
  void getPublishedGallery(shareToken).catch(() => undefined)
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
  invalidatePublishedGalleryCaches(shareToken)
}

export async function listPublishedGalleries(forceFresh = false) {
  if (!forceFresh && publishedListCache && Date.now() - publishedListCache.timestamp < PUBLISHED_CACHE_TTL) return publishedListCache.data
  if (!forceFresh && !usingDemoGalleryStore) {
    const stored = readStoredCache<PublishedGalleryLink[]>(PUBLISHED_LIST_STORAGE_KEY)
    if (stored) {
      publishedListCache = { data: stored, timestamp: Date.now() }
      return stored
    }
  }
  if (usingDemoGalleryStore) {
    const result = await Promise.all(readDemoGalleries().filter((gallery) => gallery.status === 'published').map(async (gallery) => {
      const photos = await demoPhotos(gallery); const previews = photos.slice(0, 4).map(({ id, url }) => ({ id, url })); const cover = previews.find((photo) => photo.id === gallery.coverPhotoId) ?? previews[0]
      return { id: gallery.id, title: gallery.title, clientName: gallery.clientName, eventDate: gallery.eventDate, shareToken: gallery.shareToken, createdAt: gallery.createdAt, photoCount: photos.length, coverPhotoUrl: cover?.url ?? null, previewPhotos: cover ? [cover, ...previews.filter((photo) => photo.id !== cover.id)] : previews }
    }))
    publishedListCache = { data: result, timestamp: Date.now() }; return result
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
      previewPhotos: (gallery.previewPhotos ?? [])
        .filter((photo): photo is NonNullable<typeof photo> => Boolean(photo))
        .map((photo) => ({ id: photo.id, url: photo.url })),
    }))
  publishedListCache = { data: result, timestamp: Date.now() }
  writeStoredCache(PUBLISHED_LIST_STORAGE_KEY, result)
  return result
}

export function galleryShareUrl(shareToken: string) { return `${window.location.origin}/galeria/${shareToken}` }
