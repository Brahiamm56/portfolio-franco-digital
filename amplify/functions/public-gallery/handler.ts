import { Amplify } from 'aws-amplify'
import { generateClient } from 'aws-amplify/data'
import { getAmplifyDataClientConfig } from '@aws-amplify/backend/function/runtime'
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import type { Schema } from '../../data/resource'

// Amplify injects the function environment variables into Lambda's process.env.
// Using it directly keeps local CDK/esbuild bundling compatible with Windows.
const env = process.env as unknown as Parameters<typeof getAmplifyDataClientConfig>[0] & {
  GALLERY_ASSETS_BUCKET_NAME?: string
  galleryAssets_BUCKET_NAME?: string
}
const { resourceConfig, libraryOptions } = await getAmplifyDataClientConfig(env)
Amplify.configure(resourceConfig, libraryOptions)

const client = generateClient<Schema>()
const s3 = new S3Client({})
const bucketName =
  env.GALLERY_ASSETS_BUCKET_NAME
  ?? env.galleryAssets_BUCKET_NAME
  ?? (resourceConfig as { Storage?: { S3?: { bucket?: string } } }).Storage?.S3?.bucket

type GalleryRecord = {
  id: string
  title: string
  clientName: string
  eventDate?: string | null
  status: 'draft' | 'published'
  shareToken: string
  clientSelectedPhotoIds: string[]
  coverPhotoId?: string | null
  createdAt: string
}

type PhotoRecord = {
  id: string
  galleryId: string
  originalFilename: string
  storagePath: string
  priceArs: number
  hasWatermark: boolean
  allowDownload: boolean
}

async function signedPhotoUrl(path: string) {
  if (!bucketName) throw new Error('Missing GALLERY_ASSETS_BUCKET_NAME')
  return getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket: bucketName,
      Key: path,
    }),
    { expiresIn: 3600 },
  )
}

async function photosForGallery(galleryId: string) {
  const response = await client.models.GalleryPhoto.list({
    filter: { galleryId: { eq: galleryId } },
    limit: 1000,
  })
  if (response.errors?.length) throw new Error(response.errors.map((error) => error.message).join('; '))
  return (response.data ?? []) as PhotoRecord[]
}

async function publicGallery(gallery: GalleryRecord) {
  const photos = await photosForGallery(gallery.id)
  const mappedPhotos = await Promise.all(photos.map(async (photo) => ({
    id: photo.id,
    filename: photo.originalFilename,
    priceArs: photo.priceArs,
    url: await signedPhotoUrl(photo.storagePath),
    hasWatermark: photo.hasWatermark,
    allowDownload: photo.allowDownload,
  })))
  return {
    id: gallery.id,
    title: gallery.title,
    clientName: gallery.clientName,
    eventDate: gallery.eventDate ?? '',
    clientSelectedPhotoIds: gallery.clientSelectedPhotoIds ?? [],
    coverPhotoId: gallery.coverPhotoId ?? null,
    photos: mappedPhotos,
  }
}

export const handler: Schema['getPublicGallery']['functionHandler'] = async (event) => {
  const fieldName = (event as { fieldName?: string }).fieldName ?? event.info?.fieldName

  if (fieldName === 'listPublicGalleries') {
    const [galleriesRes, photosRes] = await Promise.all([
      client.models.PhotoGallery.list({
        filter: { status: { eq: 'published' } },
        limit: 1000,
      }),
      client.models.GalleryPhoto.list({
        limit: 5000,
      }),
    ])
    if (galleriesRes.errors?.length) throw new Error(galleriesRes.errors.map((error) => error.message).join('; '))
    if (photosRes.errors?.length) throw new Error(photosRes.errors.map((error) => error.message).join('; '))

    const photosByGallery = new Map<string, PhotoRecord[]>()
    for (const photo of (photosRes.data ?? []) as PhotoRecord[]) {
      const list = photosByGallery.get(photo.galleryId) ?? []
      list.push(photo)
      photosByGallery.set(photo.galleryId, list)
    }

    return Promise.all(((galleriesRes.data ?? []) as GalleryRecord[]).map(async (gallery) => {
      const photos = photosByGallery.get(gallery.id) ?? []
      const coverPhoto = photos.find((p) => p.id === gallery.coverPhotoId)
      const previewCandidates = coverPhoto
        ? [coverPhoto, ...photos.filter((p) => p.id !== coverPhoto.id).slice(0, 3)]
        : photos.slice(0, 4)
      const previews = await Promise.all(previewCandidates.map(async (photo) => ({
        id: photo.id,
        url: await signedPhotoUrl(photo.storagePath),
      })))
      const cover = previews.find((photo) => photo.id === gallery.coverPhotoId) ?? previews[0]
      return {
        id: gallery.id,
        title: gallery.title,
        clientName: gallery.clientName,
        eventDate: gallery.eventDate ?? '',
        shareToken: gallery.shareToken,
        createdAt: gallery.createdAt,
        photoCount: photos.length,
        coverPhotoUrl: cover?.url ?? null,
        previewPhotos: cover
          ? [cover, ...previews.filter((photo) => photo.id !== cover.id)]
          : previews,
      }
    }))
  }

  if (fieldName === 'saveGalleryPhotoSelections') {
    const token = event.arguments.token as string
    const requestedIds = (event.arguments.photoIds as string[]).slice(0, 500)
    const galleryResponse = await client.models.PhotoGallery.list({
      filter: { shareToken: { eq: token }, status: { eq: 'published' } },
      limit: 1000,
    })
    const gallery = galleryResponse.data?.[0] as GalleryRecord | undefined
    if (!gallery) return false
    const photos = await photosForGallery(gallery.id)
    const validIds = new Set(photos.map((photo) => photo.id))
    const photoIds = [...new Set(requestedIds)].filter((id) => validIds.has(id))
    const updated = await client.models.PhotoGallery.update({
      id: gallery.id,
      clientSelectedPhotoIds: photoIds,
    })
    if (updated.errors?.length) throw new Error(updated.errors.map((error) => error.message).join('; '))
    return true
  }

  const token = event.arguments.token as string
  const galleryResponse = await client.models.PhotoGallery.list({
    filter: { shareToken: { eq: token }, status: { eq: 'published' } },
    limit: 1000,
  })
  const gallery = galleryResponse.data?.[0] as GalleryRecord | undefined
  return gallery ? publicGallery(gallery) : null
}
